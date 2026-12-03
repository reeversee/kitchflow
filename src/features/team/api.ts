import { supabase } from '@/lib/supabase'
import type { Role } from '@/lib/permissions'

export interface Member {
  membership_id: string
  user_id: string
  display_name: string
  email: string | null
  role: Role
  status: 'active' | 'removed'
  created_at: string
  removed_at: string | null
}

export interface Invitation {
  id: string
  role: Role
  code_hint: string
  note: string | null
  max_uses: number
  use_count: number
  expires_at: string
  revoked_at: string | null
  created_at: string
}

export const teamKeys = {
  members: (rid: string) => ['members', rid] as const,
  invitations: (rid: string) => ['invitations', rid] as const,
}

export async function listMembers(restaurantId: string): Promise<Member[]> {
  const { data, error } = await supabase.rpc('list_members', { p_restaurant_id: restaurantId })
  if (error) throw error
  return (data ?? []) as Member[]
}

export async function changeRole(membershipId: string, role: Role) {
  const { error } = await supabase.rpc('change_member_role', {
    p_membership_id: membershipId,
    p_role: role,
  })
  if (error) throw error
}

export async function removeMember(membershipId: string) {
  const { error } = await supabase.rpc('remove_member', { p_membership_id: membershipId })
  if (error) throw error
}

export async function createResetCode(membershipId: string) {
  const { data, error } = await supabase.rpc('create_password_reset_code', {
    p_membership_id: membershipId,
  })
  if (error) throw error
  return data as { code: string; expires_at: string }
}

export async function listInvitations(restaurantId: string): Promise<Invitation[]> {
  // Explicit columns: the API role has no SELECT on code_hash.
  const { data, error } = await supabase
    .from('restaurant_invitations')
    .select('id, role, code_hint, note, max_uses, use_count, expires_at, revoked_at, created_at')
    .eq('restaurant_id', restaurantId)
    .order('created_at', { ascending: false })
    .limit(100)
  if (error) throw error
  return data as Invitation[]
}

export async function createInvitation(input: {
  restaurantId: string
  role: Role
  maxUses: number
  expiresInHours: number
  note: string
}) {
  const { data, error } = await supabase.rpc('create_invitation', {
    p_restaurant_id: input.restaurantId,
    p_role: input.role,
    p_max_uses: input.maxUses,
    p_expires_in_hours: input.expiresInHours,
    p_note: input.note || null,
  })
  if (error) throw error
  return data as { id: string; code: string; expires_at: string; role: Role; max_uses: number }
}

export async function revokeInvitation(id: string) {
  const { error } = await supabase.rpc('revoke_invitation', { p_invitation_id: id })
  if (error) throw error
}

export type InvitationState = 'active' | 'revoked' | 'expired' | 'exhausted'
export function invitationState(inv: Invitation, now = Date.now()): InvitationState {
  if (inv.revoked_at) return 'revoked'
  if (new Date(inv.expires_at).getTime() <= now) return 'expired'
  if (inv.use_count >= inv.max_uses) return 'exhausted'
  return 'active'
}
