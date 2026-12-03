// Pure input validation shared by Edge Functions (Deno) and unit tests (Vitest).
// No imports: must run unchanged in both runtimes.

export const PASSWORD_MIN_LENGTH = 10
export const PASSWORD_MAX_LENGTH = 72 // bcrypt limit used by Supabase Auth

export type Locale = 'es' | 'it'

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; error: string }

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/

export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const email = raw.trim().toLowerCase()
  return email.length <= 254 && EMAIL_RE.test(email) ? email : null
}

export function validatePassword(raw: unknown): string | null {
  if (typeof raw !== 'string') return 'password_invalid'
  if (raw.length < PASSWORD_MIN_LENGTH) return 'password_too_short'
  if (new TextEncoder().encode(raw).length > PASSWORD_MAX_LENGTH) return 'password_too_long'
  return null
}

/** Codes are typed by humans: accept lowercase, spaces and dashes; validate the alphabet. */
export function normalizeCode(raw: unknown, length: number): string | null {
  if (typeof raw !== 'string') return null
  const code = raw.toUpperCase().replace(/[^A-Z0-9]/g, '')
  return code.length === length && /^[A-HJ-NP-Z2-9]+$/.test(code) ? code : null
}

export function validateDisplayName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const name = raw.trim().replace(/\s+/g, ' ')
  return name.length >= 1 && name.length <= 80 ? name : null
}

export function validateLocale(raw: unknown): Locale {
  return raw === 'it' ? 'it' : 'es'
}

export interface SignupInput {
  code: string
  email: string
  password: string
  displayName: string
  locale: Locale
}

export function parseSignup(body: Record<string, unknown>): ValidationResult<SignupInput> {
  const code = normalizeCode(body.code, 10)
  if (!code) return { ok: false, error: 'invalid' }
  const email = normalizeEmail(body.email)
  if (!email) return { ok: false, error: 'email_invalid' }
  const passwordError = validatePassword(body.password)
  if (passwordError) return { ok: false, error: passwordError }
  const displayName = validateDisplayName(body.displayName)
  if (!displayName) return { ok: false, error: 'name_invalid' }
  return {
    ok: true,
    value: {
      code,
      email,
      password: body.password as string,
      displayName,
      locale: validateLocale(body.locale),
    },
  }
}

export interface ResetInput {
  email: string
  code: string
  password: string
}

export function parseReset(body: Record<string, unknown>): ValidationResult<ResetInput> {
  const email = normalizeEmail(body.email)
  if (!email) return { ok: false, error: 'email_invalid' }
  const code = normalizeCode(body.code, 8)
  if (!code) return { ok: false, error: 'invalid' }
  const passwordError = validatePassword(body.password)
  if (passwordError) return { ok: false, error: passwordError }
  return { ok: true, value: { email, code, password: body.password as string } }
}
