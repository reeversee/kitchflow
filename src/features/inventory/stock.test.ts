import { describe, expect, it } from 'vitest'
import {
  convertQuantity,
  formatQuantity,
  nextQuickStatus,
  parseQuantityInput,
  suggestedPurchase,
  toNumber,
} from './stock'
import type { Unit } from './types'

const unit = (over: Partial<Unit>): Unit => ({
  id: 'u',
  code: null,
  name: 'u',
  symbol: 'u',
  dimension: 'count',
  factor_to_si: null,
  allows_decimals: true,
  sort_order: 0,
  archived_at: null,
  ...over,
})
const kg = unit({ id: 'kg', symbol: 'kg', dimension: 'mass', factor_to_si: 1000 })
const g = unit({ id: 'g', symbol: 'g', dimension: 'mass', factor_to_si: 1 })
const l = unit({ id: 'l', symbol: 'l', dimension: 'volume', factor_to_si: 1000 })
const box = unit({ id: 'box', symbol: 'caja' })

describe('quick status cycle', () => {
  it('cycles ok → low → out → ok and starts unknown at ok', () => {
    expect(nextQuickStatus('ok')).toBe('low')
    expect(nextQuickStatus('low')).toBe('out')
    expect(nextQuickStatus('out')).toBe('ok')
    expect(nextQuickStatus('unknown')).toBe('ok')
  })
})

describe('unit conversion', () => {
  it('converts within a dimension and refuses across dimensions or count units', () => {
    expect(convertQuantity(1.5, kg, g)).toBe(1500)
    expect(convertQuantity(250, g, kg)).toBe(0.25)
    expect(convertQuantity(1, kg, l)).toBeNull()
    expect(convertQuantity(2, box, g)).toBeNull()
    expect(convertQuantity(2, box, box)).toBe(2)
  })
})

describe('quantity input', () => {
  it('accepts comma or dot decimals and rejects junk', () => {
    expect(parseQuantityInput('1,5', true)).toBe(1.5)
    expect(parseQuantityInput(' 2.25 ', true)).toBe(2.25)
    expect(parseQuantityInput('0', true)).toBe(0)
    expect(parseQuantityInput('-1', true)).toBeNull()
    expect(parseQuantityInput('1.2345', true)).toBeNull()
    expect(parseQuantityInput('abc', true)).toBeNull()
    expect(parseQuantityInput('', true)).toBeNull()
    expect(parseQuantityInput('1.5', false)).toBeNull()
    expect(parseQuantityInput('3', false)).toBe(3)
  })
})

describe('formatting', () => {
  it('formats with locale, never shows tiny amounts as zero', () => {
    expect(formatQuantity(1.5, kg, 'es')).toBe('1,5 kg')
    expect(formatQuantity(1234.5, g, 'it')).toBe('1234,5 g')
    expect(formatQuantity(0.0004, kg, 'es')).toBe('<0,001 kg')
    expect(formatQuantity(null, kg, 'es')).toBe('—')
  })
  it('parses numeric defensively', () => {
    expect(toNumber('3.000')).toBe(3)
    expect(toNumber(2)).toBe(2)
    expect(toNumber(null)).toBeNull()
    expect(toNumber('x')).toBeNull()
  })
})

describe('purchase suggestion', () => {
  it('fills up to target, or to min when no target', () => {
    expect(suggestedPurchase(2, 3, 10)).toBe(8)
    expect(suggestedPurchase(2, 3, null)).toBe(1)
    expect(suggestedPurchase(12, 3, 10)).toBe(0)
    expect(suggestedPurchase(1, null, null)).toBeNull()
  })
})
