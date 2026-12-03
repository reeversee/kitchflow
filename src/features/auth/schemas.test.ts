import { describe, expect, it } from 'vitest'
import { codeSchema, displayNameSchema, emailSchema, formatCode, passwordSchema } from './schemas'

describe('auth schemas', () => {
  it('formats codes as the user types', () => {
    expect(formatCode('abcde', 5)).toBe('ABCDE')
    expect(formatCode('abcdefg', 5)).toBe('ABCDE-FG')
    expect(formatCode('ab cd-ef gh jk xyz', 5)).toBe('ABCDE-FGHJK')
    expect(formatCode('abcdefgh', 4)).toBe('ABCD-EFGH')
  })
  it('accepts valid codes and rejects ambiguous characters', () => {
    expect(codeSchema(10).safeParse('abcde-fghj2').success).toBe(true)
    expect(codeSchema(10).safeParse('ABCDE-FGHI1').success).toBe(false)
    expect(codeSchema(8).parse('wxyz-2345')).toBe('WXYZ2345')
  })
  it('validates e-mail, password and name', () => {
    expect(emailSchema.parse('  Chef@Test.ES ')).toBe('chef@test.es')
    expect(emailSchema.safeParse('nope').success).toBe(false)
    expect(passwordSchema.safeParse('123456789').success).toBe(false)
    expect(passwordSchema.safeParse('una frase larga').success).toBe(true)
    expect(passwordSchema.safeParse('ñ'.repeat(40)).success).toBe(false) // 80 bytes > bcrypt's 72
    expect(displayNameSchema.safeParse('   ').success).toBe(false)
  })
})
