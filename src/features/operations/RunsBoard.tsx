import { useMemo } from 'react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { CheckCircle2, ClipboardCheck, ListChecks, Plus, SprayCan } from 'lucide-react'
import { Alert, Badge, EmptyState, ListSkeleton } from '@/components/ui'
import { NotCachedOffline, notCachedOffline } from '@/features/offline/SyncStatus'
import { useActiveMembership, useRestaurant } from '@/features/restaurant/RestaurantProvider'
import { useProfileNames } from '@/features/team/useProfileNames'
import { cn } from '@/lib/cn'
import { formatRelative, formatTime } from '@/lib/format'
import {
  useEnsureToday,
  useLastCleaning,
  useLocalToday,
  useRuns,
  useTemplates,
  useZones,
  type Run,
} from './api'

export type BoardMode = 'checklists' | 'cleaning'

export function runProgress(run: Run) {
  const required = run.items.filter((i) => i.required)
  return { done: required.filter((i) => i.done).length, total: required.length }
}

export function isOverdue(run: Run, now = Date.now()) {
  return run.status === 'open' && run.due_at !== null && new Date(run.due_at).getTime() < now
}

/** Today's checklists (or cleaning tasks): the list people work from during the day. */
export function RunsBoard({ mode }: { mode: BoardMode }) {
  const { t } = useTranslation()
  const { timezone } = useActiveMembership()
  const { can } = useRestaurant()
  const ensure = useEnsureToday()
  const today = useLocalToday(timezone)
  const runs = useRuns(today)
  const zones = useZones()
  const templates = useTemplates()
  const last = useLastCleaning()
  const lead = can('purchasing.confirmOrder')
  const zoneName = useMemo(
    () => new Map((zones.data ?? []).map((z) => [z.id, z.name])),
    [zones.data],
  )
  const cleaning = mode === 'cleaning'

  const list = (runs.data ?? []).filter((r) => (r.kind === 'cleaning') === cleaning)
  const names = useProfileNames(list.flatMap((r) => [r.assigned_to, r.completed_by]))
  const open = list
    .filter((r) => r.status === 'open')
    .toSorted((a, b) => Number(isOverdue(b)) - Number(isOverdue(a)))
  const finished = list.filter((r) => r.status !== 'open')
  const base = cleaning ? '/cleaning' : '/checklists'

  const notToday = cleaning
    ? (templates.data ?? []).filter(
        (tpl) => tpl.kind === 'cleaning' && !list.some((r) => r.template_id === tpl.id),
      )
    : []

  const card = (r: Run) => {
    const p = runProgress(r)
    const overdue = isOverdue(r)
    return (
      <li key={r.id}>
        <Link
          to={`${base}/run/${r.id}`}
          className={cn(
            'flex min-h-20 flex-col gap-2.5 rounded-xl bg-surface px-4 py-3.5 shadow-xs transition-colors duration-150 hover:bg-surface-2/60 active:bg-surface-2',
            overdue && 'ring-1 ring-danger/40 ring-inset',
          )}
        >
          <div className="flex items-start justify-between gap-3">
            <span className="flex min-w-0 flex-col">
              <span className="truncate font-semibold">{r.title}</span>
              <span className="truncate text-sm text-muted">
                {[
                  r.zone_id ? zoneName.get(r.zone_id) : null,
                  r.due_at ? t('operations.dueAt', { time: formatTime(r.due_at, timezone) }) : null,
                  r.assigned_to ? names.data?.get(r.assigned_to) : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </span>
            {r.status === 'completed' ? (
              <Badge tone="success">
                <CheckCircle2 className="size-3.5" aria-hidden />
                {t('operations.completed')}
              </Badge>
            ) : r.status === 'cancelled' ? (
              <Badge>{t('operations.cancelled')}</Badge>
            ) : overdue ? (
              <Badge tone="danger">{t('operations.overdue')}</Badge>
            ) : (
              <span className="text-sm font-semibold tabular-nums">
                {t('operations.progress', p)}
              </span>
            )}
          </div>
          {r.status === 'open' && p.total > 0 && (
            <div className="h-1.5 overflow-hidden rounded-full bg-border" aria-hidden>
              <div
                className={cn('h-full rounded-full', overdue ? 'bg-danger' : 'bg-primary')}
                style={{ width: `${(p.done / p.total) * 100}%` }}
              />
            </div>
          )}
        </Link>
      </li>
    )
  }

  return (
    <div className="flex flex-col gap-5 pb-4">
      <header className="flex items-center justify-between gap-3">
        <h1 className="text-3xl font-bold tracking-[-0.025em] lg:text-4xl">
          {cleaning ? t('cleaning.title') : t('checklists.title')}
        </h1>
        {lead && (
          <div className="-mr-2 flex items-center gap-1">
            <Link
              to={`/checklists/templates${cleaning ? '?kind=cleaning' : ''}`}
              className="inline-flex h-11 items-center rounded-md px-3 text-sm font-semibold text-muted hover:bg-surface-2 hover:text-fg"
            >
              {t('checklists.templates')}
            </Link>
            <Link
              to={`/checklists/templates/new${cleaning ? '?kind=cleaning' : ''}`}
              aria-label={cleaning ? t('cleaning.newTemplate') : t('checklists.newTemplate')}
              className="inline-flex size-11 items-center justify-center rounded-md text-accent hover:bg-surface-2"
            >
              <Plus className="size-6" aria-hidden />
            </Link>
          </div>
        )}
      </header>

      {ensure.isLoading || runs.isLoading ? (
        <ListSkeleton rows={3} />
      ) : notCachedOffline(runs) ? (
        <NotCachedOffline />
      ) : runs.isError || (ensure.isError && !runs.data) ? (
        <Alert tone="danger" title={t('states.errorTitle')} />
      ) : list.length === 0 ? (
        <EmptyState
          icon={cleaning ? <SprayCan /> : <ListChecks />}
          title={cleaning ? t('cleaning.empty') : t('checklists.empty')}
          body={
            lead
              ? cleaning
                ? t('cleaning.emptyBody')
                : t('checklists.emptyBody')
              : cleaning
                ? t('cleaning.emptyCook')
                : t('checklists.emptyCook')
          }
        />
      ) : (
        <>
          {open.length === 0 && (
            <div className="flex items-center gap-3 rounded-xl bg-success-soft px-4 py-3.5 font-semibold text-success">
              <ClipboardCheck className="size-5" aria-hidden />
              {t('checklists.allDone')}
            </div>
          )}
          {open.length > 0 && <ul className="flex flex-col gap-2.5">{open.map(card)}</ul>}
          {finished.length > 0 && (
            <section className="flex flex-col gap-2">
              {open.length > 0 && (
                <h2 className="px-1 text-sm font-semibold text-muted">
                  {t('operations.doneSection')}
                </h2>
              )}
              <ul className="flex flex-col gap-2.5">{finished.map(card)}</ul>
            </section>
          )}
        </>
      )}

      {cleaning && notToday.length > 0 && (
        <section className="flex flex-col gap-1.5">
          <h2 className="px-1 text-sm font-semibold">{t('checklists.templates')}</h2>
          <ul className="divide-y divide-border overflow-hidden rounded-xl bg-surface shadow-xs">
            {notToday.map((tpl) => {
              const lastAt = last.data?.get(tpl.id)
              return (
                <li
                  key={tpl.id}
                  className="flex min-h-14 items-center justify-between gap-3 px-4 py-2"
                >
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate font-medium">{tpl.name}</span>
                    <span className="truncate text-sm text-muted">
                      {tpl.zone_id ? zoneName.get(tpl.zone_id) : t('operations.noZone')}
                    </span>
                  </span>
                  <span className="shrink-0 text-xs text-muted">
                    {lastAt
                      ? t('cleaning.lastDone', { when: formatRelative(lastAt) })
                      : t('cleaning.never')}
                  </span>
                </li>
              )
            })}
          </ul>
        </section>
      )}
    </div>
  )
}

export function ChecklistsPage() {
  return <RunsBoard mode="checklists" />
}

export function CleaningPage() {
  return <RunsBoard mode="cleaning" />
}
