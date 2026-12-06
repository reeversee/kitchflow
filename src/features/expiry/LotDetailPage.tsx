import { useMemo, useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, CalendarClock } from 'lucide-react'
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  Field,
  Input,
  ListSkeleton,
  Select,
  Sheet,
  Switch,
  Textarea,
} from '@/components/ui'
import { useToast } from '@/components/ui/Toast'
import { useCatalog, useCatalogMaps, useProducts } from '@/features/inventory/hooks'
import { useLocalToday } from '@/features/operations/api'
import { useActiveMembership, useRestaurant } from '@/features/restaurant/RestaurantProvider'
import { useSuppliers } from '@/features/suppliers/api'
import { useProfileNames } from '@/features/team/useProfileNames'
import { cn } from '@/lib/cn'
import { formatDateTime } from '@/lib/format'
import { useOperationId } from '@/lib/useOperationId'
import {
  WITHDRAWAL_REASONS,
  changeLotExpiry,
  expiryKeys,
  finishLot,
  openLot,
  reopenLot,
  useLot,
  type Lot,
  type LotEvent,
  type WithdrawalReason,
} from './api'
import { STATE_ICON, STATE_TONE, formatDay, lotName, useExpiryText, useLotError } from './display'
import { expiryState, type DateType } from './logic'

type Action = 'open' | 'consumed' | 'withdraw' | 'change' | 'reopen'

