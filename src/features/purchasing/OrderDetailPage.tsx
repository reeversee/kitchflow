import { useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, Check, Copy, PackageCheck } from 'lucide-react'
import {
  Alert,
  Button,
  ConfirmDialog,
  Input,
  ListSkeleton,
  Section,
  Select,
  Sheet,
} from '@/components/ui'
import { useToast } from '@/components/ui/Toast'
import { StatePage } from '@/components/system/StatePage'
import { useCatalog, useCatalogMaps, useProducts } from '@/features/inventory/hooks'
import { parseQuantityInput, roundQty } from '@/features/inventory/stock'
import { useActiveMembership, useRestaurant } from '@/features/restaurant/RestaurantProvider'
import { useSuppliers } from '@/features/suppliers/api'
import { copyText } from '@/features/team/CopyButton'
import { useProfileNames } from '@/features/team/useProfileNames'
import { formatDateTime } from '@/lib/format'
import { closeOrder, newOperationId, receiveOrder, useOrder, type Order } from './api'
import { buildOrderMessage, formatOrderQuantity } from './format'
import { useInvalidatePurchasing, usePurchasingError } from './hooks'
import { OrderStatusBadge } from './PurchasingPage'

export function OrderDetailPage() {
  const { id = '' } = useParams()
  const { t, i18n } = useTranslation()
  const toast = useToast()
  const { can } = useRestaurant()
  const membership = useActiveMembership()
  const orderQuery = useOrder(id)
  const products = useProducts()
  const suppliers = useSuppliers()
  const catalog = useCatalog()
  const maps = useCatalogMaps(catalog.data)
  const invalidate = useInvalidatePurchasing()
  const errorMessage = usePurchasingError()
  const [receiving, setReceiving] = useState(false)
  const [closing, setClosing] = useState(false)
  const [copied, setCopied] = useState(false)
  const order = orderQuery.data ?? undefined
  const names = useProfileNames([order?.placed_by])

  const close = useMutation({
    mutationFn: () => closeOrder(id),
    onSuccess: (status) => {
      invalidate()
      setClosing(false)
      toast.show(
        status === 'cancelled'
          ? t('purchasing.orders.cancelled')
          : t('purchasing.orders.closedToast'),
      )
    },
    onError: (e) => {
      setClosing(false)
      toast.show(errorMessage(e), { tone: 'error' })
    },
  })

  if (orderQuery.isLoading || products.isLoading) return <ListSkeleton rows={4} />
  if (!order)
    return <StatePage icon={<PackageCheck />} title={t('purchasing.orders.notFound')} body="" />

  const productName = (pid: string) => products.data?.find((p) => p.id === pid)?.name ?? '—'
  const supplier = order.supplier_id
    ? suppliers.data?.find((s) => s.id === order.supplier_id)
    : undefined
  const open = order.status === 'placed' || order.status === 'partially_received'
  const lead = can('purchasing.confirmOrder')
  const qty = (n: number, unitId: string) =>
    formatOrderQuantity(n, maps.units.get(unitId), t, i18n.language)
  const message = buildOrderMessage({
    t,
    restaurant: membership.restaurant_name,
    supplier: supplier?.name ?? null,
    lines: order.items.map((i) => ({
      name: productName(i.product_id),
      quantity: qty(i.quantity_ordered, i.unit_id),
      note: i.note,
    })),
    notes: order.notes,
  })

  return (
    <div className="flex flex-col gap-5 pb-8">
      <header className="flex flex-col gap-2">
        <Link
          to="/purchasing?tab=orders"
          aria-label={t('app.back')}
          className="-ml-2 inline-flex size-11 items-center justify-center rounded-md text-muted hover:bg-surface-2"
        >
          <ArrowLeft className="size-5" aria-hidden />
        </Link>
        <div className="flex items-start justify-between gap-3">
          <h1 className="text-3xl font-bold tracking-[-0.025em] text-balance lg:text-4xl">
            {supplier?.name ?? t('purchasing.noSupplier')}
          </h1>
          <OrderStatusBadge status={order.status} />
        </div>
        <p className="text-sm text-muted">
          {t('purchasing.orders.placedOn', {
            date: formatDateTime(order.placed_at, membership.timezone),
          })}{' '}
          {order.placed_by && names.data?.get(order.placed_by)
            ? t('purchasing.orders.by', { name: names.data.get(order.placed_by) })
            : ''}
          {order.expected_date &&
            ` · ${t('purchasing.orders.expected', { date: formatDateTime(`${order.expected_date}T12:00:00Z`, membership.timezone, { dateStyle: 'medium', timeStyle: undefined }) })}`}
        </p>
      </header>

      <Section>
        <div className="grid grid-cols-[1fr_auto_auto] gap-x-4 px-4 pt-3 pb-1 text-xs font-medium text-muted">
          <span />
          <span className="text-right">{t('purchasing.orders.ordered')}</span>
          <span className="w-20 text-right">{t('purchasing.orders.received')}</span>
        </div>
        {order.items.map((i) => {
          const complete = i.quantity_received >= i.quantity_ordered
          return (
            <div
              key={i.id}
              className="grid min-h-14 grid-cols-[1fr_auto_auto] items-center gap-x-4 px-4 py-2"
            >
              <span className="min-w-0 truncate font-medium">{productName(i.product_id)}</span>
              <span className="text-right text-sm tabular-nums">
                {qty(i.quantity_ordered, i.unit_id)}
              </span>
              <span
                className={`w-20 text-right text-sm font-semibold tabular-nums ${complete ? 'text-success' : i.quantity_received > 0 ? 'text-warning' : 'text-muted'}`}
              >
                {i.quantity_received > 0 ? qty(i.quantity_received, i.unit_id) : '—'}
              </span>
            </div>
          )
        })}
      </Section>
      {order.notes && (
        <p className="rounded-lg bg-surface-2 px-4 py-3 text-[0.9375rem]">
          <span className="font-semibold">{t('purchasing.orders.notes')}: </span>
          {order.notes}
        </p>
      )}

      <div className="flex flex-col gap-2">
        {open && lead && (
          <Button
            size="lg"
            block
            icon={<PackageCheck className="size-5" />}
            onClick={() => setReceiving(true)}
          >
            {t('purchasing.orders.receive')}
          </Button>
        )}
        <Button
          variant="secondary"
          block
          icon={
            copied ? <Check className="size-[1.125rem]" /> : <Copy className="size-[1.125rem]" />
          }
          onClick={async () => {
            if (await copyText(message)) setCopied(true)
          }}
        >
          {copied ? t('app.copied') : t('purchasing.orders.shareAgain')}
        </Button>
        {open && lead && (
          <Button variant="danger" block onClick={() => setClosing(true)}>
            {order.status === 'placed'
              ? t('purchasing.orders.cancel')
              : t('purchasing.orders.close')}
          </Button>
        )}
      </div>

      <ReceiveSheet order={receiving ? order : null} onClose={() => setReceiving(false)} />
      <ConfirmDialog
        open={closing}
        title={
          order.status === 'placed' ? t('purchasing.orders.cancel') : t('purchasing.orders.close')
        }
        body={
          order.status === 'placed'
            ? t('purchasing.orders.cancelBody')
            : t('purchasing.orders.closeBody')
        }
        confirmLabel={
          order.status === 'placed' ? t('purchasing.orders.cancel') : t('purchasing.orders.close')
        }
        destructive
        loading={close.isPending}
        onConfirm={() => close.mutate()}
        onClose={() => setClosing(false)}
      />
    </div>
  )
}

