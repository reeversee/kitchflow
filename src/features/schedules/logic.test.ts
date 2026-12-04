import { describe, expect, it } from 'vitest'
import {
  addMonths,
  describeShift,
  formatDuration,
  monthGrid,
  shiftMinutes,
  shortRests,
  weekStartOf,
  workedMinutes,
  zonedInstant,
  type DatedShift,
  type ShiftShape,
} from './logic'

const TZ = 'Atlantic/Canary'
const s = (start: string, end: string, extra: Partial<ShiftShape> = {}): ShiftShape => ({
  start_time: start,
  end_time: end,
  start_time_2: null,
  end_time_2: null,
  break_minutes: 0,
  ...extra,
})

const day = (work_date: string, shape: ShiftShape): DatedShift => ({
  ...shape,
  work_date,
  kind: 'shift',
})

describe('calendar', () => {
  it('weeks start on Monday; months are whole weeks', () => {
    expect(weekStartOf('2027-03-07')).toBe('2027-03-01') // Sunday → Monday before
    expect(weekStartOf('2027-03-01')).toBe('2027-03-01')
    const march = monthGrid('2027-03')
    expect(march[0]![0]).toBe('2027-03-01')
    expect(march.at(-1)!.at(-1)).toBe('2027-04-04')
    expect(monthGrid('2027-02')[0]![0]).toBe('2027-02-01')
    expect(addMonths('2027-12', 1)).toBe('2028-01')
  })
})

describe('shifts', () => {
  it('validates the same shapes as the database', () => {
    expect(shiftMinutes(s('08:00', '16:00'))).toBe(480)
    expect(shiftMinutes(s('22:00', '02:00'))).toBe(240)
    expect(shiftMinutes(s('11:00', '15:00', { start_time_2: '19:00', end_time_2: '23:30' }))).toBe(
      510,
    )
    expect(shiftMinutes(s('18:00', '23:00', { start_time_2: '23:30', end_time_2: '01:00' }))).toBe(
      390,
    )
    expect(shiftMinutes(s('08:00', '08:00'))).toBeNull()
    expect(
      shiftMinutes(s('11:00', '15:00', { start_time_2: '14:00', end_time_2: '18:00' })),
    ).toBeNull()
    expect(
      shiftMinutes(s('11:00', '15:00', { start_time_2: '19:00', end_time_2: null })),
    ).toBeNull()
  })

  it('describes split and past-midnight shifts', () => {
    expect(describeShift(s('08:00:00', '16:00:00'))).toBe('08:00–16:00')
    expect(describeShift(s('22:00', '06:00'))).toBe('22:00–06:00 (+1)')
    expect(describeShift(s('11:00', '15:00', { start_time_2: '19:00', end_time_2: '23:30' }))).toBe(
      '11:00–15:00 · 19:00–23:30',
    )
    expect(formatDuration(450)).toBe('7 h 30 min')
    expect(formatDuration(480)).toBe('8 h')
    expect(formatDuration(45)).toBe('45 min')
  })

  it('counts real time across clock changes (Canary: UTC+0 ↔ UTC+1)', () => {
    expect(zonedInstant('2027-01-10', 8 * 60, TZ)).toBe(Date.UTC(2027, 0, 10, 8))
    expect(zonedInstant('2027-07-10', 8 * 60, TZ)).toBe(Date.UTC(2027, 6, 10, 7))
    // Spring forward on 28 Mar 2027 at 01:00: a 22:00–06:00 night is 7 h, not 8.
    expect(workedMinutes('2027-03-27', s('22:00', '06:00'), TZ)).toBe(7 * 60)
    // Fall back on 31 Oct 2027 at 02:00: the same night is 9 h.
    expect(workedMinutes('2027-10-30', s('22:00', '06:00'), TZ)).toBe(9 * 60)
    // A normal day, minus the break.
    expect(workedMinutes('2027-05-05', s('08:00', '16:30', { break_minutes: 30 }), TZ)).toBe(480)
  })

  it('flags less than 12 h of rest between consecutive shifts', () => {
    const rests = shortRests(
      [
        day('2027-05-03', s('16:00', '00:30')),
        day('2027-05-04', s('08:00', '16:00')),
        day('2027-05-05', s('08:00', '16:00')),
        { ...day('2027-05-06', s('00:00', '01:00')), kind: 'day_off' },
      ],
      TZ,
    )
    expect(rests).toEqual([{ from: '2027-05-03', to: '2027-05-04', restMinutes: 450 }])
  })
})
