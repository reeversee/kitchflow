import { useState } from 'react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { ChevronRight, Settings, Smartphone, Sparkles, Users } from 'lucide-react'
import { EmptyState, Section } from '@/components/ui'
import { isStandalone } from '@/components/system/InstallHelp'
import { useActiveMembership, useRestaurant } from '@/features/restaurant/RestaurantProvider'
import { formatLongDate, hourInZone } from '@/lib/format'

function greetingKey(hour: number) {
  if (hour < 13) return 'dashboard.greetingMorning' as const
  if (hour < 20) return 'dashboard.greetingAfternoon' as const
  return 'dashboard.greetingEvening' as const
}

function StepRow({
  to,
  icon,
  title,
  body,
}: {
  to: string
  icon: React.ReactNode
  title: string
  body: string
}) {
  return (
    <Link
      to={to}
      className="flex min-h-16 items-center gap-3.5 px-4 py-3 transition-colors hover:bg-surface-2"
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary-soft-fg [&>svg]:size-[1.125rem]">
        {icon}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-semibold text-fg">{title}</span>
        <span className="text-sm text-muted">{body}</span>
      </span>
      <ChevronRight className="size-5 text-subtle" aria-hidden />
    </Link>
  )
}

/**
 * Answers "what needs attention right now?". Until operational modules ship there is no data to
 * show, so it says so plainly — no invented metrics — and offers the real next steps.
 */
export function DashboardPage() {
  const { t } = useTranslation()
  const membership = useActiveMembership()
  const { context, can } = useRestaurant()
  const [now] = useState(() => new Date())
  const name = context?.profile?.display_name?.split(' ')[0] ?? ''

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-1">
        <p className="text-sm font-medium text-muted first-letter:uppercase">
          <time dateTime={now.toISOString()}>{formatLongDate(now, membership.timezone)}</time>
        </p>
        <h1 className="text-2xl font-bold tracking-[-0.02em] text-fg">
          {t(greetingKey(hourInZone(now, membership.timezone)), { name })}
        </h1>
      </header>

      <Section title={t('dashboard.attentionTitle')}>
        <EmptyState
          icon={<Sparkles />}
          title={t('dashboard.nothingYetTitle')}
          body={t('dashboard.nothingYetBody')}
        />
      </Section>

      <Section title={t('dashboard.nextSteps')}>
        {can('team.invite') && (
          <StepRow
            to="/team/invitations"
            icon={<Users />}
            title={t('dashboard.stepInvite')}
            body={t('dashboard.stepInviteBody')}
          />
        )}
        {can('restaurant.configure') && (
          <StepRow
            to="/settings"
            icon={<Settings />}
            title={t('dashboard.stepSettings')}
            body={t('dashboard.stepSettingsBody')}
          />
        )}
        {!isStandalone() && (
          <StepRow
            to="/profile#install"
            icon={<Smartphone />}
            title={t('dashboard.stepInstall')}
            body={t('dashboard.stepInstallBody')}
          />
        )}
      </Section>
    </div>
  )
}
