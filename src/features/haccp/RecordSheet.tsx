import { forwardRef, useRef, useState, type InputHTMLAttributes } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { CheckCircle2, TriangleAlert } from 'lucide-react'
import { Alert, Button, Field, Input, Sheet, Textarea } from '@/components/ui'
import { useToast } from '@/components/ui/Toast'
import { useOffline } from '@/features/offline/OfflineProvider'
import { useActiveMembership } from '@/features/restaurant/RestaurantProvider'
import { rpcErrorCode } from '@/lib/errors'
import { sig } from '@/features/offline/logic'
import {
  correctTemperature,
  haccpKeys,
  recordTemperature,
  type Equipment,
  type RecordResult,
  type TemperatureRecord,
} from './api'
import { formatRange, formatTemp, isInRange, parseTemperature } from './slots'

interface TemperatureInputProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'value' | 'onChange'
> {
  value: string
  onChange: (value: string) => void
  signLabel: string
  large?: boolean
}

/**
 * Decimal keypad + explicit sign button: phone decimal keypads often have no minus key, and
 * freezers need negative values.
 */
export const TemperatureInput = forwardRef<HTMLInputElement, TemperatureInputProps>(
  function TemperatureInput({ value, onChange, signLabel, large, ...rest }, ref) {
    const negative = value.trim().startsWith('-')
    return (
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label={signLabel}
          aria-pressed={negative}
          onClick={() => onChange(negative ? value.trim().slice(1) : `-${value.trim()}`)}
          className={
            large
              ? 'flex size-14 shrink-0 items-center justify-center rounded-lg border border-border-strong bg-surface text-2xl font-semibold shadow-xs active:bg-sunken'
              : 'flex size-12 shrink-0 items-center justify-center rounded-md border border-border-strong bg-surface text-xl font-semibold shadow-xs active:bg-sunken'
          }
        >
          ±
        </button>
        <div className="relative flex-1">
          <Input
            ref={ref}
            inputMode="decimal"
            autoComplete="off"
            enterKeyHint="done"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className={
              large ? 'h-14 pr-14 text-center text-2xl font-semibold tabular-nums' : 'pr-12'
            }
            {...rest}
          />
          <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center font-medium text-muted">
            °C
          </span>
        </div>
      </div>
    )
  },
)

export function useHaccpError() {
  const { t } = useTranslation()
  return (e: unknown) => {
    if (!navigator.onLine) return t('inventory.offlineNotSaved')
    const code = rpcErrorCode(e)
    switch (code) {
      case 'action_required':
      case 'invalid_value':
      case 'equipment_inactive':
      case 'reason_required':
      case 'already_corrected':
      case 'operation_conflict':
      case 'forbidden':
        return t(`haccp.errors.${code}`)
      default:
        return t('inventory.saveError')
    }
  }
}

type Target =
  | { mode: 'record'; equipment: Equipment }
  | { mode: 'correct'; equipment: Equipment; record: TemperatureRecord; hasAction: boolean }

/** Bottom sheet to record (or correct) a reading in as few taps as possible. */
export function RecordSheet({ target, onClose }: { target: Target | null; onClose: () => void }) {
  const { t, i18n } = useTranslation()
  const eq = target?.equipment
  return (
    <Sheet
      open={target !== null}
      onClose={onClose}
      title={target?.mode === 'correct' ? t('haccp.correctTitle') : t('haccp.record')}
      description={
        eq
          ? `${eq.name} · ${formatRange(
              target?.mode === 'correct' ? target.record.min_temp : eq.min_temp,
              target?.mode === 'correct' ? target.record.max_temp : eq.max_temp,
              i18n.language,
            )}`
          : undefined
      }
      closeLabel={t('app.close')}
    >
      {target && (
        <RecordForm
          key={target.mode === 'correct' ? target.record.id : target.equipment.id}
          target={target}
          onDone={onClose}
        />
      )}
    </Sheet>
  )
}

