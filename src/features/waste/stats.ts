import type { WasteRecord } from './api'

export type Period = 'today' | 'week' | 'month'

export interface UnitInfo {
  id: string
  symbol: string
  dimension: 'mass' | 'volume' | 'count'
  factor_to_si: number | null
}

/** Inclusive local-date range of a period ending today: today, the last 7 days, the last 30. */
export function periodRange(period: Period, today: string): { from: string; to: string } {
  const days = period === 'today' ? 0 : period === 'week' ? 6 : 29
  const d = new Date(`${today}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() - days)
  return { from: d.toISOString().slice(0, 10), to: today }
}

/** A quantity with its unit. Amounts of different kinds are never added together. */
export interface Amount {
  value: number
  symbol: string
}

/**
 * Totals that can honestly be added: masses together (shown in kg), volumes together (in l), and
 * every other unit (boxes, pieces…) only with itself. 300 g + 2 kg = 2,3 kg; 2 kg + 3 boxes stays
 * "2 kg · 3 boxes".
 */
export function totals(
  records: readonly Pick<WasteRecord, 'quantity' | 'unit_id'>[],
  units: ReadonlyMap<string, UnitInfo>,
): Amount[] {
  const sums = new Map<string, Amount>()
  for (const r of records) {
    const unit = units.get(r.unit_id)
    if (!unit) continue
    const convertible =
      (unit.dimension === 'mass' || unit.dimension === 'volume') && unit.factor_to_si !== null
    const key = convertible ? unit.dimension : unit.id
    const symbol = convertible ? (unit.dimension === 'mass' ? 'kg' : 'l') : unit.symbol
    // factor_to_si is relative to g (mass) and ml (volume); totals are shown in kg and l.
    const value = convertible ? (r.quantity * Number(unit.factor_to_si)) / 1000 : r.quantity
    const sum = sums.get(key) ?? { value: 0, symbol }
    sum.value += value
    sums.set(key, sum)
  }
  return [...sums.values()].map((a) => ({ ...a, value: Math.round(a.value * 1000) / 1000 }))
}

export interface Group {
  key: string
  count: number
  amounts: Amount[]
}

/** Records grouped by a key, most frequent first (voided records never count). */
export function groupBy(
  records: readonly WasteRecord[],
  keyOf: (r: WasteRecord) => string,
  units: ReadonlyMap<string, UnitInfo>,
): Group[] {
  const groups = new Map<string, WasteRecord[]>()
  for (const r of records) {
    if (r.voided_at) continue
    const key = keyOf(r)
    groups.set(key, [...(groups.get(key) ?? []), r])
  }
  return [...groups.entries()]
    .map(([key, rows]) => ({ key, count: rows.length, amounts: totals(rows, units) }))
    .toSorted((a, b) => b.count - a.count || a.key.localeCompare(b.key))
}

/** Product id, or the folded name of a preparation (so "Salsa " and "salsa" are one line). */
export const subjectKey = (r: Pick<WasteRecord, 'product_id' | 'item_name'>) =>
  r.product_id ? `p:${r.product_id}` : `n:${(r.item_name ?? '').trim().toLocaleLowerCase()}`

/** "1,005" → 1.005; anything else than digits with up to 3 decimals → NaN (checked on the text). */
export const parseQuantity = (raw: string) => {
  const text = raw.trim().replace(',', '.')
  return /^\d{1,6}(\.\d{1,3})?$/.test(text) ? Number(text) : Number.NaN
}
