import { describe, expect, it } from 'vitest'
import type { TemperatureRecord } from './api'
import {
  computeSlots,
  effectiveRecords,
  formatRange,
  isInRange,
  localParts,
  parseTemperature,
} from './slots'

const TZ = 'Atlantic/Canary'

function rec(id: string, at: string, extra: Partial<TemperatureRecord> = {}): TemperatureRecord {
  return {
    id,
    equipment_id: 'eq',
    value: 3,
    min_temp: 0,
    max_temp: 4,
    in_range: true,
    measured_at: at,
    notes: null,
    recorded_by: null,
    created_at: at,
    root_id: id,
    corrects_id: null,
    correction_reason: null,
    ...extra,
  }
}

const eq = { id: 'eq', check_times: ['17:00:00', '09:00:00'] }
// Winter: Canary time = UTC.
const at = (hhmm: string) => new Date(`2026-12-04T${hhmm}:00Z`)

describe('computeSlots', () => {
  it('orders checks and reports upcoming / due / late / missed', () => {
    expect(computeSlots(eq, [], at('06:00'), TZ).map((s) => [s.time, s.state])).toEqual([
      ['09:00', 'upcoming'],
      ['17:00', 'upcoming'],
    ])
    expect(computeSlots(eq, [], at('08:30'), TZ)[0]!.state).toBe('due')
    expect(computeSlots(eq, [], at('10:30'), TZ)[0]!.state).toBe('late')
    // 09:00's window ends at 13:00 (halfway to 17:00).
    expect(computeSlots(eq, [], at('13:05'), TZ).map((s) => s.state)).toEqual(['missed', 'due'])
  })

  it('ignores malformed check times instead of crashing', () => {
    const bad = { id: 'eq', check_times: [null, '09:00:00', ''] as unknown as string[] }
    expect(computeSlots(bad, [], at('08:00'), TZ).map((s) => s.time)).toEqual(['09:00'])
  })

  it('a reading in the window fulfils the check, even if out of range', () => {
    const r = rec('r1', '2026-12-04T09:20:00Z', { value: 7, in_range: false })
    const slots = computeSlots(eq, [r], at('18:30'), TZ)
    expect(slots[0]).toMatchObject({ state: 'done', record: { id: 'r1', in_range: false } })
    expect(slots[1]!.state).toBe('late')
  })

  it('ignores readings of other days and other equipment', () => {
    const yesterday = rec('y', '2026-12-03T09:10:00Z')
    const other = rec('o', '2026-12-04T09:10:00Z', { equipment_id: 'x' })
    expect(computeSlots(eq, [yesterday, other], at('09:30'), TZ)[0]!.state).toBe('due')
  })

  it('uses the corrected value, never the superseded one', () => {
    const original = rec('a', '2026-12-04T09:05:00Z', { value: 40, in_range: false })
    const fix = rec('b', '2026-12-04T09:05:00Z', {
      value: 4,
      root_id: 'a',
      corrects_id: 'a',
      created_at: '2026-12-04T09:10:00Z',
    })
    expect(effectiveRecords([original, fix]).map((r) => r.id)).toEqual(['b'])
    expect(computeSlots(eq, [original, fix], at('09:30'), TZ)[0]!.record?.id).toBe('b')
  })

  it('works on the restaurant’s local day in summer time', () => {
    // 23:30 UTC on 3 June is 00:30 on 4 June in the Canaries (UTC+1).
    expect(localParts(new Date('2026-06-03T23:30:00Z'), TZ)).toEqual({
      date: '2026-06-04',
      minutes: 30,
    })
  })

  it('equipment without scheduled times has no slots', () => {
    expect(computeSlots({ id: 'eq', check_times: [] }, [], at('10:00'), TZ)).toEqual([])
  })
})

describe('temperature input', () => {
  it('accepts comma, minus signs and one decimal', () => {
    expect(parseTemperature('3,5')).toBe(3.5)
    expect(parseTemperature('-18')).toBe(-18)
    expect(parseTemperature('−21,5')).toBe(-21.5)
    expect(parseTemperature(' 4 ')).toBe(4)
  })

  it('rejects junk, two decimals and impossible values', () => {
    for (const bad of ['', '-', 'abc', '3,25', '200', '-70', '3,']) {
      expect(parseTemperature(bad)).toBeNull()
    }
  })

  it('checks ranges with open bounds', () => {
    expect(isInRange(-20, null, -18)).toBe(true)
    expect(isInRange(-12, null, -18)).toBe(false)
    expect(isInRange(70, 65, null)).toBe(true)
    expect(isInRange(4.1, 0, 4)).toBe(false)
  })

  it('formats ranges', () => {
    expect(formatRange(0, 4, 'es')).toBe('0 – 4 °C')
    expect(formatRange(null, -18, 'es')).toBe('≤ -18 °C')
    expect(formatRange(65, null, 'it')).toBe('≥ 65 °C')
  })
})
