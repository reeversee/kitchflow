import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import {
  CheckCircle2,
  ChevronRight,
  Clock,
  Download,
  Plus,
  Thermometer,
  TriangleAlert,
} from 'lucide-react'
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  Field,
  Input,
  ListSkeleton,
  Sheet,
  type Tone,
} from '@/components/ui'
import { QueuedNote } from '@/features/offline/SyncStatus'
import { useToast } from '@/components/ui/Toast'
import { useActiveMembership, useRestaurant } from '@/features/restaurant/RestaurantProvider'
import { useProfileNames } from '@/features/team/useProfileNames'
import { cn } from '@/lib/cn'
import { formatRelative, formatTime } from '@/lib/format'
import { useNow } from '@/lib/useNow'
import {
  haccpKeys,
  reviewAction,
  useEquipment,
  usePendingActions,
  useRecentRecords,
  type CorrectiveAction,
  type Equipment,
  type TemperatureRecord,
} from './api'
import { ExportSheet } from './ExportSheet'
import { recordedLate } from './export'
import { RecordSheet } from './RecordSheet'
import {
  computeSlots,
  formatRange,
  formatTemp,
  lastReading,
  type Slot,
  type SlotState,
} from './slots'

const SLOT_TONE: Record<SlotState, Tone> = {
  upcoming: 'neutral',
  due: 'warning',
  late: 'danger',
  missed: 'danger',
  done: 'success',
}

function needsAttention(slots: Slot[]) {
  return slots.some((s) => s.state === 'due' || s.state === 'late' || s.state === 'missed')
}

export function HaccpPage() {
  const { t } = useTranslation()
  const { timezone } = useActiveMembership()
  const { can } = useRestaurant()
  const equipment = useEquipment()
  const records = useRecentRecords()
  const lead = can('haccp.configure')
  const pending = usePendingActions(can('haccp.review'))
  const [recording, setRecording] = useState<Equipment | null>(null)
  const [exporting, setExporting] = useState(false)
  const now = useNow()

  const rows = useMemo(() => {
    const list = (equipment.data ?? []).filter((e) => !e.archived_at)
    return list
      .map((e) => ({
        e,
        slots: e.active ? computeSlots(e, records.data ?? [], now, timezone) : [],
        last: lastReading(e.id, records.data ?? []),
      }))
      .toSorted(
        (a, b) =>
          Number(b.e.active) - Number(a.e.active) ||
          Number(needsAttention(b.slots)) - Number(needsAttention(a.slots)),
      )
  }, [equipment.data, records.data, now, timezone])

  return (
    <div className="flex flex-col gap-5 pb-4">
      <header className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col">
          <h1 className="text-3xl font-bold tracking-[-0.025em] lg:text-4xl">{t('haccp.title')}</h1>
          <p className="text-sm text-muted">{t('haccp.subtitle')}</p>
        </div>
        <div className="-mr-2 flex items-center gap-1">
          {can('haccp.export') && (
            <Button
              variant="ghost"
              icon={<Download className="size-[1.125rem]" />}
              onClick={() => setExporting(true)}
            >
              {t('haccp.export')}
            </Button>
          )}
          {lead && (
            <Link
              to="/haccp/equipment/new"
              aria-label={t('haccp.newEquipment')}
              className="inline-flex size-11 items-center justify-center rounded-md text-accent hover:bg-surface-2"
            >
              <Plus className="size-6" aria-hidden />
            </Link>
          )}
        </div>
      </header>
      <QueuedNote kind="temperature" />

      {can('haccp.review') && pending.isError && (
        <Alert tone="danger" title={t('haccp.deviations')}>
          {t('haccp.deviationsError')}
        </Alert>
      )}
      {can('haccp.review') && (pending.data?.length ?? 0) > 0 && (
        <PendingReviews items={pending.data ?? []} equipment={equipment.data ?? []} />
      )}

      {equipment.isLoading || records.isLoading ? (
        <ListSkeleton rows={3} />
      ) : equipment.isError || records.isError ? (
        <Alert tone="danger" title={t('states.errorTitle')} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={<Thermometer />}
          title={t('haccp.empty')}
          body={lead ? t('haccp.emptyBody') : t('haccp.emptyCook')}
          action={
            lead ? (
              <Link
                to="/haccp/equipment/new"
                className="inline-flex h-11 items-center gap-2 rounded-md bg-primary px-4 font-semibold text-primary-fg"
              >
                <Plus className="size-[1.125rem]" aria-hidden />
                {t('haccp.newEquipment')}
              </Link>
            ) : undefined
          }
        />
      ) : (
        <ul className="flex flex-col gap-2.5">
          {rows.map(({ e, slots, last }) => (
            <EquipmentCard
              key={e.id}
              equipment={e}
              slots={slots}
              last={last}
              onRecord={() => setRecording(e)}
            />
          ))}
        </ul>
      )}

      <p className="px-1 text-xs text-pretty text-muted">{t('haccp.disclaimer')}</p>

      <RecordSheet
        target={recording ? { mode: 'record', equipment: recording } : null}
        onClose={() => setRecording(null)}
      />
      {can('haccp.export') && <ExportSheet open={exporting} onClose={() => setExporting(false)} />}
    </div>
  )
}

