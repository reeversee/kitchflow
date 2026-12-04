import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Button, Chip, Field, Input, SegmentedControl, Sheet } from '@/components/ui'
import { useToast } from '@/components/ui/Toast'
import { useActiveMembership } from '@/features/restaurant/RestaurantProvider'
import { rpcErrorCode } from '@/lib/errors'
import {
  scheduleKeys,
  setScheduleEntry,
  useShiftTemplates,
  type EntryInput,
  type ScheduleEntry,
  type ShiftTemplate,
} from './api'
import { formatDay, formatDayLong, useScheduleError } from './display'
import { draftFrom, draftShape, emptyDraft, ShiftFields, type ShiftDraft } from './ShiftFields'
import { describeShift, weekDays, type EntryKind } from './logic'

export interface Person {
  user_id: string
  name: string
}

const KINDS: readonly EntryKind[] = ['shift', 'day_off', 'vacation', 'absence']

const sameShape = (a: ShiftDraft, b: ShiftDraft) =>
  a.start === b.start &&
  a.end === b.end &&
  a.split === b.split &&
  (!a.split || (a.start2 === b.start2 && a.end2 === b.end2)) &&
  Number(a.breakMinutes || 0) === Number(b.breakMinutes || 0)

/** Lead editor for one person's day, optionally applied to other days of the same week. */
export function EntrySheet({
  person,
  date,
  week,
  entries,
  weekRevision,
  onClose,
}: {
  person: Person
  date: string
  week: string
  /** This person's entries in the week, as shown when the editor opened. */
  entries: ScheduleEntry[]
  /** The week's revision as shown (the token of an empty cell is its negative). */
  weekRevision: number
  onClose: () => void
}) {
  const { t } = useTranslation()
  const toast = useToast()
  const queryClient = useQueryClient()
  const { restaurant_id: rid } = useActiveMembership()
  const errorMessage = useScheduleError()
  const templates = (useShiftTemplates().data ?? []).filter((x) => !x.archived_at)
  const current = entries.find((e) => e.work_date === date)
  const [kind, setKind] = useState<EntryKind>(current?.kind ?? 'shift')
  const [draft, setDraft] = useState<ShiftDraft>(
    current?.kind === 'shift' ? draftFrom(current) : emptyDraft(),
  )
  const [templateId, setTemplateId] = useState<string | null>(current?.template_id ?? null)
  const [station, setStation] = useState(current?.station ?? '')
  const [note, setNote] = useState(current?.note ?? '')
  const [repeat, setRepeat] = useState<string[]>([])
  const [error, setError] = useState<string | undefined>()
  const [shiftError, setShiftError] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)
  // Each day as the lead saw it when the editor opened: a refetch while editing must not turn an
  // edit of the old state into an overwrite of someone else's newer change.
  const [tokens] = useState(
    () =>
      new Map(
        weekDays(week).map((d) => [
          d,
          entries.find((e) => e.work_date === d)?.revision ?? -weekRevision,
        ]),
      ),
  )

  const pickTemplate = (tpl: ShiftTemplate) => {
    setTemplateId(tpl.id)
    setDraft(draftFrom(tpl))
    setShiftError(undefined)
  }
  const template = templates.find((x) => x.id === templateId)

  const apply = async (entry: EntryInput | null) => {
    const days = [date, ...repeat.toSorted()]
    setBusy(true)
    setError(undefined)
    let done = 0
    try {
      for (const day of days) {
        tokens.set(day, await setScheduleEntry(rid, person.user_id, day, tokens.get(day)!, entry))
        done++
      }
      toast.show(t('schedules.editor.saved'))
      onClose()
    } catch (e) {
      const message =
        done > 0 ? t('schedules.editor.partial', { done, total: days.length }) : errorMessage(e)
      if (rpcErrorCode(e) === 'stale_version') {
        // Someone changed a day meanwhile: reopen to see it before deciding again.
        toast.show(done > 0 ? message : t('schedules.errors.stale_version'), { tone: 'error' })
        onClose()
      } else {
        setError(message)
      }
    } finally {
      setBusy(false)
      void queryClient.invalidateQueries({ queryKey: scheduleKeys.all(rid) })
    }
  }

  const save = () => {
    if (kind !== 'shift') {
      void apply({
        kind,
        start_time: null,
        end_time: null,
        start_time_2: null,
        end_time_2: null,
        break_minutes: 0,
        template_id: null,
        station: station.trim() || null,
        note: note.trim() || null,
      })
      return
    }
    const result = draftShape(draft)
    if ('error' in result) {
      setShiftError(t(`schedules.errors.${result.error}`))
      return
    }
    void apply({
      kind,
      ...result.shape,
      // The template is kept only while the times still match it.
      template_id: template && sameShape(draftFrom(template), draft) ? template.id : null,
      station: station.trim() || null,
      note: note.trim() || null,
    })
  }

  const otherDays = weekDays(week).filter((d) => d !== date)

  return (
    <Sheet
      open
      onClose={onClose}
      title={person.name}
      description={<span className="first-letter:uppercase">{formatDayLong(date)}</span>}
      closeLabel={t('app.close')}
      footer={
        <>
          {current && (
            <Button variant="danger" disabled={busy} onClick={() => void apply(null)}>
              {t('schedules.editor.clear')}
            </Button>
          )}
          <Button loading={busy} onClick={save}>
            {t('app.save')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <SegmentedControl
          label={t('schedules.editor.kind')}
          hideLabel
          value={kind}
          onChange={(next) => {
            setKind(next)
            setError(undefined)
          }}
          options={KINDS.map((k) => ({ value: k, label: t(`schedules.kindsShort.${k}`) }))}
        />
        {kind === 'shift' && (
          <>
            {templates.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <p className="text-sm font-medium">{t('schedules.editor.template')}</p>
                <div
                  className="flex flex-wrap gap-2"
                  role="group"
                  aria-label={t('schedules.editor.template')}
                >
                  {templates.map((tpl) => (
                    <Chip
                      className="min-h-11"
                      key={tpl.id}
                      selected={tpl.id === templateId && sameShape(draftFrom(tpl), draft)}
                      onClick={() => pickTemplate(tpl)}
                    >
                      {tpl.name}
                      <span className="text-xs tabular-nums opacity-75">{describeShift(tpl)}</span>
                    </Chip>
                  ))}
                </div>
              </div>
            )}
            <ShiftFields
              value={draft}
              onChange={(next) => {
                setDraft(next)
                setShiftError(undefined)
              }}
              error={shiftError}
            />
          </>
        )}
        <Field
          label={t('schedules.editor.station')}
          hint={t('schedules.editor.stationHint')}
          optionalLabel={t('app.optional')}
        >
          <Input value={station} maxLength={40} onChange={(e) => setStation(e.target.value)} />
        </Field>
        <Field label={t('schedules.editor.note')} optionalLabel={t('app.optional')}>
          <Input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <div className="flex flex-col gap-1.5">
          <p className="text-sm font-medium">{t('schedules.editor.repeat')}</p>
          <div
            className="flex flex-wrap gap-2"
            role="group"
            aria-label={t('schedules.editor.repeat')}
          >
            {otherDays.map((d) => (
              <Chip
                className="min-h-11"
                key={d}
                selected={repeat.includes(d)}
                onClick={() =>
                  setRepeat((r) => (r.includes(d) ? r.filter((x) => x !== d) : [...r, d]))
                }
              >
                <span className="first-letter:uppercase">{formatDay(d, { month: undefined })}</span>
              </Chip>
            ))}
          </div>
        </div>
        {error && (
          <p className="text-sm text-danger" role="alert">
            {error}
          </p>
        )}
      </div>
    </Sheet>
  )
}
