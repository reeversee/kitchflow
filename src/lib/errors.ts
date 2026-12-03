/** Maps backend error codes/messages to i18n keys. Never shows raw server text to users. */
const KNOWN = [
  'invalid',
  'expired',
  'revoked',
  'exhausted',
  'already_member',
  'already_used',
  'rate_limited',
  'email_exists',
  'email_invalid',
  'password_too_short',
  'password_too_long',
  'password_invalid',
  'name_invalid',
  'signup_failed',
  'update_failed',
  'server_error',
] as const
export type AuthErrorCode = (typeof KNOWN)[number] | 'network' | 'unknown'

export function toAuthErrorCode(error: unknown): AuthErrorCode {
  const message = typeof error === 'string' ? error : error instanceof Error ? error.message : ''
  if (error instanceof TypeError || /failed to fetch|network/i.test(message)) return 'network'
  return (KNOWN as readonly string[]).includes(message) ? (message as AuthErrorCode) : 'unknown'
}

/** Postgres RAISE codes used by our RPCs (see migrations) → stable keys. */
export function rpcErrorCode(error: unknown): string {
  const message =
    error && typeof error === 'object' && 'message' in error
      ? String((error as { message: unknown }).message)
      : ''
  const match = message.match(/^([a-z_]+)$/)
  return match?.[1] ?? 'unknown'
}
