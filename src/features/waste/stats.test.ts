import { describe, expect, it } from 'vitest'
import type { WasteRecord } from './api'
import { groupBy, parseQuantity, periodRange, subjectKey, totals, type UnitInfo } from './stats'

const units = new Map<string, UnitInfo>([
  ['kg', { id: 'kg', symbol: 'kg', dimension: 'mass', factor_to_si: 1000 }],
  ['g', { id: 'g', symbol: 'g', dimension: 'mass', factor_to_si: 1 }],
  ['ml', { id: 'ml', symbol: 'ml', dimension: 'volume', factor_to_si: 1 }],
  ['box', { id: 'box', symbol: 'caja', dimension: 'count', factor_to_si: null }],
  ['tray', { id: 'tray', symbol: 'bandeja', dimension: 'count', factor_to_si: null }],
])

const rec = (extra: Partial<WasteRecord>): WasteRecord => ({
  id: Math.random().toString(36),
  kind: 'product',
  product_id: 'p1',
  item_name: null,
  lot_id: null,
  quantity: 1,
  unit_id: 'kg',
  reason_id: 'r1',
  location_id: null,
  occurred_on: '2026-12-05',
  notes: null,
  movement_id: null,
  source: 'manual',
  voided_at: null,
  voided_by: null,
  void_reason: null,
  restore_movement_id: null,
  created_by: 'u',
  created_at: '2026-12-05T10:00:00Z',
  product: null,
  ...extra,
})

describe('waste totals', () => {
  it('adds compatible units only: grams with kilos, never kilos with boxes or trays', () => {
    expect(
      totals(
        [
          rec({ quantity: 2, unit_id: 'kg' }),
          rec({ quantity: 300, unit_id: 'g' }),
          rec({ quantity: 3, unit_id: 'box' }),
          rec({ quantity: 1, unit_id: 'tray' }),
          rec({ quantity: 1, unit_id: 'box' }),
          rec({ quantity: 250, unit_id: 'ml' }),
        ],
        units,
      ),
    ).toEqual([
      { value: 2.3, symbol: 'kg' },
      { value: 4, symbol: 'caja' },
      { value: 1, symbol: 'bandeja' },
      { value: 0.25, symbol: 'l' },
    ])
  })

  it('avoids floating point noise', () => {
    expect(totals([rec({ quantity: 0.1 }), rec({ quantity: 0.2 })], units)).toEqual([
      { value: 0.3, symbol: 'kg' },
    ])
  })

  it('groups by reason or product, most frequent first, ignoring voided records', () => {
    const rows = [
      rec({ reason_id: 'a' }),
      rec({ reason_id: 'b', quantity: 500, unit_id: 'g' }),
      rec({ reason_id: 'b' }),
      rec({ reason_id: 'a', voided_at: '2026-12-05T11:00:00Z' }),
    ]
    expect(groupBy(rows, (r) => r.reason_id, units)).toEqual([
      { key: 'b', count: 2, amounts: [{ value: 1.5, symbol: 'kg' }] },
      { key: 'a', count: 1, amounts: [{ value: 1, symbol: 'kg' }] },
    ])
  })

  it('treats preparations with the same name as one subject', () => {
    expect(subjectKey({ product_id: null, item_name: 'Salsa ' })).toBe(
      subjectKey({ product_id: null, item_name: 'salsa' }),
    )
    expect(subjectKey({ product_id: 'p1', item_name: null })).toBe('p:p1')
  })
})

describe('periods', () => {
  it('ends today and spans whole local days, across month boundaries', () => {
    expect(periodRange('today', '2026-12-05')).toEqual({ from: '2026-12-05', to: '2026-12-05' })
    expect(periodRange('week', '2026-12-05')).toEqual({ from: '2026-11-29', to: '2026-12-05' })
    expect(periodRange('month', '2026-03-10')).toEqual({ from: '2026-02-09', to: '2026-03-10' })
  })
})

describe('quantity input', () => {
  it('accepts up to 3 decimals exactly as typed (no floating point rejections)', () => {
    expect(parseQuantity('1,001')).toBe(1.001)
    expect(parseQuantity('2.007')).toBe(2.007)
    expect(parseQuantity(' 0,5 ')).toBe(0.5)
    expect(parseQuantity('300')).toBe(300)
  })

  it('rejects more decimals, signs, exponents and junk', () => {
    for (const raw of ['1,0001', '-1', '1e3', '', 'abc', '1,2,3', '1234567'])
      expect(parseQuantity(raw)).toBeNaN()
  })
})
