import type { Page, Route } from '@playwright/test'
import { demoProducts, handleInventory, type MockProduct } from './mock-inventory'
import { demoPurchasing, handlePurchasing, type PurchasingState } from './mock-purchasing'
import { demoFoodSafety, handleFoodSafety, type FoodSafetyState } from './mock-food-safety'
import { demoLots, handleLots, type LotsState } from './mock-lots'
import { demoWaste, handleWaste, type WasteState } from './mock-waste'
import { demoRecipes, handleRecipes, type RecipesState } from './mock-recipes'
import { demoOps, handleOps, type OpsState } from './mock-operations'
import {
  demoNotifications,
  handleNotifications,
  type NotificationsState,
} from './mock-notifications'
import { demoReports, handleReports, type ReportsState } from './mock-reports'
import { demoData, handleData } from './mock-data'
import { COOK_ID, demoSchedules, handleSchedules, type SchedulesState } from './mock-schedules'

/**
 * In-memory fake of the Supabase endpoints the UI calls. It mirrors response SHAPES only;
 * authorisation logic is tested against real SQL in supabase/tests (PGlite).
 */
export const API = 'https://e2e-mock.supabase.test'

type Role = 'admin' | 'head_chef' | 'cook'

export interface MockState {
  user: { id: string; email: string; name: string; locale?: 'es' | 'it' | null }
  isPlatformAdmin?: boolean
  memberships: { restaurant_id: string; restaurant_name: string; role: Role }[]
  members?: {
    membership_id: string
    user_id: string
    display_name: string
    email: string | null
    role: Role
    status: 'active' | 'removed'
  }[]
  invitations?: Record<string, unknown>[]
  validInviteCode?: string
  products?: MockProduct[]
  purchasing?: PurchasingState
  ops?: OpsState
  foodSafety?: FoodSafetyState
  lots?: LotsState
  waste?: WasteState
  recipes?: RecipesState
  schedules?: SchedulesState
  reports?: ReportsState
  notifications?: NotificationsState
}

const b64url = (obj: unknown) => Buffer.from(JSON.stringify(obj)).toString('base64url')

export function fakeJwt(userId: string, email: string) {
  const exp = Math.floor(Date.now() / 1000) + 3600
  return `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url({ sub: userId, email, role: 'authenticated', exp, aud: 'authenticated' })}.sig`
}

export function sessionFor(state: MockState) {
  const now = Math.floor(Date.now() / 1000)
  return {
    access_token: fakeJwt(state.user.id, state.user.email),
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: now + 3600,
    refresh_token: 'refresh-token',
    user: {
      id: state.user.id,
      aud: 'authenticated',
      role: 'authenticated',
      email: state.user.email,
      app_metadata: {},
      user_metadata: {},
      created_at: new Date().toISOString(),
    },
  }
}

function context(state: MockState) {
  return {
    user_id: state.user.id,
    profile: {
      id: state.user.id,
      display_name: state.user.name,
      locale: state.user.locale ?? null,
      theme: 'system',
    },
    is_platform_admin: Boolean(state.isPlatformAdmin),
    memberships: state.memberships.map((m) => ({
      membership_id: `m-${m.restaurant_id}`,
      timezone: 'Atlantic/Canary',
      default_locale: 'es',
      enabled_modules: [
        'inventory',
        'purchasing',
        'suppliers',
        'mise_en_place',
        'checklists',
        'cleaning',
        'expiry',
        'haccp',
        'waste',
        'recipes',
        'allergens',
        'incidents',
        'schedules',
        'reports',
      ],
      ...m,
    })),
  }
}

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })

