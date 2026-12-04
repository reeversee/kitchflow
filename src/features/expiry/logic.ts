/**
 * Expiry rules, kept pure so they can be unit-tested. Dates are calendar dates ("YYYY-MM-DD")
 * in the restaurant's local time; the app never computes a shelf life, it only compares the
 * dates people entered.
 */

export type DateType = 'use_by' | 'best_before'

/**
 * - expired: use-by date passed → must not be used (withdraw).
 * - past_best: best-before date passed → quality may be lower; a person decides.
 * - today / soon: last day, or within SOON_DAYS.
 */
export type ExpiryState = 'expired' | 'past_best' | 'today' | 'soon' | 'ok'

export const SOON_DAYS = 2

/** Whole calendar days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  const ms = Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)
  return Math.round(ms / 86_400_000)
}

export function expiryState(lot: { expiry_date: string; date_type: DateType }, today: string) {
  const days = daysBetween(today, lot.expiry_date)
  const state: ExpiryState =
    days < 0
      ? lot.date_type === 'use_by'
        ? 'expired'
        : 'past_best'
      : days === 0
        ? 'today'
        : days <= SOON_DAYS
          ? 'soon'
          : 'ok'
  return { state, days }
}

/** States that need someone to look at the lot today. */
export function needsAttention(state: ExpiryState): boolean {
  return state !== 'ok'
}

const URGENCY: Record<ExpiryState, number> = { expired: 0, today: 1, past_best: 2, soon: 3, ok: 4 }

interface Sortable {
  id: string
  expiry_date: string
  date_type: DateType
  created_at: string
}

/** FEFO: first expired, first out. On the same date, use-by before best-before. */
export function sortFefo<T extends Sortable>(lots: readonly T[]): T[] {
  return lots.toSorted(
    (a, b) =>
      a.expiry_date.localeCompare(b.expiry_date) ||
      (a.date_type === b.date_type ? 0 : a.date_type === 'use_by' ? -1 : 1) ||
      a.created_at.localeCompare(b.created_at) ||
      a.id.localeCompare(b.id),
  )
}

/** Attention list: most urgent first, then FEFO. */
export function sortByUrgency<T extends Sortable>(lots: readonly T[], today: string): T[] {
  return sortFefo(lots).toSorted(
    (a, b) => URGENCY[expiryState(a, today).state] - URGENCY[expiryState(b, today).state],
  )
}

/**
 * Ids of the lot to use first for each product/preparation that has several usable lots
 * (FEFO). Lots that must not be used (use-by passed) are never suggested.
 */
export function useFirstIds<
  T extends Sortable & { product_id: string | null; item_name: string | null },
>(lots: readonly T[], today: string): Set<string> {
  const groups = new Map<string, T[]>()
  for (const lot of lots) {
    if (expiryState(lot, today).state === 'expired') continue
    const key = lot.product_id ?? `prep:${(lot.item_name ?? '').trim().toLowerCase()}`
    groups.set(key, [...(groups.get(key) ?? []), lot])
  }
  const ids = new Set<string>()
  for (const group of groups.values()) {
    if (group.length > 1) ids.add(sortFefo(group)[0]!.id)
  }
  return ids
}
