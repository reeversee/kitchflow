import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { CloudUpload, TriangleAlert, WifiOff } from 'lucide-react'
import { EmptyState } from '@/components/ui'
import { useActiveMembership } from '@/features/restaurant/RestaurantProvider'
import { cn } from '@/lib/cn'
import { isWaiting, type OutboxOp } from './logic'
import { useOffline } from './OfflineProvider'

export type SyncState = 'pending' | 'conflict' | 'error'

/** Per-item mark: a change made on this device that the server does not have (yet). */
export function SyncMark({
  state,
  className,
}: {
  state: SyncState | undefined
  className?: string
}) {
  const { t } = useTranslation()
  if (!state) return null
  const problem = state !== 'pending'
  const Icon = problem ? TriangleAlert : CloudUpload
  return (
    <span
      className={cn(
        'inline-flex h-6 shrink-0 items-center gap-1 rounded-full border px-2 text-xs font-semibold whitespace-nowrap',
        problem
          ? 'border-transparent bg-warning-soft text-warning'
          : 'border-dashed border-border-strong bg-surface-2 text-muted',
        className,
      )}
    >
      <Icon className="size-3.5" aria-hidden />
      {t(`offline.mark.${state}`)}
    </span>
  )
}

/** Sync state of a queued change for an item (undefined = nothing queued for it). */
export const syncStateOf = (op: OutboxOp | undefined): SyncState | undefined =>
  !op ? undefined : isWaiting(op) ? 'pending' : (op.status as 'conflict' | 'error')

/**
 * App-wide line under the top bar while this device holds changes the server does not have,
 * linking to the list where they can be reviewed. Silent when everything is sent.
 */
export function SyncStatus() {
  const { t } = useTranslation()
  const { ops } = useOffline()
  if (ops.length === 0) return null
  const problems = ops.filter((o) => !isWaiting(o)).length
  const waiting = ops.length - problems
  // The live region announces changes; the link inside keeps its own name and role.
  return (
    <div role="status">
      <Link
        to="/sync"
        className={cn(
          'flex min-h-11 items-center gap-2 py-2 px-gutter text-sm font-medium',
          problems
            ? 'bg-warning-soft text-warning'
            : 'border-b border-dashed border-border-strong bg-surface-2 text-fg',
        )}
      >
        {problems ? (
          <TriangleAlert className="size-4 shrink-0" aria-hidden />
        ) : (
          <CloudUpload className="size-4 shrink-0" aria-hidden />
        )}
        <span className="min-w-0 flex-1">
          {[
            problems ? t('offline.banner.problems', { count: problems }) : null,
            waiting ? t('offline.banner.waiting', { count: waiting }) : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
        <span className="shrink-0 underline underline-offset-4">{t('offline.banner.review')}</span>
      </Link>
    </div>
  )
}

/**
 * On a module page: how many of its records exist only on this device so far (e.g. readings
 * taken without connection), so nobody thinks they are missing or already on the server.
 */
export function QueuedNote({ kind }: { kind: 'temperature' | 'waste' }) {
  const { t } = useTranslation()
  const { ops } = useOffline()
  const { restaurant_id: restaurantId } = useActiveMembership()
  const mine = ops.filter((o) => o.kind === kind && o.restaurantId === restaurantId)
  if (mine.length === 0) return null
  const problem = mine.some((o) => !isWaiting(o))
  return (
    <Link
      to="/sync"
      className={cn(
        'flex min-h-11 items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium',
        problem
          ? 'bg-warning-soft text-warning'
          : 'border border-dashed border-border-strong bg-surface-2 text-fg',
      )}
    >
      {problem ? (
        <TriangleAlert className="size-4 shrink-0" aria-hidden />
      ) : (
        <CloudUpload className="size-4 shrink-0" aria-hidden />
      )}
      <span className="min-w-0 flex-1">
        {t(`offline.queuedNote.${kind}`, { count: mine.length })}
      </span>
      <span className="shrink-0 underline underline-offset-4">{t('offline.banner.review')}</span>
    </Link>
  )
}

/** True when a list was never loaded on this device and there is no connection to load it. */
export const notCachedOffline = (q: { data: unknown; fetchStatus: string }) =>
  q.data === undefined && q.fetchStatus === 'paused'

/**
 * Instead of an empty list (which would wrongly say "nothing to do"): this information was not
 * saved on the device before the connection was lost.
 */
export function NotCachedOffline() {
  const { t } = useTranslation()
  return (
    <EmptyState
      icon={<WifiOff />}
      title={t('offline.notCachedTitle')}
      body={t('offline.notCachedBody')}
    />
  )
}
