import { describe, expect, it } from 'vitest'
import {
  normalizeCode,
  normalizeEmail,
  parseReset,
  parseSignup,
  validatePassword,
} from '../functions/_shared/validation'

describe('edge function validation', () => {
  it('normalises human-typed codes', () => {
    expect(normalizeCode(' abcde-fghj2 ', 10)).toBe('ABCDEFGHJ2')
    expect(normalizeCode('ABCDE-FGHI1', 10)).toBeNull() // I and 1 are not in the alphabet
    expect(normalizeCode('SHORT', 10)).toBeNull()
    expect(normalizeCode(42, 10)).toBeNull()
  })

  it('validates e-mail and password', () => {
    expect(normalizeEmail('  Chef@Example.COM ')).toBe('chef@example.com')
    expect(normalizeEmail('no-at-sign')).toBeNull()
    expect(validatePassword('short')).toBe('password_too_short')
    expect(validatePassword('x'.repeat(73))).toBe('password_too_long')
    expect(validatePassword('una-clave-larga')).toBeNull()
  })

  it('parses a full signup payload and rejects bad fields', () => {
    const ok = parseSignup({
      code: 'abcde-fghj2',
      email: 'a@b.es',
      password: 'segura-123',
      displayName: '  Ana   López ',
      locale: 'it',
    })
    expect(ok).toEqual({
      ok: true,
      value: {
        code: 'ABCDEFGHJ2',
        email: 'a@b.es',
        password: 'segura-123',
        displayName: 'Ana López',
        locale: 'it',
      },
    })
    expect(
      parseSignup({ code: 'ABCDEFGHJ2', email: 'a@b.es', password: 'segura-123', displayName: '' }),
    ).toEqual({
      ok: false,
      error: 'name_invalid',
    })
    expect(
      parseSignup({
        code: 'ABCDEFGHJ2',
        email: 'a@b.es',
        password: 'segura-123',
        displayName: 'A',
        locale: 'fr',
      }),
    ).toMatchObject({ ok: true, value: { locale: 'es' } })
  })

  it('parses reset payloads', () => {
    expect(
      parseReset({ email: 'a@b.es', code: 'abcd-efgh', password: 'nueva-clave-1' }),
    ).toMatchObject({ ok: true })
    expect(parseReset({ email: 'a@b.es', code: 'abcd', password: 'nueva-clave-1' })).toEqual({
      ok: false,
      error: 'invalid',
    })
  })
})
