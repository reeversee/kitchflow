import { useMemo, useRef } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useToast } from '@/components/ui/Toast'
import { useActiveMembership } from '@/features/restaurant/RestaurantProvider'
import { rpcErrorCode } from '@/lib/errors'
import {
  fetchCatalog,
  fetchFavorites,
  fetchProducts,
  inventoryKeys,
  newOperationId,
  setQuickStatus,
} from './api'
import type { Catalog, ProductWithStock, StockStatus } from './types'

export function useCatalog() {
  const { restaurant_id: rid } = useActiveMembership()
  return useQuery({
    queryKey: inventoryKeys.catalog(rid),
    queryFn: () => fetchCatalog(rid),
    staleTime: 5 * 60_000,
  })
}

export function useProducts() {
  const { restaurant_id: rid } = useActiveMembership()
  return useQuery({ queryKey: inventoryKeys.products(rid), queryFn: () => fetchProducts(rid) })
}

export function useFavorites() {
  const { restaurant_id: rid } = useActiveMembership()
  return useQuery({ queryKey: inventoryKeys.favorites(rid), queryFn: () => fetchFavorites(rid) })
}

export function useCatalogMaps(catalog: Catalog | undefined) {
  return useMemo(
    () => ({
      units: new Map((catalog?.units ?? []).map((u) => [u.id, u])),
      categories: new Map((catalog?.categories ?? []).map((c) => [c.id, c])),
      locations: new Map((catalog?.locations ?? []).map((l) => [l.id, l])),
    }),
    [catalog],
  )
}

/** Maps a stock RPC error to a translated message. */
export function useStockErrorMessage() {
  const { t } = useTranslation()
  return (error: unknown) => {
    if (!navigator.onLine) return t('inventory.offlineNotSaved')
    switch (rpcErrorCode(error)) {
      case 'insufficient_stock':
        return t('inventory.movement.insufficient')
      case 'invalid_quantity':
        return t('inventory.movement.invalidQuantity')
      case 'operation_conflict':
        return t('inventory.conflict')
      case 'unit_locked':
        return t('inventory.form.unitLocked')
      case 'not_found':
      case 'not_saved':
      case 'product_archived':
        return t('inventory.detail.notFound')
      default:
        return t('inventory.saveError')
    }
  }
}

/**
 * One-tap quick status with optimistic UI, rollback on failure and an "undo" toast.
 *
 * Ordering guarantees (independent review): taps on the same product may overlap on a slow
 * network, so only the LATEST request per product is allowed to write its result (or rollback)
 * into the cache, and once a product has no request in flight the list is reconciled with the
 * server. Undo is conditional on the version we produced: if someone else changed the product in
 * the meantime, undo reports a conflict instead of overwriting their newer observation.
 */
export function useQuickStatusMutation() {
  const { t } = useTranslation()
  const toast = useToast()
  const queryClient = useQueryClient()
  const { restaurant_id: rid } = useActiveMembership()
  const key = inventoryKeys.products(rid)
  const errorMessage = useStockErrorMessage()
  const latest = useRef(new Map<string, number>())
  const inFlight = useRef(new Map<string, number>())
  const seq = useRef(0)

  const patch = (productId: string, changes: Partial<ProductWithStock>) =>
    queryClient.setQueryData<ProductWithStock[]>(key, (all) =>
      all?.map((p) => (p.id === productId ? { ...p, ...changes } : p)),
    )

  const mutation = useMutation({
    mutationFn: (vars: {
      product: ProductWithStock
      status: StockStatus
      undoOfVersion?: number
      ticket: number
    }) =>
      setQuickStatus({
        productId: vars.product.id,
        status: vars.status,
        operationId: newOperationId(),
        ...(vars.undoOfVersion !== undefined ? { expectedVersion: vars.undoOfVersion } : {}),
      }),
    onMutate: async ({ product, status, ticket }) => {
      latest.current.set(product.id, ticket)
      inFlight.current.set(product.id, (inFlight.current.get(product.id) ?? 0) + 1)
      await queryClient.cancelQueries({ queryKey: key })
      const previous =
        queryClient.getQueryData<ProductWithStock[]>(key)?.find((p) => p.id === product.id) ??
        product
      patch(product.id, {
        status,
        quick_status: status,
        last_reviewed_at: new Date().toISOString(),
      })
      return { previous }
    },
    onError: (error, { product, ticket }, ctx) => {
      if (latest.current.get(product.id) === ticket && ctx?.previous) {
        const { status, quick_status, last_reviewed_at } = ctx.previous
        patch(product.id, { status, quick_status, last_reviewed_at })
      }
      toast.show(errorMessage(error), { tone: 'error' })
    },
    onSuccess: (result, { product, status, undoOfVersion, ticket }) => {
      const isLatest = latest.current.get(product.id) === ticket
      if (result.conflict) {
        if (isLatest)
          patch(product.id, {
            status: result.status,
            quick_status: result.status,
            stock_version: result.stock_version,
          })
        toast.show(t('inventory.conflict'), { tone: 'info' })
        return
      }
      if (isLatest) {
        patch(product.id, {
          status: result.status,
          quick_status: result.status,
          stock_version: result.stock_version,
        })
      }
      if (undoOfVersion !== undefined) {
        toast.show(t('inventory.undone'), { tone: 'info' })
        return
      }
      toast.show(
        t('inventory.updated', { name: product.name, status: t(`inventory.status.${status}`) }),
        {
          action: {
            label: t('inventory.undo'),
            onClick: () => {
              seq.current += 1
              mutation.mutate({
                product: { ...product, status, quick_status: status },
                status: product.quick_status,
                undoOfVersion: result.stock_version,
                ticket: seq.current,
              })
            },
          },
        },
      )
    },
    onSettled: (_r, _e, { product }) => {
      const left = (inFlight.current.get(product.id) ?? 1) - 1
      inFlight.current.set(product.id, left)
      void queryClient.invalidateQueries({ queryKey: inventoryKeys.movements(product.id) })
      if (left === 0) void queryClient.invalidateQueries({ queryKey: key })
    },
  })

  /** Public API: callers just say "set this product to that status". */
  return {
    isPending: mutation.isPending,
    mutate: (
      vars: { product: ProductWithStock; status: StockStatus },
      opts?: { onSuccess?: () => void; onSettled?: () => void },
    ) => {
      seq.current += 1
      mutation.mutate(
        { ...vars, ticket: seq.current },
        {
          onSuccess: (result) => {
            if (!result.conflict) opts?.onSuccess?.()
          },
          ...(opts?.onSettled ? { onSettled: opts.onSettled } : {}),
        },
      )
    },
  }
}