function EquipmentCard({
  equipment: e,
  slots,
  last,
  onRecord,
}: {
  equipment: Equipment
  slots: Slot[]
  last: TemperatureRecord | null
  onRecord: () => void
}) {
  const { t, i18n } = useTranslation()
  const { timezone } = useActiveMembership()
  const alert = slots.some((s) => s.state === 'late' || s.state === 'missed')
  const lastOut = last !== null && !last.in_range
  return (
    <li
      className={cn(
        'flex flex-col gap-3 rounded-xl bg-surface px-4 py-3 shadow-xs',
        (alert || lastOut) && 'ring-1 ring-danger/40 ring-inset',
        !e.active && 'opacity-70',
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <Link to={`/haccp/equipment/${e.id}`} className="flex min-w-0 flex-1 flex-col">
          <span className="flex items-center gap-1.5 font-semibold">
            <span className="truncate">{e.name}</span>
            <ChevronRight className="size-4 shrink-0 text-subtle" aria-hidden />
          </span>
          <span className="text-sm text-muted">
            {t(`haccp.types.${e.type}`)} · {formatRange(e.min_temp, e.max_temp, i18n.language)}
          </span>
          <span
            className={cn('truncate text-sm', lastOut ? 'font-semibold text-danger' : 'text-muted')}
          >
            {last
              ? `${t('haccp.lastReading', {
                  value: formatTemp(last.value, i18n.language),
                  when: formatRelative(last.measured_at),
                })}${
                  // Taken without connection and sent later: always visible.
                  recordedLate(last, timezone)
                    ? ` · ${t('haccp.recordedLate', { time: formatTime(last.created_at, timezone) })}`
                    : ''
                }${lastOut ? ` · ${t('haccp.outOfRange')}` : ''}`
              : t('haccp.noReadings')}
          </span>
        </Link>
        {e.active ? (
          <Button
            variant="soft"
            className="shrink-0"
            icon={<Thermometer className="size-[1.125rem]" />}
            onClick={onRecord}
          >
            <span className="sr-only">{`${t('haccp.record')}: ${e.name}`}</span>
            <span aria-hidden>{t('haccp.recordShort')}</span>
          </Button>
        ) : (
          <Badge>{t('haccp.inactive')}</Badge>
        )}
      </div>
      {slots.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label={t('haccp.checkTimes')}>
          {slots.map((s) => (
            <li key={s.time}>
              <Badge
                tone={
                  s.state === 'done' && s.record && !s.record.in_range
                    ? 'danger'
                    : SLOT_TONE[s.state]
                }
              >
                {s.state === 'done' ? (
                  <CheckCircle2 className="size-3.5" aria-hidden />
                ) : s.state === 'upcoming' ? (
                  <Clock className="size-3.5" aria-hidden />
                ) : (
                  <TriangleAlert className="size-3.5" aria-hidden />
                )}
                <span className="sr-only">
                  {t('haccp.slotLabel', { time: s.time, state: t(`haccp.slot.${s.state}`) })}
                </span>
                <span aria-hidden>
                  {s.time}
                  {s.state === 'done' && s.record
                    ? ` · ${formatTemp(s.record.value, i18n.language)} · ${formatTime(s.record.measured_at, timezone)}${
                        recordedLate(s.record, timezone)
                          ? ` · ${t('haccp.recordedLate', { time: formatTime(s.record.created_at, timezone) })}`
                          : ''
                      }`
                    : ` · ${t(`haccp.slot.${s.state}`)}`}
                </span>
              </Badge>
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}

function PendingReviews({
  items,
  equipment,
}: {
  items: { action: CorrectiveAction; records: TemperatureRecord[] }[]
  equipment: Equipment[]
}) {
  const { t, i18n } = useTranslation()
  const { timezone } = useActiveMembership()
  const [open, setOpen] = useState<CorrectiveAction | null>(null)
  const names = useProfileNames(
    items.flatMap((i) => [i.action.created_by, ...i.records.map((r) => r.recorded_by)]),
  )
  const eqName = new Map(equipment.map((e) => [e.id, e.name]))
  return (
    <section className="flex flex-col gap-1.5">
      <h2 className="px-1 text-sm font-semibold">{t('haccp.deviations')}</h2>
      <p className="px-1 text-sm text-muted">{t('haccp.deviationsBody')}</p>
      <ul className="divide-y divide-border overflow-hidden rounded-xl bg-surface shadow-xs ring-1 ring-danger/40 ring-inset">
        {items.map(({ action, records }) => {
          const root = records.find((r) => r.id === action.record_id)
          const current = records.find((r) => !records.some((x) => x.corrects_id === r.id)) ?? root
          return (
            <li key={action.id} className="flex flex-col gap-2 px-4 py-3">
              <div className="flex items-start justify-between gap-3">
                <span className="flex min-w-0 flex-col">
                  <span className="font-semibold">
                    {current ? eqName.get(current.equipment_id) : ''}
                    {current ? ` · ${formatTemp(current.value, i18n.language)}` : ''}
                  </span>
                  <span className="text-sm text-muted">
                    {root
                      ? t('haccp.by', {
                          name:
                            (root.recorded_by && names.data?.get(root.recorded_by)) ||
                            t('incidents.someone'),
                          time: formatTime(root.measured_at, timezone),
                        })
                      : ''}
                    {root ? ` · ${formatRelative(root.measured_at)}` : ''}
                  </span>
                </span>
                <Badge tone="danger">
                  <TriangleAlert className="size-3.5" aria-hidden />
                  {current?.in_range ? t('haccp.corrected') : t('haccp.outOfRange')}
                </Badge>
              </div>
              <p className="text-sm">{action.action}</p>
              <Button variant="secondary" onClick={() => setOpen(action)}>
                {t('haccp.review')}
              </Button>
            </li>
          )
        })}
      </ul>
      <ReviewSheet action={open} onClose={() => setOpen(null)} />
    </section>
  )
}

function ReviewSheet({
  action,
  onClose,
}: {
  action: CorrectiveAction | null
  onClose: () => void
}) {
  const { t } = useTranslation()
  const toast = useToast()
  const queryClient = useQueryClient()
  const { restaurant_id: rid } = useActiveMembership()
  const [note, setNote] = useState('')
  const review = useMutation({
    mutationFn: () => reviewAction(action!.id, note.trim() || null),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: haccpKeys.all(rid) })
      toast.show(t('app.saved'))
      setNote('')
      onClose()
    },
    onError: () => toast.show(t('inventory.saveError'), { tone: 'error' }),
  })
  return (
    <Sheet
      open={action !== null}
      onClose={onClose}
      title={t('haccp.review')}
      description={action?.action}
      closeLabel={t('app.close')}
      footer={
        <Button size="lg" loading={review.isPending} onClick={() => review.mutate()}>
          {t('haccp.review')}
        </Button>
      }
    >
      <Field label={t('haccp.reviewNote')} optionalLabel={t('app.optional')}>
        <Input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </Sheet>
  )
}
