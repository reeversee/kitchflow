import { describe, expect, it } from 'vitest'
import {
  daysBetween,
  expiryState,
  sortByUrgency,
  sortFefo,
  useFirstIds,
  type DateType,
} from './logic'

const lot = (
  id: string,
  expiry_date: string,
  date_type: DateType = 'use_by',
  extra: { product_id?: string | null; item_name?: string | null } = {},
) => ({
  id,
  expiry_date,
  date_type,
  created_at: `2026-12-01T10:00:0${id.length}Z`,
  product_id: 'product_id' in extra ? (extra.product_id ?? null) : 'p1',
  item_name: extra.item_name ?? null,
})

describe('expiry rules', () => {
  it('counts calendar days across month and DST changes', () => {
    expect(daysBetween('2026-12-30', '2027-01-02')).toBe(3)
    expect(daysBetween('2027-03-27', '2027-03-29')).toBe(2)
    expect(daysBetween('2026-12-05', '2026-12-04')).toBe(-1)
  })

  it('distinguishes use-by (unsafe) from best-before (quality) once the date has passed', () => {
    const today = '2026-12-05'
    expect(expiryState(lot('a', '2026-12-04'), today)).toEqual({ state: 'expired', days: -1 })
    expect(expiryState(lot('a', '2026-12-04', 'best_before'), today).state).toBe('past_best')
    expect(expiryState(lot('a', '2026-12-05'), today).state).toBe('today')
    expect(expiryState(lot('a', '2026-12-07'), today).state).toBe('soon')
    expect(expiryState(lot('a', '2026-12-08'), today).state).toBe('ok')
  })

  it('sorts FEFO and by urgency', () => {
    const list = [
      lot('c', '2026-12-09'),
      lot('b', '2026-12-06', 'best_before'),
      lot('a', '2026-12-06'),
      lot('d', '2026-12-01', 'best_before'),
    ]
    expect(sortFefo(list).map((l) => l.id)).toEqual(['d', 'a', 'b', 'c'])
    const urgent = lot('e', '2026-12-04')
    expect(sortByUrgency([...list, urgent], '2026-12-05').map((l) => l.id)).toEqual([
      'e',
      'd',
      'a',
      'b',
      'c',
    ])
  })

  it('suggests which lot to use first, never an expired one', () => {
    const today = '2026-12-05'
    const ids = useFirstIds(
      [
        lot('old', '2026-12-04'), // expired: withdraw, not "use first"
        lot('soon', '2026-12-06'),
        lot('later', '2026-12-10'),
        lot('alone', '2026-12-06', 'use_by', { product_id: 'p2' }),
        lot('s1', '2026-12-08', 'use_by', { product_id: null, item_name: 'Fondo' }),
        lot('s2', '2026-12-07', 'use_by', { product_id: null, item_name: ' fondo ' }),
      ],
      today,
    )
    expect([...ids].toSorted()).toEqual(['s2', 'soon'])
  })
})