export function LotDetailPage() {
  const { id = '' } = useParams()
  const { t } = useTranslation()
  const { timezone } = useActiveMembership()
  const { can } = useRestaurant()
  const today = useLocalToday(timezone)
  const query = useLot(id)
  const products = useProducts()
  const catalog = useCatalog()
  const maps = useCatalogMaps(catalog.data)
  const suppliers = useSuppliers()
  const { whenLine } = useExpiryText()
  const [action, setAction] = useState<Action | null>(null)
  const lot = query.data?.lot
  const events = query.data?.events ?? []
  const names = useProfileNames([lot?.created_by, ...events.map((e) => e.actor_id)])
  const productNames = useMemo(
    () => new Map((products.data ?? []).map((p) => [p.id, p.name])),
    [products.data],
  )

  const back = (
    <Link
      to="/expiry"
      aria-label={t('app.back')}
      className="-ml-2 inline-flex size-11 items-center justify-center rounded-md text-muted hover:bg-surface-2"
    >
      <ArrowLeft className="size-5" aria-hidden />
    </Link>
  )
  if (query.isLoading) return <ListSkeleton rows={4} />
  if (query.isError) return <Alert tone="danger" title={t('states.errorTitle')} />
  if (!lot)
    return (
      <div className="flex flex-col gap-4">
        {back}
        <EmptyState icon={<CalendarClock />} title={t('states.notFoundTitle')} />
      </div>
    )

  const active = lot.status === 'active'
  const lead = can('expiry.manage')
  const { state } = expiryState(lot, today)
  const Icon = STATE_ICON[state]
  const product = lot.product_id ? products.data?.find((p) => p.id === lot.product_id) : undefined
  const unit = lot.unit_id ? maps.units.get(lot.unit_id) : undefined
  const location = lot.location_id ? maps.locations.get(lot.location_id) : undefined
  const supplier = lot.supplier_id
    ? suppliers.data?.find((s) => s.id === lot.supplier_id)
    : undefined
  const title = lotName(lot, productNames)

  return (
    <div className="flex flex-col gap-5 pb-4">
      <header className="flex items-start gap-2">
        {back}
        <div className="flex min-w-0 flex-col gap-1.5 pt-1.5">
          <h1 className="text-xl font-bold tracking-[-0.02em] text-pretty">{title}</h1>
          <div className="flex flex-wrap items-center gap-2">
            {active ? (
              <Badge tone={STATE_TONE[state]}>
                <Icon className="size-3.5" aria-hidden />
                {t(`expiry.state.${state}`)}
              </Badge>
            ) : (
              <Badge tone="neutral">{t(`expiry.status.${lot.status}`)}</Badge>
            )}
            <Badge tone="neutral">{t(`expiry.kind.${lot.kind}`)}</Badge>
          </div>
        </div>
      </header>

      {active && state === 'expired' && <Alert tone="danger">{t('expiry.expiredWarning')}</Alert>}
      {active && state === 'past_best' && (
        <Alert tone="warning">{t('expiry.pastBestWarning')}</Alert>
      )}

      <dl className="flex flex-col divide-y divide-border rounded-xl bg-surface shadow-xs">
        <Row label={t(`expiry.dateType.${lot.date_type}`)}>
          <span className={cn(active && state !== 'ok' && 'font-semibold')}>
            {active ? whenLine(lot, today) : formatDay(lot.expiry_date, true)}
          </span>
        </Row>
        {lot.lot_code && <Row label={t('expiry.fields.lotCode')}>{lot.lot_code}</Row>}
        {lot.received_on && (
          <Row label={t('expiry.fields.received')}>{formatDay(lot.received_on, true)}</Row>
        )}
        {lot.produced_on && (
          <Row label={t('expiry.fields.produced')}>{formatDay(lot.produced_on, true)}</Row>
        )}
        {lot.opened_on && (
          <Row label={t('expiry.fields.opened')}>{formatDay(lot.opened_on, true)}</Row>
        )}
        {lot.quantity !== null && (
          <Row label={t('expiry.fields.quantity')}>
            {new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 }).format(lot.quantity)}{' '}
            {unit?.symbol}
          </Row>
        )}
        {location && <Row label={t('expiry.fields.location')}>{location.name}</Row>}
        {supplier && <Row label={t('expiry.fields.supplier')}>{supplier.name}</Row>}
        {lot.notes && <Row label={t('expiry.fields.notes')}>{lot.notes}</Row>}
        <Row label={t('expiry.fields.registeredBy')}>
          {names.data?.get(lot.created_by ?? '') ?? '—'} ·{' '}
          {formatDateTime(lot.created_at, timezone)}
        </Row>
      </dl>

      {active ? (
        <div className="grid grid-cols-2 gap-2">
          {state === 'expired' ? (
            <Button
              size="lg"
              variant="danger"
              className="col-span-2"
              onClick={() => setAction('withdraw')}
            >
              {t('expiry.actions.withdraw')}
            </Button>
          ) : (
            <Button size="lg" onClick={() => setAction('consumed')}>
              {t('expiry.actions.consumed')}
            </Button>
          )}
          {state !== 'expired' && (
            <Button size="lg" variant="secondary" onClick={() => setAction('withdraw')}>
              {t('expiry.actions.withdraw')}
            </Button>
          )}
          {!lot.opened_on && (
            <Button size="lg" variant="secondary" onClick={() => setAction('open')}>
              {t('expiry.actions.open')}
            </Button>
          )}
          <Button
            size="lg"
            variant="secondary"
            className={cn(lot.opened_on && 'col-span-2')}
            onClick={() => setAction('change')}
          >
            {t('expiry.actions.changeDate')}
          </Button>
          {state === 'expired' && (
            <Button
              size="lg"
              variant="ghost"
              className="col-span-2"
              onClick={() => setAction('consumed')}
            >
              {t('expiry.actions.consumed')}
            </Button>
          )}
        </div>
      ) : (
        lead && (
          <Button size="lg" variant="secondary" onClick={() => setAction('reopen')}>
            {t('expiry.actions.reopen')}
          </Button>
        )
      )}

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">{t('expiry.history')}</h2>
        <ol className="flex flex-col gap-3">
          {events.map((e) => (
            <EventRow key={e.id} event={e} name={names.data?.get(e.actor_id ?? '')} />
          ))}
        </ol>
      </section>

      <Sheet
        open={action !== null}
        onClose={() => setAction(null)}
        title={action ? actionTitle(t, action) : ''}
        closeLabel={t('app.close')}
      >
        {action && (
          <ActionForm
            action={action}
            lot={lot}
            today={today}
            lead={lead}
            exact={product?.tracking_mode === 'exact'}
            baseUnitId={product?.base_unit_id ?? null}
            defaultLocation={lot.location_id ?? product?.default_location_id ?? ''}
            onDone={() => setAction(null)}
          />
        )}
      </Sheet>
    </div>
  )
}

function actionTitle(t: TFunction, action: Action) {
  return {
    open: t('expiry.actions.open'),
    consumed: t('expiry.actions.consumed'),
    withdraw: t('expiry.actions.withdraw'),
    change: t('expiry.actions.changeDate'),
    reopen: t('expiry.actions.reopen'),
  }[action]
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-12 items-baseline justify-between gap-4 px-4 py-2.5">
      <dt className="shrink-0 text-sm text-muted">{label}</dt>
      <dd className="min-w-0 text-right text-pretty">{children}</dd>
    </div>
  )
}

