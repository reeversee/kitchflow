import type { Route } from '@playwright/test'

/**
 * Stateful fake of staff schedules — response shapes plus the visibility rules the UI depends on
 * (drafts only for leads, "own" visibility). The real rules are tested in SQL (PGlite).
 */
export interface SchedulesState {
  people: { user_id: string; name: string }[]
  entries: Entry[]
  weeks: Week[]
  templates: Record<string, unknown>[]
  visibility: 'own' | 'team'
  notices: Notice[]
  /** Revision at which each cell (user|date) was last emptied. */
  cleared: Map<string, number>
  /** Copy receipts: operation id → days copied. */
  copies: Map<string, number>
  /** Answer the next entry save with stale_version (another lead edited the day meanwhile). */
  staleNextSave?: boolean
}

interface Entry {
  id: string
  user_id: string
  work_date: string
  week_start: string
  kind: string
  start_time: string | null
  end_time: string | null
  start_time_2: string | null
  end_time_2: string | null
  break_minutes: number
  template_id: string | null
  station: string | null
  note: string | null
  revision: number
  updated_at: string
}

interface Week {
  week_start: string
  published_at: string | null
  published_by: string | null
  revision: number
}

interface Notice {
  id: string
  user_id: string
  week_start: string
  work_date: string | null
  kind: 'published' | 'changed'
  created_at: string
  seen_at: string | null
}

export const ADMIN_ID = '00000000-0000-4000-8000-000000000001'
export const COOK_ID = '00000000-0000-4000-8000-000000000003'
export const ANA_ID = 'u2'

const atNoon = (date: string) => new Date(`${date}T12:00:00Z`)
export const addDays = (date: string, days: number) => {
  const d = atNoon(date)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}
export const weekStartOf = (date: string) => addDays(date, -((atNoon(date).getUTCDay() + 6) % 7))
/** Today in the restaurant's zone, as the app computes it. */
export const canaryToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Atlantic/Canary' }).format(new Date())

let seq = 0
const id = (prefix: string) => `${prefix}-${++seq}`

const entry = (
  user_id: string,
  work_date: string,
  kind: string,
  times: [string, string] | null,
  extra: Partial<Entry> = {},
): Entry => ({
  id: id('e'),
  user_id,
  work_date,
  week_start: weekStartOf(work_date),
  kind,
  start_time: times ? `${times[0]}:00` : null,
  end_time: times ? `${times[1]}:00` : null,
  start_time_2: null,
  end_time_2: null,
  break_minutes: 0,
  template_id: null,
  station: null,
  note: null,
  revision: 1,
  updated_at: new Date().toISOString(),
  ...extra,
})

/** This week published (a split shift, a night shift, days off), next week empty. */
export function demoSchedules(): SchedulesState {
  const week = weekStartOf(canaryToday())
  const d = (i: number) => addDays(week, i)
  const entries: Entry[] = []
  for (let i = 0; i < 7; i++) {
    // Marco: off Monday and Sunday; Friday's night shift leaves only 6 h before Saturday.
    entries.push(
      i === 0 || i === 6
        ? entry(ADMIN_ID, d(i), 'day_off', null)
        : i === 4
          ? entry(ADMIN_ID, d(i), 'shift', ['20:00', '04:00'], { station: 'Cierre' })
          : entry(ADMIN_ID, d(i), 'shift', ['10:00', '18:00'], { break_minutes: 30 }),
    )
    // Lucía: split shifts Mon–Fri, off at the weekend.
    entries.push(
      i < 5
        ? entry(COOK_ID, d(i), 'shift', ['11:00', '15:00'], {
            start_time_2: '19:00:00',
            end_time_2: '23:30:00',
            station: 'Cuarto frío',
          })
        : entry(COOK_ID, d(i), 'day_off', null),
    )
    // Ana: mornings, a closing night on Saturday, off on Sunday.
    entries.push(
      i < 5
        ? entry(ANA_ID, d(i), 'shift', ['07:00', '15:00'], { break_minutes: 30 })
        : i === 5
          ? entry(ANA_ID, d(i), 'shift', ['18:00', '02:00'], { station: 'Pase' })
          : entry(ANA_ID, d(i), 'vacation', null),
    )
  }
  return {
    people: [
      { user_id: ADMIN_ID, name: 'Marco Admin' },
      { user_id: ANA_ID, name: 'Ana Jefa' },
      { user_id: COOK_ID, name: 'Lucía Cocinera' },
    ],
    entries,
    weeks: [
      {
        week_start: week,
        published_at: new Date(Date.now() - 2 * 864e5).toISOString(),
        published_by: ADMIN_ID,
        revision: 14,
      },
    ],
    templates: [
      {
        id: 'tpl-1',
        name: 'Mañana',
        start_time: '07:00:00',
        end_time: '15:00:00',
        start_time_2: null,
        end_time_2: null,
        break_minutes: 30,
        sort_order: 1,
        archived_at: null,
      },
      {
        id: 'tpl-2',
        name: 'Partido',
        start_time: '11:00:00',
        end_time: '15:00:00',
        start_time_2: '19:00:00',
        end_time_2: '23:30:00',
        break_minutes: 0,
        sort_order: 2,
        archived_at: null,
      },
    ],
    visibility: 'team',
    notices: [],
    cleared: new Map(),
    copies: new Map(),
  }
}

