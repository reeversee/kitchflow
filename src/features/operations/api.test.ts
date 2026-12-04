import { describe, expect, it } from 'vitest'
import { localDate } from './api'

describe('localDate', () => {
  it('uses the restaurant time zone, not the device clock', () => {
    // 23:30 UTC on 31 Dec is still 31 Dec in the Canaries (UTC+0) but 1 Jan in Rome (UTC+1).
    const now = new Date('2026-12-31T23:30:00Z')
    expect(localDate('Atlantic/Canary', 0, now)).toBe('2026-12-31')
    expect(localDate('Europe/Rome', 0, now)).toBe('2027-01-01')
    expect(localDate('Atlantic/Canary', 1, now)).toBe('2027-01-01')
  })
})
