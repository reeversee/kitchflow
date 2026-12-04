import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, Check, Lock } from 'lucide-react'
import { Alert, Badge, Button, ConfirmDialog, Input, ListSkeleton } from '@/components/ui'
import { useToast } from '@/components/ui/Toast'
import { StatePage } from '@/components/system/StatePage'
import { useActiveMembership, useRestaurant } from '@/features/restaurant/RestaurantProvider'
import { useProfileNames } from '@/features/team/useProfileNames'
import { parseQuantityInput } from '@/features/inventory/stock'
import { cn } from '@/lib/cn'
import { rpcErrorCode } from '@/lib/errors'
import { formatTime } from '@/lib/format'
import { cancelRun, localDate, opsKeys, setRunItem, useRun, useZones, type RunItem } from './api'
import { runProgress } from './RunsBoard'

const KNOWN = [
  'value_required',
  'result_required',
  'issue_note_required',
  'past_run_locked',
  'run_cancelled',
] as const

function useRunError() {
  const { t } = useTranslation()
  return (e: unknown) => {
    if (!navigator.onLine) return t('inventory.offlineNotSaved')
    const code = rpcErrorCode(e)
    return (KNOWN as readonly string[]).includes(code)
      ? t(`operations.errors.${code as (typeof KNOWN)[number]}`)
      : t('inventory.saveError')
  }
}

