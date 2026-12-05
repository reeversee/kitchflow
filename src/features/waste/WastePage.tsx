import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Plus, Settings2, Trash2, X } from 'lucide-react'
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  Field,
  ListSkeleton,
  Section,
  SegmentedControl,
  Sheet,
  Switch,
  Textarea,
} from '@/components/ui'
import { QueuedNote } from '@/features/offline/SyncStatus'
import { useToast } from '@/components/ui/Toast'
import { formatDay } from '@/features/expiry/display'
import { useCatalog, useCatalogMaps, useProducts } from '@/features/inventory/hooks'
import { useLocalToday } from '@/features/operations/api'
import { useActiveMembership, useRestaurant } from '@/features/restaurant/RestaurantProvider'
import { useProfileNames } from '@/features/team/useProfileNames'
import { cn } from '@/lib/cn'
import { useAuth } from '@/features/auth/AuthProvider'
import {
  useWasteReasons,
  useWasteRecords,
  voidWaste,
  wasteKeys,
  type WasteReason,
  type WasteRecord,
} from './api'
import { formatAmounts, formatQuantity, useWasteError } from './display'
import { groupBy, periodRange, subjectKey, totals, type Period, type UnitInfo } from './stats'

export function WastePage() {
  const { t } = useTranslation()
  const { can } = useRestaurant()
  const { timezone } = useActiveMembership()
  const today = useLocalToday(timezone)
  const [params, setParams] = useSearchParams()
  const period =
    (['today', 'week', 'month'] as const).find((p) => p === params.get('period')) ?? 'week'
  const reasonFilter = params.get('reason')
  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }
  const { from, to } = periodRange(period, today)
  const records = useWasteRecords(from, to)
  const reasons = useWasteReasons()
  const products = useProducts()
  const catalog = useCatalog()
  const maps = useCatalogMaps(catalog.data)
  const [open, setOpen] = useState<WasteRecord | null>(null)

  const unitInfo = useMemo(
    () =>
      new Map<string, UnitInfo>(
        (catalog.data?.units ?? []).map((u) => [
          u.id,
          { id: u.id, symbol: u.symbol, dimension: u.dimension, factor_to_si: u.factor_to_si },
        ]),
      ),
    [catalog.data],
  )
  const reasonById = useMemo(
    () => new Map((reasons.data ?? []).map((r) => [r.id, r])),
    [reasons.data],
  )
  const productName = useMemo(
    () => new Map((products.data ?? []).map((p) => [p.id, p.name])),
    [products.data],
  )
  const nameOf = (r: Pick<WasteRecord, 'product_id' | 'item_name' | 'product'>) =>
    r.product_id ? (r.product?.name ?? productName.get(r.product_id) ?? '…') : (r.item_name ?? '')

  const all = records.data ?? []
  const counted = all.filter((r) => !r.voided_at)
  const byReason = groupBy(all, (r) => r.reason_id, unitInfo)
  const byProduct = groupBy(all, subjectKey, unitInfo).slice(0, 5)
  const visible = reasonFilter ? all.filter((r) => r.reason_id === reasonFilter) : all
  const days = [...new Set(visible.map((r) => r.occurred_on))]
  const loading = records.isLoading || reasons.isLoading || products.isLoading || catalog.isLoading
  const failed = records.isError || reasons.isError || products.isError || catalog.isError

  return (
    <div className="flex flex-col gap-5 pb-4">
      <header className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-[-0.02em]">{t('waste.title')}</h1>
        <div className="flex items-center gap-1">
          {can('waste.manage') && (
            <Link
              to="/waste/reasons"
              aria-label={t('waste.reasons.title')}
              className="inline-flex size-11 items-center justify-center rounded-md text-muted hover:bg-surface-2"
            >
              <Settings2 className="size-5" aria-hidden />
            </Link>
          )}
          <Link
            to="/waste/new"
            className="inline-flex h-11 items-center gap-2 rounded-full bg-primary-soft px-4 font-semibold text-primary-soft-fg"
          >
            <Plus className="size-[1.125rem]" aria-hidden />
            {t('waste.new')}
          </Link>
        </div>
      </header>
      <QueuedNote kind="waste" />

      <SegmentedControl
        label={t('waste.title')}
        hideLabel
        value={period}
        onChange={(next: Period) => setParam('period', next === 'week' ? null : next)}
        options={[
          { value: 'today', label: t('waste.periods.today') },
          { value: 'week', label: t('waste.periods.week') },
          { value: 'month', label: t('waste.periods.month') },
        ]}
      />

      {loading ? (
        <ListSkeleton rows={4} />
      ) : failed ? (
        <Alert tone="danger" title={t('states.errorTitle')} />
      ) : all.length === 0 ? (
        <EmptyState icon={<Trash2 />} title={t('waste.empty')} body={t('waste.emptyBody')} />
      ) : (
        <>
          <div className="rounded-lg border border-border bg-surface px-4 py-3 shadow-xs">
            <p className="text-sm text-muted">{t('waste.records', { count: counted.length })}</p>
            <p className="text-xl font-bold tabular-nums">
              {formatAmounts(totals(counted, unitInfo)) || '—'}
            </p>
          </div>

          {byReason.length > 0 && (
            <Section title={t('waste.byReason')}>
              {byReason.map((g) => {
                const selected = reasonFilter === g.key
                return (
                  <button
                    key={g.key}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setParam('reason', selected ? null : g.key)}
                    className={cn(
                      'flex min-h-14 w-full items-center justify-between gap-3 px-4 py-2 text-left hover:bg-surface-2',
                      selected && 'bg-surface-2',
                    )}
                  >
                    <span className="min-w-0">
                      <span className="block font-medium">
                        {reasonById.get(g.key)?.name ?? '…'}
                      </span>
                      <span className="block text-sm text-muted tabular-nums">
                        {formatAmounts(g.amounts)}
                      </span>
                    </span>
                    <Badge tone={selected ? 'primary' : 'neutral'}>{g.count}</Badge>
                  </button>
                )
              })}
            </Section>
          )}

          {byProduct.length > 0 && (
            <Section title={t('waste.byProduct')}>
              {byProduct.map((g) => {
                const sample = counted.find((r) => subjectKey(r) === g.key)!
                return (
                  <div
                    key={g.key}
                    className="flex min-h-14 items-center justify-between gap-3 px-4 py-2"
                  >
                    <span className="min-w-0">
                      <span className="block font-medium">{nameOf(sample)}</span>
                      <span className="block text-sm text-muted tabular-nums">
                        {formatAmounts(g.amounts)}
                      </span>
                    </span>
                    <Badge>{g.count}</Badge>
                  </div>
                )
              })}
            </Section>
          )}
          <p className="-mt-2 px-1 text-sm text-muted">{t('waste.unitsNote')}</p>

          <section className="flex flex-col gap-3">
            <div className="flex min-h-11 items-center justify-between gap-3 px-1">
              <h2 className="text-sm font-semibold">{t('waste.list')}</h2>
              {reasonFilter && (
                <button
                  type="button"
                  onClick={() => setParam('reason', null)}
                  aria-label={t('waste.clearFilter')}
                  className="inline-flex min-h-11 items-center gap-1 rounded-full px-3 text-sm font-medium text-accent"
                >
                  {t('waste.filtered', { name: reasonById.get(reasonFilter)?.name ?? '…' })}
                  <X className="size-4" aria-hidden />
                </button>
              )}
            </div>
            {days.map((day) => (
              <Section key={day} title={formatDay(day, day.slice(0, 4) !== today.slice(0, 4))}>
                {visible
                  .filter((r) => r.occurred_on === day)
                  .map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => setOpen(r)}
                      className="flex min-h-16 w-full flex-col gap-1 px-4 py-2.5 text-left hover:bg-surface-2"
                    >
                      <span className="flex w-full items-start justify-between gap-3">
                        <span
                          className={cn(
                            'min-w-0 font-semibold text-pretty',
                            r.voided_at && 'text-muted line-through',
                          )}
                        >
                          {nameOf(r)}
                        </span>
                        <span className="shrink-0 font-semibold tabular-nums">
                          {formatQuantity(r.quantity, maps.units.get(r.unit_id)?.symbol)}
                        </span>
                      </span>
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
                        <span>{reasonById.get(r.reason_id)?.name}</span>
                        {r.voided_at && <Badge tone="danger">{t('waste.tags.voided')}</Badge>}
                        {r.movement_id && !r.voided_at && (
                          <Badge tone="info">{t('waste.tags.stock')}</Badge>
                        )}
                        {r.source === 'lot_withdrawal' && <Badge>{t('waste.tags.lot')}</Badge>}
                      </span>
                    </button>
                  ))}
              </Section>
            ))}
          </section>
        </>
      )}

      <Sheet
        open={open !== null}
        onClose={() => setOpen(null)}
        title={open ? nameOf(open) : ''}
        closeLabel={t('app.close')}
      >
        {open && (
          <RecordDetail
            record={open}
            reason={reasonById.get(open.reason_id)}
            unit={maps.units.get(open.unit_id)?.symbol}
            location={open.location_id ? maps.locations.get(open.location_id)?.name : undefined}
            today={today}
            onDone={() => setOpen(null)}
          />
        )}
      </Sheet>
    </div>
  )
}

