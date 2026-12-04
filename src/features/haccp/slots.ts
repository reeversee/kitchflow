import type { Equipment, TemperatureRecord } from './api'

/**
 * Scheduled temperature checks for today, computed from equipment `check_times` and readings.
 *
 * Each scheduled time owns a window of the local day: from halfway after the previous check (or
 * two hours before the first one) to halfway before the next (or midnight). A reading inside the
 * window fulfils the check. States:
 *   upcoming — the window has not started yet
 *   due      — within the window, up to 60 min after the scheduled time
 *   late     — more than 60 min after the scheduled time, window still open
 *   missed   — the window is over without a reading
 *   done     — a reading exists (it may be out of range: see `record.in_range`)
 */
export type SlotState = 'upcoming' | 'due' | 'late' | 'missed' | 'done'

export interface Slot {
  /** "HH:MM" */
  time: string
  state: SlotState
  record: TemperatureRecord | null
}

const LEAD_MINUTES = 120
const GRACE_MINUTES = 60

const partsFormatter = new Map<string, Intl.DateTimeFormat>()
function formatter(timeZone: string) {
  let f = partsFormatter.get(timeZone)
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
    partsFormatter.set(timeZone, f)
  }
  return f
}

/** Local date ("YYYY-MM-DD") and minutes since local midnight of an instant. */
export function localParts(instant: Date, timeZone: string): { date: string; minutes: number } {
  const parts = Object.fromEntries(
    formatter(timeZone)
      .formatToParts(instant)
      .map((p) => [p.type, p.value]),
  )
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  }
}

function toMinutes(time: string): number {
  const [h, m] = time.split(':').map(Number) as [number, number]
  return h * 60 + m
}

/** Records still in force: those no later record corrects. */
export function effectiveRecords(records: readonly TemperatureRecord[]): TemperatureRecord[] {
  const corrected = new Set(records.map((r) => r.corrects_id).filter(Boolean))
  return records.filter((r) => !corrected.has(r.id))
}

export function computeSlots(
  equipment: Pick<Equipment, 'id' | 'check_times'>,
  records: readonly TemperatureRecord[],
  now: Date,
  timeZone: string,
): Slot[] {
  const today = localParts(now, timeZone)
  // Defensive: ignore malformed entries instead of breaking the whole screen.
  const valid = (equipment.check_times ?? []).filter(
    (t): t is string => typeof t === 'string' && /^\d{2}:\d{2}/.test(t),
  )
  const times = [...new Set(valid.map((t) => t.slice(0, 5)))].toSorted()
  const mins = times.map(toMinutes)
  const todays = effectiveRecords(records.filter((r) => r.equipment_id === equipment.id))
    .map((r) => ({ r, at: localParts(new Date(r.measured_at), timeZone) }))
    .filter((x) => x.at.date === today.date)

  return times.map((time, i) => {
    const at = mins[i]!
    const start = i === 0 ? Math.max(0, at - LEAD_MINUTES) : Math.floor((mins[i - 1]! + at) / 2)
    const end = i === mins.length - 1 ? 24 * 60 : Math.floor((at + mins[i + 1]!) / 2)
    const inWindow = todays
      .filter((x) => x.at.minutes >= start && x.at.minutes < end)
      .toSorted((a, b) => b.r.measured_at.localeCompare(a.r.measured_at))
    const record = inWindow[0]?.r ?? null
    let state: SlotState
    if (record) state = 'done'
    else if (today.minutes < start) state = 'upcoming'
    else if (today.minutes >= end) state = 'missed'
    else if (today.minutes >= at + GRACE_MINUTES) state = 'late'
    else state = 'due'
    return { time, state, record }
  })
}

/** Most recent reading in force for a piece of equipment (any day), if loaded. */
export function lastReading(
  equipmentId: string,
  records: readonly TemperatureRecord[],
): TemperatureRecord | null {
  return (
    effectiveRecords(records.filter((r) => r.equipment_id === equipmentId)).toSorted((a, b) =>
      b.measured_at.localeCompare(a.measured_at),
    )[0] ?? null
  )
}

export function isInRange(value: number, min: number | null, max: number | null): boolean {
  return (min === null || value >= min) && (max === null || value <= max)
}

/**
 * Parses a typed temperature: comma or dot, optional minus sign (also the Unicode minus), one
 * decimal at most. Returns null when invalid.
 */
export function parseTemperature(raw: string): number | null {
  const s = raw.trim().replace(/\s/g, '').replace('−', '-').replace(',', '.')
  if (!/^-?\d{1,3}(\.\d)?$/.test(s)) return null
  const n = Number(s)
  return n >= -60 && n <= 120 ? n : null
}

export function formatTemp(value: number, lang: string): string {
  return `${new Intl.NumberFormat(lang, { maximumFractionDigits: 1, minimumFractionDigits: 1 }).format(value)} °C`
}

export function formatRange(min: number | null, max: number | null, lang: string): string {
  const f = (n: number) => new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(n)
  if (min !== null && max !== null) return `${f(min)} – ${f(max)} °C`
  if (max !== null) return `≤ ${f(max)} °C`
  return `≥ ${f(min!)} °C`
}
