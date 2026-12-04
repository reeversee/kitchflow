import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import {
  ChevronRight,
  ClipboardCheck,
  PackageCheck,
  Plus,
  ShoppingCart,
  TriangleAlert,
} from 'lucide-react'
import { Alert, Badge, Button, EmptyState, ListSkeleton, SegmentedControl } from '@/components/ui'
import { useCatalog, useCatalogMaps, useProducts } from '@/features/inventory/hooks'
import { LevelGauge } from '@/features/inventory/StatusVisuals'
import { useActiveMembership, useRestaurant } from '@/features/restaurant/RestaurantProvider'
import { useSuppliers } from '@/features/suppliers/api'
import { formatDateTime } from '@/lib/format'
import { cn } from '@/lib/cn'
import { useOrders, useRequirements, type Order, type Requirement } from './api'
import { formatDeliveryDays, formatOrderQuantity } from './format'
import { AddRequirementSheet, RequirementSheet } from './RequirementSheets'

type Tab = 'list' | 'orders'

export function PurchasingPage() {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const tab: Tab = params.get('tab') === 'orders' ? 'orders' : 'list'
  const [adding, setAdding] = useState(false)

  return (
    <div className="flex flex-col gap-4">
      <header className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-[-0.02em]">{t('purchasing.title')}</h1>
        <Button
          variant="soft"
          icon={<Plus className="size-[1.125rem]" />}
          onClick={() => setAdding(true)}
          className="rounded-full"
        >
          {t('purchasing.add')}
        </Button>
      </header>
      <SegmentedControl
        label={t('purchasing.title')}
        hideLabel
        value={tab}
        onChange={(v) => setParams(v === 'orders' ? { tab: 'orders' } : {}, { replace: true })}
        options={[
          { value: 'list', label: t('purchasing.tabs.list') },
          { value: 'orders', label: t('purchasing.tabs.orders') },
        ]}
      />
      {tab === 'list' ? <ShoppingList /> : <OrdersList />}
      <AddRequirementSheet open={adding} onClose={() => setAdding(false)} />
    </div>
  )
}

function ShoppingList() {
  const { t, i18n } = useTranslation()
  const lang = i18n.language
  const { can } = useRestaurant()
  const requirements = useRequirements()
  const products = useProducts()
  const suppliers = useSuppliers()
  const catalog = useCatalog()
  const maps = useCatalogMaps(catalog.data)
  const [editing, setEditing] = useState<Requirement | null>(null)
  const lead = can('purchasing.confirmOrder')

  const productById = useMemo(
    () => new Map((products.data ?? []).map((p) => [p.id, p])),
    [products.data],
  )
  const supplierById = useMemo(
    () => new Map((suppliers.data ?? []).map((s) => [s.id, s])),
    [suppliers.data],
  )

  // Grouped by supplier (alphabetical), "no supplier" last; urgent first inside each group.
  const groups = useMemo(() => {
    const by = new Map<string, Requirement[]>()
    for (const r of requirements.data ?? []) {
      if (!productById.has(r.product_id)) continue
      const key = r.supplier_id ?? ''
      by.set(key, [...(by.get(key) ?? []), r])
    }
    return [...by.entries()]
      .map(([key, items]) => ({
        key,
        supplier: key ? supplierById.get(key) : undefined,
        items: items.toSorted(
          (a, b) =>
            Number(b.priority === 'urgent') - Number(a.priority === 'urgent') ||
            (productById.get(a.product_id)?.name ?? '').localeCompare(
              productById.get(b.product_id)?.name ?? '',
              lang,
            ),
        ),
      }))
      .toSorted((a, b) =>
        a.key === ''
          ? 1
          : b.key === ''
            ? -1
            : (a.supplier?.name ?? '').localeCompare(b.supplier?.name ?? '', lang),
      )
  }, [requirements.data, productById, supplierById, lang])

  if (requirements.isLoading || products.isLoading) return <ListSkeleton rows={5} />
  if (requirements.isError) return <Alert tone="danger" title={t('states.errorTitle')} />
  if (groups.length === 0) {
    return (
      <EmptyState
        icon={<ShoppingCart />}
        title={t('purchasing.emptyTitle')}
        body={t('purchasing.emptyBody')}
        action={
          <Link
            to="/inventory/review"
            className="inline-flex h-11 items-center gap-2 rounded-md px-4 font-semibold text-accent hover:bg-primary-soft"
          >
            <ClipboardCheck className="size-[1.125rem]" aria-hidden />
            {t('dashboard.reviewStock')}
          </Link>
        }
      />
    )
  }

  return (
    <div className="flex flex-col gap-5 pb-4">
      {groups.map((g) => {
        const ready = g.items.filter((r) => r.quantity !== null).length
        return (
          <section key={g.key || 'none'} className="flex flex-col gap-1.5">
            <div className="flex items-end justify-between gap-3 px-1">
              <div className="min-w-0">
                <h2 className="truncate text-sm font-semibold">
                  {g.supplier?.name ?? t('purchasing.noSupplier')}
                </h2>
                {g.supplier && g.supplier.delivery_days.length > 0 && (
                  <p className="text-xs text-muted">
                    {t('suppliers.deliveries', {
                      days: formatDeliveryDays(g.supplier.delivery_days, t),
                    })}
                  </p>
                )}
              </div>
              <span className="text-xs font-medium text-muted tabular-nums">{g.items.length}</span>
            </div>
            <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface shadow-xs">
              {g.items.map((r) => {
                const p = productById.get(r.product_id)!
                const unit = r.unit_id ? maps.units.get(r.unit_id) : undefined
                return (
                  <li key={r.id}>
                    <button
                      type="button"
                      onClick={() => setEditing(r)}
                      className="flex min-h-16 w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-surface-2"
                    >
                      <LevelGauge status={p.status} className="shrink-0" />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="flex items-center gap-2 truncate font-semibold">
                          <span className="truncate">{p.name}</span>
                          {r.priority === 'urgent' && (
                            <Badge tone="danger">{t('purchasing.urgent')}</Badge>
                          )}
                        </span>
                        <span className="truncate text-sm text-muted">
                          {r.source === 'auto' ? t('purchasing.auto') : t('purchasing.manual')}
                          {r.note ? ` · ${r.note}` : ''}
                        </span>
                      </span>
                      {r.quantity !== null ? (
                        <span className="shrink-0 text-[0.9375rem] font-semibold tabular-nums">
                          {formatOrderQuantity(r.quantity, unit, t, lang)}
                        </span>
                      ) : (
                        <span className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-warning">
                          <TriangleAlert className="size-4" aria-hidden />
                          {t('purchasing.quantityTbd')}
                        </span>
                      )}
                    </button>
                  </li>
                )
              })}
            </ul>
            {lead && (
              <Link
                to={`/purchasing/prepare/${g.key || 'none'}`}
                className={cn(
                  'mt-1 inline-flex h-12 items-center justify-center gap-2 rounded-lg text-[0.9375rem] font-semibold',
                  ready > 0
                    ? 'bg-primary text-primary-fg shadow-xs active:bg-primary-active'
                    : 'border border-border-strong bg-surface text-muted',
                )}
              >
                {t('purchasing.prepareCount', { count: ready })}
                <ChevronRight className="size-5" aria-hidden />
              </Link>
            )}
          </section>
        )
      })}
      <RequirementSheet requirement={editing} onClose={() => setEditing(null)} />
    </div>
  )
}

