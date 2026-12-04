import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { ChevronRight, MessageSquareWarning, Plus } from 'lucide-react'
import { Section } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { useActiveIncidents } from './api'

/** Dashboard block: open incidents (urgent and assigned-to-me first) and a one-tap report. */
export function IncidentsSummary() {
  const { t } = useTranslation()
  const { session } = useAuth()
  const active = useActiveIncidents()
  if (active.isLoading) return null
  const list = active.data ?? []
  const urgent = list.filter((i) => i.priority === 'urgent').length
  const mine = list.filter((i) => i.assigned_to === session?.user.id).length
  const alert = active.isError || urgent > 0 || mine > 0
  const detail = active.isError
    ? t('tasksHub.unavailableLine')
    : list.length === 0
      ? t('incidents.summary.none')
      : [
          t('incidents.summary.open', { count: list.length }),
          urgent ? t('incidents.summary.urgent', { count: urgent }) : null,
          mine ? t('incidents.summary.mine', { count: mine }) : null,
        ]
          .filter(Boolean)
          .join(' · ')

  return (
    <Section title={t('incidents.title')}>
      <Link
        to={mine > 0 ? '/incidents?tab=mine' : '/incidents'}
        className="flex min-h-14 items-center gap-3.5 px-4 py-2 hover:bg-surface-2"
      >
        <MessageSquareWarning className="size-5 text-muted" aria-hidden />
        <span className={alert ? 'flex-1 font-semibold text-danger' : 'flex-1 text-muted'}>
          {detail}
        </span>
        <ChevronRight className="size-5 text-subtle" aria-hidden />
      </Link>
      <Link
        to="/incidents/new"
        className="flex min-h-14 items-center gap-3.5 px-4 py-2 font-medium text-accent hover:bg-surface-2"
      >
        <Plus className="size-5" aria-hidden />
        <span className="flex-1">{t('incidents.new')}</span>
      </Link>
    </Section>
  )
}
