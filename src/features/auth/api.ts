import { callEdge, supabase } from '@/lib/supabase'
import type { Locale } from '@/lib/i18n'
import type { Role } from '@/lib/permissions'

export type EdgeResult<T = object> = ({ ok: true } & T) | { ok: false; error: string }

export function previewInvitation(code: string) {
  return callEdge<EdgeResult<{ restaurant_name: string; role: Role; expires_at: string }>>('join', {
    action: 'preview',
    code,
  })
}

export function signUpWithInvitation(input: {
  code: string
  email: string
  password: string
  displayName: string
  locale: Locale
}) {
  return callEdge<EdgeResult>('join', { action: 'signup', ...input })
}

export function resetPasswordWithCode(input: { email: string; code: string; password: string }) {
  return callEdge<EdgeResult>('reset-password', input)
}

export async function signIn(email: string, password: string) {
  const { error } = await supabase.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  })
  if (error) throw error
}

export async function acceptInvitation(code: string) {
  const { data, error } = await supabase.rpc('accept_invitation', { p_code: code })
  if (error) throw error
  return data as EdgeResult<{ restaurant_id: string }>
}
