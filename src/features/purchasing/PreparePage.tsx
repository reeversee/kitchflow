import { useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import {
  AppWindow,
  ArrowLeft,
  Check,
  Copy,
  MessageCircle,
  Share2,
  TriangleAlert,
} from 'lucide-react'
import { Alert, Button, ConfirmDialog, Field, Input, ListSkeleton, Textarea } from '@/components/ui'
import { useToast } from '@/components/ui/Toast'
import { ForbiddenPage } from '@/components/system/ForbiddenPage'
import { useCatalog, useCatalogMaps, useProducts } from '@/features/inventory/hooks'
import { useActiveMembership, useRestaurant } from '@/features/restaurant/RestaurantProvider'
import { useSuppliers } from '@/features/suppliers/api'
import { copyText } from '@/features/team/CopyButton'
import { cn } from '@/lib/cn'
import { formatDateTime } from '@/lib/format'
import { newOperationId, placeOrder, useRequirements, type Requirement } from './api'
import { buildOrderMessage, formatOrderQuantity, whatsappLink, whatsappNumber } from './format'
import { useInvalidatePurchasing, usePurchasingError } from './hooks'
import { RequirementSheet } from './RequirementSheets'

export function PreparePage() {
  const { supplierKey = 'none' } = useParams()
  const { t, i18n } = useTranslation()
  const lang = i18n.language
  const navigate = useNavigate()
  const toast = useToast()
  const { can } = useRestaurant()
  const membership = useActiveMembership()
  const requirements = useRequirements()
  const products = useProducts()
  const suppliers = useSuppliers()
  const catalog = useCatalog()
  const maps = useCatalogMaps(catalog.data)
  const invalidate = useInvalidatePurchasing()
  const errorMessage = usePurchasingError()

  const supplierId = supplierKey === 'none' ? null : supplierKey
  const supplier = supplierId ? suppliers.data?.find((s) => s.id === supplierId) : undefined
  const productById = useMemo(
    () => new Map((products.data ?? []).map((p) => [p.id, p])),
    [products.data],
  )
  const items = useMemo(
    () =>
      (requirements.data ?? [])
        .filter((r) => (r.supplier_id ?? null) === supplierId && productById.has(r.product_id))
        .toSorted((a, b) =>
          productById
            .get(a.product_id)!
            .name.localeCompare(productById.get(b.product_id)!.name, lang),
        ),
    [requirements.data, supplierId, productById, lang],
  )

  const [excluded, setExcluded] = useState<Set<string>>(() => new Set())
  const [notes, setNotes] = useState('')
  const [expected, setExpected] = useState('')
  const [editing, setEditing] = useState<Requirement | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const selected = items.filter((r) => r.quantity !== null && !excluded.has(r.id))
  const lines = selected.map((r) => ({
    name: productById.get(r.product_id)!.name,
    quantity: formatOrderQuantity(
      r.quantity!,
      r.unit_id ? maps.units.get(r.unit_id) : undefined,
      t,
      lang,
    ),
    note: r.note,
  }))
  const message = buildOrderMessage({
    t,
    restaurant: membership.restaurant_name,
    supplier: supplier?.name ?? null,
    lines,
    notes,
    deliveryDate: expected
      ? formatDateTime(`${expected}T12:00:00Z`, membership.timezone, {
          dateStyle: 'full',
          timeStyle: undefined,
        })
      : null,
  })

  // One order = one operation id for this exact selection: a retried confirmation never
  // creates the order twice; a different selection is a different order.
  const attempt = useRef<{ key: string; id: string } | null>(null)
  const operationId = () => {
    const key = JSON.stringify([selected.map((r) => r.id), notes.trim(), expected])
    if (attempt.current?.key !== key) attempt.current = { key, id: newOperationId() }
    return attempt.current.id
  }

  const place = useMutation({
    mutationFn: () =>
      placeOrder({
        restaurantId: membership.restaurant_id,
        supplierId,
        requirementIds: selected.map((r) => r.id),
        operationId: operationId(),
        expectedDate: expected || null,
        notes: notes.trim() || null,
      }),
    onSuccess: (orderId) => {
      invalidate()
      toast.show(t('purchasing.prepareView.placed'))
      navigate(`/purchasing/orders/${orderId}`, { replace: true })
    },
    onError: (e) => {
      setConfirming(false)
      setError(errorMessage(e))
    },
  })

  if (!can('purchasing.confirmOrder')) return <ForbiddenPage />
  if (requirements.isLoading || products.isLoading || suppliers.isLoading)
    return <ListSkeleton rows={4} />

  const share = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ text: message })
        return
      } catch {
        /* cancelled: nothing to do */
      }
    } else if (await copyText(message)) {
      setCopied(true)
    }
  }
  const waNumber = whatsappNumber(supplier?.whatsapp ?? supplier?.phone)

  return (
    <div className="flex flex-col gap-5 pb-4">
      <header className="flex items-center gap-2">
        <Link
          to="/purchasing"
          aria-label={t('app.back')}
          className="-ml-2 inline-flex size-11 items-center justify-center rounded-md text-muted hover:bg-surface-2"
        >
          <ArrowLeft className="size-5" aria-hidden />
        </Link>
        <h1 className="min-w-0 flex-1 truncate text-xl font-bold tracking-[-0.02em]">
          {supplier
            ? t('purchasing.prepareView.title', { supplier: supplier.name })
            : t('purchasing.prepareView.titleNoSupplier')}
        </h1>
      </header>

      <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface shadow-xs">
        {items.map((r) => {
          const p = productById.get(r.product_id)!
          const hasQty = r.quantity !== null
          const on = hasQty && !excluded.has(r.id)
          return (
            <li key={r.id} className="flex min-h-16 items-center gap-1 pr-2">
              <button
                type="button"
                role="checkbox"
                aria-checked={on}
                aria-label={`${t('purchasing.prepareView.include')}: ${p.name}`}
                disabled={!hasQty}
                onClick={() =>
                  setExcluded((cur) => {
                    const next = new Set(cur)
                    if (next.has(r.id)) next.delete(r.id)
                    else next.add(r.id)
                    return next
                  })
                }
                className="flex size-14 shrink-0 items-center justify-center disabled:opacity-40"
              >
                <span
                  className={cn(
                    'flex size-6 items-center justify-center rounded-md border-2',
                    on
                      ? 'border-primary bg-primary text-primary-fg'
                      : 'border-border-strong bg-surface',
                  )}
                >
                  {on && <Check className="size-4" strokeWidth={3} aria-hidden />}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setEditing(r)}
                className="flex min-h-14 min-w-0 flex-1 items-center gap-3 text-left"
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-semibold">{p.name}</span>
                  {!hasQty && (
                    <span className="text-sm text-warning">
                      {t('purchasing.prepareView.needQuantity')}
                    </span>
                  )}
                  {r.note && <span className="truncate text-sm text-muted">{r.note}</span>}
                </span>
                {hasQty ? (
                  <span className="shrink-0 rounded-md bg-surface-2 px-2.5 py-1.5 font-semibold tabular-nums">
                    {formatOrderQuantity(
                      r.quantity!,
                      r.unit_id ? maps.units.get(r.unit_id) : undefined,
                      t,
                      lang,
                    )}
                  </span>
                ) : (
                  <TriangleAlert className="size-5 shrink-0 text-warning" aria-hidden />
                )}
              </button>
            </li>
          )
        })}
      </ul>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('purchasing.prepareView.expected')} optionalLabel={t('app.optional')}>
          <Input type="date" value={expected} onChange={(e) => setExpected(e.target.value)} />
        </Field>
        <Field label={t('purchasing.prepareView.notes')} optionalLabel={t('app.optional')}>
          <Textarea
            value={notes}
            maxLength={500}
            placeholder={t('purchasing.prepareView.notesPlaceholder')}
            onChange={(e) => setNotes(e.target.value)}
            className="min-h-12"
          />
        </Field>
      </div>

      <section className="flex flex-col gap-2">
        <h2 className="px-1 text-sm font-semibold">{t('purchasing.prepareView.preview')}</h2>
        <pre className="overflow-x-auto rounded-lg border border-border bg-surface-2 p-4 font-sans text-[0.9375rem] leading-relaxed whitespace-pre-wrap">
          {message}
        </pre>
        <p className="px-1 text-sm text-muted">{t('purchasing.prepareView.steps')}</p>
      </section>

      <div className="grid grid-cols-2 gap-2">
        <a
          href={whatsappLink(message, waNumber ? (supplier?.whatsapp ?? supplier?.phone) : null)}
          target="_blank"
          rel="noopener noreferrer"
          aria-disabled={selected.length === 0}
          className={cn(
            'col-span-2 inline-flex h-12 items-center justify-center gap-2 rounded-lg bg-[#1f7a4d] text-[0.9375rem] font-semibold text-white active:brightness-95',
            selected.length === 0 && 'pointer-events-none opacity-50',
          )}
        >
          <MessageCircle className="size-5" aria-hidden />
          {t('purchasing.prepareView.openWhatsapp')}
        </a>
        <Button
          variant="secondary"
          icon={
            copied ? <Check className="size-[1.125rem]" /> : <Copy className="size-[1.125rem]" />
          }
          disabled={selected.length === 0}
          onClick={async () => {
            if (await copyText(message)) setCopied(true)
          }}
        >
          {copied ? t('app.copied') : t('purchasing.prepareView.copy')}
        </Button>
        <Button
          variant="secondary"
          icon={<Share2 className="size-[1.125rem]" />}
          disabled={selected.length === 0}
          onClick={() => void share()}
        >
          {t('purchasing.prepareView.share')}
        </Button>
        {supplier?.app_url && (
          <a
            href={supplier.app_url}
            target="_blank"
            rel="noopener noreferrer"
            className="col-span-2 inline-flex h-11 items-center justify-center gap-2 rounded-md border border-border-strong bg-surface font-semibold"
          >
            <AppWindow className="size-[1.125rem]" aria-hidden />
            {t('purchasing.prepareView.openApp')}
          </a>
        )}
      </div>
      {supplier && !waNumber && (supplier.whatsapp || supplier.phone) && (
        <p className="-mt-2 text-sm text-muted">{t('suppliers.noPrefix')}</p>
      )}

      {error && <Alert tone="danger">{error}</Alert>}

      {/* Step 2 comes after sending, so it sits after the send buttons (not sticky over them). */}
      <div className="mt-2 border-t border-border pt-5">
        <Button
          size="lg"
          block
          onClick={() =>
            selected.length === 0
              ? setError(t('purchasing.prepareView.nothingSelected'))
              : setConfirming(true)
          }
        >
          {t('purchasing.prepareView.markPlaced')}
        </Button>
      </div>

      <ConfirmDialog
        open={confirming}
        title={t('purchasing.prepareView.confirmTitle')}
        body={t('purchasing.prepareView.confirmBody')}
        confirmLabel={t('purchasing.prepareView.confirm')}
        loading={place.isPending}
        onConfirm={() => place.mutate()}
        onClose={() => setConfirming(false)}
      />
      <RequirementSheet requirement={editing} onClose={() => setEditing(null)} />
    </div>
  )
}
