import { describe, expect, it } from 'vitest'
import { invitationState, type Invitation } from './api'

const base: Invitation = {
  id: '1',
  role: 'cook',
  code_hint: 'AB',
  note: null,
  max_uses: 2,
  use_count: 0,
  expires_at: '2030-01-01T00:00:00Z',
  revoked_at: null,
  created_at: '2026-01-01T00:00:00Z',
}
const now = Date.parse('2027-01-01T00:00:00Z')

describe('invitationState', () => {
  it('derives the state with revoked > expired > exhausted precedence', () => {
    expect(invitationState(base, now)).toBe('active')
    expect(invitationState({ ...base, use_count: 2 }, now)).toBe('exhausted')
    expect(
      invitationState({ ...base, expires_at: '2026-06-01T00:00:00Z', use_count: 2 }, now),
    ).toBe('expired')
    expect(invitationState({ ...base, revoked_at: '2026-02-01T00:00:00Z' }, now)).toBe('revoked')
  })
})
