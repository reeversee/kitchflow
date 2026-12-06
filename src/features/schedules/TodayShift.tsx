import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { BellRing, CalendarDays, ChevronRight } from 'lucide-react'
import { Section, ModuleIcon } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { useLocalToday } from '@/features/operations/api'
import { useActiveMembership } from '@/features/restaurant/RestaurantProvider'
import { useScheduleEntries, useScheduleNotices } from './api'
import { describeShift } from './logic'

/** Dashboard block: the caller's shift today and unseen schedule changes. Hidden when there is neither. */
export function TodayShift() {
  const { t } = useTranslation()
  const { session } = useAuth()
  const { timezone } = useActiveMembership()
  const today = useLocalToday(timezone)
  const entries = useScheduleEntries(today, today)
  const notices = useScheduleNotices()
  const mine = (entries.data ?? []).find((e) => e.user_id === session?.user.id)
  const unseen = notices.data?.length ?? 0
  if (!mine && unseen === 0) return null

  return (
    <Section title={t('schedules.title')}>
      {mine && (
        <Link
          to="/schedules"
          className="flex min-h-14 items-center gap-3.5 px-4 py-2 hover:bg-surface-2"
        >
          <ModuleIcon icon={CalendarDays} tone="green" />
          <span className="flex min-w-0 flex-1 flex-col">
            {mine.kind === 'shift' ? (
              <>
                <span className="text-sm text-muted">{t('schedules.dashboardToday')}</span>
                <span className="font-semibold tabular-nums">
                  {describeShift(mine)}
                  {mine.station && (
                    <span className="font-normal text-muted"> · {mine.station}</span>
                  )}
                </span>
              </>
            ) : (
              <span className="font-semibold">
                {t('schedules.dashboardOff', { kind: t(`schedules.kinds.${mine.kind}`) })}
              </span>
            )}
          </span>
          <ChevronRight className="size-5 text-subtle" aria-hidden />
        </Link>
      )}
      {unseen > 0 && (
        <Link
          to="/schedules"
          className="flex min-h-14 items-center gap-3.5 px-4 py-2 hover:bg-surface-2"
        >
          <BellRing className="size-5 text-info" aria-hidden />
          <span className="flex-1 font-semibold text-info">{t('schedules.noticesTitle')}</span>
          <ChevronRight className="size-5 text-subtle" aria-hidden />
        </Link>
      )}
    </Section>
  )
}
