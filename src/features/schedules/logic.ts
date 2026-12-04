/** Calendar and shift arithmetic for schedules. Dates are 'YYYY-MM-DD' in the restaurant's zone. */

export type EntryKind = 'shift' | 'day_off' | 'vacation' | 'absence'

export interface ShiftShape {
  start_time: string | null
  end_time: string | null
  start_time_2: string | null
  end_time_2: string | null
  break_minutes: number
}

const atNoon = (date: string) => new Date(`${date}T12:00:00Z`)

export function addDays(date: string, days: number): string {
  const d = atNoon(date)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** Monday of the date's week (ISO weeks, as the database). */
export function weekStartOf(date: string): string {
  const dow = (atNoon(date).getUTCDay() + 6) % 7 // 0 = Monday
  return addDays(date, -dow)
}

export const weekDays = (weekStart: string) =>
  Array.from({ length: 7 }, (_, i) => addDays(weekStart, i))

/** Weeks (Monday first) covering a month 'YYYY-MM', with days outside the month included. */
export function monthGrid(month: string): string[][] {
  const first = `${month}-01`
  const start = weekStartOf(first)
  const weeks: string[][] = []
  for (let w = start; w.slice(0, 7) <= month || weeks.length === 0; w = addDays(w, 7)) {
    weeks.push(weekDays(w))
    if (weeks.length > 6) break
  }
  return weeks
}

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number]
  const d = new Date(Date.UTC(y, m - 1 + n, 1))
  return d.toISOString().slice(0, 7)
}

/** '08:00:00' or '08:00' → minutes after midnight. */
export const toMinutes = (time: string) => {
  const [h, m] = time.split(':').map(Number) as [number, number]
  return h * 60 + m
}

export const hhmm = (time: string | null) => (time ? time.slice(0, 5) : '')

/**
 * Wall-clock minutes of a shift (the database's private.shift_minutes): an end not after the start
 * is the next day; a second part may start after midnight; parts never overlap; at most 24 h.
 * NULL for an invalid shape.
 */
export function shiftMinutes(s: Omit<ShiftShape, 'break_minutes'>): number | null {
  if (!s.start_time || !s.end_time || s.start_time.slice(0, 5) === s.end_time.slice(0, 5))
    return null
  if (Boolean(s.start_time_2) !== Boolean(s.end_time_2)) return null
  const a = toMinutes(s.start_time)
  let b = toMinutes(s.end_time)
  if (b <= a) b += 1440
  if (!s.start_time_2 || !s.end_time_2) return b - a
  if (s.start_time_2.slice(0, 5) === s.end_time_2.slice(0, 5)) return null
  let c = toMinutes(s.start_time_2)
  let d = toMinutes(s.end_time_2)
  if (c < a) c += 1440
  if (c < b) return null
  while (d <= c) d += 1440
  if (d - a > 1440) return null
  return b - a + (d - c)
}

/** Offset of a time zone at an instant, in ms (local = UTC + offset). */
function offsetAt(instant: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(instant))
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value)
  const asUtc = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour'),
    get('minute'),
    get('second'),
  )
  return asUtc - instant
}

/** The instant of a wall-clock time in a zone (a time skipped by a clock change moves forward). */
export function zonedInstant(date: string, minutes: number, timeZone: string): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  const wall = Date.UTC(y, m - 1, d) + minutes * 60_000
  let instant = wall - offsetAt(wall, timeZone)
  instant = wall - offsetAt(instant, timeZone)
  return instant
}

export interface Segment {
  start: number
  end: number
}

/** Real instants of each part of a shift that starts on `date`. */
export function shiftSegments(date: string, s: ShiftShape, timeZone: string): Segment[] {
  if (shiftMinutes(s) === null) return []
  const a = toMinutes(s.start_time!)
  let b = toMinutes(s.end_time!)
  if (b <= a) b += 1440
  const parts: [number, number][] = [[a, b]]
  if (s.start_time_2 && s.end_time_2) {
    let c = toMinutes(s.start_time_2)
    let d = toMinutes(s.end_time_2)
    if (c < a) c += 1440
    while (d <= c) d += 1440
    parts.push([c, d])
  }
  return parts.map(([from, to]) => ({
    start: zonedInstant(date, from, timeZone),
    end: zonedInstant(date, to, timeZone),
  }))
}

/**
 * Minutes actually worked (real elapsed time minus the break): a night shift over the spring clock
 * change is an hour shorter than its wall-clock times say, and over the autumn one an hour longer.
 */
export function workedMinutes(date: string, s: ShiftShape, timeZone: string): number {
  const total = shiftSegments(date, s, timeZone).reduce((sum, p) => sum + (p.end - p.start), 0)
  return Math.max(0, Math.round(total / 60_000) - s.break_minutes)
}

/** "7 h 30 min", "8 h", "45 min". */
export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  if (h === 0) return `${m} min`
  return m === 0 ? `${h} h` : `${h} h ${m} min`
}

/** "08:00–16:00", "11:00–15:00 · 19:00–23:30", "22:00–06:00 (+1)". */
export function describeShift(s: ShiftShape): string {
  const a = toMinutes(s.start_time ?? '00:00')
  const part = (from: string | null, to: string | null, base: number) => {
    if (!from || !to) return ''
    let start = toMinutes(from)
    if (start < base) start += 1440
    let end = toMinutes(to)
    while (end <= start) end += 1440
    return `${hhmm(from)}–${hhmm(to)}${end > 1440 ? ' (+1)' : ''}`
  }
  return [part(s.start_time, s.end_time, a), part(s.start_time_2, s.end_time_2, a)]
    .filter(Boolean)
    .join(' · ')
}

export interface DatedShift extends ShiftShape {
  work_date: string
  kind: EntryKind
}

/**
 * Consecutive working days with less than `hours` of rest between the end of one shift and the
 * start of the next (an advisory check for the planner, not a legal assessment).
 */
export function shortRests(
  entries: readonly DatedShift[],
  timeZone: string,
  hours = 12,
): { from: string; to: string; restMinutes: number }[] {
  const shifts = entries
    .filter((e) => e.kind === 'shift')
    .map((e) => ({ date: e.work_date, segments: shiftSegments(e.work_date, e, timeZone) }))
    .filter((e) => e.segments.length > 0)
    .toSorted((x, y) => x.date.localeCompare(y.date))
  const found: { from: string; to: string; restMinutes: number }[] = []
  for (let i = 1; i < shifts.length; i++) {
    const prev = shifts[i - 1]!
    const next = shifts[i]!
    if (addDays(prev.date, 1) !== next.date) continue
    const rest = Math.round((next.segments[0]!.start - prev.segments.at(-1)!.end) / 60_000)
    if (rest < hours * 60) found.push({ from: prev.date, to: next.date, restMinutes: rest })
  }
  return found
}
