import { NavLink } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Bell } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useNotificationRefresh, useUnreadCount } from './api'

/** Keeps the caller's situations (stock, expiry, overdue tasks…) current while the app is open. */
export function NotificationSync() {
  useNotificationRefresh()
  return null
}

/** Unread count as text, never colour alone ("99+" above 99). */
export function UnreadBadge({ count, className }: { count: number; className?: string }) {
  if (count <= 0) return null
  return (
    <span
      aria-hidden
      className={cn(
        'inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-danger px-1.5 text-xs font-bold text-on-state tabular-nums',
        className,
      )}
    >
      {count > 99 ? '99+' : count}
    </span>
  )
}

/** Top bar bell (phones): goes to the notification centre and shows how many are unread. */
export function NotificationBell() {
  const { t } = useTranslation()
  const unread = useUnreadCount().data ?? 0
  const label =
    unread > 0 ? t('notifications.bellUnread', { count: unread }) : t('notifications.bell')
  return (
    <NavLink
      to="/notifications"
      aria-label={label}
      title={label}
      className={({ isActive }) =>
        cn(
          'relative inline-flex size-11 shrink-0 items-center justify-center rounded-md text-muted hover:bg-surface-2 hover:text-fg',
          isActive && 'text-fg',
        )
      }
    >
      <Bell className="size-[1.375rem]" aria-hidden />
      <UnreadBadge count={unread} className="absolute top-1 right-0.5 ring-2 ring-bg" />
    </NavLink>
  )
}
