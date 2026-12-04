import type { Report } from './api'

export type Preset = 'today' | 'week' | 'month' | 'custom'

const atNoon = (date: string) => new Date(`${date}T12:00:00Z`)
/** A real calendar date: '2027-02-30' is not one (JS would roll it over to March). */
const isDate = (s: string) => {
  const d = atNoon(s)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

export function addDays(date: string, days: number): string {
  const d = atNoon(date)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** Calendar periods up to today: this week starts on Monday, this month on the 1st. */
export function presetRange(preset: Exclude<Preset, 'custom'>, today: string) {
  if (preset === 'today') return { from: today, to: today }
  if (preset === 'week')
    return { from: addDays(today, -((atNoon(today).getUTCDay() + 6) % 7)), to: today }
  return { from: `${today.slice(0, 8)}01`, to: today }
}

/** Same rule as the database: real dates, from ≤ to, at most 366 days apart. */
export function validRange(from: string, to: string): boolean {
  if (!isDate(from) || !isDate(to) || from > to) return false
  return (atNoon(to).getTime() - atNoon(from).getTime()) / 864e5 <= 366
}

/** Whole percentage, or null when there is nothing to divide. */
export const percent = (part: number, total: number) =>
  total > 0 ? Math.round((part / total) * 100) : null

export type Row = [section: string, metric: string, value: string | number]

/**
 * The report as flat rows (section, metric, value) for CSV. Labels come from the caller (i18n);
 * names typed by users go through the CSV formula guard when written.
 */
export function reportRows(r: Report, l: ReportLabels): Row[] {
  const rows: Row[] = []
  const add = (section: string, metric: string, value: string | number) =>
    rows.push([section, metric, value])
  const ofTotal = (done: number, total: number) => l.ofTotal(done, total)

  add(l.stock.title, l.stock.out, r.stock.out.length)
  add(l.stock.title, l.stock.low, r.stock.low.length)
  add(l.stock.title, l.stock.unknown, r.stock.unknown)
  for (const p of r.stock.out) add(l.stock.title, l.stock.out, p.name)
  for (const p of r.stock.low) add(l.stock.title, l.stock.low, p.name)

  add(l.tasks.title, l.tasks.checklists, ofTotal(r.checklists.completed, r.checklists.total))
  add(l.tasks.title, l.tasks.missed, r.checklists.missed)
  add(
    l.tasks.title,
    l.tasks.cleaning,
    ofTotal(r.checklists.cleaning_completed, r.checklists.cleaning_total),
  )
  add(l.tasks.title, l.tasks.cleaningMissed, r.checklists.cleaning_missed)
  add(l.tasks.title, l.tasks.failed, r.checklists.failed_items)
  add(l.tasks.title, l.tasks.prepDone, ofTotal(r.prep.done, r.prep.total))
  add(l.tasks.title, l.tasks.prepOverdue, r.prep.overdue)
  add(l.tasks.title, l.tasks.prepBlocked, r.prep.blocked)

  add(l.haccp.title, l.haccp.readings, r.haccp.readings)
  add(l.haccp.title, l.haccp.outOfRange, r.haccp.out_of_range)
  add(l.haccp.title, l.haccp.withoutAction, r.haccp.without_action)
  add(l.haccp.title, l.haccp.pendingReview, r.haccp.pending_review)
  for (const e of r.haccp.equipment) {
    add(l.haccp.title, `${e.name} · ${l.haccp.readings}`, e.readings)
    add(l.haccp.title, `${e.name} · ${l.haccp.outOfRange}`, e.out_of_range)
    if (e.days_without !== null)
      add(l.haccp.title, `${e.name} · ${l.haccp.daysWithout}`, e.days_without)
  }

  add(l.waste.title, l.waste.records, r.waste.records)
  add(l.waste.title, l.waste.voided, r.waste.voided)
  for (const x of r.waste.by_reason) add(l.waste.title, `${l.waste.byReason}: ${x.name}`, x.count)
  for (const x of r.waste.top_items) add(l.waste.title, `${l.waste.top}: ${x.name}`, x.count)

  add(l.expiry.title, l.expiry.expiredNow, r.expiry.expired_now)
  add(l.expiry.title, l.expiry.bestBeforeNow, r.expiry.best_before_past_now)
  add(l.expiry.title, l.expiry.soonNow, r.expiry.expiring_soon_now)
  add(l.expiry.title, l.expiry.withdrawn, r.expiry.withdrawn)
  for (const x of r.expiry.withdrawn_by_reason)
    add(l.expiry.title, `${l.expiry.withdrawn}: ${l.withdrawalReason(x.reason)}`, x.count)
  add(l.expiry.title, l.expiry.consumed, r.expiry.consumed)
  add(l.expiry.title, l.expiry.registered, r.expiry.registered)

  add(l.orders.title, l.orders.placed, r.orders.placed)
  add(l.orders.title, l.orders.open, r.orders.open)
  add(l.orders.title, l.orders.partial, r.orders.partial)
  add(l.orders.title, l.orders.received, r.orders.received)
  add(l.orders.title, l.orders.closed, r.orders.closed)
  add(l.orders.title, l.orders.cancelled, r.orders.cancelled)
  add(l.orders.title, l.orders.late, r.orders.late)
  for (const x of r.orders.by_supplier)
    add(l.orders.title, `${l.orders.bySupplier}: ${x.name}`, x.count)

  add(l.incidents.title, l.incidents.created, r.incidents.created)
  add(l.incidents.title, l.incidents.resolved, r.incidents.resolved)
  add(l.incidents.title, l.incidents.openNow, r.incidents.open_now)
  add(l.incidents.title, l.incidents.urgentNow, r.incidents.urgent_open_now)
  if (r.incidents.median_hours_to_resolve !== null)
    add(l.incidents.title, l.incidents.median, l.hours(r.incidents.median_hours_to_resolve))
  for (const x of r.incidents.by_category)
    add(l.incidents.title, `${l.incidents.byCategory}: ${l.incidentCategory(x.category)}`, x.count)
  for (const x of r.incidents.top_equipment)
    add(l.incidents.title, `${l.incidents.topEquipment}: ${x.name}`, x.count)

  for (const [key, label] of Object.entries(l.activity))
    add(l.activityTitle, label, r.activity[key as keyof Report['activity']] ?? 0)
  return rows
}

type Labels<K extends string> = Record<K, string>
export interface ReportLabels {
  ofTotal: (done: number, total: number) => string
  hours: (value: number) => string
  withdrawalReason: (code: string) => string
  incidentCategory: (code: string) => string
  stock: Labels<'title' | 'out' | 'low' | 'unknown'>
  tasks: Labels<
    | 'title'
    | 'checklists'
    | 'missed'
    | 'cleaning'
    | 'cleaningMissed'
    | 'failed'
    | 'prepDone'
    | 'prepOverdue'
    | 'prepBlocked'
  >
  haccp: Labels<
    'title' | 'readings' | 'outOfRange' | 'withoutAction' | 'pendingReview' | 'daysWithout'
  >
  waste: Labels<'title' | 'records' | 'voided' | 'byReason' | 'top'>
  expiry: Labels<
    'title' | 'expiredNow' | 'bestBeforeNow' | 'soonNow' | 'withdrawn' | 'consumed' | 'registered'
  >
  orders: Labels<
    | 'title'
    | 'placed'
    | 'open'
    | 'partial'
    | 'received'
    | 'closed'
    | 'cancelled'
    | 'late'
    | 'bySupplier'
  >
  incidents: Labels<
    | 'title'
    | 'created'
    | 'resolved'
    | 'openNow'
    | 'urgentNow'
    | 'median'
    | 'byCategory'
    | 'topEquipment'
  >
  activityTitle: string
  activity: Record<string, string>
}
