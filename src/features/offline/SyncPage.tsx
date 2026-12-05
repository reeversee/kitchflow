import { useState } from 'react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import {
  CloudUpload,
  ListChecks,
  PackageCheck,
  ClipboardList,
  Thermometer,
  Trash2,
  type LucideIcon,
} from 'lucide-react'
import { Alert, Button, Card, ConfirmDialog, EmptyState, PageHeader } from '@/components/ui'
import { useToast } from '@/components/ui/Toast'
import { useRestaurant } from '@/features/restaurant/RestaurantProvider'
import { formatRelative } from '@/lib/format'
import { useNow } from '@/lib/useNow'
import { isWaiting, mayHaveArrived, type OpKind, type OutboxOp } from './logic'
import { useOffline } from './OfflineProvider'
import { SyncMark, syncStateOf } from './SyncStatus'

const ICONS: Record<OpKind, LucideIcon> = {
  quick_status: PackageCheck,
  run_item: ListChecks,
  prep_progress: ClipboardList,
  temperature: Thermometer,
  waste: Trash2,
}

/** Error codes with their own explanation; anything else gets the generic one. */
const KNOWN_ERRORS = [
  'expired',
  'forbidden',
  'not_found',
  'invalid_measured_at',
  'equipment_inactive',
  'action_required',
  'past_run_locked',
  'run_cancelled',
  'task_cancelled',
  'insufficient_stock',
  'product_archived',
  'wrong_tracking_mode',
  'operation_conflict',
] as const

function describe(op: OutboxOp, t: TFunction): string {
  switch (op.kind) {
    case 'quick_status': {
      const p = (op as OutboxOp<'quick_status'>).payload
      return t('offline.describe.quick_status', { status: t(`inventory.status.${p.status}`) })
    }
    case 'run_item': {
      const p = (op as OutboxOp<'run_item'>).payload
      if (!p.done) return t('offline.describe.run_item_undone')
      if (p.result === 'fail') return t('offline.describe.run_item_fail')
      return op.detail
        ? t('offline.describe.run_item_value', { value: op.detail })
        : t('offline.describe.run_item_done')
    }
    case 'prep_progress': {
      const p = (op as OutboxOp<'prep_progress'>).payload
      return t('offline.describe.prep_progress', { status: t(`prep.status.${p.status}`) })
    }
    case 'temperature':
      return t('offline.describe.temperature', { value: op.detail ?? '' })
    case 'waste':
      return t('offline.describe.waste', { value: op.detail ?? '' })
  }
}

function explain(op: OutboxOp, t: TFunction): string {
  if (op.status === 'conflict') return t('offline.conflictBody')
  const code = (KNOWN_ERRORS as readonly string[]).includes(op.error ?? '')
    ? (op.error as (typeof KNOWN_ERRORS)[number])
    : 'unknown'
  return t(`offline.errors.${code}`)
}

