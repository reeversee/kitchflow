import type { StockStatus, Unit } from './types'

/** Order used for sorting and the one-tap cycle in quick mode. */
export const STATUS_PRIORITY: Record<StockStatus, number> = { out: 0, low: 1, unknown: 2, ok: 3 }

/** One tap moves to the next state: sufficient → running low → out → sufficient. */
export function nextQuickStatus(current: StockStatus): StockStatus {
  switch (current) {
    case 'ok':
      return 'low'
    case 'low':
      return 'out'
    case 'out':
      return 'ok'
    default:
      return 'ok'
  }
}

/** Products needing attention: out of stock or running low. */
export function needsAttention(status: StockStatus): boolean {
  return status === 'out' || status === 'low'
}

/** PostgREST returns numeric as JSON numbers, but be defensive (strings, nulls). */
export function toNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) ? n : null
}

/**
 * Rounds to at most 3 decimals (DB precision) without floating noise. Never rounds a non-zero
 * quantity to 0 for display: tiny amounts show as "<0,001".
 */
export function roundQty(value: number): number {
  return Math.round(value * 1000) / 1000
}

export function formatQuantity(
  value: number | null,
  unit: Pick<Unit, 'symbol'> | undefined,
  locale: string,
): string {
  if (value === null) return '—'
  const rounded = roundQty(value)
  if (rounded === 0 && value > 0)
    return `<${(0.001).toLocaleString(locale)} ${unit?.symbol ?? ''}`.trim()
  const text = rounded.toLocaleString(locale, { maximumFractionDigits: 3 })
  return unit ? `${text} ${unit.symbol}` : text
}

/**
 * Converts between units of the same physical dimension (kg↔g, l↔ml). Returns null when the
 * conversion is not physically meaningful (count units, or mixing mass and volume) — never guesses.
 */
export function convertQuantity(value: number, from: Unit, to: Unit): number | null {
  if (from.id === to.id) return value
  if (from.dimension !== to.dimension || from.dimension === 'count') return null
  if (!from.factor_to_si || !to.factor_to_si) return null
  return roundQty((value * from.factor_to_si) / to.factor_to_si)
}

/** Parses user input like "1,5" or "2.25"; rejects negatives, NaN and >3 decimals precision loss. */
export function parseQuantityInput(raw: string, allowDecimals: boolean): number | null {
  const normalized = raw.trim().replace(/\s/g, '').replace(',', '.')
  if (!/^\d{0,6}(\.\d{0,3})?$/.test(normalized) || normalized === '' || normalized === '.')
    return null
  const n = Number(normalized)
  if (!Number.isFinite(n) || n < 0) return null
  if (!allowDecimals && !Number.isInteger(n)) return null
  return n
}

/** Suggested purchase in base units to reach the target (or min) level. Null if no target set. */
export function suggestedPurchase(
  quantity: number,
  min: number | null,
  target: number | null,
): number | null {
  const goal = target ?? min
  if (goal === null) return null
  const missing = roundQty(goal - quantity)
  return missing > 0 ? missing : 0
}
