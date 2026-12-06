import { useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { ChevronRight, Download, FileJson, Printer, SlidersHorizontal } from 'lucide-react'
import {
  Alert,
  Button,
  Field,
  Input,
  ListSkeleton,
  Section,
  SegmentedControl,
  Select,
} from '@/components/ui'
import { ForbiddenPage } from '@/components/system/ForbiddenPage'
import { useCatalog } from '@/features/inventory/hooks'
import { useLocalToday, useZones } from '@/features/operations/api'
import { useActiveMembership, useRestaurant } from '@/features/restaurant/RestaurantProvider'
import { useSuppliers } from '@/features/suppliers/api'
import { csvDocument, downloadFile, fileSlug } from '@/lib/csv'
import { cn } from '@/lib/cn'
import { formatDateTime } from '@/lib/format'
import i18n from '@/lib/i18n'
import { ACTIVITY_KEYS, useReport, type Report, type ReportFilters } from './api'
import {
  percent,
  presetRange,
  reportRows,
  validRange,
  type Preset,
  type ReportLabels,
} from './logic'

const PRESETS: readonly Preset[] = ['today', 'week', 'month', 'custom']
const formatDate = (date: string) =>
  new Intl.DateTimeFormat(i18n.language, {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(`${date}T12:00:00Z`))

export function ReportsPage() {
  const { t } = useTranslation()
  const { can } = useRestaurant()
  const { timezone } = useActiveMembership()
  const today = useLocalToday(timezone)
  const [params, setParams] = useSearchParams()
  const preset = (PRESETS as readonly string[]).includes(params.get('period') ?? '')
    ? (params.get('period') as Preset)
    : 'week'
  const range =
    preset === 'custom'
      ? { from: params.get('from') ?? today, to: params.get('to') ?? today }
      : presetRange(preset, today)
  const filters: ReportFilters = {
    category: params.get('cat'),
    zone: params.get('zone'),
    supplier: params.get('sup'),
  }
  const valid = validRange(range.from, range.to)
  const allowed = can('reports.view')
  const report = useReport(range.from, range.to, filters, valid && allowed)
  const set = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(changes)) {
      if (v) next.set(k, v)
      else next.delete(k)
    }
    setParams(next, { replace: true })
  }

  if (!allowed) return <ForbiddenPage />

  return (
    <div className="flex flex-col gap-5 pb-4">
      <header className="flex flex-col gap-1">
        <h1 className="text-3xl font-bold tracking-[-0.025em] lg:text-4xl">{t('reports.title')}</h1>
        {valid && (
          <p className="text-[0.9375rem] text-muted">
            {t('reports.subtitle', { from: formatDate(range.from), to: formatDate(range.to) })}
          </p>
        )}
      </header>

      <div className="flex flex-col gap-3 print:hidden">
        <SegmentedControl
          label={t('reports.period')}
          hideLabel
          value={preset}
          onChange={(p) =>
            set(
              p === 'custom'
                ? { period: p, from: range.from, to: range.to }
                : { period: p === 'week' ? null : p, from: null, to: null },
            )
          }
          options={PRESETS.map((p) => ({ value: p, label: t(`reports.periods.${p}`) }))}
        />
        {preset === 'custom' && (
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('reports.from')}>
              <Input
                type="date"
                value={range.from}
                max={today}
                onChange={(e) => set({ from: e.target.value })}
              />
            </Field>
            <Field label={t('reports.to')}>
              <Input
                type="date"
                value={range.to}
                max={today}
                onChange={(e) => set({ to: e.target.value })}
              />
            </Field>
          </div>
        )}
        <Filters filters={filters} onChange={set} />
      </div>

      {!valid ? (
        <Alert tone="warning">{t('reports.invalidRange')}</Alert>
      ) : report.isLoading ? (
        <ListSkeleton rows={6} />
      ) : report.isError || !report.data ? (
        <Alert tone="danger" title={t('states.errorTitle')} />
      ) : (
        <div
          className={cn('flex flex-col gap-5', report.isFetching && 'opacity-70')}
          aria-busy={report.isFetching}
        >
          {report.isPlaceholderData && (
            <p role="status" className="text-sm font-medium text-muted">
              {t('reports.updating')}
            </p>
          )}
          <ReportBody report={report.data} />
          {/* The figures on screen belong to the previous choice until the new ones arrive: never
              export or print them under the new period or filters. */}
          <Exports report={report.data} filters={filters} disabled={report.isPlaceholderData} />
          <p className="text-sm text-muted">{t('reports.note')}</p>
        </div>
      )}
    </div>
  )
}

