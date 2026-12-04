import { describe, expect, it } from 'vitest'
import type { AllergenProfile } from '@/features/allergens/api'
import {
  changedSinceReview,
  editable,
  parseServings,
  combine,
  formatAmount,
  readable,
  scale,
  suggestAllergens,
  basisOf,
  type AllergenGraph,
  type Line,
  type UnitLike,
} from './logic'

const profile = (statuses: AllergenProfile['statuses']): AllergenProfile => ({
  product_id: 'x',
  verified_by: 'u',
  verified_at: '2026-12-06T10:00:00Z',
  notes: null,
  version: 1,
  statuses,
})
const product = (id: string): Line => ({ kind: 'product', product_id: id, subrecipe_id: null })
const subrecipe = (id: string): Line => ({ kind: 'subrecipe', product_id: null, subrecipe_id: id })
const text: Line = { kind: 'text', product_id: null, subrecipe_id: null }

const allFree = (extra: AllergenProfile['statuses'] = {}) =>
  profile({
    gluten: 'free',
    crustaceans: 'free',
    eggs: 'free',
    fish: 'free',
    peanuts: 'free',
    soybeans: 'free',
    milk: 'free',
    nuts: 'free',
    celery: 'free',
    mustard: 'free',
    sesame: 'free',
    sulphites: 'free',
    lupin: 'free',
    molluscs: 'free',
    ...extra,
  })

const graph = (g: Partial<AllergenGraph>): AllergenGraph => ({
  lines: new Map(),
  reviewed: new Map(),
  basis: new Map(),
  products: new Map(),
  ...g,
})

describe('allergen suggestion', () => {
  it('the most cautious answer wins; nothing known is pending, never free', () => {
    expect(combine([])).toBe('pending')
    expect(combine(['free', 'free'])).toBe('free')
    expect(combine(['free', 'pending'])).toBe('pending')
    expect(combine(['pending', 'may_contain'])).toBe('may_contain')
    expect(combine(['may_contain', 'contains', 'free'])).toBe('contains')
  })

  it('uses verified products; unverified products and free text keep it pending', () => {
    const g = graph({
      products: new Map([
        ['butter', allFree({ milk: 'contains' })],
        ['flour', allFree({ gluten: 'contains', eggs: 'may_contain' })],
      ]),
    })
    const s = suggestAllergens([product('butter'), product('flour')], g)
    expect(s.milk).toEqual({ status: 'contains', because: [product('butter')] })
    expect(s.eggs.status).toBe('may_contain')
    expect(s.fish).toEqual({ status: 'free', because: [] })
    // An unverified product, or "sal" typed as text, means nobody checked: pending.
    expect(suggestAllergens([product('butter'), product('unknown')], g).fish.status).toBe('pending')
    expect(suggestAllergens([product('butter'), text], g).fish.status).toBe('pending')
  })

  it('sub-recipes count with their review, or with their own suggestion when not reviewed', () => {
    const g = graph({
      products: new Map([['egg', allFree({ eggs: 'contains' })]]),
      lines: new Map([
        ['mayo', [product('egg')]],
        ['reviewed', [product('egg')]],
      ]),
      reviewed: new Map([['reviewed', { eggs: 'contains', mustard: 'may_contain' }]]),
    })
    expect(suggestAllergens([subrecipe('mayo')], g).eggs.status).toBe('contains')
    expect(suggestAllergens([subrecipe('mayo')], g).fish.status).toBe('free')
    // The review is what counts (it may add traces the products do not show)…
    const s = suggestAllergens([subrecipe('reviewed')], g)
    expect(s.mustard.status).toBe('may_contain')
    // …and what it leaves unanswered stays pending.
    expect(s.fish.status).toBe('pending')
  })

  it('an outdated sub-recipe review never hides what its ingredients now contain', () => {
    // The sub-recipe was reviewed "milk free" when its cream was verified milk-free…
    const reviewedWhen = graph({
      products: new Map([['cream', allFree()]]),
      lines: new Map([['sauce', [product('cream')]]]),
    })
    const basis = basisOf(suggestAllergens([product('cream')], reviewedWhen))
    const g = graph({
      // …and later the cream's sheet says it contains milk.
      products: new Map([['cream', allFree({ milk: 'contains' })]]),
      lines: new Map([['sauce', [product('cream')]]]),
      reviewed: new Map([['sauce', { milk: 'free', fish: 'free' }]]),
      basis: new Map([['sauce', basis]]),
    })
    const parent = suggestAllergens([subrecipe('sauce')], g)
    expect(parent.milk.status).toBe('contains')
    // Groups whose ingredients did not change keep the human review.
    expect(parent.fish.status).toBe('free')
    // So a parent reviewed with the old answer is flagged.
    expect(changedSinceReview({ ...basisOf(parent), milk: 'free' }, parent)).toEqual(['milk'])
    // A review with no recorded basis cannot be trusted over the ingredients.
    const noBasis = graph({ ...g, basis: new Map([['sauce', null]]) })
    expect(suggestAllergens([subrecipe('sauce')], noBasis).milk.status).toBe('contains')
  })

  it('a loop in old data never recurses forever', () => {
    const g = graph({
      lines: new Map([
        ['a', [subrecipe('b')]],
        ['b', [subrecipe('a')]],
      ]),
    })
    expect(suggestAllergens([subrecipe('a')], g).milk.status).toBe('pending')
  })

  it('tells which allergens changed since the review', () => {
    const g = graph({ products: new Map([['butter', allFree({ milk: 'contains' })]]) })
    const now = suggestAllergens([product('butter')], g)
    expect(changedSinceReview(basisOf(now), now)).toEqual([])
    expect(changedSinceReview({ ...basisOf(now), milk: 'free' }, now)).toEqual(['milk'])
    expect(changedSinceReview(null, now)).toEqual([])
  })
})

