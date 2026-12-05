import { Link, useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import {
  Bell,
  CalendarClock,
  CalendarDays,
  CalendarX,
  CheckCheck,
  ClipboardList,
  ListChecks,
  PackageMinus,
  PackageX,
  SlidersHorizontal,
  ShoppingCart,
  Thermometer,
  TriangleAlert,
  Truck,
  UserCheck,
  type LucideIcon,
} from 'lucide-react'
import { Alert, Badge, Button, Card, EmptyState, ListSkeleton, PageHeader } from '@/components/ui'
import { useActiveMembership } from '@/features/restaurant/RestaurantProvider'
import { cn } from '@/lib/cn'
import { formatDateTime, formatRelative } from '@/lib/format'
import { useNow } from '@/lib/useNow'
import { useMarkRead, useNotifications, useUnreadCount, type AppNotification } from './api'
import { groupByDay, names, num, safeLink, str, type NotificationKind } from './logic'

const ICONS: Record<NotificationKind, LucideIcon> = {
  stock_out: PackageX,
  stock_low: PackageMinus,
  to_order: ShoppingCart,
  order_late: Truck,
  expiry_soon: CalendarClock,
  expired: CalendarX,
  task_overdue: ListChecks,
  prep_pending: ClipboardList,
  task_assigned: UserCheck,
  temperature: Thermometer,
  incident: TriangleAlert,
  schedule: CalendarDays,
}

/** Kinds that point at something wrong (shown with the danger tone, plus words). */
const ALERT_KINDS: readonly NotificationKind[] = ['stock_out', 'expired', 'temperature']

export function NotificationsPage() {
  const { t } = useTranslation()
  const { timezone } = useActiveMembership()
  const list = useNotifications()
  const markRead = useMarkRead()
  const now = useNow()
  // The server's count (all unread), not just what the list shows.
  const unread = useUnreadCount().data ?? list.data?.filter((n) => !n.read_at).length ?? 0

  return (
    <div className="flex flex-col gap-5 pb-4">
      <PageHeader
        title={t('notifications.title')}
        description={
          list.data && list.data.length > 0
            ? unread > 0
              ? t('notifications.unread', { count: unread })
              : t('notifications.allRead')
            : undefined
        }
        actions={
          <Link
            to="/notifications/settings"
            className="inline-flex min-h-11 items-center gap-2 rounded-md px-3 text-[0.9375rem] font-medium text-muted hover:bg-surface-2 hover:text-fg"
          >
            <SlidersHorizontal className="size-[1.125rem]" aria-hidden />
            {t('notifications.settings')}
          </Link>
        }
      />

      {list.isLoading ? (
        <ListSkeleton rows={5} />
      ) : list.isError || !list.data ? (
        <Alert tone="danger" title={t('states.errorTitle')} />
      ) : list.data.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Bell aria-hidden />}
            title={t('notifications.empty.title')}
            body={t('notifications.empty.description')}
          />
        </Card>
      ) : (
        <>
          {unread > 0 && (
            <Button
              variant="secondary"
              className="self-start"
              loading={markRead.isPending && markRead.variables === null}
              onClick={() => markRead.mutate(null)}
            >
              <CheckCheck className="size-[1.125rem]" aria-hidden />
              {t('notifications.markAll')}
            </Button>
          )}
          {groupByDay(list.data, timezone, now).map(({ group, items }) => (
            <section key={group} className="flex flex-col gap-2">
              <h2 className="px-1 text-sm font-semibold text-fg">
                {t(`notifications.groups.${group}`)}
              </h2>
              <Card className="divide-y divide-border overflow-hidden">
                {items.map((n) => (
                  <NotificationRow
                    key={n.id}
                    notification={n}
                    now={now.getTime()}
                    timezone={timezone}
                    onOpen={() => {
                      if (!n.read_at) markRead.mutate([n.id])
                    }}
                  />
                ))}
              </Card>
            </section>
          ))}
        </>
      )}
      <p className="text-sm text-muted">{t('notifications.inApp')}</p>
    </div>
  )
}

function NotificationRow({
  notification: n,
  now,
  timezone,
  onOpen,
}: {
  notification: AppNotification
  now: number
  timezone: string
  onOpen: () => void
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const Icon = ICONS[n.kind] ?? Bell
  const { title, body, urgent } = useNotificationText(n)
  const unread = !n.read_at
  const alert = ALERT_KINDS.includes(n.kind) || urgent

  return (
    <button
      type="button"
      onClick={() => {
        onOpen()
        void navigate(safeLink(n.link))
      }}
      className={cn(
        'flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-surface-2',
        unread && 'bg-primary-soft/40',
      )}
    >
      <span
        className={cn(
          'mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full',
          alert ? 'bg-danger-soft text-danger' : 'bg-surface-2 text-muted',
        )}
      >
        <Icon className="size-[1.125rem]" aria-hidden />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={cn('text-[0.9375rem] text-fg', unread ? 'font-semibold' : 'font-medium')}>
          {title}
        </span>
        {body && <span className="text-sm text-muted">{body}</span>}
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-subtle">
          <time dateTime={n.updated_at} title={formatDateTime(n.updated_at, timezone)}>
            {formatRelative(n.updated_at, now)}
          </time>
          {n.occurrences > 1 && <span>· {t('notifications.times', { count: n.occurrences })}</span>}
          {urgent && <Badge tone="danger">{t('notifications.text.urgent')}</Badge>}
          {unread && <Badge tone="primary">{t('notifications.new')}</Badge>}
        </span>
      </span>
    </button>
  )
}

/** Text in the reader's language from the kind and the parameters stored by the server. */
function useNotificationText(n: AppNotification): {
  title: string
  body: string | null
  urgent: boolean
} {
  const { t } = useTranslation()
  const { timezone } = useActiveMembership()
  const d = n.data
  const list = names(d)
  const count = num(d.count)
  const extra = count - list.length
  const listed = list.length
    ? `${list.join(', ')}${extra > 0 ? ` ${t('notifications.text.more', { count: extra })}` : ''}`
    : null
  switch (n.kind) {
    case 'task_assigned':
      return {
        title: t('notifications.text.task_assigned', { name: str(d.name) }),
        body: null,
        urgent: false,
      }
    case 'temperature':
      return {
        title: t('notifications.text.temperature', {
          equipment: str(d.equipment),
          value: new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(
            num(d.value),
          ),
        }),
        body: null,
        urgent: false,
      }
    case 'incident': {
      const event = str(d.event)
      const key =
        event === 'assigned'
          ? 'notifications.text.incident_assigned'
          : event === 'resolved'
            ? 'notifications.text.incident_resolved'
            : 'notifications.text.incident_created'
      return {
        title: t(key, { title: str(d.title) }),
        body: null,
        urgent: d.priority === 'urgent' && event !== 'resolved',
      }
    }
    case 'schedule':
      return {
        title: t(
          d.event === 'changed'
            ? 'notifications.text.schedule_changed'
            : 'notifications.text.schedule_published',
        ),
        body: str(d.week_start)
          ? t('notifications.text.weekOf', {
              date: formatDateTime(`${str(d.week_start)}T12:00:00Z`, timezone, {
                dateStyle: 'medium',
                timeStyle: undefined,
              }),
            })
          : null,
        urgent: false,
      }
    default:
      return {
        title: t(`notifications.text.${n.kind}`, { count }),
        body: listed,
        urgent: false,
      }
  }
}