function EventRow({ event: e, name }: { event: LotEvent; name: string | undefined }) {
  const { t } = useTranslation()
  const { timezone } = useActiveMembership()
  const detail =
    e.kind === 'opened' && e.from_value !== e.to_value && e.to_value
      ? `${formatDay(e.from_value ?? '')} → ${formatDay(e.to_value)}`
      : e.kind === 'expiry_changed' && e.from_value && e.to_value
        ? `${describe(t, e.from_value)} → ${describe(t, e.to_value)}`
        : e.kind === 'withdrawn' && e.to_value
          ? t(`expiry.reasons.${e.to_value as WithdrawalReason}`)
          : e.kind === 'created' && e.to_value
            ? describe(t, e.to_value)
            : null
  return (
    <li className="flex flex-col gap-0.5 border-l-2 border-border pl-3">
      <span className="font-medium">
        {t(`expiry.events.${e.kind}`)}
        {e.movement_id && (
          <span className="font-normal text-muted"> · {t('expiry.withWaste')}</span>
        )}
      </span>
      {detail && <span className="text-sm">{detail}</span>}
      {e.note && <span className="text-sm text-pretty">“{e.note}”</span>}
      <span className="text-sm text-muted">
        {name ?? '—'} · {formatDateTime(e.created_at, timezone)}
      </span>
    </li>
  )
}

/** "2026-12-08 use_by" → "Caducidad 8 dic 2026". */
function describe(t: TFunction, value: string) {
  const [date, type] = value.split(' ')
  return `${type ? `${t(`expiry.dateType.${type as DateType}`)} ` : ''}${formatDay(date ?? '', true)}`
}

