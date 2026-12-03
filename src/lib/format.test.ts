import { describe, expect, it } from 'vitest'
import { initials } from '@/components/layout/Avatar'
import { hourInZone } from './format'

describe('time zones', () => {
  it('computes the local hour in Atlantic/Canary across DST', () => {
    // Winter: Canary = UTC+0. Summer: UTC+1.
    expect(hourInZone(new Date('2026-01-15T12:00:00Z'), 'Atlantic/Canary')).toBe(12)
    expect(hourInZone(new Date('2026-07-15T12:00:00Z'), 'Atlantic/Canary')).toBe(13)
    expect(hourInZone(new Date('2026-07-15T12:00:00Z'), 'Europe/Rome')).toBe(14)
  })
})

describe('initials', () => {
  it('uses first and last name', () => {
    expect(initials('Ana María López')).toBe('AL')
    expect(initials('marco')).toBe('M')
    expect(initials('')).toBe('?')
  })
})
