import type { CorrectiveAction, Equipment, TemperatureRecord } from './api'
import { csvCell as cell } from '@/lib/csv'
import { localParts } from './slots'

export interface CsvLabels {
  date: string
  time: string
  equipment: string
  value: string
  min: string
  max: string
  result: string
  recordedBy: string
  notes: string
  state: string
  correction: string
  action: string
  reviewedBy: string
  reviewNote: string
  recordedLate: string
  superseded: string
  inForce: string
  inRange: string
  outOfRange: string
}

/** More than this between taking a reading and the server receiving it counts as "late". */
const LATE_MS = 5 * 60_000

/**
 * When a reading reached the server long after it was taken (e.g. recorded without connection):
 * local "YYYY-MM-DD HH:MM" of the arrival, or '' if it was on time. Never hidden in the records.
 */
export function recordedLate(
  r: Pick<TemperatureRecord, 'measured_at' | 'created_at'>,
  timeZone: string,
): string {
  if (!r.created_at) return ''
  const arrived = new Date(r.created_at)
  if (arrived.getTime() - new Date(r.measured_at).getTime() <= LATE_MS) return ''
  const p = localParts(arrived, timeZone)
  const hh = String(Math.floor(p.minutes / 60)).padStart(2, '0')
  const mm = String(p.minutes % 60).padStart(2, '0')
  return `${p.date} ${hh}:${mm}`
}

/**
 * APPCC export: every reading of the month (local calendar), oldest first, including superseded
 * ones so corrections stay traceable. UTF-8 with BOM so Excel opens accents correctly.
 */
export function buildCsv(input: {
  month: string
  timeZone: string
  lang: string
  records: TemperatureRecord[]
  actions: CorrectiveAction[]
  equipment: Equipment[]
  names: Map<string, string>
  labels: CsvLabels
}): { csv: string; rows: number } {
  const { labels: l } = input
  const num = (n: number | null) =>
    n === null
      ? ''
      : new Intl.NumberFormat(input.lang, { maximumFractionDigits: 1, useGrouping: false }).format(
          n,
        )
  const eqName = new Map(input.equipment.map((e) => [e.id, e.name]))
  const actionByRoot = new Map(input.actions.map((a) => [a.record_id, a]))
  const corrected = new Set(input.records.map((r) => r.corrects_id).filter(Boolean))
  const who = (id: string | null) => (id ? (input.names.get(id) ?? '') : '')

  const rows = input.records
    .map((r) => ({ r, at: localParts(new Date(r.measured_at), input.timeZone) }))
    .filter((x) => x.at.date.startsWith(input.month))
    .toSorted(
      (a, b) =>
        a.r.measured_at.localeCompare(b.r.measured_at) ||
        a.r.created_at.localeCompare(b.r.created_at),
    )
    .map(({ r, at }) => {
      const action = actionByRoot.get(r.root_id)
      const hh = String(Math.floor(at.minutes / 60)).padStart(2, '0')
      const mm = String(at.minutes % 60).padStart(2, '0')
      const late = recordedLate(r, input.timeZone)
      return [
        at.date,
        `${hh}:${mm}`,
        eqName.get(r.equipment_id) ?? '',
        num(r.value),
        num(r.min_temp),
        num(r.max_temp),
        r.in_range ? l.inRange : l.outOfRange,
        who(r.recorded_by),
        r.notes,
        corrected.has(r.id) ? l.superseded : l.inForce,
        r.correction_reason,
        action?.action,
        action?.status === 'reviewed' ? who(action.reviewed_by) : '',
        action?.review_note,
        late,
      ]
        .map(cell)
        .join(';')
    })

  const header = [
    l.date,
    l.time,
    l.equipment,
    l.value,
    l.min,
    l.max,
    l.result,
    l.recordedBy,
    l.notes,
    l.state,
    l.correction,
    l.action,
    l.reviewedBy,
    l.reviewNote,
    l.recordedLate,
  ]
    .map(cell)
    .join(';')
  return { csv: `﻿${[header, ...rows].join('\r\n')}\r\n`, rows: rows.length }
}
