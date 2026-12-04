import {
  ALLERGENS,
  statusOf,
  type Allergen,
  type AllergenProfile,
  type AllergenStatus,
} from '@/features/allergens/api'

/** An ingredient line, as far as allergens and scaling are concerned. */
export interface Line {
  kind: 'product' | 'subrecipe' | 'text'
  product_id: string | null
  subrecipe_id: string | null
}

export type Declared = Partial<Record<Allergen, Exclude<AllergenStatus, 'pending'>>>

export interface AllergenGraph {
  /** Ingredient lines of each recipe's current version. */
  lines: ReadonlyMap<string, readonly Line[]>
  /** Reviewed allergens of each recipe's current version; absent = not reviewed. */
  reviewed: ReadonlyMap<string, Declared>
  /** The suggestion each reviewer saw (to tell when a review no longer matches its ingredients). */
  basis: ReadonlyMap<string, Partial<Record<Allergen, AllergenStatus>> | null>
  products: ReadonlyMap<string, AllergenProfile>
}

const RANK: Record<AllergenStatus, number> = { free: 0, pending: 1, may_contain: 2, contains: 3 }

/**
 * The most cautious answer wins: any "contains" → contains; else any "may contain"; else any
 * unknown → pending; only when every ingredient is verified free is the result free. Nothing to go
 * on (no ingredients) is pending, never free.
 */
export function combine(statuses: readonly AllergenStatus[]): AllergenStatus {
  if (statuses.length === 0) return 'pending'
  return statuses.reduce((worst, s) => (RANK[s] > RANK[worst] ? s : worst), 'free')
}

export interface Suggestion {
  status: AllergenStatus
  /** Lines that decide the status (what contains it, what may, what is unknown). */
  because: Line[]
}

/**
 * What the ingredients say about each allergen. Sub-recipes count with their reviewed declaration
 * when it still matches their ingredients, otherwise with their own suggestion (recursively). For
 * a group whose ingredients changed since the review, the most cautious of review and suggestion
 * wins: an outdated "free" never hides a new "contains" or an unverified ingredient. A loop in old
 * data is treated as unknown instead of recursing forever.
 */
export function suggestAllergens(
  lines: readonly Line[],
  graph: AllergenGraph,
  visiting: ReadonlySet<string> = new Set(),
): Record<Allergen, Suggestion> {
  const perLine = lines.map((line) => ({ line, statuses: lineStatuses(line, graph, visiting) }))
  return Object.fromEntries(
    ALLERGENS.map((a) => {
      const status = combine(perLine.map((p) => p.statuses[a]))
      const because =
        status === 'free' ? [] : perLine.filter((p) => p.statuses[a] === status).map((p) => p.line)
      return [a, { status, because }]
    }),
  ) as Record<Allergen, Suggestion>
}

const all = (s: AllergenStatus) =>
  Object.fromEntries(ALLERGENS.map((a) => [a, s])) as Record<Allergen, AllergenStatus>

function lineStatuses(
  line: Line,
  graph: AllergenGraph,
  visiting: ReadonlySet<string>,
): Record<Allergen, AllergenStatus> {
  if (line.kind === 'product' && line.product_id) {
    const profile = graph.products.get(line.product_id)
    return Object.fromEntries(ALLERGENS.map((a) => [a, statusOf(profile, a)])) as Record<
      Allergen,
      AllergenStatus
    >
  }
  if (line.kind === 'subrecipe' && line.subrecipe_id) {
    const id = line.subrecipe_id
    const declared = graph.reviewed.get(id)
    if (visiting.has(id)) return all('pending')
    const inner = suggestAllergens(graph.lines.get(id) ?? [], graph, new Set([...visiting, id]))
    if (!declared)
      return Object.fromEntries(ALLERGENS.map((a) => [a, inner[a].status])) as Record<
        Allergen,
        AllergenStatus
      >
    const basis = graph.basis.get(id) ?? null
    return Object.fromEntries(
      ALLERGENS.map((a) => {
        const reviewed = declared[a] ?? 'pending'
        const stale = !basis || (basis[a] ?? 'pending') !== inner[a].status
        return [a, stale ? combine([reviewed, inner[a].status]) : reviewed]
      }),
    ) as Record<Allergen, AllergenStatus>
  }
  // Free-text ingredients ("sal", "agua") are not verified by anyone.
  return all('pending')
}

/** The suggestion as stored with a review (to tell later whether the ingredients changed). */
export const basisOf = (s: Record<Allergen, Suggestion>): Record<Allergen, AllergenStatus> =>
  Object.fromEntries(ALLERGENS.map((a) => [a, s[a].status])) as Record<Allergen, AllergenStatus>

/** Allergens whose suggestion is now different from the one the reviewer saw. */
export function changedSinceReview(
  basis: Partial<Record<Allergen, AllergenStatus>> | null,
  now: Record<Allergen, Suggestion>,
): Allergen[] {
  if (!basis) return []
  return ALLERGENS.filter((a) => (basis[a] ?? 'pending') !== now[a].status)
}

// ---------------------------------------------------------------------------
// Scaling
// ---------------------------------------------------------------------------

export interface UnitLike {
  id: string
  code: string | null
  symbol: string
  dimension: 'mass' | 'volume' | 'count'
  factor_to_si: number | null
}

/** Quantity × factor at full precision (only binary noise removed); rounding is for display only. */
export function scale(quantity: number, factor: number): number {
  return clean(quantity * factor)
}

const clean = (n: number) => Math.round(n * 1e9) / 1e9

/**
 * A readable quantity: 1500 g → 1,5 kg and 0,25 kg → 250 g (only between the system units of the
 * same kind, so the conversion is exact). Anything else keeps its unit.
 */
export function readable(
  value: number,
  unit: UnitLike | undefined,
  byCode: ReadonlyMap<string, UnitLike>,
): { value: number; unit: UnitLike | undefined } {
  if (!unit?.code || unit.factor_to_si === null) return { value, unit }
  const pairs: Record<string, [small: string, big: string]> = {
    g: ['g', 'kg'],
    kg: ['g', 'kg'],
    ml: ['ml', 'l'],
    l: ['ml', 'l'],
  }
  const pair = pairs[unit.code]
  if (!pair) return { value, unit }
  const small = byCode.get(pair[0])
  const big = byCode.get(pair[1])
  if (!small || !big) return { value, unit }
  const base = value * Number(unit.factor_to_si) // in g or ml
  const target = base >= 1000 ? big : small
  return { value: clean(base / Number(target.factor_to_si)), unit: target }
}

/** "1,5", "0,005", "< 0,001" — up to 3 decimals; a tiny non-zero amount is never shown as 0. */
export function formatAmount(value: number, locale?: string): string {
  if (value > 0 && value < 0.001) return `< ${(0.001).toLocaleString(locale)}`
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(value)
}

/** Text for an editable number: "2,5" (never grouped like "10.000", which would read back as 10). */
export const editable = (n: number) => String(n).replace('.', ',')

/** Servings typed by a person: digits with an optional "," or "." and up to 3 decimals. */
export function parseServings(raw: string): number | null {
  const text = raw.trim().replace(',', '.')
  if (!/^\d{1,6}(\.\d{1,3})?$/.test(text)) return null
  const n = Number(text)
  return n > 0 && n <= 100000 ? n : null
}
