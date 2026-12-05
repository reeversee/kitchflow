import { useDeferredValue, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Boxes, ClipboardCheck, Plus, Search, Settings2, Star, X } from 'lucide-react'
import { Alert, Button, Chip, EmptyState, IconButton, ListSkeleton } from '@/components/ui'
import { NotCachedOffline, notCachedOffline, SyncMark } from '@/features/offline/SyncStatus'
import { useRestaurant } from '@/features/restaurant/RestaurantProvider'
import { cn } from '@/lib/cn'
import {
  useCatalog,
  useCatalogMaps,
  useFavorites,
  useProducts,
  useQuickStatusMutation,
} from './hooks'
import { StockSheet } from './StockSheet'
import { LevelGauge, StatusPill } from './StatusVisuals'
import { formatQuantity, nextQuickStatus, STATUS_PRIORITY } from './stock'
import type { ProductWithStock, StockStatus } from './types'

type StatusFilter = 'all' | 'out' | 'low' | 'unknown'

/** Case- and accent-insensitive matching ("cebolla" finds "Cebolla", "nata" finds "Nata"). */
const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

export function InventoryPage() {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const { can } = useRestaurant()
  const [params, setParams] = useSearchParams()
  const products = useProducts()
  const catalog = useCatalog()
  const favorites = useFavorites()
  const maps = useCatalogMaps(catalog.data)
  const quick = useQuickStatusMutation()
  const [sheetProduct, setSheetProduct] = useState<ProductWithStock | null>(null)

  const query = params.get('q') ?? ''
  const deferredQuery = useDeferredValue(query)
  const status = (params.get('status') as StatusFilter | null) ?? 'all'
  const favOnly = params.get('fav') === '1'
  const categoryId = params.get('cat') ?? ''
  const locationId = params.get('loc') ?? ''

  const setParam = (key: string, value: string | null) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (value) next.set(key, value)
        else next.delete(key)
        return next
      },
      { replace: true },
    )

  const all = useMemo(() => products.data ?? [], [products.data])
  const counts = useMemo(() => {
    const c: Record<StockStatus, number> = { ok: 0, low: 0, out: 0, unknown: 0 }
    for (const p of all) c[p.status] += 1
    return c
  }, [all])

  const filtered = useMemo(() => {
    const q = fold(deferredQuery.trim())
    return all.filter(
      (p) =>
        (!q || fold(p.name).includes(q)) &&
        (status === 'all' || p.status === status) &&
        (!favOnly || favorites.data?.has(p.id)) &&
        (!categoryId || p.category_id === categoryId) &&
        (!locationId || p.default_location_id === locationId),
    )
  }, [all, deferredQuery, status, favOnly, favorites.data, categoryId, locationId])

  // Grouped by category in the restaurant's own order; uncategorised last.
  const groups = useMemo(() => {
    const byCat = new Map<string, ProductWithStock[]>()
    for (const p of filtered) {
      const key = p.category_id ?? ''
      byCat.set(key, [...(byCat.get(key) ?? []), p])
    }
    return [...byCat.entries()]
      .map(([key, items]) => ({
        key,
        name: maps.categories.get(key)?.name ?? t('inventory.uncategorized'),
        order: maps.categories.get(key)?.sort_order ?? Number.MAX_SAFE_INTEGER,
        items: items.toSorted(
          (x, y) =>
            (status === 'all' ? 0 : STATUS_PRIORITY[x.status] - STATUS_PRIORITY[y.status]) ||
            x.name.localeCompare(y.name, i18n.language),
        ),
      }))
      .toSorted((x, y) => x.order - y.order)
  }, [filtered, maps.categories, status, t, i18n.language])

  const hasFilters = Boolean(query || status !== 'all' || favOnly || categoryId || locationId)
  const activeCategories = (catalog.data?.categories ?? []).filter((c) => !c.archived_at)
  const activeLocations = (catalog.data?.locations ?? []).filter((l) => !l.archived_at)

  const onStatusTap = (p: ProductWithStock) => {
    if (p.tracking_mode === 'exact') return setSheetProduct(p)
    quick.mutate({ product: p, status: nextQuickStatus(p.quick_status) })
  }

  return (
    <div className="flex flex-col gap-4">
      <header className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-[-0.02em]">{t('inventory.title')}</h1>
        <div className="-mr-2 flex items-center gap-1">
          {/* In the header, not floating: a FAB would cover the status column people tap. */}
          {all.length > 0 && (
            <Link
              to="/inventory/review"
              className="inline-flex h-11 items-center gap-2 rounded-full bg-primary-soft px-4 text-sm font-semibold text-primary-soft-fg active:brightness-95"
            >
              <ClipboardCheck className="size-[1.125rem]" aria-hidden />
              {t('inventory.review')}
            </Link>
          )}
          {can('inventory.manageProducts') && (
            <IconButton
              label={t('inventory.newProduct')}
              icon={<Plus className="size-6" />}
              onClick={() => navigate('/inventory/new')}
              className="text-accent"
            />
          )}
        </div>
      </header>

      {/* Search + filters stay reachable while scrolling a long list. */}
      <div className="sticky top-[calc(env(safe-area-inset-top)+3.5rem)] z-20 -mx-4 flex flex-col gap-3 bg-bg/95 px-4 pt-1 pb-3 backdrop-blur-md sm:-mx-6 sm:px-6 lg:top-0 lg:-mx-10 lg:px-10">
        <label className="relative block">
          <span className="sr-only">{t('inventory.searchLabel')}</span>
          <Search
            className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted"
            aria-hidden
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setParam('q', e.target.value)}
            placeholder={t('inventory.searchPlaceholder')}
            enterKeyHint="search"
            autoComplete="off"
            className="h-12 w-full rounded-lg border border-border-strong bg-surface pr-11 pl-11 text-base shadow-xs placeholder:text-subtle focus:border-primary focus:ring-3 focus:ring-primary/20 focus:outline-none [&::-webkit-search-cancel-button]:hidden"
          />
          {query && (
            <button
              type="button"
              onClick={() => setParam('q', null)}
              aria-label={t('app.close')}
              className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-muted"
            >
              <X className="size-5" aria-hidden />
            </button>
          )}
        </label>
        <div
          role="group"
          aria-label={t('inventory.filters.label')}
          className="-mx-4 flex [scrollbar-width:none] gap-2 overflow-x-auto px-4 sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0"
        >
          <Chip
            selected={status === 'all' && !favOnly}
            onClick={() => setParams({}, { replace: true })}
          >
            {t('inventory.filters.all')}
          </Chip>
          {(['out', 'low', 'unknown'] as const).map((s) => (
            <Chip
              key={s}
              selected={status === s}
              count={counts[s]}
              icon={<LevelGauge status={s} className="mr-0.5" />}
              onClick={() => setParam('status', status === s ? null : s)}
            >
              {t(`inventory.filters.${s}`)}
            </Chip>
          ))}
          <Chip
            selected={favOnly}
            icon={<Star className="size-4" aria-hidden />}
            onClick={() => setParam('fav', favOnly ? null : '1')}
          >
            {t('inventory.filters.favorites')}
          </Chip>
        </div>
        {(activeCategories.length > 0 || activeLocations.length > 0) && (
          <div className="grid grid-cols-2 gap-2">
            <FilterSelect
              label={t('inventory.filters.allCategories')}
              value={categoryId}
              onChange={(v) => setParam('cat', v)}
              options={activeCategories}
            />
            <FilterSelect
              label={t('inventory.filters.allLocations')}
              value={locationId}
              onChange={(v) => setParam('loc', v)}
              options={activeLocations}
            />
          </div>
        )}
      </div>

      {products.isLoading || catalog.isLoading ? (
        <ListSkeleton rows={6} />
      ) : notCachedOffline(products) ? (
        <NotCachedOffline />
      ) : products.isError ? (
        <Alert tone="danger" title={t('states.errorTitle')}>
          <Button variant="ghost" size="sm" onClick={() => void products.refetch()}>
            {t('app.retry')}
          </Button>
        </Alert>
      ) : all.length === 0 ? (
        <EmptyState
          icon={<Boxes />}
          title={t('inventory.empty.title')}
          body={
            can('inventory.manageProducts')
              ? t('inventory.empty.body')
              : t('inventory.empty.bodyCook')
          }
          action={
            can('inventory.manageProducts') && (
              <Button
                icon={<Plus className="size-[1.125rem]" />}
                onClick={() => navigate('/inventory/new')}
              >
                {t('inventory.newProduct')}
              </Button>
            )
          }
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Search />}
          title={t('inventory.noResults')}
          action={
            hasFilters && (
              <Button variant="secondary" onClick={() => setParams({}, { replace: true })}>
                {t('inventory.filters.clear')}
              </Button>
            )
          }
        />
      ) : (
        <div className="flex flex-col gap-5">
          {groups.map((g) => (
            <section
              key={g.key}
              aria-labelledby={`cat-${g.key || 'none'}`}
              className="flex flex-col gap-1.5"
            >
              <h2
                id={`cat-${g.key || 'none'}`}
                className="flex items-baseline justify-between px-1 text-sm font-semibold text-fg"
              >
                {g.name}
                <span className="text-xs font-medium text-muted tabular-nums">
                  {g.items.length}
                </span>
              </h2>
              <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface shadow-xs">
                {g.items.map((p) => (
                  <ProductRow
                    key={p.id}
                    product={p}
                    favorite={favorites.data?.has(p.id) ?? false}
                    subtitle={[
                      p.default_location_id
                        ? maps.locations.get(p.default_location_id)?.name
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                    quantityLabel={
                      p.tracking_mode === 'exact'
                        ? p.status === 'unknown'
                          ? '—'
                          : formatQuantity(
                              p.quantity,
                              maps.units.get(p.base_unit_id),
                              i18n.language,
                            )
                        : null
                    }
                    onStatusTap={() => onStatusTap(p)}
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      {can('inventory.manageProducts') && (
        <Link
          to="/inventory/catalog"
          className="flex min-h-12 items-center justify-center gap-2 rounded-lg text-sm font-semibold text-muted hover:bg-surface-2 hover:text-fg"
        >
          <Settings2 className="size-[1.125rem]" aria-hidden />
          {t('inventory.catalog')}
        </Link>
      )}

      <StockSheet product={sheetProduct} onClose={() => setSheetProduct(null)} />
    </div>
  )
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string
  value: string
  onChange: (value: string | null) => void
  options: { id: string; name: string }[]
}) {
  return (
    <label className="relative">
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value || null)}
        className={cn(
          'h-10 w-full appearance-none truncate rounded-full border bg-surface pr-8 pl-3.5 text-sm font-medium',
          value ? 'border-fg text-fg' : 'border-border-strong text-muted',
        )}
      >
        <option value="">{label}</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
      <svg
        viewBox="0 0 20 20"
        className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted"
        aria-hidden
      >
        <path
          d="m5 8 5 5 5-5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </label>
  )
}

function ProductRow({
  product,
  favorite,
  subtitle,
  quantityLabel,
  onStatusTap,
}: {
  product: ProductWithStock
  favorite: boolean
  subtitle: string
  quantityLabel: string | null
  onStatusTap: () => void
}) {
  const { t } = useTranslation()
  const next = nextQuickStatus(product.quick_status)
  return (
    <li className="flex min-h-16 items-center gap-2 pr-3 [contain-intrinsic-size:auto_4rem] [content-visibility:auto]">
      <Link
        to={`/inventory/p/${product.id}`}
        className="flex min-w-0 flex-1 flex-col justify-center self-stretch py-2.5 pl-4"
      >
        <span className="flex items-center gap-1.5 truncate text-[0.9375rem] font-semibold text-fg">
          {favorite && (
            <Star
              className="size-3.5 shrink-0 fill-current text-accent"
              aria-label={t('inventory.filters.favorites')}
            />
          )}
          <span className="truncate">{product.name}</span>
        </span>
        {subtitle && <span className="truncate text-sm text-muted">{subtitle}</span>}
        <SyncMark state={product.sync} className="mt-1 self-start" />
      </Link>
      {product.tracking_mode === 'quick' ? (
        <StatusPill
          status={product.quick_status}
          onClick={onStatusTap}
          aria-label={t('inventory.statusAction', {
            name: product.name,
            status: t(`inventory.status.${product.quick_status}`),
            next: t(`inventory.status.${next}`),
          })}
        />
      ) : (
        <button
          type="button"
          onClick={onStatusTap}
          aria-label={`${product.name}: ${quantityLabel ?? ''}. ${t('inventory.movement.title')}`}
          className={cn(
            'inline-flex h-11 w-[8.75rem] shrink-0 items-center justify-between gap-2 rounded-full border px-3.5 text-sm font-semibold tabular-nums active:scale-[0.97]',
            product.status === 'out' && 'border-transparent bg-danger-soft text-danger',
            product.status === 'low' && 'border-transparent bg-warning-soft text-warning',
            product.status === 'ok' && 'border-border-strong bg-surface text-fg',
            product.status === 'unknown' &&
              'border-dashed border-border-strong bg-surface-2 text-muted',
          )}
        >
          <LevelGauge status={product.status} />
          <span className="truncate">{quantityLabel}</span>
        </button>
      )}
    </li>
  )
}
