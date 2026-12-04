import { describe, expect, it } from 'vitest'
import { statusOf, summarize, toProfiles, type AllergenProfile } from './api'

const profile: AllergenProfile = {
  product_id: 'p',
  verified_by: 'u',
  verified_at: '2026-12-05T10:00:00Z',
  notes: null,
  version: 1,
  statuses: { gluten: 'contains', soybeans: 'may_contain', milk: 'free' },
}

describe('allergen summary', () => {
  it('treats missing information as pending, never as free', () => {
    expect(statusOf(undefined, 'milk')).toBe('pending')
    expect(statusOf(profile, 'eggs')).toBe('pending')
    expect(statusOf(profile, 'milk')).toBe('free')
    expect(summarize(undefined)).toEqual({
      verified: false,
      contains: [],
      mayContain: [],
      pending: 14,
    })
  })

  it('lists contains and traces in the official order and counts unanswered groups', () => {
    expect(summarize(profile)).toEqual({
      verified: true,
      contains: ['gluten'],
      mayContain: ['soybeans'],
      pending: 11,
    })
  })
})

describe('profiles snapshot', () => {
  it('pairs each version with its own embedded answers; no answers means all pending', () => {
    const map = toProfiles([
      {
        ...profile,
        product_id: 'a',
        version: 3,
        product_allergens: [{ allergen: 'milk', status: 'free' }],
      },
      { ...profile, product_id: 'b', version: 1, product_allergens: null },
    ])
    expect(map.get('a')).toMatchObject({ version: 3, statuses: { milk: 'free' } })
    expect(map.get('b')!.statuses).toEqual({})
    expect(statusOf(map.get('b'), 'milk')).toBe('pending')
  })
})
