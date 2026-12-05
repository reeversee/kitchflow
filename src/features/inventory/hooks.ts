import { useCallback, useMemo, useRef } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useToast } from '@/components/ui/Toast'
import { sig } from '@/features/offline/logic'
import { useOffline, useQueued } from '@/features/offline/OfflineProvider'
import { syncStateOf } from '@/features/offline/SyncStatus'
import { useActiveMembership } from '@/features/restaurant/RestaurantProvider'
import { rpcErrorCode } from '@/lib/errors'
import { fetchCatalog, fetchFavorites, fetchProducts, inventoryKeys, setQuickStatus } from './api'
import type { Catalog, Product, ProductWithStock, StockResult, StockStatus } from './types'

export function useCatalog() {
  const { restaurant_id: rid } = useActiveMembership()
  return useQuery({
    queryKey: inventoryKeys.catalog(rid),
    queryFn: () => fetchCatalog(rid),
    staleTime: 5 * 60_000,
  })
}

/**
 * Shows a status changed on this device but not yet on the server, marked as such (`sync`).
 * The cache keeps the server's values; this is only how they are displayed.
 */
export function useStockOverlay() {
  const { restaurant_id: rid } = useActiveMembership()
  const queued = useQueued('quick_status', rid)
  return useCallback(
    <P extends Product>(p: P): P => {
      const op = queued.get(`product:${p.id}`)
      const state = syncStateOf(op)
      if (!op || !state) return p
      if (state !== 'pending' || p.tracking_mode !== 'quick') return { ...p, sync: state }
      const status = op.payload.status
      return { ...p, quick_status: status, ...('status' in p ? { status } : {}), sync: state }
    },
    [queued],
  )
}

export function useProducts() {
  const { restaurant_id: rid } = useActiveMembership()
  const query = useQuery({
    queryKey: inventoryKeys.products(rid),
    queryFn: () => fetchProducts(rid),
  })
  const overlay = useStockOverlay()
  const data = useMemo(() => query.data?.map(overlay), [query.data, overlay])
  return { ...query, data }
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
 *
 * Without connection the change is queued on the device (features/offline) with the version the
 * person saw; the list shows it as "pending" and the server refuses it later if someone else
 * changed the product meanwhile (the person then decides).
 */
export function useQuickStatusMutation() {
  const { t } = useTranslation()
  const toast = useToast()
  const queryClient = useQueryClient()
  const offline = useOffline()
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
    mutationFn: async (vars: {
      product: ProductWithStock
      status: StockStatus
      /** Server state when tapped (the cache, not what the screen shows). */
      server: { quick_status: StockStatus; stock_version: number }
      undoOfVersion?: number
      ticket: number
    }): Promise<StockResult | { queued: true }> => {
      const { product, status, server, undoOfVersion } = vars
      const done = await offline.write(
        {
          restaurantId: rid,
          kind: 'quick_status',
          entity: `product:${product.id}`,
          label: product.name,
          detail: null,
          link: `/inventory/p/${product.id}`,
          payload: {
            productId: product.id,
            status,
            // An undo only applies over the person's own change (the version it produced), also
            // when it waits offline: never over a newer change by someone else.
            expectedVersion: undoOfVersion ?? server.stock_version,
          },
          sig: sig(status),
          baseSig: sig(server.quick_status),
          keys: [
            ['inventory', rid],
            ['inventory', 'product', product.id],
            inventoryKeys.movements(product.id),
            ['purchasing', rid],
          ],
        },
        (operationId) =>
          setQuickStatus({
            productId: product.id,
            status,
            operationId,
            ...(undoOfVersion !== undefined ? { expectedVersion: undoOfVersion } : {}),
          }),
      )
      return done.queued ? { queued: true } : done.value
    },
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
    onSuccess: (result, vars, ctx) => {
      const { product, status, undoOfVersion, ticket } = vars
      const isLatest = latest.current.get(product.id) === ticket
      if ('queued' in result) {
        // The cache keeps the server's values; the queued change is shown as pending on top.
        if (isLatest && ctx?.previous) {
          const { status: s, quick_status, last_reviewed_at } = ctx.previous
          patch(product.id, { status: s, quick_status, last_reviewed_at })
        }
        toast.show(t('offline.queued'), {
          tone: 'info',
          action: {
            label: t('inventory.undo'),
            onClick: () =>
              run({ product: { ...product, quick_status: status }, status: product.quick_status }),
          },
        })
        return
      }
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
            onClick: () =>
              run(
                {
                  product: { ...product, status, quick_status: status },
                  status: product.quick_status,
                },
                undefined,
                result.stock_version,
              ),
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

  function run(
    vars: { product: ProductWithStock; status: StockStatus },
    opts?: { onSuccess?: () => void; onSettled?: () => void },
    undoOfVersion?: number,
  ) {
    seq.current += 1
    const cached = queryClient
      .getQueryData<ProductWithStock[]>(key)
      ?.find((p) => p.id === vars.product.id)
    const server = cached ?? vars.product
    mutation.mutate(
      {
        ...vars,
        server: { quick_status: server.quick_status, stock_version: server.stock_version },
        ...(undoOfVersion !== undefined ? { undoOfVersion } : {}),
        ticket: seq.current,
      },
      {
        onSuccess: (result) => {
          if ('queued' in result || !result.conflict) opts?.onSuccess?.()
        },
        ...(opts?.onSettled ? { onSettled: opts.onSettled } : {}),
      },
    )
  }

  /** Public API: callers just say "set this product to that status". */
  return { isPending: mutation.isPending, mutate: run }
}
