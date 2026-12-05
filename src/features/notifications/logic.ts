import type { ModuleKey } from '@/features/restaurant/types'
import type { Role } from '@/lib/permissions'

/** Same list, roles and modules as the database (`private.notification_*`). */
export const NOTIFICATION_KINDS = [
  'stock_out',
  'stock_low',
  'to_order',
  'order_late',
  'expiry_soon',
  'expired',
  'task_overdue',
  'prep_pending',
  'task_assigned',
  'temperature',
  'incident',
  'schedule',
] as const
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number]

const LEAD_KINDS: readonly NotificationKind[] = [
  'stock_out',
  'stock_low',
  'to_order',
  'order_late',
  'task_overdue',
  'temperature',
]

const MODULES: Record<NotificationKind, ModuleKey[]> = {
  stock_out: ['inventory'],
  stock_low: ['inventory'],
  to_order: ['purchasing'],
  order_late: ['purchasing'],
  expiry_soon: ['expiry'],
  expired: ['expiry'],
  task_overdue: ['checklists', 'cleaning', 'mise_en_place'],
  prep_pending: ['mise_en_place'],
  task_assigned: ['mise_en_place'],
  temperature: ['haccp'],
  incident: ['incidents'],
  schedule: ['schedules'],
}

/** Kinds a person can receive in this restaurant (and therefore switch on or off). */
export function kindsFor(role: Role, modules: readonly ModuleKey[]): NotificationKind[] {
  const lead = role === 'admin' || role === 'head_chef'
  return NOTIFICATION_KINDS.filter(
    (k) => (lead || !LEAD_KINDS.includes(k)) && MODULES[k].some((m) => modules.includes(m)),
  )
}

/** Only paths inside the app are followed (the database enforces it too). */
export function safeLink(link: string): string {
  return /^\/(?!\/)[A-Za-z0-9/_?=&.-]*$/.test(link) ? link : '/notifications'
}

/** Local calendar date (YYYY-MM-DD) of an instant in a time zone. */
export function localDate(iso: string | Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date(iso))
}

export type DayGroup = 'today' | 'yesterday' | 'earlier'

/** Groups by the day of the last occurrence, in the restaurant's time zone, keeping the order. */
export function groupByDay<T extends { updated_at: string }>(
  items: readonly T[],
  timeZone: string,
  now = new Date(),
): { group: DayGroup; items: T[] }[] {
  const today = localDate(now, timeZone)
  const yesterdayDate = new Date(`${today}T12:00:00Z`)
  yesterdayDate.setUTCDate(yesterdayDate.getUTCDate() - 1)
  const yesterday = yesterdayDate.toISOString().slice(0, 10)
  const groups: { group: DayGroup; items: T[] }[] = []
  for (const item of items) {
    const d = localDate(item.updated_at, timeZone)
    const group: DayGroup = d === today ? 'today' : d === yesterday ? 'yesterday' : 'earlier'
    const last = groups.at(-1)
    if (last?.group === group) last.items.push(item)
    else groups.push({ group, items: [item] })
  }
  return groups
}

/** Up to three names, as stored by the server; anything else is ignored. */
export function names(data: Record<string, unknown>): string[] {
  const list = data.names
  return Array.isArray(list) ? list.filter((n): n is string => typeof n === 'string') : []
}

export const num = (value: unknown): number => (typeof value === 'number' ? value : 0)
export const str = (value: unknown): string => (typeof value === 'string' ? value : '')
