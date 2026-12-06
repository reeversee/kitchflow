import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, Archive, History, Pencil, ShoppingCart, Star, Trash2 } from 'lucide-react'
import {
  Alert,
  Button,
  ConfirmDialog,
  EmptyState,
  IconButton,
  Section,
  Skeleton,
} from '@/components/ui'
import { useToast } from '@/components/ui/Toast'
import { StatePage } from '@/components/system/StatePage'
import { useAuth } from '@/features/auth/AuthProvider'
import { useActiveMembership, useRestaurant } from '@/features/restaurant/RestaurantProvider'
import { cn } from '@/lib/cn'
import { formatDateTime, formatRelative } from '@/lib/format'
import { supabase } from '@/lib/supabase'
import {
  fetchBalances,
  fetchMovements,
  fetchProduct,
  inventoryKeys,
  MOVEMENTS_PAGE,
  setFavorite,
  updateProduct,
} from './api'
import {
  useCatalog,
  useCatalogMaps,
  useFavorites,
  useQuickStatusMutation,
  useStockOverlay,
} from './hooks'
import { SyncMark } from '@/features/offline/SyncStatus'
import { StockSheet } from './StockSheet'
import { AddRequirementSheet } from '@/features/purchasing/RequirementSheets'
import { primaryMap, useSupplierLinks, useSuppliers } from '@/features/suppliers/api'
import { StatusBadge } from './StatusVisuals'
import { formatQuantity, suggestedPurchase } from './stock'
import type { Movement, StockStatus } from './types'

async function fetchNames(ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map()
  const { data, error } = await supabase.from('profiles').select('id, display_name').in('id', ids)
  if (error) throw error
  return new Map(
    (data as { id: string; display_name: string }[]).map((p) => [p.id, p.display_name]),
  )
}

const QUICK_CHOICES: Exclude<StockStatus, 'unknown'>[] = ['ok', 'low', 'out']

