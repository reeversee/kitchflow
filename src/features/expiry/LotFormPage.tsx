import { useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, ChevronDown, Search } from 'lucide-react'
import { Alert, Button, Field, Input, SegmentedControl, Select, Textarea } from '@/components/ui'
import { useToast } from '@/components/ui/Toast'
import { useCatalog, useProducts } from '@/features/inventory/hooks'
import { useLocalToday } from '@/features/operations/api'
import { useActiveMembership } from '@/features/restaurant/RestaurantProvider'
import { useSuppliers } from '@/features/suppliers/api'
import { cn } from '@/lib/cn'
import { rpcErrorCode } from '@/lib/errors'
import { fold } from '@/lib/text'
import { createLot, expiryKeys, type LotKind } from './api'
import { useLotError } from './display'
import type { DateType } from './logic'

/** Parses "1,5" / "1.5"; null when empty; NaN when invalid. */
function parseQuantity(raw: string): number | null {
  const s = raw.trim().replace(',', '.')
  if (!s) return null
  return /^\d+(\.\d{1,3})?$/.test(s) ? Number(s) : Number.NaN
}

/** "Registrar caducidad": the dates come from the label or the plan, never from the app. */
export function LotFormPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const toast = useToast()
  const queryClient = useQueryClient()
  const [params] = useSearchParams()
  const { restaurant_id: rid, timezone } = useActiveMembership()
  const today = useLocalToday(timezone)
  const products = useProducts()
  const catalog = useCatalog()
  const suppliers = useSuppliers()
  const errorMessage = useLotError()

  const [kind, setKind] = useState<LotKind>('product')
  const [productId, setProductId] = useState(params.get('product') ?? '')
  const [search, setSearch] = useState('')
  const [itemName, setItemName] = useState('')
  const [dateType, setDateType] = useState<DateType>('use_by')
  const [expiry, setExpiry] = useState('')
  const [startDate, setStartDate] = useState(today)
  const [more, setMore] = useState(false)
  const [lotCode, setLotCode] = useState('')
  const [supplierId, setSupplierId] = useState('')
  const [quantity, setQuantity] = useState('')
  const [unitId, setUnitId] = useState('')
  const [locationId, setLocationId] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [conflictId, setConflictId] = useState<string | null>(null)
  // Fixed for this form: a retry after a lost response cannot register the lot twice.
  const id = useRef(crypto.randomUUID())

  const activeProducts = useMemo(
    () =>
      (products.data ?? [])
        .filter((p) => !p.archived_at)
        .toSorted((a, b) => a.name.localeCompare(b.name)),
    [products.data],
  )
  const product = activeProducts.find((p) => p.id === productId)
  const units = (catalog.data?.units ?? []).filter((u) => !u.archived_at)
  const locations = (catalog.data?.locations ?? []).filter((l) => !l.archived_at)
  const unitOf = (uid: string | null | undefined) => units.find((u) => u.id === uid)
  const matches = search.trim()
    ? activeProducts.filter((p) => fold(p.name).includes(fold(search.trim()))).slice(0, 8)
    : []

  const save = useMutation({
    mutationFn: () => {
      const qty = parseQuantity(quantity)
      return createLot(rid, id.current, {
        kind,
        productId: kind === 'product' ? productId : null,
        itemName: kind === 'preparation' ? itemName.trim() : null,
        expiryDate: expiry,
        dateType,
        lotCode: lotCode.trim() || null,
        supplierId: kind === 'product' ? supplierId || null : null,
        receivedOn: kind === 'product' ? startDate || null : null,
        producedOn: kind === 'preparation' ? startDate || null : null,
        quantity: qty,
        unitId: kind === 'preparation' && qty !== null ? unitId || null : null,
        locationId:
          locationId || (kind === 'product' ? (product?.default_location_id ?? null) : null),
        notes: notes.trim() || null,
      })
    },
    onSuccess: (lotId) => {
      void queryClient.invalidateQueries({ queryKey: expiryKeys.all(rid) })
      toast.show(t('expiry.saved'))
      navigate(`/expiry/${lotId}`, { replace: true })
    },
    onError: (e) => {
      // This id was already used: an earlier send arrived (its answer was lost) with other data.
      // Keep the draft on screen and say so: the stored lot is corrected from its own page.
      if (rpcErrorCode(e) === 'operation_conflict') {
        void queryClient.invalidateQueries({ queryKey: expiryKeys.all(rid) })
        return setConflictId(id.current)
      }
      setError(errorMessage(e))
    },
  })

  const submit = () => {
    setError(null)
    if (kind === 'product' && !product) return setError(t('expiry.errors.invalid_product'))
    if (kind === 'preparation' && itemName.trim().length < 2)
      return setError(t('expiry.errors.invalid_name'))
    if (!expiry) return setError(t('expiry.errors.expiry_required'))
    if (startDate && startDate > today) return setError(t('expiry.errors.invalid_date'))
    if (startDate && expiry < startDate) return setError(t('expiry.errors.expiry_before_start'))
    const qty = parseQuantity(quantity)
    if (Number.isNaN(qty) || qty === 0) return setError(t('expiry.errors.invalid_quantity'))
    if (kind === 'preparation' && qty !== null && !unitId)
      return setError(t('expiry.errors.invalid_unit'))
    save.mutate()
  }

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
          to="/expiry"
          aria-label={t('app.back')}
          className="-ml-2 inline-flex size-11 items-center justify-center rounded-md text-muted hover:bg-surface-2"
        >
          <ArrowLeft className="size-5" aria-hidden />
        </Link>
        <h1 className="text-xl font-bold tracking-[-0.02em]">{t('expiry.newTitle')}</h1>
      </header>

      <SegmentedControl
        label={t('expiry.fields.product')}
        hideLabel
        value={kind}
        onChange={setKind}
        options={[
          { value: 'product', label: t('expiry.kind.product') },
          { value: 'preparation', label: t('expiry.kind.preparation') },
        ]}
      />

      {kind === 'product' ? (
        product ? (
          <div className="flex min-h-14 items-center justify-between gap-3 rounded-lg border border-border bg-surface px-4 py-2">
            <span className="min-w-0">
              <span className="block text-sm text-muted">{t('expiry.fields.product')}</span>
              <span className="block font-semibold">{product.name}</span>
            </span>
            <Button
              variant="ghost"
              onClick={() => {
                setProductId('')
                setSearch('')
              }}
            >
              {t('expiry.fields.change')}
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <Field label={t('expiry.fields.product')}>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted"
                  aria-hidden
                />
                <Input
                  type="search"
                  value={search}
                  autoComplete="off"
                  enterKeyHint="search"
                  placeholder={t('expiry.fields.productSearch')}
                  onChange={(e) => setSearch(e.target.value)}
                  className="pl-11"
                />
              </div>
            </Field>
            {search.trim() && (
              <ul className="flex flex-col overflow-hidden rounded-lg border border-border bg-surface">
                {matches.length === 0 ? (
                  <li className="px-4 py-3 text-sm text-muted">{t('expiry.fields.noProducts')}</li>
                ) : (
                  matches.map((p) => (
                    <li key={p.id} className="border-b border-border last:border-b-0">
                      <button
                        type="button"
                        onClick={() => {
                          setProductId(p.id)
                          setSearch('')
                        }}
                        className="flex min-h-12 w-full items-center px-4 text-left font-medium hover:bg-surface-2"
                      >
                        {p.name}
                      </button>
                    </li>
                  ))
                )}
              </ul>
            )}
          </div>
        )
      ) : (
        <Field label={t('expiry.fields.itemName')}>
          <Input
            value={itemName}
            maxLength={80}
            placeholder={t('expiry.fields.itemNamePlaceholder')}
            onChange={(e) => setItemName(e.target.value)}
          />
        </Field>
      )}

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">{t('expiry.fields.dateType')}</legend>
        <div className="grid grid-cols-2 gap-2">
          {(['use_by', 'best_before'] as const).map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={dateType === d}
              onClick={() => setDateType(d)}
              className={cn(
                'flex min-h-16 flex-col justify-center rounded-md border px-3 py-2 text-left',
                dateType === d ? 'border-fg bg-fg text-bg' : 'border-border-strong bg-surface',
              )}
            >
              <span className="text-sm font-semibold">{t(`expiry.dateType.${d}`)}</span>
            </button>
          ))}
        </div>
        <p className="text-sm text-muted">{t(`expiry.dateTypeHint.${dateType}`)}</p>
      </fieldset>

      <div className="grid grid-cols-2 gap-3">
        <Field label={t('expiry.fields.expiry')}>
          <Input type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} />
        </Field>
        <Field
          label={kind === 'product' ? t('expiry.fields.received') : t('expiry.fields.produced')}
          optionalLabel={t('app.optional')}
        >
          <Input
            type="date"
            value={startDate}
            max={today}
            onChange={(e) => setStartDate(e.target.value)}
          />
        </Field>
      </div>

      <button
        type="button"
        aria-expanded={more}
        onClick={() => setMore((v) => !v)}
        className="flex min-h-12 items-center justify-between rounded-md px-1 text-left font-medium text-accent"
      >
        {t('expiry.fields.more')}
        <ChevronDown
          className={cn('size-5 transition-transform', more && 'rotate-180')}
          aria-hidden
        />
      </button>

      {more && (
        <div className="flex flex-col gap-4">
          <Field label={t('expiry.fields.lotCode')} optionalLabel={t('app.optional')}>
            <Input value={lotCode} maxLength={60} onChange={(e) => setLotCode(e.target.value)} />
          </Field>
          {kind === 'product' && (
            <Field label={t('expiry.fields.supplier')} optionalLabel={t('app.optional')}>
              <Select value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                <option value="">{t('expiry.fields.none')}</option>
                {(suppliers.data ?? [])
                  .filter((s) => !s.archived_at)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
              </Select>
            </Field>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field
              label={
                kind === 'product' && product
                  ? `${t('expiry.fields.quantity')} (${unitOf(product.base_unit_id)?.symbol ?? ''})`
                  : t('expiry.fields.quantity')
              }
              optionalLabel={t('app.optional')}
            >
              <Input
                inputMode="decimal"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
              />
            </Field>
            {kind === 'preparation' && (
              <Field label={t('expiry.fields.unit')}>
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
          </div>
          <Field label={t('expiry.fields.location')} optionalLabel={t('app.optional')}>
            <Select value={locationId} onChange={(e) => setLocationId(e.target.value)}>
              <option value="">
                {kind === 'product' && product?.default_location_id
                  ? (locations.find((l) => l.id === product.default_location_id)?.name ??
                    t('expiry.fields.none'))
                  : t('expiry.fields.none')}
              </option>
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('expiry.fields.notes')} optionalLabel={t('app.optional')}>
            <Textarea value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} />
          </Field>
        </div>
      )}

      {error && <Alert tone="danger">{error}</Alert>}
      {conflictId && (
        <Alert tone="warning">
          {t('expiry.createConflict')}{' '}
          <Link to={`/expiry/${conflictId}`} replace className="font-semibold underline">
            {t('expiry.openSaved')}
          </Link>
        </Alert>
      )}
      <Button type="submit" size="lg" block loading={save.isPending}>
        {t('app.save')}
      </Button>
      <p className="text-sm text-muted">{t('expiry.disclaimer')}</p>
    </form>
  )
}