const time = (v: unknown) => (v ? `${String(v).slice(0, 5)}:00` : null)
const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
const rpcError = (route: Route, message: string, code = '22023') =>
  json(route, { code, message, details: null, hint: null }, 400)
const eq = (url: URL, key: string) => url.searchParams.get(key)?.replace(/^eq\./, '') ?? null
const range = (url: URL, key: string) => {
  const values = url.searchParams.getAll(key)
  const gte = values.find((v) => v.startsWith('gte.'))?.slice(4) ?? '0000-01-01'
  const lte = values.find((v) => v.startsWith('lte.'))?.slice(4) ?? '9999-12-31'
  return (x: string) => x >= gte && x <= lte
}

export async function handleSchedules(
  route: Route,
  s: SchedulesState,
  userId: string,
  lead: boolean,
): Promise<boolean> {
  const req = route.request()
  const url = new URL(req.url())
  const path = url.pathname
  const body = req.postDataJSON?.() as Record<string, unknown> | null
  const single = (req.headers()['accept'] ?? '').includes('vnd.pgrst.object')
  const week = (start: string) => s.weeks.find((w) => w.week_start === start)
  const ensureWeek = (start: string) => {
    let w = week(start)
    if (!w) {
      w = { week_start: start, published_at: null, published_by: null, revision: 0 }
      s.weeks.push(w)
    }
    return w
  }
  const notify = (
    user: string,
    weekStart: string,
    workDate: string | null,
    kind: Notice['kind'],
  ) => {
    if (user === userId) return
    if (
      s.notices.some(
        (n) =>
          n.user_id === user &&
          n.week_start === weekStart &&
          !n.seen_at &&
          n.work_date === workDate,
      )
    )
      return
    s.notices.push({
      id: id('n'),
      user_id: user,
      week_start: weekStart,
      work_date: workDate,
      kind,
      created_at: new Date().toISOString(),
      seen_at: null,
    })
  }

  // Colleague names for the people in the schedule; anything else falls through.
  if (path === '/rest/v1/profiles') {
    const ids = (url.searchParams.get('id') ?? '').replace(/^in\.\(|\)$/g, '').split(',')
    const found = s.people.filter((p) => ids.includes(p.user_id))
    if (found.length === 0) return false
    return (
      json(
        route,
        found.map((p) => ({ id: p.user_id, display_name: p.name })),
      ),
      true
    )
  }

  if (path === '/rest/v1/schedule_entries') {
    const within = range(url, 'work_date')
    const rows = s.entries
      .filter((e) => within(e.work_date))
      .filter(
        (e) =>
          lead ||
          (Boolean(week(e.week_start)?.published_at) &&
            (e.user_id === userId || s.visibility === 'team')),
      )
      .toSorted((a, b) => a.work_date.localeCompare(b.work_date) || a.id.localeCompare(b.id))
    return (json(route, rows), true)
  }
  if (path === '/rest/v1/schedule_weeks') {
    const within = range(url, 'week_start')
    return (
      json(
        route,
        s.weeks.filter((w) => within(w.week_start)),
      ),
      true
    )
  }
  if (path === '/rest/v1/schedule_settings') {
    const row = { visibility: s.visibility }
    return (json(route, single ? row : [row]), true)
  }
  if (path === '/rest/v1/schedule_notices') {
    return (
      json(
        route,
        s.notices
          .filter((n) => n.user_id === userId && !n.seen_at)
          .toSorted((a, b) => b.created_at.localeCompare(a.created_at)),
      ),
      true
    )
  }
  if (path === '/rest/v1/shift_templates') {
    if (req.method() === 'GET')
      return (
        json(
          route,
          s.templates.toSorted((a, b) => (a.sort_order as number) - (b.sort_order as number)),
        ),
        true
      )
    if (req.method() === 'POST') {
      const row = { id: id('tpl'), archived_at: null, ...body }
      s.templates.push(row)
      return (json(route, [{ id: row.id }], 201), true)
    }
    if (req.method() === 'PATCH') {
      const t = s.templates.find((x) => x.id === eq(url, 'id'))
      if (!t) return (json(route, []), true)
      Object.assign(t, body)
      return (json(route, [{ id: t.id }]), true)
    }
  }

  if (path === '/rest/v1/rpc/set_schedule_entry') {
    const user = body?.p_user_id as string
    const date = body?.p_work_date as string
    const next = body?.p_entry as Record<string, unknown> | null
    const current = s.entries.find((e) => e.user_id === user && e.work_date === date)
    if (s.staleNextSave) {
      s.staleNextSave = false
      return (rpcError(route, 'stale_version', '40001'), true)
    }
    // Token: the entry's revision, or minus the week revision seen for an empty cell.
    const expected = body?.p_expected_revision as number
    const weekStart = weekStartOf(date)
    const cleared = s.cleared.get(`${user}|${date}`) ?? 0
    if (current ? expected !== current.revision : expected > 0 || cleared > -expected)
      return (rpcError(route, 'stale_version', '40001'), true)
    const w = ensureWeek(weekStart)
    w.revision++
    s.entries = s.entries.filter((e) => e !== current)
    if (next?.kind) {
      s.entries.push({
        ...entry(user, date, next.kind as string, null),
        start_time: time(next.start_time),
        end_time: time(next.end_time),
        start_time_2: time(next.start_time_2),
        end_time_2: time(next.end_time_2),
        break_minutes: Number(next.break_minutes ?? 0),
        template_id: (next.template_id as string | null) ?? null,
        station: (next.station as string | null) ?? null,
        note: (next.note as string | null) ?? null,
        revision: w.revision,
      })
    } else s.cleared.set(`${user}|${date}`, w.revision)
    if (w.published_at) notify(user, weekStart, date, 'changed')
    return (json(route, next?.kind ? w.revision : -w.revision), true)
  }
  if (path === '/rest/v1/rpc/copy_schedule_week') {
    const from = body?.p_from as string
    const to = body?.p_to as string
    const w = ensureWeek(to)
    const source = s.entries.filter((e) => e.week_start === from)
    const receipt = s.copies.get(body?.p_operation_id as string)
    if (receipt) return (json(route, receipt), true)
    if (s.entries.some((e) => e.week_start === to)) return (rpcError(route, 'week_not_empty'), true)
    w.revision++
    s.copies.set(body?.p_operation_id as string, source.length)
    for (const e of source) {
      const offset = Math.round((atNoon(e.work_date).getTime() - atNoon(from).getTime()) / 864e5)
      s.entries.push({
        ...e,
        id: id('e'),
        work_date: addDays(to, offset),
        week_start: to,
        revision: w.revision,
      })
    }
    return (json(route, source.length), true)
  }
  if (path === '/rest/v1/rpc/publish_schedule_week') {
    const start = body?.p_week_start as string
    const w = ensureWeek(start)
    if (!w.published_at) {
      w.published_at = new Date().toISOString()
      w.published_by = userId
      for (const user of new Set(
        s.entries.filter((e) => e.week_start === start).map((e) => e.user_id),
      ))
        notify(user, start, null, 'published')
    }
    return (json(route, w.published_at), true)
  }
  if (path === '/rest/v1/rpc/set_schedule_visibility') {
    s.visibility = body?.p_visibility as 'own' | 'team'
    return (json(route, null), true)
  }
  if (path === '/rest/v1/rpc/ack_schedule_notices') {
    for (const n of s.notices) if (n.user_id === userId) n.seen_at = new Date().toISOString()
    return (json(route, null), true)
  }
  return false
}
