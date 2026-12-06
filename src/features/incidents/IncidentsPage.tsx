import { Link, useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { CheckCircle2, MessageSquareWarning, Plus } from 'lucide-react'
import {
  Alert,
  Badge,
  EmptyState,
  ListSkeleton,
  SegmentedControl,
  type Tone,
} from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { useProfileNames } from '@/features/team/useProfileNames'
import { cn } from '@/lib/cn'
import { formatRelative } from '@/lib/format'
import {
  useActiveIncidents,
  useDoneIncidents,
  type Incident,
  type IncidentPriority,
  type IncidentStatus,
} from './api'

export const STATUS_TONE: Record<IncidentStatus, Tone> = {
  open: 'warning',
  in_review: 'info',
  in_progress: 'info',
  resolved: 'success',
  closed: 'neutral',
}
export const PRIORITY_TONE: Record<IncidentPriority, Tone> = {
  low: 'neutral',
  normal: 'neutral',
  high: 'warning',
  urgent: 'danger',
}

type Tab = 'active' | 'mine' | 'done'

export function IncidentsPage() {
  const { t } = useTranslation()
  const { session } = useAuth()
  const me = session?.user.id
  const [params, setParams] = useSearchParams()
  const tab = (['active', 'mine', 'done'] as const).find((x) => x === params.get('tab')) ?? 'active'
  const setTab = (next: Tab) => setParams(next === 'active' ? {} : { tab: next }, { replace: true })
  const active = useActiveIncidents()
  const done = useDoneIncidents(tab === 'done')
  const query = tab === 'done' ? done : active
  const list = (query.data ?? []).filter((i) => tab !== 'mine' || i.assigned_to === me)
  const names = useProfileNames(list.flatMap((i) => [i.created_by, i.assigned_to]))
  const mineCount = (active.data ?? []).filter((i) => i.assigned_to === me).length

  return (
    <div className="flex flex-col gap-4 pb-4">
      <header className="flex items-center justify-between gap-3">
        <h1 className="text-3xl font-bold tracking-[-0.025em] lg:text-4xl">
          {t('incidents.title')}
        </h1>
        <Link
          to="/incidents/new"
          className="inline-flex h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-full bg-primary-soft font-semibold whitespace-nowrap text-primary-soft-fg sm:px-4"
        >
          <Plus className="size-5 sm:size-[1.125rem]" aria-hidden />
          {/* Icon-only on phones so the title keeps one line; the name stays for screen readers. */}
          <span className="sr-only sm:not-sr-only">{t('incidents.new')}</span>
        </Link>
      </header>
      <SegmentedControl
        label={t('incidents.title')}
        hideLabel
        value={tab}
        onChange={setTab}
        options={[
          { value: 'active', label: t('incidents.tabs.active') },
          {
            value: 'mine',
            label: mineCount
              ? `${t('incidents.tabs.mine')} (${mineCount})`
              : t('incidents.tabs.mine'),
          },
          { value: 'done', label: t('incidents.tabs.done') },
        ]}
      />
      {query.isLoading ? (
        <ListSkeleton rows={4} />
      ) : query.isError ? (
        <Alert tone="danger" title={t('states.errorTitle')} />
      ) : list.length === 0 ? (
        <EmptyState
          icon={tab === 'done' ? <CheckCircle2 /> : <MessageSquareWarning />}
          title={
            tab === 'done'
              ? t('incidents.emptyDone')
              : tab === 'mine'
                ? t('incidents.emptyMine')
                : t('incidents.empty')
          }
          body={tab === 'active' ? t('incidents.emptyBody') : undefined}
        />
      ) : (
        <ul className="flex flex-col gap-2.5">
          {list.map((i) => (
            <IncidentRow key={i.id} incident={i} names={names.data} />
          ))}
        </ul>
      )}
    </div>
  )
}

function IncidentRow({
  incident: i,
  names,
}: {
  incident: Incident
  names: Map<string, string> | undefined
}) {
  const { t } = useTranslation()
  const urgent = i.priority === 'urgent' && i.status !== 'in_progress'
  return (
    <li>
      <Link
        to={`/incidents/${i.id}`}
        className={cn(
          'flex min-h-20 flex-col gap-1.5 rounded-xl bg-surface px-4 py-3 shadow-xs active:bg-surface-2',
          urgent && 'ring-1 ring-danger/40 ring-inset',
        )}
      >
        <span className="flex items-start justify-between gap-3">
          <span className="min-w-0 font-semibold text-pretty">{i.title}</span>
          <Badge tone={STATUS_TONE[i.status]}>{t(`incidents.status.${i.status}`)}</Badge>
        </span>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
          {(i.priority === 'urgent' || i.priority === 'high') && (
            <Badge tone={PRIORITY_TONE[i.priority]}>
              {t(`incidents.priorities.${i.priority}`)}
            </Badge>
          )}
          <span>{t(`incidents.categories.${i.category}`)}</span>
          <span aria-hidden>·</span>
          <span>{formatRelative(i.created_at)}</span>
          <span aria-hidden>·</span>
          <span>
            {i.assigned_to
              ? t('incidents.assignedTo', { name: names?.get(i.assigned_to) ?? '' })
              : t('incidents.unassigned')}
          </span>
        </span>
      </Link>
    </li>
  )
}