function RecordDetail({
  record: r,
  reason,
  unit,
  location,
  today,
  onDone,
}: {
  record: WasteRecord
  reason: WasteReason | undefined
  unit: string | undefined
  location: string | undefined
  today: string
  onDone: () => void
}) {
  const { t } = useTranslation()
  const { can } = useRestaurant()
  const { session } = useAuth()
  const { restaurant_id: rid, timezone } = useActiveMembership()
  const toast = useToast()
  const queryClient = useQueryClient()
  const errorMessage = useWasteError()
  const names = useProfileNames([r.created_by, r.voided_by])
  const [voiding, setVoiding] = useState(false)
  const [why, setWhy] = useState('')
  const [restore, setRestore] = useState(Boolean(r.movement_id))
  const [error, setError] = useState<string | null>(null)

  const createdToday =
    new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(new Date(r.created_at)) ===
    today
  const mayVoid =
    !r.voided_at &&
    (can('waste.manage') ||
      (r.created_by === session?.user.id && r.source === 'manual' && createdToday))

  const save = useMutation({
    // Idempotent on the server: re-sending the same void changes nothing.
    mutationFn: () => voidWaste(r.id, why.trim(), restore && Boolean(r.movement_id)),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: wasteKeys.all(rid) })
      if (restore && r.movement_id) void queryClient.invalidateQueries({ queryKey: ['inventory'] })
      toast.show(t('waste.void.done'))
      onDone()
    },
    onError: (e) => setError(errorMessage(e)),
  })

  const rows: [string, string][] = [
    [t('waste.fields.quantity'), formatQuantity(r.quantity, unit)],
    [t('waste.fields.reason'), reason?.name ?? '…'],
    [t('waste.detail.date'), formatDay(r.occurred_on, true)],
    ...(location ? [[t('waste.fields.location'), location] as [string, string]] : []),
    [
      t('waste.detail.stock'),
      r.restore_movement_id
        ? t('waste.detail.stockRestored')
        : r.movement_id
          ? t('waste.detail.stockTaken')
          : t('waste.detail.stockNone'),
    ],
    [t('waste.detail.recordedBy'), names.data?.get(r.created_by ?? '') ?? '…'],
    ...(r.notes ? [[t('waste.fields.notes'), r.notes] as [string, string]] : []),
  ]

  return (
    <div className="flex flex-col gap-4">
      {r.voided_at && (
        <Alert tone="danger">
          {t('waste.detail.voided', {
            name: names.data?.get(r.voided_by ?? '') ?? '…',
            reason: r.void_reason,
          })}
        </Alert>
      )}
      <dl className="divide-y divide-border rounded-lg border border-border">
        {rows.map(([label, value]) => (
          <div key={label} className="flex min-h-12 items-start justify-between gap-4 px-4 py-3">
            <dt className="text-muted">{label}</dt>
            <dd className="text-right font-medium text-pretty">{value}</dd>
          </div>
        ))}
      </dl>

      {mayVoid && !voiding && (
        <Button variant="secondary" block onClick={() => setVoiding(true)}>
          {t('waste.void.action')}
        </Button>
      )}
      {voiding && (
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            setError(null)
            if (why.trim().length < 3) return setError(t('waste.errors.reason_required'))
            save.mutate()
          }}
        >
          <p className="text-sm text-muted">{t('waste.void.help')}</p>
          <Field label={t('waste.void.reason')}>
            <Textarea
              value={why}
              maxLength={300}
              autoFocus
              onChange={(e) => setWhy(e.target.value)}
            />
          </Field>
          {r.movement_id && (
            <Switch
              label={t('waste.void.restore')}
              description={t('waste.void.restoreHint')}
              checked={restore}
              onChange={setRestore}
            />
          )}
          {error && <Alert tone="danger">{error}</Alert>}
          <Button type="submit" variant="danger" size="lg" block loading={save.isPending}>
            {t('waste.void.action')}
          </Button>
        </form>
      )}
    </div>
  )
}
