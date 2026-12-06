import { useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ArrowLeft } from 'lucide-react'
import {
  Alert,
  Button,
  Field,
  Input,
  ListSkeleton,
  SegmentedControl,
  Select,
  Switch,
  Textarea,
} from '@/components/ui'
import { useToast } from '@/components/ui/Toast'
import { useActiveLots } from '@/features/expiry/api'
import { formatDay } from '@/features/expiry/display'
import { useCatalog, useProducts } from '@/features/inventory/hooks'
import { ProductPicker } from '@/features/inventory/ProductPicker'
import { useLocalToday } from '@/features/operations/api'
import { useActiveMembership } from '@/features/restaurant/RestaurantProvider'
import { cn } from '@/lib/cn'
import { rpcErrorCode } from '@/lib/errors'
import { sig } from '@/features/offline/logic'
import { useOffline } from '@/features/offline/OfflineProvider'
import { recordWaste, useWasteReasons, wasteKeys, type WasteDraft, type WasteKind } from './api'
import { useWasteError } from './display'
import { parseQuantity } from './stats'

export function WasteFormPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const toast = useToast()
  const queryClient = useQueryClient()
  const [params] = useSearchParams()
  const { restaurant_id: rid, timezone } = useActiveMembership()
  const today = useLocalToday(timezone)
  const products = useProducts()
  const catalog = useCatalog()
  const reasons = useWasteReasons()
  const lots = useActiveLots()
  const errorMessage = useWasteError()
  const offline = useOffline()

  const [kind, setKind] = useState<WasteKind>('product')
  const [productId, setProductId] = useState(params.get('product') ?? '')
  const [itemName, setItemName] = useState('')
  const [quantity, setQuantity] = useState('')
  const [unitId, setUnitId] = useState('')
  const [reasonId, setReasonId] = useState('')
  const [date, setDate] = useState(today)
  const [locationId, setLocationId] = useState<string | null>(null)
  const [lotId, setLotId] = useState(params.get('lot') ?? '')
  const [notes, setNotes] = useState('')
  const [takeOut, setTakeOut] = useState(true)
  const [error, setError] = useState<string | null>(null)
  // One id per form: a retry after a lost answer can never record the waste (or move stock) twice.
  const id = useRef(crypto.randomUUID())

  const activeProducts = useMemo(
    () =>
      (products.data ?? [])
        .filter((p) => !p.archived_at)
        .toSorted((a, b) => a.name.localeCompare(b.name)),
    [products.data],
  )
  const product = kind === 'product' ? activeProducts.find((p) => p.id === productId) : undefined
  const units = (catalog.data?.units ?? []).filter((u) => !u.archived_at)
  const locations = (catalog.data?.locations ?? []).filter((l) => !l.archived_at)
  const activeReasons = (reasons.data ?? []).filter((r) => !r.archived_at)
  const reason = activeReasons.find((r) => r.id === reasonId)
  const exact = product?.tracking_mode === 'exact'
  const stockMove = kind === 'product' && exact && takeOut
  const location = locationId ?? product?.default_location_id ?? ''
  const productUnit = product ? units.find((u) => u.id === product.base_unit_id) : undefined
  const productLots = (lots.data ?? []).filter(
    (l) => kind === 'product' && l.product_id === productId,
  )
  const minDate = (() => {
    const d = new Date(`${today}T12:00:00Z`)
    d.setUTCDate(d.getUTCDate() - 30)
    return d.toISOString().slice(0, 10)
  })()

  const save = useMutation({
    mutationFn: async () => {
      const draft: WasteDraft = {
        kind,
        productId: kind === 'product' ? productId : null,
        itemName: kind === 'preparation' ? itemName.trim() : null,
        quantity: parseQuantity(quantity),
        unitId: kind === 'product' ? (product?.base_unit_id ?? '') : unitId,
        reasonId,
        locationId: location || null,
        occurredOn: date,
        notes: notes.trim() || null,
        lotId: kind === 'product' && lotId ? lotId : null,
        takeFromStock: stockMove,
      }
      const unit = units.find((u) => u.id === draft.unitId)
      const done = await offline.write(
        {
          id: id.current,
          restaurantId: rid,
          kind: 'waste',
          entity: `waste:${id.current}`,
          label: product?.name ?? draft.itemName ?? '',
          detail: `${quantity.trim()}${unit ? ` ${unit.symbol}` : ''}`,
          link: '/waste',
          payload: { draft },
          sig: sig(draft),
          baseSig: sig(null),
          keys: [wasteKeys.all(rid), ['inventory', rid], ['expiry', rid]],
        },
        (operationId) => recordWaste(rid, operationId, draft),
      )
      return done.queued
    },
    onSuccess: (queued) => {
      if (queued) {
        toast.show(t('offline.queued'), { tone: 'info' })
      } else {
        void queryClient.invalidateQueries({ queryKey: wasteKeys.all(rid) })
        if (stockMove) void queryClient.invalidateQueries({ queryKey: ['inventory'] })
        toast.show(t('waste.saved'))
      }
      navigate('/waste', { replace: true })
    },
    onError: (e) => {
      if (rpcErrorCode(e) === 'operation_conflict')
        void queryClient.invalidateQueries({ queryKey: wasteKeys.all(rid) })
      setError(errorMessage(e))
    },
  })

  const submit = () => {
    setError(null)
    if (kind === 'product' && !product) return setError(t('waste.errors.invalid_product'))
    if (kind === 'preparation' && itemName.trim().length < 2)
      return setError(t('waste.errors.invalid_name'))
    const qty = parseQuantity(quantity)
    if (!(qty > 0) || qty > 999999) return setError(t('waste.errors.invalid_quantity'))
    if (kind === 'preparation' && !unitId) return setError(t('waste.errors.invalid_unit'))
    if (!reason) return setError(t('waste.errors.invalid_reason'))
    if (reason.code === 'other' && !notes.trim()) return setError(t('waste.errors.note_required'))
    if (!date || date > today || date < minDate) return setError(t('waste.errors.invalid_date'))
    if (stockMove && !location) return setError(t('waste.errors.invalid_location'))
    save.mutate()
  }

  if (products.isLoading || catalog.isLoading || reasons.isLoading) return <ListSkeleton rows={5} />

  return (
    <form
      noValidate
      className="flex flex-col gap-5 pb-4"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <header className="flex items-center gap-2">
        <Link
          to="/waste"
          aria-label={t('app.back')}
          className="-ml-2 inline-flex size-11 items-center justify-center rounded-md text-muted hover:bg-surface-2"
        >
          <ArrowLeft className="size-5" aria-hidden />
        </Link>
        <h1 className="text-xl font-bold tracking-[-0.02em]">{t('waste.newTitle')}</h1>
      </header>

      <SegmentedControl
        label={t('waste.fields.product')}
        hideLabel
        value={kind}
        onChange={setKind}
        options={[
          { value: 'product', label: t('waste.kind.product') },
          { value: 'preparation', label: t('waste.kind.preparation') },
        ]}
      />

      {kind === 'product' ? (
        <ProductPicker
          products={activeProducts}
          value={productId}
          onChange={(next) => {
            setProductId(next)
            setLotId('')
            setLocationId(null)
          }}
          label={t('waste.fields.product')}
        />
      ) : (
        <Field label={t('waste.fields.itemName')}>
          <Input
            value={itemName}
            maxLength={80}
            placeholder={t('waste.fields.itemNamePlaceholder')}
            onChange={(e) => setItemName(e.target.value)}
          />
        </Field>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Field
          label={
            productUnit
              ? `${t('waste.fields.quantity')} (${productUnit.symbol})`
              : t('waste.fields.quantity')
          }
        >
          <Input
            inputMode="decimal"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
          />
        </Field>
        {kind === 'preparation' && (
          <Field label={t('waste.fields.unit')}>
            <Select value={unitId} onChange={(e) => setUnitId(e.target.value)}>
              <option value="">—</option>
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.symbol}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label={t('waste.fields.date')}>
          <Input
            type="date"
            value={date}
            min={minDate}
            max={today}
            onChange={(e) => setDate(e.target.value)}
          />
        </Field>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">{t('waste.fields.reason')}</legend>
        <div className="grid grid-cols-2 gap-2">
          {activeReasons.map((r) => (
            <button
              key={r.id}
              type="button"
              aria-pressed={reasonId === r.id}
              onClick={() => setReasonId(r.id)}
              className={cn(
                'flex min-h-12 items-center rounded-md border px-3 py-2 text-left text-sm font-semibold',
                reasonId === r.id
                  ? 'border-primary bg-primary-soft text-primary-soft-fg ring-1 ring-primary'
                  : 'border-border-strong bg-surface',
              )}
            >
              {r.name}
            </button>
          ))}
        </div>
      </fieldset>

      {kind === 'product' && product && !exact && (
        <p className="text-sm text-muted">{t('waste.quickHint')}</p>
      )}
      {kind === 'product' && exact && (
        <Switch
          label={t('waste.takeOut')}
          description={t('waste.takeOutHint')}
          checked={takeOut}
          onChange={setTakeOut}
        />
      )}

      <div className={cn('grid gap-3', productLots.length > 0 && 'grid-cols-2')}>
        <Field
          label={t('waste.fields.location')}
          optionalLabel={stockMove ? undefined : t('app.optional')}
        >
          <Select value={location} onChange={(e) => setLocationId(e.target.value)}>
            <option value="">—</option>
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </Select>
        </Field>
        {productLots.length > 0 && (
          <Field label={t('waste.fields.lot')} optionalLabel={t('app.optional')}>
            <Select value={lotId} onChange={(e) => setLotId(e.target.value)}>
              <option value="">{t('waste.fields.noLot')}</option>
              {productLots.map((l) => (
                <option key={l.id} value={l.id}>
                  {[l.lot_code, formatDay(l.expiry_date)].filter(Boolean).join(' · ')}
                </option>
              ))}
            </Select>
          </Field>
        )}
      </div>

      <Field
        label={
          reason?.code === 'other'
            ? t('waste.fields.notesRequired', { reason: reason.name })
            : t('waste.fields.notes')
        }
        optionalLabel={reason?.code === 'other' ? undefined : t('app.optional')}
      >
        <Textarea value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} />
      </Field>

      {error && <Alert tone="danger">{error}</Alert>}
      <Button type="submit" size="lg" block loading={save.isPending}>
        {t('app.save')}
      </Button>
    </form>
  )
}