export async function mockSupabase(
  page: Page,
  state: MockState,
  opts: { signedIn?: boolean } = {},
) {
  const calls: { path: string; body: unknown }[] = []
  const products = state.products ?? demoProducts()
  const favorites = new Set<string>()
  const purchasing = state.purchasing ?? demoPurchasing()
  const ops = state.ops ?? demoOps()
  const foodSafety = state.foodSafety ?? demoFoodSafety()
  const lots = state.lots ?? demoLots()
  const waste = state.waste ?? demoWaste()
  const recipes = state.recipes ?? demoRecipes()
  const schedules = state.schedules ?? demoSchedules()
  const reports = state.reports ?? demoReports()
  const data = demoData()
  const lead = state.memberships[0]?.role !== 'cook'
  const notifications = state.notifications ?? demoNotifications(lead)
  const stock = {
    take: (productId: string, quantity: number) => {
      const p = products.find((x) => x.id === productId)
      if (!p || p.quantity < quantity) return false
      p.quantity -= quantity
      return true
    },
    name: (productId: string) => products.find((x) => x.id === productId)?.name,
  }

  if (opts.signedIn) {
    await page.addInitScript((session) => {
      localStorage.setItem('kitchflow.auth', JSON.stringify(session))
    }, sessionFor(state))
  }

  await page.route(`${API}/**`, async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    const path = url.pathname
    const body = req.postDataJSON?.() ?? null
    calls.push({ path, body })

    if (req.method() === 'OPTIONS')
      return route.fulfill({
        status: 204,
        headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
      })

    if (await handleNotifications(route, notifications)) return
    if (await handleReports(route, reports)) return
    if (await handleData(route, data, products, state.memberships[0]?.role ?? 'cook')) return
    if (await handleSchedules(route, schedules, state.user.id, lead)) return
    if (await handleInventory(route, products, favorites)) return
    if (await handlePurchasing(route, purchasing, products)) return
    if (await handleOps(route, ops)) return
    if (await handleFoodSafety(route, foodSafety, state.user.id)) return
    if (await handleLots(route, lots, state.user.id)) return
    if (await handleWaste(route, waste, state.user.id, stock)) return
    if (await handleRecipes(route, recipes, state.user.id)) return

    if (path === '/auth/v1/token') {
      const b = body as { email?: string; password?: string }
      if (b?.email === state.user.email && b?.password && b.password.length >= 10)
        return json(route, sessionFor(state))
      return json(
        route,
        {
          error: 'invalid_grant',
          error_description: 'Invalid login credentials',
          code: 'invalid_credentials',
        },
        400,
      )
    }
    if (path === '/auth/v1/logout') return route.fulfill({ status: 204 })
    if (path === '/auth/v1/user') return json(route, sessionFor(state).user)

    if (path === '/rest/v1/rpc/my_context') return json(route, context(state))
    if (path === '/rest/v1/rpc/upsert_my_profile') return json(route, null)
    if (path === '/rest/v1/rpc/list_members') return json(route, state.members ?? [])
    if (path === '/rest/v1/rpc/create_invitation') {
      const b = body as { p_role: Role; p_max_uses: number }
      return json(route, {
        id: 'inv-new',
        code: 'K7M2P-QX9RT',
        expires_at: new Date(Date.now() + 72 * 3600e3).toISOString(),
        role: b.p_role,
        max_uses: b.p_max_uses,
      })
    }
    if (path === '/rest/v1/restaurant_invitations') return json(route, state.invitations ?? [])
    if (path === '/rest/v1/rpc/update_restaurant') return json(route, null)

    if (path === '/functions/v1/join') {
      const b = body as { action: string; code: string }
      const valid = b.code?.replace(/[^A-Z0-9]/gi, '').toUpperCase() === state.validInviteCode
      if (!valid) return json(route, { ok: false, error: 'invalid' })
      if (b.action === 'preview')
        return json(route, {
          ok: true,
          restaurant_name: state.memberships[0]?.restaurant_name ?? 'Demo',
          role: 'cook',
          expires_at: new Date(Date.now() + 864e5).toISOString(),
        })
      return json(route, { ok: true })
    }
    if (path === '/functions/v1/reset-password') return json(route, { ok: true })

    return json(route, { message: `unmocked ${req.method()} ${path}` }, 501)
  })

  return {
    calls,
    products,
    purchasing,
    ops,
    foodSafety,
    lots,
    waste,
    recipes,
    schedules,
    reports,
    notifications,
    data,
  }
}

export const cook: MockState = {
  user: {
    id: '00000000-0000-4000-8000-000000000003',
    email: 'cocinero@demo.test',
    name: 'Lucía Cocinera',
  },
  memberships: [{ restaurant_id: 'r-1', restaurant_name: 'Trattoria del Puerto', role: 'cook' }],
  validInviteCode: 'K7M2PQX9RT',
}

export const admin: MockState = {
  user: {
    id: '00000000-0000-4000-8000-000000000001',
    email: 'admin@demo.test',
    name: 'Marco Admin',
  },
  memberships: [
    { restaurant_id: 'r-1', restaurant_name: 'Trattoria del Puerto', role: 'admin' },
    { restaurant_id: 'r-2', restaurant_name: 'Bistró La Laguna', role: 'admin' },
  ],
  members: [
    {
      membership_id: 'm1',
      user_id: '00000000-0000-4000-8000-000000000001',
      display_name: 'Marco Admin',
      email: 'admin@demo.test',
      role: 'admin',
      status: 'active',
    },
    {
      membership_id: 'm2',
      user_id: 'u2',
      display_name: 'Ana Jefa',
      email: 'jefa@demo.test',
      role: 'head_chef',
      status: 'active',
    },
    {
      membership_id: 'm3',
      user_id: COOK_ID,
      display_name: 'Lucía Cocinera',
      email: 'cocinero@demo.test',
      role: 'cook',
      status: 'active',
    },
  ],
  invitations: [],
}