export function SyncPage() {
  const { t } = useTranslation()
  const toast = useToast()
  const { ops, available, sync, retry, discard } = useOffline()
  const { context } = useRestaurant()
  const now = useNow()
  const [discardingId, setDiscardingId] = useState<string | null>(null)
  // Always the live change: it may be sent (and become uncertain) while the dialog is open.
  const discarding = ops.find((o) => o.id === discardingId) ?? null
  const restaurantName = (id: string) =>
    context?.memberships.find((m) => m.restaurant_id === id)?.restaurant_name ?? ''
  const several = new Set(ops.map((o) => o.restaurantId)).size > 1
  const problems = ops.filter((o) => !isWaiting(o))
  const waiting = ops.filter(isWaiting)

  const row = (op: OutboxOp) => {
    const Icon = ICONS[op.kind]
    const problem = !isWaiting(op)
    return (
      <li key={op.id}>
        <Card className="flex flex-col gap-3 p-4">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-md bg-surface-2 text-muted">
              <Icon className="size-5" aria-hidden />
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <Link
                to={op.link}
                className="flex min-h-11 items-center truncate font-semibold text-fg underline-offset-4 hover:underline"
              >
                {op.label}
              </Link>
              <span className="text-sm text-fg">{describe(op, t)}</span>
              <span className="text-xs text-muted">
                {[
                  t('offline.madeAt', {
                    when: formatRelative(new Date(op.createdAt).toISOString(), now.getTime()),
                  }),
                  several ? restaurantName(op.restaurantId) : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
              <SyncMark state={syncStateOf(op)} className="mt-1 self-start" />
            </div>
          </div>
          {problem && <p className="text-sm text-fg">{explain(op, t)}</p>}
          <div className="flex flex-wrap gap-2">
            {op.status === 'conflict' && (
              <Button onClick={() => void retry(op.id, true)}>{t('offline.applyAnyway')}</Button>
            )}
            {op.status === 'error' && op.error !== 'expired' && (
              <Button variant="secondary" onClick={() => void retry(op.id, false)}>
                {t('offline.retry')}
              </Button>
            )}
            {op.status === 'syncing' ? (
              <span className="flex min-h-11 items-center text-sm text-muted" role="status">
                {t('offline.sending')}
              </span>
            ) : (
              <Button variant="ghost" onClick={() => setDiscardingId(op.id)}>
                {t('offline.discard')}
              </Button>
            )}
          </div>
        </Card>
      </li>
    )
  }

  return (
    <div className="flex flex-col gap-5 pb-4">
      <PageHeader
        title={t('offline.title')}
        description={t('offline.description')}
        actions={
          waiting.length > 0 ? (
            <Button
              variant="secondary"
              icon={<CloudUpload className="size-4" aria-hidden />}
              onClick={() => {
                if (!navigator.onLine) toast.show(t('offline.stillOffline'), { tone: 'info' })
                sync()
              }}
            >
              {t('offline.sendNow')}
            </Button>
          ) : undefined
        }
      />
      {!available && <Alert tone="warning">{t('offline.unavailable')}</Alert>}
      {ops.length === 0 ? (
        <EmptyState
          icon={<CloudUpload />}
          title={t('offline.emptyTitle')}
          body={t('offline.emptyBody')}
        />
      ) : (
        <>
          {problems.length > 0 && (
            <section aria-labelledby="sync-problems" className="flex flex-col gap-2">
              <h2 id="sync-problems" className="px-1 text-sm font-semibold text-fg">
                {t('offline.needsReview')}
              </h2>
              <ul className="flex flex-col gap-2">{problems.map(row)}</ul>
            </section>
          )}
          {waiting.length > 0 && (
            <section aria-labelledby="sync-waiting" className="flex flex-col gap-2">
              <h2 id="sync-waiting" className="px-1 text-sm font-semibold text-fg">
                {t('offline.waitingTitle')}
              </h2>
              <p className="px-1 text-sm text-muted">{t('offline.waitingBody')}</p>
              <ul className="flex flex-col gap-2">{waiting.map(row)}</ul>
            </section>
          )}
        </>
      )}
      <ConfirmDialog
        open={discarding !== null}
        title={t('offline.discardTitle')}
        body={
          discarding
            ? `${discarding.label}: ${describe(discarding, t)}. ${t(
                // A change already sent once may be on the server even though no answer came.
                mayHaveArrived(discarding) ? 'offline.discardBodyUncertain' : 'offline.discardBody',
              )}`
            : ''
        }
        confirmLabel={t('offline.discard')}
        destructive
        onConfirm={() => {
          if (!discarding) return setDiscardingId(null)
          void discard(discarding).then((result) => {
            if (result === 'changed') {
              // Keep the dialog open with the updated explanation: confirm again.
              toast.show(t('offline.discardChanged'), { tone: 'info' })
              return
            }
            if (result === 'sending') toast.show(t('offline.discardTooLate'), { tone: 'info' })
            setDiscardingId(null)
          })
        }}
        onClose={() => setDiscardingId(null)}
      />
    </div>
  )
}