function OrdersList() {
  const { t } = useTranslation()
  const orders = useOrders()
  const suppliers = useSuppliers()
  const { timezone } = useActiveMembership()
  const supplierById = new Map((suppliers.data ?? []).map((s) => [s.id, s.name]))

  if (orders.isLoading) return <ListSkeleton rows={4} />
  if (orders.isError) return <Alert tone="danger" title={t('states.errorTitle')} />
  const all = orders.data ?? []
  if (all.length === 0)
    return <EmptyState icon={<PackageCheck />} title={t('purchasing.orders.empty')} />
  const open = all.filter((o) => o.status === 'placed' || o.status === 'partially_received')
  const closed = all.filter((o) => !open.includes(o))

  const row = (o: Order) => (
    <li key={o.id}>
      <Link
        to={`/purchasing/orders/${o.id}`}
        className="flex min-h-16 items-center gap-3 px-4 py-2.5 hover:bg-surface-2"
      >
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate font-semibold">
            {o.supplier_id ? (supplierById.get(o.supplier_id) ?? '—') : t('purchasing.noSupplier')}
          </span>
          <span className="truncate text-sm text-muted">
            {t('purchasing.orders.placedOn', {
              date: formatDateTime(o.placed_at, timezone, {
                dateStyle: 'medium',
                timeStyle: undefined,
              }),
            })}{' '}
            · {t('purchasing.orders.items', { count: o.items.length })}
          </span>
        </span>
        <OrderStatusBadge status={o.status} />
      </Link>
    </li>
  )

  return (
    <div className="flex flex-col gap-5 pb-4">
      {open.length > 0 && (
        <section className="flex flex-col gap-1.5">
          <h2 className="px-1 text-sm font-semibold">{t('purchasing.orders.open')}</h2>
          <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface shadow-xs">
            {open.map(row)}
          </ul>
        </section>
      )}
      {closed.length > 0 && (
        <section className="flex flex-col gap-1.5">
          <h2 className="px-1 text-sm font-semibold">{t('purchasing.orders.closed')}</h2>
          <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface shadow-xs">
            {closed.map(row)}
          </ul>
        </section>
      )}
    </div>
  )
}

export function OrderStatusBadge({ status }: { status: Order['status'] }) {
  const { t } = useTranslation()
  const tone =
    status === 'placed'
      ? 'info'
      : status === 'partially_received'
        ? 'warning'
        : status === 'received'
          ? 'success'
          : 'neutral'
  return <Badge tone={tone}>{t(`purchasing.orders.status.${status}`)}</Badge>
}
