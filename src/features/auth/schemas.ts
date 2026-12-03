import { z } from 'zod'

// Mirrors supabase/functions/_shared/validation.ts (server is authoritative).
export const PASSWORD_MIN = 10
const CODE_ALPHABET = /^[A-HJ-NP-Z2-9]+$/

export const normalizeCodeInput = (raw: string) => raw.toUpperCase().replace(/[^A-Z0-9]/g, '')

export const formatCode = (raw: string, groupSize: number) => {
  const clean = normalizeCodeInput(raw).slice(0, groupSize * 2)
  return clean.length > groupSize ? `${clean.slice(0, groupSize)}-${clean.slice(groupSize)}` : clean
}

export const codeSchema = (length: number) =>
  z
    .string()
    .transform(normalizeCodeInput)
    .refine((v) => v.length === length && CODE_ALPHABET.test(v), { message: 'invalid' })

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email({ message: 'email_invalid' }))

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN, { message: 'password_too_short' })
  .refine((v) => new TextEncoder().encode(v).length <= 72, { message: 'password_too_long' })

export const displayNameSchema = z
  .string()
  .trim()
  .min(1, { message: 'name_invalid' })
  .max(80, { message: 'name_invalid' })