export function ProductDetailPage() {
  const { id = '' } = useParams()
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const toast = useToast()
  const queryClient = useQueryClient()
  const { session } = useAuth()
  const { can, moduleEnabled } = useRestaurant()
  const membership = useActiveMembership()
  const catalog = useCatalog()
  const maps = useCatalogMaps(catalog.data)
  const favorites = useFavorites()
  const quick = useQuickStatusMutation()
  const overlay = useStockOverlay()
  const [sheetOpen, setSheetOpen] = useState(false)
  const [archiving, setArchiving] = useState(false)
  const [addingToList, setAddingToList] = useState(false)
  const suppliers = useSuppliers()
  const supplierLinks = useSupplierLinks()
  const primarySupplierId = primaryMap(supplierLinks.data).get(id)
  const primarySupplier = suppliers.data?.find((s) => s.id === primarySupplierId)

  const product = useQuery({
    queryKey: ['inventory', 'product', id],
    queryFn: () => fetchProduct(id),
  })
  const balances = useQuery({
    queryKey: inventoryKeys.balances(id),
    queryFn: () => fetchBalances(id),
    enabled: product.data?.tracking_mode === 'exact',
  })
  const movements = useInfiniteQuery({
    queryKey: inventoryKeys.movements(id),
    queryFn: ({ pageParam }) => fetchMovements(id, pageParam),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (last.length === MOVEMENTS_PAGE ? pages.length : undefined),
  })
  const history = movements.data?.pages.flat() ?? []
  const actorIds = [
    ...new Set(
      [...history.map((m) => m.created_by), product.data?.last_reviewed_by].filter(
        (x): x is string => Boolean(x),
      ),
    ),
  ].toSorted()
  const names = useQuery({
    queryKey: ['profiles-names', actorIds],
    queryFn: () => fetchNames(actorIds),
    enabled: actorIds.length > 0,
  })

  const isFavorite = favorites.data?.has(id) ?? false
  const favoriteMutation = useMutation({
    mutationFn: (favorite: boolean) =>
      setFavorite({
        userId: session!.user.id,
        restaurantId: membership.restaurant_id,
        productId: id,
        favorite,
      }),
    onSettled: () =>
      queryClient.invalidateQueries({
        queryKey: inventoryKeys.favorites(membership.restaurant_id),
      }),
    onError: () => toast.show(t('inventory.saveError'), { tone: 'error' }),
  })
  const archiveMutation = useMutation({
    mutationFn: () => updateProduct(id, { archived_at: new Date().toISOString() }),
    onSuccess: () => {
      toast.show(t('inventory.detail.archived'))
      void queryClient.invalidateQueries({
        queryKey: inventoryKeys.products(membership.restaurant_id),
      })
      navigate('/inventory', { replace: true })
    },
    onError: () => toast.show(t('inventory.saveError'), { tone: 'error' }),
  })

  const refreshProduct = () => {
    void queryClient.invalidateQueries({ queryKey: ['inventory', 'product', id] })
    void queryClient.invalidateQueries({ queryKey: inventoryKeys.movements(id) })
  }

  if (product.isLoading) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true">
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-40 w-full rounded-lg" />
        <Skeleton className="h-56 w-full rounded-lg" />
      </div>
    )
  }
  if (product.isError) return <Alert tone="danger" title={t('states.errorTitle')} />
  const p = product.data ? overlay(product.data) : undefined
  if (!p || p.archived_at) {
    return <StatePage icon={<Archive />} title={t('inventory.detail.notFound')} body="" />
  }

  const unit = maps.units.get(p.base_unit_id)
  const purchaseUnit = p.purchase_unit_id ? maps.units.get(p.purchase_unit_id) : undefined
  const fmt = (n: number | null) => formatQuantity(n, unit, i18n.language)
  const who = (uid: string | null) => (uid ? (names.data?.get(uid) ?? '…') : '—')
  const missing =
    p.tracking_mode === 'exact' ? suggestedPurchase(p.quantity, p.min_stock, p.target_stock) : null

  const info: [string, string | null][] = [
    [t('inventory.detail.mode'), t(`inventory.modes.${p.tracking_mode}`)],
    [
      t('inventory.detail.category'),
      p.category_id ? (maps.categories.get(p.category_id)?.name ?? null) : null,
    ],
    [
      t('inventory.detail.location'),
      p.default_location_id ? (maps.locations.get(p.default_location_id)?.name ?? null) : null,
    ],
    [t('inventory.form.supplier'), primarySupplier?.name ?? null],
    [t('inventory.detail.unit'), unit ? `${unit.name} (${unit.symbol})` : null],
    [t('inventory.detail.min'), p.min_stock !== null ? fmt(p.min_stock) : null],
    [t('inventory.detail.target'), p.target_stock !== null ? fmt(p.target_stock) : null],
    [
      t('inventory.detail.purchase'),
      purchaseUnit && p.purchase_factor
        ? t('inventory.detail.purchaseValue', {
            unit: purchaseUnit.name.toLowerCase(),
            factor: p.purchase_factor.toLocaleString(i18n.language),
            base: unit?.symbol ?? '',
          })
        : null,
    ],
    [t('inventory.detail.description'), p.description],
    [t('inventory.detail.notes'), p.notes],
  ]

  return (
    <div className="flex flex-col gap-6 pb-8">
      <header className="flex flex-col gap-3">
        <div className="-mx-2 flex items-center justify-between">
          <Link
            to="/inventory"
            aria-label={t('app.back')}
            className="inline-flex size-11 items-center justify-center rounded-md text-muted hover:bg-surface-2"
          >
            <ArrowLeft className="size-5" aria-hidden />
          </Link>
          <div className="flex items-center">
            <IconButton
              label={isFavorite ? t('inventory.detail.unfavorite') : t('inventory.detail.favorite')}
              aria-pressed={isFavorite}
              icon={<Star className={cn('size-5', isFavorite && 'fill-current text-accent')} />}
              onClick={() => favoriteMutation.mutate(!isFavorite)}
            />
            {can('inventory.manageProducts') && (
              <IconButton
                label={t('inventory.detail.edit')}
                icon={<Pencil className="size-5" />}
                onClick={() => navigate(`/inventory/p/${p.id}/edit`)}
              />
            )}
          </div>
        </div>
        <div className="flex flex-col gap-1">
          <h1 className="text-3xl font-bold tracking-[-0.025em] text-balance lg:text-4xl">
            {p.name}
          </h1>
          <p className="text-sm text-muted">
            {[
              p.category_id ? maps.categories.get(p.category_id)?.name : null,
              p.default_location_id ? maps.locations.get(p.default_location_id)?.name : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
      </header>

      <Section title={t('inventory.detail.stock')}>
        <div className="flex flex-col gap-4 p-4">
          <div className="flex items-center justify-between gap-3">
            {p.tracking_mode === 'exact' ? (
              <span className="text-3xl font-bold tracking-[-0.02em] tabular-nums">
                {p.status === 'unknown' ? '—' : fmt(p.quantity)}
              </span>
            ) : null}
            <StatusBadge
              status={p.status}
              className={p.tracking_mode === 'quick' ? 'h-9 px-3.5 text-sm' : ''}
            />
            <SyncMark state={p.sync} />
          </div>

          {p.tracking_mode === 'quick' ? (
            <div
              role="group"
              aria-label={t('inventory.detail.stock')}
              className="grid grid-cols-3 gap-2"
            >
              {QUICK_CHOICES.map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={p.quick_status === s}
                  onClick={() =>
                    quick.mutate({ product: p, status: s }, { onSettled: refreshProduct })
                  }
                  className={cn(
                    'flex min-h-12 items-center justify-center rounded-md border px-1 text-center text-sm leading-tight font-semibold text-balance active:scale-[0.98]',
                    p.quick_status === s
                      ? 'border-primary bg-primary-soft text-primary-soft-fg ring-1 ring-primary'
                      : 'border-border-strong bg-surface text-fg hover:bg-surface-2',
                  )}
                >
                  {t(`inventory.status.${s}`)}
                </button>
              ))}
            </div>
          ) : (
            <>
              {(balances.data?.length ?? 0) > 1 && (
                <ul
                  className="flex flex-col gap-1.5 text-sm"
                  aria-label={t('inventory.detail.byLocation')}
                >
                  {balances.data!.map((b) => (
                    <li key={b.location_id} className="flex justify-between tabular-nums">
                      <span className="text-muted">
                        {maps.locations.get(b.location_id)?.name ?? '—'}
                      </span>
                      <span className="font-medium">{fmt(b.quantity)}</span>
                    </li>
                  ))}
                </ul>
              )}
              {missing !== null && missing > 0 && (
                <p className="text-sm text-muted">
                  {t('inventory.detail.suggested', { qty: fmt(missing) })}
                </p>
              )}
              <Button size="lg" block onClick={() => setSheetOpen(true)}>
                {t('inventory.detail.record')}
              </Button>
            </>
          )}
          <p className="text-xs text-muted">
            {p.last_reviewed_at
              ? `${t('inventory.reviewedAgo', { when: formatRelative(p.last_reviewed_at) })} · ${who(p.last_reviewed_by)}`
              : t('inventory.neverReviewed')}
          </p>
        </div>
      </Section>

      {moduleEnabled('purchasing') && (
        <Button
          variant="soft"
          size="lg"
          block
          icon={<ShoppingCart className="size-5" />}
          onClick={() => setAddingToList(true)}
        >
          {t('purchasing.addTitle')}
        </Button>
      )}
      {moduleEnabled('waste') && !p.archived_at && (
        <Button
          variant="ghost"
          size="lg"
          block
          icon={<Trash2 className="size-5" />}
          onClick={() => navigate(`/waste/new?product=${p.id}`)}
        >
          {t('waste.newTitle')}
        </Button>
      )}

      <Section title={t('inventory.detail.info')}>
        <dl className="divide-y divide-border">
          {info
            .filter(([, v]) => v)
            .map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4 px-4 py-3 text-[0.9375rem]">
                <dt className="shrink-0 text-muted">{k}</dt>
                <dd className="text-right whitespace-pre-line text-fg">{v}</dd>
              </div>
            ))}
        </dl>
      </Section>

      <Section title={t('inventory.detail.history')}>
        {movements.isLoading ? (
          <div className="p-4">
            <Skeleton className="h-10 w-full" />
          </div>
        ) : history.length === 0 ? (
          <EmptyState icon={<History />} title={t('inventory.detail.noHistory')} />
        ) : (
          <>
            <ol className="divide-y divide-border">
              {history.map((m) => (
                <MovementItem
                  key={m.id}
                  m={m}
                  fmt={fmt}
                  who={who(m.created_by)}
                  timezone={membership.timezone}
                />
              ))}
            </ol>
            {movements.hasNextPage && (
              <div className="p-2">
                <Button
                  variant="ghost"
                  block
                  loading={movements.isFetchingNextPage}
                  onClick={() => void movements.fetchNextPage()}
                >
                  {t('inventory.detail.loadMore')}
                </Button>
              </div>
            )}
          </>
        )}
      </Section>

      {can('inventory.manageProducts') && (
        <Button
          variant="danger"
          icon={<Archive className="size-[1.125rem]" />}
          onClick={() => setArchiving(true)}
        >
          {t('inventory.detail.archive')}
        </Button>
      )}

      <AddRequirementSheet
        open={addingToList}
        onClose={() => setAddingToList(false)}
        initialProduct={p}
      />
      <StockSheet
        product={sheetOpen ? p : null}
        onSaved={refreshProduct}
        onClose={() => setSheetOpen(false)}
      />
      <ConfirmDialog
        open={archiving}
        title={t('inventory.detail.archiveConfirmTitle', { name: p.name })}
        body={t('inventory.detail.archiveConfirmBody')}
        confirmLabel={t('inventory.detail.archive')}
        destructive
        loading={archiveMutation.isPending}
        onConfirm={() => archiveMutation.mutate()}
        onClose={() => setArchiving(false)}
      />
    </div>
  )
}

function MovementItem({
  m,
  fmt,
  who,
  timezone,
}: {
  m: Movement
  fmt: (n: number | null) => string
  who: string
  timezone: string
}) {
  const { t } = useTranslation()
  const change =
    m.movement_type === 'quick_status'
      ? `${m.status_before ? t(`inventory.status.${m.status_before}`) : '—'} → ${m.status_after ? t(`inventory.status.${m.status_after}`) : '—'}`
      : `${fmt(m.quantity_before)} → ${fmt(m.quantity_after)}`
  return (
    <li className="flex flex-col gap-0.5 px-4 py-3">
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-semibold">{t(`inventory.movement.types.${m.movement_type}`)}</span>
        <time
          dateTime={m.created_at}
          className="text-xs text-muted"
          title={formatDateTime(m.created_at, timezone)}
        >
          {formatRelative(m.created_at)}
        </time>
      </div>
      <span className="text-sm text-fg tabular-nums">{change}</span>
      <span className="text-xs text-muted">
        {who}
        {m.reason ? ` · ${m.reason}` : ''}
      </span>
    </li>
  )
}