export function RunPage() {
  const { id = '' } = useParams()
  const { t } = useTranslation()
  const toast = useToast()
  const queryClient = useQueryClient()
  const { can } = useRestaurant()
  const { restaurant_id: rid, timezone } = useActiveMembership()
  const run = useRun(id)
  const zones = useZones()
  const [cancelling, setCancelling] = useState(false)
  const names = useProfileNames((run.data?.items ?? []).map((i) => i.done_by))
  const lead = can('purchasing.confirmOrder')

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: opsKeys.run(id) })
    void queryClient.invalidateQueries({ queryKey: ['ops', rid, 'runs'] })
    void queryClient.invalidateQueries({ queryKey: opsKeys.lastCleaning(rid) })
  }
  const cancel = useMutation({
    mutationFn: () => cancelRun(id),
    onSuccess: () => {
      toast.show(t('checklists.runCancelled'))
      setCancelling(false)
      refresh()
    },
    onError: () => toast.show(t('inventory.saveError'), { tone: 'error' }),
  })

  if (run.isLoading) return <ListSkeleton rows={4} />
  const r = run.data
  if (!r) return <StatePage icon={<Lock />} title={t('states.notFoundTitle')} body="" />

  const p = runProgress(r)
  const back = r.kind === 'cleaning' ? '/cleaning' : '/checklists'
  const locked = r.status === 'cancelled' || (r.run_date !== localDate(timezone) && !lead)
  const zone = r.zone_id ? zones.data?.find((z) => z.id === r.zone_id)?.name : null

  return (
    <div className="flex flex-col gap-4 pb-8">
      <header className="flex flex-col gap-2">
        <Link
          to={back}
          aria-label={t('app.back')}
          className="-ml-2 inline-flex size-11 items-center justify-center rounded-md text-muted hover:bg-surface-2"
        >
          <ArrowLeft className="size-5" aria-hidden />
        </Link>
        <div className="flex items-start justify-between gap-3">
          <h1 className="text-2xl font-bold tracking-[-0.02em] text-balance">{r.title}</h1>
          {r.status === 'completed' ? (
            <Badge tone="success">{t('operations.completed')}</Badge>
          ) : r.status === 'cancelled' ? (
            <Badge>{t('operations.cancelled')}</Badge>
          ) : (
            <span className="pt-1 text-sm font-semibold tabular-nums">
              {t('operations.progress', p)}
            </span>
          )}
        </div>
        <p className="text-sm text-muted">
          {[
            t(`operations.kinds.${r.kind}`),
            zone,
            r.due_at ? t('operations.dueAt', { time: formatTime(r.due_at, timezone) }) : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
        {r.status === 'open' && p.total > 0 && (
          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={p.total}
            aria-valuenow={p.done}
            aria-label={t('operations.progress', p)}
            className="h-2 overflow-hidden rounded-full bg-sunken"
          >
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-300"
              style={{ width: `${(p.done / p.total) * 100}%` }}
            />
          </div>
        )}
      </header>

      {locked && r.status !== 'cancelled' && (
        <Alert tone="info">{t('operations.pastLocked')}</Alert>
      )}

      <ul className="flex flex-col gap-2.5">
        {r.items.map((item) => (
          <ItemRow
            // Remount when someone else saves this step so inputs never show stale values.
            key={`${item.id}:${item.done_at ?? ''}:${item.value_number ?? ''}:${item.value_text ?? ''}:${item.result ?? ''}`}
            item={item}
            locked={locked}
            doneBy={item.done_by ? (names.data?.get(item.done_by) ?? '') : ''}
            onSaved={refresh}
          />
        ))}
      </ul>

      {lead && r.status === 'open' && (
        <Button variant="danger" onClick={() => setCancelling(true)}>
          {t('checklists.cancelRun')}
        </Button>
      )}
      <ConfirmDialog
        open={cancelling}
        title={t('checklists.cancelRun')}
        body={t('checklists.cancelRunBody')}
        confirmLabel={t('checklists.cancelRun')}
        destructive
        loading={cancel.isPending}
        onConfirm={() => cancel.mutate()}
        onClose={() => setCancelling(false)}
      />
    </div>
  )
}

function ItemRow({
  item,
  locked,
  doneBy,
  onSaved,
}: {
  item: RunItem
  locked: boolean
  doneBy: string
  onSaved: () => void
}) {
  const { t } = useTranslation()
  const { timezone } = useActiveMembership()
  const errorMessage = useRunError()
  const [num, setNum] = useState(
    item.value_number !== null ? String(item.value_number).replace('.', ',') : '',
  )
  const [text, setText] = useState(item.value_text ?? '')
  const [failing, setFailing] = useState(item.result === 'fail')
  const [note, setNote] = useState(item.issue_note ?? '')
  const [error, setError] = useState<string | null>(null)

  const save = useMutation({
    mutationFn: setRunItem,
    onSuccess: () => {
      setError(null)
      onSaved()
    },
    onError: (e) => setError(errorMessage(e)),
  })
  const busy = save.isPending

  const meta =
    item.done && item.done_at
      ? t('operations.doneBy', { name: doneBy, time: formatTime(item.done_at, timezone) })
      : null

  return (
    <li
      className={cn(
        'rounded-lg border bg-surface shadow-xs',
        item.done ? 'border-success/40' : 'border-border',
      )}
    >
      {item.response_type === 'check' ? (
        <button
          type="button"
          role="checkbox"
          aria-checked={item.done}
          disabled={locked || busy}
          onClick={() => save.mutate({ itemId: item.id, done: !item.done })}
          className="flex min-h-16 w-full items-center gap-3.5 px-4 py-3 text-left disabled:cursor-not-allowed"
        >
          <CheckMark on={item.done} />
          <ItemText item={item} meta={meta} />
        </button>
      ) : (
        <div className="flex flex-col gap-3 px-4 py-3">
          <div className="flex items-center gap-3.5">
            <CheckMark on={item.done} />
            <ItemText item={item} meta={meta} />
          </div>
          {item.response_type === 'number' && (
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                const v = parseQuantityInput(num.replace('-', ''), true)
                if (v === null) return setError(t('operations.errors.value_required'))
                save.mutate({
                  itemId: item.id,
                  done: true,
                  valueNumber: num.trim().startsWith('-') ? -v : v,
                })
              }}
            >
              <label className="relative flex-1">
                <span className="sr-only">{item.text}</span>
                <Input
                  inputMode="decimal"
                  value={num}
                  disabled={locked}
                  placeholder={t('operations.valuePlaceholder')}
                  onChange={(e) => setNum(e.target.value)}
                  className="pr-14 text-lg font-semibold tabular-nums"
                />
                {item.unit_label && (
                  <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-muted">
                    {item.unit_label}
                  </span>
                )}
              </label>
              <Button
                type="submit"
                size="lg"
                disabled={locked}
                loading={busy}
                aria-label={t('app.save')}
              >
                <Check className="size-5" aria-hidden />
              </Button>
            </form>
          )}
          {item.response_type === 'text' && (
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                if (!text.trim()) return setError(t('operations.errors.value_required'))
                save.mutate({ itemId: item.id, done: true, valueText: text })
              }}
            >
              <label className="flex-1">
                <span className="sr-only">{item.text}</span>
                <Input
                  value={text}
                  maxLength={300}
                  disabled={locked}
                  placeholder={t('operations.textPlaceholder')}
                  onChange={(e) => setText(e.target.value)}
                />
              </label>
              <Button
                type="submit"
                size="lg"
                disabled={locked}
                loading={busy}
                aria-label={t('app.save')}
              >
                <Check className="size-5" aria-hidden />
              </Button>
            </form>
          )}
          {item.response_type === 'pass_fail' && (
            <div className="flex flex-col gap-2">
              <div role="group" aria-label={item.text} className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  aria-pressed={item.result === 'ok'}
                  disabled={locked || busy}
                  onClick={() => {
                    setFailing(false)
                    save.mutate({ itemId: item.id, done: true, result: 'ok' })
                  }}
                  className={cn(
                    'min-h-12 rounded-md border font-semibold',
                    item.result === 'ok'
                      ? 'border-success bg-success text-white dark:text-[#0a1f10]'
                      : 'border-border-strong text-success',
                  )}
                >
                  {t('operations.pass')}
                </button>
                <button
                  type="button"
                  aria-pressed={item.result === 'fail' || failing}
                  disabled={locked || busy}
                  onClick={() => setFailing(true)}
                  className={cn(
                    'min-h-12 rounded-md border font-semibold',
                    item.result === 'fail' || failing
                      ? 'border-danger bg-danger text-white dark:text-[#1f0b0b]'
                      : 'border-border-strong text-danger',
                  )}
                >
                  {t('operations.fail')}
                </button>
              </div>
              {(failing || item.result === 'fail') && (
                <form
                  className="flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (!note.trim()) return setError(t('operations.errors.issue_note_required'))
                    save.mutate({ itemId: item.id, done: true, result: 'fail', issueNote: note })
                  }}
                >
                  <label className="flex-1">
                    <span className="sr-only">{t('operations.issueNote')}</span>
                    <Input
                      value={note}
                      maxLength={300}
                      disabled={locked}
                      placeholder={t('operations.issueNotePlaceholder')}
                      onChange={(e) => setNote(e.target.value)}
                    />
                  </label>
                  <Button
                    type="submit"
                    size="lg"
                    variant="danger"
                    disabled={locked}
                    loading={busy}
                    aria-label={t('app.save')}
                  >
                    <Check className="size-5" aria-hidden />
                  </Button>
                </form>
              )}
            </div>
          )}
          {item.done && !locked && (
            <button
              type="button"
              onClick={() => save.mutate({ itemId: item.id, done: false })}
              className="self-start rounded-md py-1 text-sm font-medium text-muted underline underline-offset-4"
            >
              {t('inventory.undo')}
            </button>
          )}
        </div>
      )}
      {error && (
        <p className="px-4 pb-3 text-sm text-danger" role="alert">
          {error}
        </p>
      )}
    </li>
  )
}

function CheckMark({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        'flex size-8 shrink-0 items-center justify-center rounded-full border-2 transition-colors',
        on ? 'border-success bg-success text-white dark:text-[#0a1f10]' : 'border-border-strong',
      )}
    >
      {on && <Check className="size-5" strokeWidth={3} />}
    </span>
  )
}

function ItemText({ item, meta }: { item: RunItem; meta: string | null }) {
  const { t } = useTranslation()
  return (
    <span className="flex min-w-0 flex-1 flex-col">
      <span className={cn('font-medium', item.done && 'text-muted')}>{item.text}</span>
      {item.description && <span className="text-sm text-muted">{item.description}</span>}
      <span className="text-xs text-muted">
        {[
          !item.required ? t('operations.optionalItem') : null,
          meta,
          item.result === 'fail' && item.issue_note ? item.issue_note : null,
        ]
          .filter(Boolean)
          .join(' · ')}
      </span>
    </span>
  )
}
