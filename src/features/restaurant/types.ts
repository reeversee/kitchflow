import type { Locale } from '@/lib/i18n'
import type { Role } from '@/lib/permissions'
import type { ThemePreference } from '@/lib/theme'

export type ModuleKey =
  | 'inventory'
  | 'purchasing'
  | 'suppliers'
  | 'mise_en_place'
  | 'checklists'
  | 'cleaning'
  | 'expiry'
  | 'haccp'
  | 'waste'
  | 'recipes'
  | 'allergens'
  | 'incidents'
  | 'schedules'
  | 'reports'

export interface Membership {
  membership_id: string
  restaurant_id: string
  restaurant_name: string
  role: Role
  timezone: string
  default_locale: Locale
  enabled_modules: ModuleKey[]
}

export interface MyContext {
  user_id: string
  profile: {
    id: string
    display_name: string
    locale: Locale | null
    theme: ThemePreference
  } | null
  is_platform_admin: boolean
  memberships: Membership[]
}