function ActionForm({
  action,
  lot,
  today,
  lead,
  exact,
  baseUnitId,
  defaultLocation,
  onDone,
}: {
  action: Action
  lot: Lot
  today: string
  lead: boolean
  exact: boolean
  baseUnitId: string | null
  defaultLocation: string
  onDone: () => void
}) {
  const { t } = useTranslation()
  const toast = useToast()
  const queryClient = useQueryClient()
  const { restaurant_id: rid } = useActiveMembership()
  const catalog = useCatalog()
  const errorMessage = useLotError()
  const opId = useOperationId()
  const [date, setDate] = useState(action === 'open' ? today : lot.expiry_date)
  const [newExpiry, setNewExpiry] = useState('')
  const [dateType, setDateType] = useState<DateType>(lot.date_type)
  const [reason, setReason] = useState<WithdrawalReason | null>(
    action === 'withdraw' && expiryState(lot, today).state === 'expired' ? 'expired' : null,
  )
  const [text, setText] = useState('')
  const [takeOut, setTakeOut] = useState(false)
  // Stock is taken out in the product's base unit: only prefill a quantity recorded in that unit.
  const sameUnit = lot.quantity !== null && lot.unit_id === baseUnitId
  const [quantity, setQuantity] = useState(sameUnit ? String(lot.quantity).replace('.', ',') : '')
  const baseUnit = baseUnitId
    ? catalog.data?.units.find((u) => u.id === baseUnitId)?.symbol
    : undefined
  const [locationId, setLocationId] = useState(defaultLocation)
  const [error, setError] = useState<string | null>(null)
  const canTakeOut = lot.kind === 'product' && exact

  const save = useMutation({
    mutationFn: async () => {
      const note = text.trim() || null
      switch (action) {
        case 'open':
          return openLot(lot.id, opId(`open|${date}|${newExpiry}`), date, newExpiry || null)
        case 'change':
          return changeLotExpiry(
            lot.id,
            opId(`change|${date}|${dateType}|${note}`),
            date,
            dateType,
            note ?? '',
          )
        case 'reopen':
          return reopenLot(lot.id, opId(`reopen|${note}`), note ?? '')
        case 'consumed':
          return finishLot(lot.id, opId(`consumed`), {
            outcome: 'consumed',
            reason: null,
            note: null,
            wasteQuantity: null,
            wasteLocationId: null,
          })
        case 'withdraw': {
          const qty = takeOut ? Number(quantity.trim().replace(',', '.')) : null
          return finishLot(
            lot.id,
            opId(`withdraw|${reason}|${note}|${qty}|${takeOut ? locationId : ''}`),
            {
              outcome: 'withdrawn',
              reason,
              note,
              wasteQuantity: qty,
              wasteLocationId: takeOut ? locationId || null : null,
            },
          )
        }
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: expiryKeys.all(rid) })
      if (takeOut) void queryClient.invalidateQueries({ queryKey: ['inventory'] })
      toast.show(t('app.saved'))
      onDone()
    },
    onError: (e) => setError(errorMessage(e)),
  })

  const submit = () => {
    setError(null)
    if ((action === 'change' || action === 'reopen') && text.trim().length < 3)
      return setError(t('expiry.errors.reason_required'))
    if (action === 'withdraw') {
      if (!reason) return setError(t('expiry.errors.reason_required'))
      if (reason === 'other' && !text.trim()) return setError(t('expiry.errors.note_required'))
      if (takeOut) {
        const qty = Number(quantity.trim().replace(',', '.'))
        if (!/^\d+([.,]\d{1,3})?$/.test(quantity.trim()) || qty <= 0)
          return setError(t('expiry.errors.invalid_quantity'))
        if (!locationId) return setError(t('expiry.errors.invalid_location'))
      }
    }
    if (action === 'change' && date > lot.expiry_date && !lead)
      return setError(t('expiry.errors.extend_forbidden'))
    save.mutate()
  }

  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      {action === 'open' && (
        <>
          <Field label={t('expiry.fields.opened')}>
            <Input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field
            label={t('expiry.newExpiry')}
            hint={t('expiry.openHint')}
            optionalLabel={t('app.optional')}
          >
            <Input
              type="date"
              value={newExpiry}
              min={date}
              max={lead ? undefined : lot.expiry_date}
              onChange={(e) => setNewExpiry(e.target.value)}
            />
          </Field>
        </>
      )}

      {action === 'consumed' && <p className="text-muted">{t('expiry.consumedBody')}</p>}

      {action === 'change' && (
        <>
          <p className="text-sm text-muted">{t('expiry.changeHint')}</p>
          <Field label={t('expiry.fields.expiry')}>
            <Input
              type="date"
              value={date}
              max={lead ? undefined : lot.expiry_date}
              onChange={(e) => setDate(e.target.value)}
            />
          </Field>
          {lead && (
            <Field label={t('expiry.fields.dateType')}>
              <Select value={dateType} onChange={(e) => setDateType(e.target.value as DateType)}>
                <option value="use_by">{t('expiry.dateType.use_by')}</option>
                <option value="best_before">{t('expiry.dateType.best_before')}</option>
              </Select>
            </Field>
          )}
        </>
      )}

      {action === 'withdraw' && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-medium">{t('expiry.withdrawReason')}</legend>
          <div className="grid grid-cols-2 gap-2">
            {WITHDRAWAL_REASONS.map((r) => (
              <button
                key={r}
                type="button"
                aria-pressed={reason === r}
                onClick={() => setReason(r)}
                className={cn(
                  'min-h-12 rounded-md border px-3 text-left text-sm font-semibold',
                  r === 'recall' && 'col-span-2',
                  reason === r
                    ? 'border-primary bg-primary-soft text-primary-soft-fg ring-1 ring-primary'
                    : 'border-border-strong bg-surface',
                )}
              >
                {t(`expiry.reasons.${r}`)}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      {(action === 'withdraw' || action === 'change' || action === 'reopen') && (
        <Field
          label={action === 'withdraw' ? t('expiry.fields.notes') : t('expiry.reason')}
          optionalLabel={
            action === 'withdraw' && reason !== 'other' ? t('app.optional') : undefined
          }
          hint={action === 'reopen' ? t('expiry.reopenHint') : undefined}
        >
          <Textarea
            value={text}
            maxLength={action === 'withdraw' ? 500 : 300}
            placeholder={action === 'withdraw' ? undefined : t('expiry.reasonPlaceholder')}
            onChange={(e) => setText(e.target.value)}
            className="min-h-20"
          />
        </Field>
      )}

      {action === 'withdraw' && canTakeOut && (
        <>
          <Switch
            label={t('expiry.takeOut')}
            description={t('expiry.takeOutHint')}
            checked={takeOut}
            onChange={setTakeOut}
          />
          {takeOut && (
            <div className="grid grid-cols-2 gap-3">
              <Field
                label={
                  baseUnit
                    ? `${t('expiry.fields.quantity')} (${baseUnit})`
                    : t('expiry.fields.quantity')
                }
              >
                <Input
                  inputMode="decimal"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                />
              </Field>
              <Field label={t('expiry.fields.location')}>
                <Select value={locationId} onChange={(e) => setLocationId(e.target.value)}>
                  <option value="">—</option>
                  {(catalog.data?.locations ?? [])
                    .filter((l) => !l.archived_at)
                    .map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                </Select>
              </Field>
            </div>
          )}
        </>
      )}

      {error && <Alert tone="danger">{error}</Alert>}
      <Button
        type="submit"
        size="lg"
        block
        variant={action === 'withdraw' ? 'danger' : 'primary'}
        loading={save.isPending}
      >
        {action === 'consumed'
          ? t('expiry.actions.consumed')
          : action === 'withdraw'
            ? t('expiry.actions.withdraw')
            : t('app.save')}
      </Button>
    </form>
  )
}