function Filters({
  filters,
  onChange,
}: {
  filters: ReportFilters
  onChange: (changes: Record<string, string | null>) => void
}) {
  const { t } = useTranslation()
  const { moduleEnabled } = useRestaurant()
  const catalog = useCatalog()
  const zones = useZones()
  const suppliers = useSuppliers()
  const active = [filters.category, filters.zone, filters.supplier].filter(Boolean).length
  const [open, setOpen] = useState(active > 0)
  return (
    <div className="flex flex-col gap-3">
      <Button
        variant="secondary"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="self-start"
      >
        <SlidersHorizontal className="size-[1.125rem]" aria-hidden />
        {active > 0 ? t('reports.filtersCount', { count: active }) : t('reports.filters')}
      </Button>
      {open && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t('reports.category')}>
            <Select
              value={filters.category ?? ''}
              onChange={(e) => onChange({ cat: e.target.value || null })}
            >
              <option value="">{t('reports.allCategories')}</option>
              {(catalog.data?.categories ?? [])
                .filter((c) => !c.archived_at || c.id === filters.category)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </Select>
          </Field>
          <Field label={t('reports.zone')}>
            <Select
              value={filters.zone ?? ''}
              onChange={(e) => onChange({ zone: e.target.value || null })}
            >
              <option value="">{t('reports.allZones')}</option>
              {(zones.data ?? [])
                .filter((z) => !z.archived_at || z.id === filters.zone)
                .map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.name}
                  </option>
                ))}
            </Select>
          </Field>
          {moduleEnabled('suppliers') && (
            <Field label={t('reports.supplier')}>
              <Select
                value={filters.supplier ?? ''}
                onChange={(e) => onChange({ sup: e.target.value || null })}
              >
                <option value="">{t('reports.allSuppliers')}</option>
                {(suppliers.data ?? []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {active > 0 && (
            <Button
              variant="ghost"
              className="self-end"
              onClick={() => onChange({ cat: null, zone: null, sup: null })}
            >
              {t('reports.clearFilters')}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

/** One figure. `alert` marks figures that need action (with their words, never colour alone). */
function Stat({
  label,
  value,
  to,
  alert,
  hint,
}: {
  label: string
  value: ReactNode
  to?: string | undefined
  alert?: boolean
  hint?: string | undefined
}) {
  const body = (
    <>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cn(alert && 'font-semibold text-danger')}>{label}</span>
        {hint && <span className="text-sm text-muted">{hint}</span>}
      </span>
      <span className={cn('text-lg font-bold tabular-nums', alert ? 'text-danger' : 'text-fg')}>
        {value}
      </span>
      {to && <ChevronRight className="size-5 shrink-0 text-subtle print:hidden" aria-hidden />}
    </>
  )
  const cls = 'flex min-h-14 items-center gap-3 px-4 py-2.5'
  return to ? (
    <Link to={to} className={cn(cls, 'hover:bg-surface-2')}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  )
}

function List({ title, items }: { title: string; items: { name: string; count: number }[] }) {
  if (items.length === 0) return null
  return (
    <div className="flex flex-col gap-1 px-4 py-2.5">
      <span className="text-sm font-semibold text-muted">{title}</span>
      <ul className="flex flex-col">
        {items.map((x) => (
          <li key={x.name} className="flex justify-between gap-3 py-1">
            <span className="min-w-0">{x.name}</span>
            <span className="font-semibold tabular-nums">{x.count}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function ReportBody({ report: r }: { report: Report }) {
  const { t } = useTranslation()
  const { moduleEnabled } = useRestaurant()
  const ofTotal = (done: number, total: number) => {
    const p = percent(done, total)
    return p === null ? '0' : `${t('reports.ofTotal', { done, total })} · ${p} %`
  }
  const names = (list: { name: string }[]) =>
    list.length > 8
      ? `${list
          .slice(0, 8)
          .map((p) => p.name)
          .join(', ')} ${t('reports.more', { count: list.length - 8 })}`
      : list.map((p) => p.name).join(', ')
  const tasksOn =
    moduleEnabled('checklists') || moduleEnabled('cleaning') || moduleEnabled('mise_en_place')

  return (
    <>
      {moduleEnabled('inventory') && (
        <Section title={t('reports.stock.title')} description={t('reports.now')}>
          <Stat
            label={t('reports.stock.out')}
            value={r.stock.out.length}
            alert={r.stock.out.length > 0}
            hint={names(r.stock.out) || undefined}
            to="/inventory?status=out"
          />
          <Stat
            label={t('reports.stock.low')}
            value={r.stock.low.length}
            hint={names(r.stock.low) || undefined}
            to="/inventory?status=low"
          />
          <Stat
            label={t('reports.stock.unknown')}
            value={r.stock.unknown}
            to="/inventory?status=unknown"
          />
        </Section>
      )}

      {tasksOn && (
        <Section title={t('reports.tasks.title')}>
          {moduleEnabled('checklists') && (
            <>
              <Stat
                label={t('reports.tasks.checklists')}
                value={ofTotal(r.checklists.completed, r.checklists.total)}
              />
              <Stat
                label={t('reports.tasks.missed')}
                value={r.checklists.missed}
                alert={r.checklists.missed > 0}
              />
              <Stat
                label={t('reports.tasks.failed')}
                value={r.checklists.failed_items}
                alert={r.checklists.failed_items > 0}
              />
            </>
          )}
          {moduleEnabled('cleaning') && (
            <>
              <Stat
                label={t('reports.tasks.cleaning')}
                value={ofTotal(r.checklists.cleaning_completed, r.checklists.cleaning_total)}
              />
              <Stat
                label={t('reports.tasks.cleaningMissed')}
                value={r.checklists.cleaning_missed}
                alert={r.checklists.cleaning_missed > 0}
              />
            </>
          )}
          {(moduleEnabled('checklists') || moduleEnabled('cleaning')) &&
            r.checklists.open_today > 0 && (
              <Stat
                label={t('reports.tasks.openToday')}
                value={r.checklists.open_today}
                to="/tasks"
              />
            )}
          {moduleEnabled('mise_en_place') && (
            <>
              <Stat
                label={t('reports.tasks.prepDone')}
                value={ofTotal(r.prep.done, r.prep.total)}
              />
              <Stat
                label={t('reports.tasks.prepPending')}
                value={r.prep.pending + r.prep.in_progress}
              />
              <Stat
                label={t('reports.tasks.prepOverdue')}
                value={r.prep.overdue}
                alert={r.prep.overdue > 0}
              />
              {r.prep.blocked > 0 && (
                <Stat label={t('reports.tasks.prepBlocked')} value={r.prep.blocked} alert />
              )}
            </>
          )}
        </Section>
      )}

      {moduleEnabled('haccp') && (
        <Section title={t('reports.haccp.title')}>
          <Stat label={t('reports.haccp.readings')} value={r.haccp.readings} to="/haccp" />
          <Stat
            label={t('reports.haccp.outOfRange')}
            value={r.haccp.out_of_range}
            alert={r.haccp.out_of_range > 0}
          />
          <Stat
            label={t('reports.haccp.withoutAction')}
            value={r.haccp.without_action}
            alert={r.haccp.without_action > 0}
          />
          <Stat
            label={t('reports.haccp.pendingReview')}
            value={r.haccp.pending_review}
            to="/haccp"
          />
          {r.haccp.equipment.map((e) => (
            <div key={e.name} className="flex flex-col px-4 py-2.5">
              <span className="font-medium">{e.name}</span>
              <span className="text-sm text-muted tabular-nums">
                {t('reports.haccp.equipmentLine', { readings: e.readings, out: e.out_of_range })}
              </span>
              {e.days_without !== null && e.days_without > 0 && (
                <span className="text-sm font-semibold text-danger">
                  {t('reports.haccp.daysWithout', { count: e.days_without })}
                </span>
              )}
            </div>
          ))}
          {r.haccp.equipment.some((e) => e.days_without !== null) && (
            <p className="px-4 py-2.5 text-sm text-muted">{t('reports.haccp.daysHint')}</p>
          )}
        </Section>
      )}

      {moduleEnabled('waste') && (
        <Section title={t('reports.waste.title')}>
          <Stat
            label={t('reports.waste.records')}
            value={r.waste.records}
            to="/waste"
            hint={t('reports.waste.detail')}
          />
          {r.waste.voided > 0 && <Stat label={t('reports.waste.voided')} value={r.waste.voided} />}
          <List title={t('reports.waste.byReason')} items={r.waste.by_reason} />
          <List title={t('reports.waste.top')} items={r.waste.top_items} />
        </Section>
      )}

      {moduleEnabled('expiry') && (
        <Section title={t('reports.expiry.title')}>
          <Stat
            label={t('reports.expiry.expiredNow')}
            hint={t('reports.now')}
            value={r.expiry.expired_now}
            alert={r.expiry.expired_now > 0}
            to="/expiry"
          />
          <Stat
            label={t('reports.expiry.bestBeforeNow')}
            hint={t('reports.now')}
            value={r.expiry.best_before_past_now}
          />
          <Stat
            label={t('reports.expiry.soonNow')}
            hint={t('reports.now')}
            value={r.expiry.expiring_soon_now}
          />
          <Stat label={t('reports.expiry.withdrawn')} value={r.expiry.withdrawn} />
          <List
            title={t('reports.expiry.withdrawn')}
            items={r.expiry.withdrawn_by_reason.map((x) => ({
              name: t(`expiry.reasons.${x.reason as 'expired'}`),
              count: x.count,
            }))}
          />
          <Stat label={t('reports.expiry.consumed')} value={r.expiry.consumed} />
          <Stat label={t('reports.expiry.registered')} value={r.expiry.registered} />
        </Section>
      )}

      {moduleEnabled('purchasing') && (
        <Section title={t('reports.orders.title')}>
          <Stat label={t('reports.orders.placed')} value={r.orders.placed} to="/purchasing" />
          <Stat label={t('reports.orders.open')} value={r.orders.open} />
          {r.orders.partial > 0 && (
            <Stat label={t('reports.orders.partial')} value={r.orders.partial} />
          )}
          <Stat label={t('reports.orders.received')} value={r.orders.received} />
          {r.orders.closed > 0 && (
            <Stat label={t('reports.orders.closed')} value={r.orders.closed} />
          )}
          {r.orders.cancelled > 0 && (
            <Stat label={t('reports.orders.cancelled')} value={r.orders.cancelled} />
          )}
          <Stat label={t('reports.orders.late')} value={r.orders.late} alert={r.orders.late > 0} />
          <List title={t('reports.orders.bySupplier')} items={r.orders.by_supplier} />
        </Section>
      )}

      {moduleEnabled('incidents') && (
        <Section title={t('reports.incidents.title')}>
          <Stat
            label={t('reports.incidents.created')}
            value={r.incidents.created}
            to="/incidents"
          />
          <Stat label={t('reports.incidents.resolved')} value={r.incidents.resolved} />
          <Stat
            label={t('reports.incidents.openNow')}
            hint={t('reports.now')}
            value={r.incidents.open_now}
          />
          <Stat
            label={t('reports.incidents.urgentNow')}
            hint={t('reports.now')}
            value={r.incidents.urgent_open_now}
            alert={r.incidents.urgent_open_now > 0}
          />
          {r.incidents.median_hours_to_resolve !== null && (
            <Stat
              label={t('reports.incidents.median')}
              value={t('reports.incidents.hours', {
                value: new Intl.NumberFormat(i18n.language).format(
                  r.incidents.median_hours_to_resolve,
                ),
              })}
            />
          )}
          <List
            title={t('reports.incidents.byCategory')}
            items={r.incidents.by_category.map((x) => ({
              name: t(`incidents.categories.${x.category as 'other'}`),
              count: x.count,
            }))}
          />
          <List title={t('reports.incidents.topEquipment')} items={r.incidents.top_equipment} />
        </Section>
      )}

      <Section title={t('reports.activity.title')} description={t('reports.activity.hint')}>
        <ul className="flex flex-col px-4 py-2.5">
          {ACTIVITY_KEYS.map((k) => (
            <li key={k} className="flex justify-between gap-3 py-1">
              <span>{t(`reports.activity.${k}`)}</span>
              <span className="font-semibold tabular-nums">{r.activity[k]}</span>
            </li>
          ))}
        </ul>
      </Section>
    </>
  )
}

function useLabels(): ReportLabels {
  const { t } = useTranslation()
  const pick = <K extends string>(section: string, keys: readonly K[]) =>
    Object.fromEntries(
      keys.map((k) => [k, t(`reports.${section}.${k}` as 'reports.title')]),
    ) as Record<K, string>
  return {
    ofTotal: (done, total) => t('reports.ofTotal', { done, total }),
    hours: (value) => t('reports.incidents.hours', { value }),
    withdrawalReason: (code) => t(`expiry.reasons.${code as 'expired'}`),
    incidentCategory: (code) => t(`incidents.categories.${code as 'other'}`),
    stock: pick('stock', ['title', 'out', 'low', 'unknown']),
    tasks: pick('tasks', [
      'title',
      'checklists',
      'missed',
      'cleaning',
      'cleaningMissed',
      'failed',
      'prepDone',
      'prepOverdue',
      'prepBlocked',
    ]),
    haccp: {
      ...pick('haccp', ['title', 'readings', 'outOfRange', 'withoutAction', 'pendingReview']),
      daysWithout: t('reports.haccp.daysWithoutLabel'),
    },
    waste: pick('waste', ['title', 'records', 'voided', 'byReason', 'top']),
    expiry: pick('expiry', [
      'title',
      'expiredNow',
      'bestBeforeNow',
      'soonNow',
      'withdrawn',
      'consumed',
      'registered',
    ]),
    orders: pick('orders', [
      'title',
      'placed',
      'open',
      'partial',
      'received',
      'closed',
      'cancelled',
      'late',
      'bySupplier',
    ]),
    incidents: pick('incidents', [
      'title',
      'created',
      'resolved',
      'openNow',
      'urgentNow',
      'median',
      'byCategory',
      'topEquipment',
    ]),
    activityTitle: t('reports.activity.title'),
    activity: Object.fromEntries(ACTIVITY_KEYS.map((k) => [k, t(`reports.activity.${k}`)])),
  }
}

function Exports({
  report,
  filters,
  disabled,
}: {
  report: Report
  filters: ReportFilters
  disabled: boolean
}) {
  const { t } = useTranslation()
  const { restaurant_name: restaurant, timezone } = useActiveMembership()
  const labels = useLabels()
  const catalog = useCatalog()
  const zones = useZones()
  const suppliers = useSuppliers()
  const chosen = {
    category: catalog.data?.categories.find((c) => c.id === filters.category)?.name ?? null,
    zone: zones.data?.find((z) => z.id === filters.zone)?.name ?? null,
    supplier: suppliers.data?.find((s) => s.id === filters.supplier)?.name ?? null,
  }
  const filterText =
    [
      chosen.category && `${t('reports.category')}: ${chosen.category}`,
      chosen.zone && `${t('reports.zone')}: ${chosen.zone}`,
      chosen.supplier && `${t('reports.supplier')}: ${chosen.supplier}`,
    ]
      .filter(Boolean)
      .join(' · ') || t('reports.file.none')
  const name = `estadisticas-${fileSlug(restaurant)}-${report.from}-${report.to}`

  const csv = () =>
    downloadFile(
      `${name}.csv`,
      csvDocument([
        [restaurant],
        [t('reports.file.period'), `${report.from} – ${report.to}`],
        [t('reports.file.filters'), filterText],
        [t('reports.file.generated'), formatDateTime(report.generated_at, timezone)],
        [],
        [t('reports.file.section'), t('reports.file.metric'), t('reports.file.value')],
        ...reportRows(report, labels),
      ]),
      'text/csv;charset=utf-8',
    )
  const json = () =>
    downloadFile(
      `${name}.json`,
      `${JSON.stringify(
        {
          app: 'KitchFlow',
          type: 'report',
          version: 1,
          restaurant,
          filters: {
            category: filters.category && { id: filters.category, name: chosen.category },
            zone: filters.zone && { id: filters.zone, name: chosen.zone },
            supplier: filters.supplier && { id: filters.supplier, name: chosen.supplier },
          },
          report,
        },
        null,
        2,
      )}\n`,
      'application/json',
    )

  return (
    <section className="flex flex-col gap-2 print:hidden" aria-label={t('reports.exportTitle')}>
      <h2 className="px-1 text-sm font-semibold">{t('reports.exportTitle')}</h2>
      <div className="grid grid-cols-3 gap-2">
        <Button variant="secondary" disabled={disabled} onClick={csv}>
          <Download className="size-[1.125rem]" aria-hidden />
          {t('reports.csv')}
        </Button>
        <Button variant="secondary" disabled={disabled} onClick={json}>
          <FileJson className="size-[1.125rem]" aria-hidden />
          {t('reports.json')}
        </Button>
        <Button variant="secondary" disabled={disabled} onClick={() => window.print()}>
          <Printer className="size-[1.125rem]" aria-hidden />
          {t('reports.print')}
        </Button>
      </div>
    </section>
  )
}
