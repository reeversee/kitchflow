import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/features/auth/AuthProvider'
import { changeLocale, isLocale } from '@/lib/i18n'
import { can, type Permission } from '@/lib/permissions'
import { setThemePreference } from '@/lib/theme'
import { contextKey, fetchMyContext } from './api'
import type { Membership, ModuleKey, MyContext } from './types'

interface RestaurantState {
  context: MyContext | undefined
  isLoading: boolean
  error: unknown
  active: Membership | null
  setActive: (restaurantId: string) => void
  refetch: () => Promise<unknown>
  can: (permission: Permission) => boolean
  moduleEnabled: (module: ModuleKey) => boolean
}

const RestaurantContext = createContext<RestaurantState | null>(null)
const activeKey = (userId: string) => `kitchflow.active.${userId}`

export function RestaurantProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth()
  const userId = session?.user.id
  const query = useQuery({
    queryKey: contextKey(userId),
    queryFn: fetchMyContext,
    enabled: Boolean(userId),
  })
  // The stored choice is derived per user; an in-session pick overrides it.
  const storedId = useMemo(() => {
    if (!userId) return null
    try {
      return localStorage.getItem(activeKey(userId))
    } catch {
      return null
    }
  }, [userId])
  const [picked, setPicked] = useState<{ userId: string; restaurantId: string } | null>(null)
  const activeId = picked && picked.userId === userId ? picked.restaurantId : storedId

  // Apply the user's stored preferences once the profile arrives.
  const profile = query.data?.profile
  useEffect(() => {
    if (!profile) return
    if (isLocale(profile.locale)) changeLocale(profile.locale)
    setThemePreference(profile.theme)
  }, [profile])

  const memberships = query.data?.memberships
  const active = useMemo(() => {
    if (!memberships?.length) return null
    return memberships.find((m) => m.restaurant_id === activeId) ?? memberships[0] ?? null
  }, [memberships, activeId])

  // First visit with no personal language: follow the restaurant default.
  useEffect(() => {
    if (active && profile && !profile.locale) changeLocale(active.default_locale)
  }, [active, profile])

  const setActive = useCallback(
    (restaurantId: string) => {
      if (userId) {
        setPicked({ userId, restaurantId })
        try {
          localStorage.setItem(activeKey(userId), restaurantId)
        } catch {
          /* ignore */
        }
      }
    },
    [userId],
  )

  const value = useMemo<RestaurantState>(
    () => ({
      context: query.data,
      isLoading: query.isLoading,
      error: query.error,
      active,
      setActive,
      refetch: query.refetch,
      can: (permission) => can(active?.role, permission),
      moduleEnabled: (module) => Boolean(active?.enabled_modules.includes(module)),
    }),
    [query.data, query.isLoading, query.error, query.refetch, active, setActive],
  )

  return <RestaurantContext.Provider value={value}>{children}</RestaurantContext.Provider>
}

export function useRestaurant(): RestaurantState {
  const ctx = useContext(RestaurantContext)
  if (!ctx) throw new Error('useRestaurant must be used inside RestaurantProvider')
  return ctx
}

/** For screens that only render inside the app shell, where an active membership is guaranteed. */
export function useActiveMembership(): Membership {
  const { active } = useRestaurant()
  if (!active) throw new Error('No active restaurant')
  return active
}