function ReceiveSheet({ order, onClose }: { order: Order | null; onClose: () => void }) {
  const { t } = useTranslation()
  return (
    <Sheet
      open={order !== null}
      onClose={onClose}
      title={t('purchasing.orders.receiveTitle')}
      description={t('purchasing.orders.receiveHint')}
      closeLabel={t('app.close')}
    >
      {order && <ReceiveForm key={order.id} order={order} onDone={onClose} />}
    </Sheet>
  )
}

function ReceiveForm({ order, onDone }: { order: Order; onDone: () => void }) {
  const { t, i18n } = useTranslation()
  const toast = useToast()
  const products = useProducts()
  const catalog = useCatalog()
  const maps = useCatalogMaps(catalog.data)
  const invalidate = useInvalidatePurchasing()
  const errorMessage = usePurchasingError()
  const locations = (catalog.data?.locations ?? []).filter((l) => !l.archived_at)
  const pending = order.items.filter((i) => i.quantity_received < i.quantity_ordered)
  const productOf = (pid: string) => products.data?.find((p) => p.id === pid)

  // Prefilled with what is still missing: in the common case the chef just taps "Save".
  const [values, setValues] = useState<Record<string, { qty: string; loc: string }>>(() =>
    Object.fromEntries(
      pending.map((i) => [
        i.id,
        {
          qty: String(roundQty(i.quantity_ordered - i.quantity_received)).replace('.', ','),
          loc: productOf(i.product_id)?.default_location_id ?? locations[0]?.id ?? '',
        },
      ]),
    ),
  )
  const [error, setError] = useState<string | null>(null)
  const attempt = useRef<{ key: string; id: string } | null>(null)

  const save = useMutation({
    mutationFn: (
      lines: { order_item_id: string; quantity: number; location_id: string | null }[],
    ) => {
      const key = JSON.stringify(lines)
      if (attempt.current?.key !== key) attempt.current = { key, id: newOperationId() }
      return receiveOrder({ orderId: order.id, lines, operationId: attempt.current.id })
    },
    onSuccess: () => {
      invalidate()
      toast.show(t('purchasing.orders.received_ok'))
      onDone()
    },
    onError: (e) => setError(errorMessage(e)),
  })

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    const lines: { order_item_id: string; quantity: number; location_id: string | null }[] = []
    for (const i of pending) {
      const v = values[i.id]
      if (!v || !v.qty.trim()) continue
      const q = parseQuantityInput(v.qty, true)
      if (q === null) return setError(t('inventory.movement.invalidQuantity'))
      if (q === 0) continue
      const exact = productOf(i.product_id)?.tracking_mode === 'exact'
      lines.push({ order_item_id: i.id, quantity: q, location_id: exact ? v.loc || null : null })
    }
    if (lines.length === 0) return setError(t('purchasing.orders.receiveNothing'))
    save.mutate(lines)
  }

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-4">
      <ul className="flex flex-col gap-3">
        {pending.map((i) => {
          const p = productOf(i.product_id)
          const unit = maps.units.get(i.unit_id)
          const v = values[i.id]!
          return (
            <li key={i.id} className="flex flex-col gap-2 rounded-xl bg-surface-2 p-3.5">
              <div className="flex items-baseline justify-between gap-2">
                <span className="truncate font-semibold">{p?.name ?? '—'}</span>
                <span className="shrink-0 text-sm text-muted tabular-nums">
                  {formatOrderQuantity(i.quantity_ordered, unit, t, i18n.language)}
                </span>
              </div>
              <div
                className={
                  p?.tracking_mode === 'exact' && locations.length > 1
                    ? 'grid grid-cols-2 gap-2'
                    : ''
                }
              >
                <label className="relative block">
                  <span className="sr-only">{`${t('purchasing.orders.received')}: ${p?.name ?? ''}`}</span>
                  <Input
                    inputMode="decimal"
                    value={v.qty}
                    onFocus={(e) => e.target.select()}
                    onChange={(e) =>
                      setValues((cur) => ({ ...cur, [i.id]: { ...v, qty: e.target.value } }))
                    }
                    className="pr-16 text-lg font-semibold tabular-nums"
                  />
                  <span className="pointer-events-none absolute inset-y-0 right-3.5 flex items-center text-sm text-muted">
                    {unit?.symbol}
                  </span>
                </label>
                {p?.tracking_mode === 'exact' && locations.length > 1 && (
                  <label>
                    <span className="sr-only">{t('purchasing.orders.receiveLocation')}</span>
                    <Select
                      value={v.loc}
                      onChange={(e) =>
                        setValues((cur) => ({ ...cur, [i.id]: { ...v, loc: e.target.value } }))
                      }
                    >
                      {locations.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.name}
                        </option>
                      ))}
                    </Select>
                  </label>
                )}
              </div>
            </li>
          )
        })}
      </ul>
      {error && <Alert tone="danger">{error}</Alert>}
      <Button type="submit" size="lg" block loading={save.isPending}>
        {t('app.save')}
      </Button>
    </form>
  )
}