function RecordForm({ target, onDone }: { target: Target; onDone: () => void }) {
  const { t, i18n } = useTranslation()
  const toast = useToast()
  const queryClient = useQueryClient()
  const { restaurant_id: rid } = useActiveMembership()
  const errorMessage = useHaccpError()
  const offline = useOffline()
  const eq = target.equipment
  const correcting = target.mode === 'correct'
  const min = correcting ? target.record.min_temp : eq.min_temp
  const max = correcting ? target.record.max_temp : eq.max_temp
  const startsNegative = !correcting && (eq.type === 'freezer' || (max !== null && max < 0))
  const [raw, setRaw] = useState(
    correcting ? String(target.record.value).replace('.', ',') : startsNegative ? '-' : '',
  )
  const [action, setAction] = useState('')
  const [notes, setNotes] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  // Same content → same operation id (a retry after a lost response is applied once);
  // different content → a new id (never "operation_conflict" because the user fixed a typo).
  // The time is taken with the id: a reading queued without connection keeps when it was taken.
  const op = useRef<{ key: string; id: string; at: string } | null>(null)

  const value = parseTemperature(raw)
  const inRange = value === null ? null : isInRange(value, min, max)
  const needsAction = inRange === false && !(correcting && target.hasAction)

  const save = useMutation({
    mutationFn: async (): Promise<RecordResult | { queued: true; in_range: boolean }> => {
      if (value === null) throw new Error('invalid_value')
      if (needsAction && action.trim().length < 3) throw new Error('action_required')
      if (correcting && reason.trim().length < 3) throw new Error('reason_required')
      const key = JSON.stringify([value, action.trim(), notes.trim(), reason.trim()])
      if (op.current?.key !== key)
        op.current = { key, id: crypto.randomUUID(), at: new Date().toISOString() }
      const { id, at } = op.current
      // Corrections need the server (they replace a stored reading); new readings can wait.
      if (correcting)
        return correctTemperature({
          recordId: target.record.id,
          value,
          reason: reason.trim(),
          operationId: id,
          action: needsAction ? action.trim() : null,
        })
      const input = {
        equipmentId: eq.id,
        value,
        notes: notes.trim() || null,
        action: needsAction ? action.trim() : null,
      }
      const done = await offline.write(
        {
          id,
          restaurantId: rid,
          kind: 'temperature',
          entity: `temperature:${id}`,
          label: eq.name,
          detail: formatTemp(value, i18n.language),
          link: '/haccp',
          payload: { ...input, measuredAt: at },
          sig: sig(value),
          baseSig: sig(null),
          keys: [haccpKeys.all(rid)],
        },
        // Online the server stamps the time itself, as before.
        (operationId) => recordTemperature({ ...input, operationId }),
      )
      return done.queued ? { queued: true, in_range: inRange !== false } : done.value
    },
    onSuccess: (res) => {
      const saved = 'queued' in res ? t('offline.queued') : t('app.saved')
      if (!('queued' in res)) void queryClient.invalidateQueries({ queryKey: haccpKeys.all(rid) })
      toast.show(
        res.in_range ? saved : `${saved} · ${t('haccp.outOfRange')}`,
        res.in_range ? ('queued' in res ? { tone: 'info' } : undefined) : { tone: 'error' },
      )
      onDone()
    },
    onError: (e) => setError(errorMessage(e)),
  })

  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        setError(null)
        save.mutate()
      }}
    >
      {correcting && <p className="text-sm text-muted">{t('haccp.correctBody')}</p>}
      <TemperatureInput
        large
        value={raw}
        onChange={setRaw}
        signLabel={t('haccp.sign')}
        aria-label={t('haccp.temperature')}
        placeholder="0,0"
        autoFocus
      />
      {inRange !== null && value !== null && (
        <p
          className={
            inRange
              ? 'flex items-center gap-2 font-semibold text-success'
              : 'flex items-center gap-2 font-semibold text-danger'
          }
          aria-live="polite"
        >
          {inRange ? (
            <CheckCircle2 className="size-5" aria-hidden />
          ) : (
            <TriangleAlert className="size-5" aria-hidden />
          )}
          {formatTemp(value, i18n.language)} ·{' '}
          {inRange ? t('haccp.inRange') : t('haccp.outOfRange')}
        </p>
      )}
      {needsAction && (
        <Field label={t('haccp.action')} hint={t('haccp.actionHint')}>
          <Textarea
            value={action}
            maxLength={500}
            placeholder={t('haccp.actionPlaceholder')}
            onChange={(e) => setAction(e.target.value)}
            className="min-h-20"
          />
        </Field>
      )}
      {correcting ? (
        <Field label={t('haccp.reason')}>
          <Input
            value={reason}
            maxLength={300}
            placeholder={t('haccp.reasonPlaceholder')}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
      ) : (
        <Field label={t('haccp.notes')} optionalLabel={t('app.optional')}>
          <Input value={notes} maxLength={300} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      )}
      {error && <Alert tone="danger">{error}</Alert>}
      <Button type="submit" size="lg" block loading={save.isPending}>
        {t('app.save')}
      </Button>
    </form>
  )
}
