/**
 * UI-side permission matrix. It only decides what to SHOW. The database enforces the same rules
 * (RLS + RPC role checks); hiding a button is never the security boundary. Keep in sync with
 * docs/PERMISSIONS.md.
 */
export const ROLES = ['admin', 'head_chef', 'cook'] as const
export type Role = (typeof ROLES)[number]

export const PERMISSIONS = {
  'restaurant.configure': ['admin'],
  'team.view': ['admin', 'head_chef'],
  'team.manage': ['admin'],
  'team.invite': ['admin'],
  'team.resetCookPassword': ['admin', 'head_chef'],
  'team.resetAnyPassword': ['admin'],
  'audit.view': ['admin'],
  'data.export': ['admin'],
  'data.import': ['admin', 'head_chef'],
  'inventory.view': ['admin', 'head_chef', 'cook'],
  'inventory.updateStock': ['admin', 'head_chef', 'cook'],
  'inventory.manageProducts': ['admin', 'head_chef'],
  'purchasing.propose': ['admin', 'head_chef', 'cook'],
  'purchasing.confirmOrder': ['admin', 'head_chef'],
  'suppliers.manage': ['admin', 'head_chef'],
  'haccp.configure': ['admin', 'head_chef'],
  'haccp.review': ['admin', 'head_chef'],
  'haccp.export': ['admin', 'head_chef'],
  'incidents.manage': ['admin', 'head_chef'],
  'expiry.manage': ['admin', 'head_chef'],
  'allergens.verify': ['admin', 'head_chef'],
  'waste.manage': ['admin', 'head_chef'],
  'recipes.manage': ['admin', 'head_chef'],
  'schedules.manage': ['admin', 'head_chef'],
  'reports.view': ['admin', 'head_chef'],
} as const satisfies Record<string, readonly Role[]>

export type Permission = keyof typeof PERMISSIONS

export function can(role: Role | null | undefined, permission: Permission): boolean {
  if (!role) return false
  return (PERMISSIONS[permission] as readonly Role[]).includes(role)
}

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value)
}
