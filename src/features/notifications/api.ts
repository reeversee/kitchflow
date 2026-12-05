import { useEffect } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useActiveMembership } from '@/features/restaurant/RestaurantProvider'
import { supabase } from '@/lib/supabase'
import type { NotificationKind } from './logic'

export interface AppNotification {
  id: string
  kind: NotificationKind
  data: Record<string, unknown>
  link: string
  occurrences: number
  created_at: string
  updated_at: string
  read_at: string | null
}

export const notificationKeys = {
  all: (rid: string) => ['notifications', rid] as const,
  list: (rid: string) => ['notifications', rid, 'list'] as const,
  unread: (rid: string) => ['notifications', rid, 'unread'] as const,
  preferences: (rid: string) => ['notifications', rid, 'preferences'] as const,
}

const COLUMNS = 'id, kind, data, link, occurrences, created_at, updated_at, read_at'
const inRestaurant = (rid: string) =>
  supabase.from('notifications').select(COLUMNS).eq('restaurant_id', rid)

/**
 * Every unread notification (up to 300) plus the latest 50 read ones, newest first: an old unread
 * notice is never pushed out of the list by recent read ones. The server clears read notices
 * after 30 days and any notice after 90.
 */
export function useNotifications() {
  const { restaurant_id: rid } = useActiveMembership()
  return useQuery({
    queryKey: notificationKeys.list(rid),
    queryFn: async () => {
      const [unread, read] = await Promise.all([
        inRestaurant(rid).is('read_at', null).order('updated_at', { ascending: false }).limit(300),
        inRestaurant(rid)
          .not('read_at', 'is', null)
          .order('updated_at', { ascending: false })
          .limit(50),
      ])
      if (unread.error) throw unread.error
      if (read.error) throw read.error
      return [...(unread.data as AppNotification[]), ...(read.data as AppNotification[])].toSorted(
        (x, y) => y.updated_at.localeCompare(x.updated_at),
      )
    },
    refetchInterval: 60_000,
  })
}

export function useUnreadCount() {
  const { restaurant_id: rid } = useActiveMembership()
  return useQuery({
    queryKey: notificationKeys.unread(rid),
    queryFn: async () => {
      const { count, error } = await supabase
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .eq('restaurant_id', rid)
        .is('read_at', null)
      if (error) throw error
      return count ?? 0
    },
    refetchInterval: 60_000,
  })
}

const REFRESH_EVERY = 5 * 60_000

/**
 * Asks the server to recompute the caller's situations (stock, expiry, overdue tasks…) when the
 * app opens, every few minutes while it is visible, and when it comes back to the foreground.
 * The server throttles it too; failures are silent (the list simply stays as it was).
 */
export function useNotificationRefresh() {
  const { restaurant_id: rid } = useActiveMembership()
  const qc = useQueryClient()
  useEffect(() => {
    let last = 0
    const run = async () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < 60_000) return
      last = Date.now()
      const { error } = await supabase.rpc('refresh_notifications', { p_restaurant_id: rid })
      if (!error) await qc.invalidateQueries({ queryKey: notificationKeys.all(rid) })
    }
    void run()
    const timer = window.setInterval(() => void run(), REFRESH_EVERY)
    const onVisible = () => void run()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [rid, qc])
}

/** Marks the given notifications (or all, with `null`) as read. */
export function useMarkRead() {
  const { restaurant_id: rid } = useActiveMembership()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (ids: string[] | null) => {
      const { error } = await supabase.rpc('mark_notifications_read', {
        p_restaurant_id: rid,
        p_ids: ids,
      })
      if (error) throw error
    },
    onSettled: () => qc.invalidateQueries({ queryKey: notificationKeys.all(rid) }),
  })
}

/** Kinds the caller switched off (everything else relevant to the role is on). */
export function useNotificationPreferences() {
  const { restaurant_id: rid } = useActiveMembership()
  return useQuery({
    queryKey: notificationKeys.preferences(rid),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('notification_preferences')
        .select('kind, enabled')
        .eq('restaurant_id', rid)
      if (error) throw error
      return new Set(
        (data as { kind: NotificationKind; enabled: boolean }[])
          .filter((p) => !p.enabled)
          .map((p) => p.kind),
      )
    },
  })
}

export function useSetPreference() {
  const { restaurant_id: rid } = useActiveMembership()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ kind, enabled }: { kind: NotificationKind; enabled: boolean }) => {
      const { error } = await supabase.rpc('set_notification_preference', {
        p_restaurant_id: rid,
        p_kind: kind,
        p_enabled: enabled,
      })
      if (error) throw error
    },
    onSettled: () => qc.invalidateQueries({ queryKey: notificationKeys.all(rid) }),
  })
}
