import {
  BookOpen,
  Boxes,
  CalendarClock,
  CalendarDays,
  ChartColumn,
  ChefHat,
  ClipboardCheck,
  House,
  ShoppingCart,
  SprayCan,
  Thermometer,
  Trash2,
  TriangleAlert,
  Truck,
  Wheat,
  type LucideIcon,
} from 'lucide-react'
import type { ModuleTone } from '@/components/ui/ModuleIcon'
import type { ModuleKey } from '@/features/restaurant/types'
import type { Role } from '@/lib/permissions'

/**
 * Single registry of navigable sections. `status: 'planned'` modules render an honest
 * "in development" screen and never pretend to store data. Flip to 'available' as phases land.
 */
export type NavGroup = 'operations' | 'organisation' | 'foodSafety' | 'knowledge' | 'management'

export interface ModuleDef {
  key: ModuleKey | 'home'
  path: string
  icon: LucideIcon
  /** Identity tint (Soft Flow): recognises the module, never signals a state. */
  tone: ModuleTone
  group: NavGroup
  status: 'available' | 'planned'
  roles: readonly Role[]
}

const ALL: readonly Role[] = ['admin', 'head_chef', 'cook']
const LEADS: readonly Role[] = ['admin', 'head_chef']

export const MODULES: readonly ModuleDef[] = [
  {
    key: 'home',
    path: '/',
    icon: House,
    tone: 'pink',
    group: 'operations',
    status: 'available',
    roles: ALL,
  },
  {
    key: 'inventory',
    path: '/inventory',
    icon: Boxes,
    tone: 'pink',
    group: 'operations',
    status: 'available',
    roles: ALL,
  },
  {
    key: 'purchasing',
    path: '/purchasing',
    icon: ShoppingCart,
    tone: 'blue',
    group: 'operations',
    status: 'available',
    roles: ALL,
  },
  {
    key: 'suppliers',
    path: '/suppliers',
    icon: Truck,
    tone: 'blue',
    group: 'operations',
    status: 'available',
    roles: ALL,
  },
  {
    key: 'mise_en_place',
    path: '/mise-en-place',
    icon: ChefHat,
    tone: 'peach',
    group: 'organisation',
    status: 'available',
    roles: ALL,
  },
  {
    key: 'checklists',
    path: '/checklists',
    icon: ClipboardCheck,
    tone: 'green',
    group: 'organisation',
    status: 'available',
    roles: ALL,
  },
  {
    key: 'cleaning',
    path: '/cleaning',
    icon: SprayCan,
    tone: 'teal',
    group: 'organisation',
    status: 'available',
    roles: ALL,
  },
  {
    key: 'expiry',
    path: '/expiry',
    icon: CalendarClock,
    tone: 'coral',
    group: 'foodSafety',
    status: 'available',
    roles: ALL,
  },
  {
    key: 'haccp',
    path: '/haccp',
    icon: Thermometer,
    tone: 'lavender',
    group: 'foodSafety',
    status: 'available',
    roles: ALL,
  },
  {
    key: 'waste',
    path: '/waste',
    icon: Trash2,
    tone: 'terracotta',
    group: 'foodSafety',
    status: 'available',
    roles: ALL,
  },
  {
    key: 'allergens',
    path: '/allergens',
    icon: Wheat,
    tone: 'amber',
    group: 'foodSafety',
    status: 'available',
    roles: ALL,
  },
  {
    key: 'recipes',
    path: '/recipes',
    icon: BookOpen,
    tone: 'pink',
    group: 'knowledge',
    status: 'available',
    roles: ALL,
  },
  {
    key: 'incidents',
    path: '/incidents',
    icon: TriangleAlert,
    tone: 'coral',
    group: 'management',
    status: 'available',
    roles: ALL,
  },
  {
    key: 'schedules',
    path: '/schedules',
    icon: CalendarDays,
    tone: 'green',
    group: 'management',
    status: 'available',
    roles: ALL,
  },
  {
    key: 'reports',
    path: '/reports',
    icon: ChartColumn,
    tone: 'lavender',
    group: 'management',
    status: 'available',
    roles: LEADS,
  },
]

export const NAV_GROUP_ORDER: readonly NavGroup[] = [
  'operations',
  'organisation',
  'foodSafety',
  'knowledge',
  'management',
]

export function visibleModules(role: Role, enabled: readonly string[]): ModuleDef[] {
  return MODULES.filter(
    (m) => m.roles.includes(role) && (m.key === 'home' || enabled.includes(m.key)),
  )
}

/** Modules grouped under the "Tareas" bottom tab on mobile. */
export const TASK_MODULES: readonly ModuleKey[] = [
  'haccp',
  'expiry',
  'mise_en_place',
  'checklists',
  'cleaning',
]