describe('scaling', () => {
  const g: UnitLike = { id: 'g', code: 'g', symbol: 'g', dimension: 'mass', factor_to_si: 1 }
  const kg: UnitLike = { id: 'kg', code: 'kg', symbol: 'kg', dimension: 'mass', factor_to_si: 1000 }
  const ml: UnitLike = { id: 'ml', code: 'ml', symbol: 'ml', dimension: 'volume', factor_to_si: 1 }
  const l: UnitLike = { id: 'l', code: 'l', symbol: 'l', dimension: 'volume', factor_to_si: 1000 }
  const box: UnitLike = {
    id: 'b',
    code: 'box',
    symbol: 'caja',
    dimension: 'count',
    factor_to_si: null,
  }
  const byCode = new Map([g, kg, ml, l, box].map((u) => [u.code!, u]))
  const at = (q: number, f: number, u: UnitLike) => readable(scale(q, f), u, byCode)

  it('scales 10 servings to 25 exactly', () => {
    expect(scale(250, 25 / 10)).toBe(625)
    expect(scale(0.3, 25 / 10)).toBe(0.75)
    expect(scale(1, 1 / 3)).toBeCloseTo(0.333333333, 9)
  })

  it('keeps precision until display: tiny amounts are never rounded to zero or doubled', () => {
    expect(at(0.001, 0.1, kg)).toEqual({ value: 0.1, unit: g })
    expect(at(0.005, 0.1, kg)).toEqual({ value: 0.5, unit: g })
    expect(formatAmount(at(0.000001, 0.1, kg).value, 'es')).toBe('< 0,001')
  })

  it('editable servings never use thousands separators, and parse back exactly', () => {
    expect(editable(10000)).toBe('10000')
    expect(editable(2.5)).toBe('2,5')
    expect(parseServings('10000')).toBe(10000)
    expect(parseServings('2,5')).toBe(2.5)
    expect(parseServings('10.0000')).toBeNull()
    expect(parseServings('0')).toBeNull()
    expect(parseServings('abc')).toBeNull()
  })

  it('switches between g/kg and ml/l only, exactly', () => {
    expect(readable(1500, g, byCode)).toEqual({ value: 1.5, unit: kg })
    expect(readable(0.25, kg, byCode)).toEqual({ value: 250, unit: g })
    expect(readable(999, ml, byCode)).toEqual({ value: 999, unit: ml })
    expect(readable(2.5, l, byCode)).toEqual({ value: 2.5, unit: l })
    expect(readable(3, box, byCode)).toEqual({ value: 3, unit: box })
  })

  it('never shows a tiny amount as zero', () => {
    expect(formatAmount(0.0004, 'es')).toBe('< 0,001')
    expect(formatAmount(1.25, 'es')).toBe('1,25')
  })
})
