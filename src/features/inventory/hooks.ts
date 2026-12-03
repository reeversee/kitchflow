import { useMemo } from 'react'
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
      case 'not_found':
      case 'product_archived':
        return t('inventory.detail.notFound')
      default:
        return t('inventory.saveError')
    }
  }
}

/**
 * One-tap quick status with optimistic UI, rollback on failure and an "undo" toast.
 * The server stays the source of truth: the cache is reconciled with the RPC result.
 */
export function useQuickStatusMutation() {
  const { t } = useTranslation()
  const toast = useToast()
  const queryClient = useQueryClient()
  const { restaurant_id: rid } = useActiveMembership()
  const key = inventoryKeys.products(rid)
  const errorMessage = useStockErrorMessage()

  const patch = (productId: string, changes: Partial<ProductWithStock>) =>
    queryClient.setQueryData<ProductWithStock[]>(key, (all) =>
      all?.map((p) => (p.id === productId ? { ...p, ...changes } : p)),
    )

  const mutation = useMutation({
    mutationFn: (vars: { product: ProductWithStock; status: StockStatus; undo?: boolean }) =>
      setQuickStatus({
        productId: vars.product.id,
        status: vars.status,
        operationId: newOperationId(),
      }),
    onMutate: async ({ product, status }) => {
      await queryClient.cancelQueries({ queryKey: key })
      patch(product.id, {
        status,
        quick_status: status,
        last_reviewed_at: new Date().toISOString(),
      })
      return { previous: product }
    },
    onError: (error, _vars, ctx) => {
      if (ctx?.previous) {
        const { status, quick_status, last_reviewed_at } = ctx.previous
        patch(ctx.previous.id, { status, quick_status, last_reviewed_at })
      }
      toast.show(errorMessage(error), { tone: 'error' })
    },
    onSuccess: (result, { product, status, undo }) => {
      patch(product.id, {
        status: result.status,
        quick_status: result.status,
        stock_version: result.stock_version,
      })
      if (undo) {
        toast.show(t('inventory.undone'), { tone: 'info' })
        return
      }
      toast.show(
        t('inventory.updated', { name: product.name, status: t(`inventory.status.${status}`) }),
        {
          action: {
            label: t('inventory.undo'),
            onClick: () =>
              mutation.mutate({
                product: { ...product, status, quick_status: status },
                status: product.quick_status,
                undo: true,
              }),
          },
        },
      )
    },
    onSettled: (_r, _e, { product }) => {
      void queryClient.invalidateQueries({ queryKey: inventoryKeys.movements(product.id) })
    },
  })

  return mutation
}
