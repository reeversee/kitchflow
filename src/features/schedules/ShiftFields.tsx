import { useTranslation } from 'react-i18next'
import { Field, Input, Switch } from '@/components/ui'
import { formatDuration, hhmm, shiftMinutes, toMinutes, type ShiftShape } from './logic'

/** Editable shift times: what the template and the day editors share. Times are 'HH:MM'. */
export interface ShiftDraft {
  start: string
  end: string
  split: boolean
  start2: string
  end2: string
  breakMinutes: string
}

export const emptyDraft = (): ShiftDraft => ({
  start: '',
  end: '',
  split: false,
  start2: '',
  end2: '',
  breakMinutes: '0',
})

export const draftFrom = (s: ShiftShape): ShiftDraft => ({
  start: hhmm(s.start_time),
  end: hhmm(s.end_time),
  split: Boolean(s.start_time_2),
  start2: hhmm(s.start_time_2),
  end2: hhmm(s.end_time_2),
  breakMinutes: String(s.break_minutes),
})

/** The draft as a shape, or the reason it is not valid (same rules as the database). */
export function draftShape(
  d: ShiftDraft,
): { shape: ShiftShape; minutes: number } | { error: 'invalid_shift' | 'invalid_break' } {
  const shape: ShiftShape = {
    start_time: d.start || null,
    end_time: d.end || null,
    start_time_2: d.split ? d.start2 || null : null,
    end_time_2: d.split ? d.end2 || null : null,
    break_minutes: 0,
  }
  const minutes = shiftMinutes(shape)
  if (minutes === null) return { error: 'invalid_shift' }
  const raw = d.breakMinutes.trim() === '' ? 0 : Number(d.breakMinutes)
  if (!Number.isInteger(raw) || raw < 0 || raw > 600 || raw >= minutes) {
    return { error: 'invalid_break' }
  }
  return { shape: { ...shape, break_minutes: raw }, minutes: minutes - raw }
}

export function ShiftFields({
  value,
  onChange,
  error,
}: {
  value: ShiftDraft
  onChange: (next: ShiftDraft) => void
  error?: string | undefined
}) {
  const { t } = useTranslation()
  const set = (patch: Partial<ShiftDraft>) => onChange({ ...value, ...patch })
  const result = draftShape(value)
  const overnight = value.start && value.end && toMinutes(value.end) <= toMinutes(value.start)
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('schedules.editor.start')}>
          <Input
            type="time"
            required
            value={value.start}
            onChange={(e) => set({ start: e.target.value })}
          />
        </Field>
        <Field label={t('schedules.editor.end')}>
          <Input
            type="time"
            required
            value={value.end}
            onChange={(e) => set({ end: e.target.value })}
          />
        </Field>
      </div>
      {overnight && !value.split && (
        <p className="text-sm text-muted">{t('schedules.editor.nextDay')}</p>
      )}
      <Switch
        label={t('schedules.editor.split')}
        description={t('schedules.editor.splitHint')}
        checked={value.split}
        onChange={(split) => set({ split })}
      />
      {value.split && (
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('schedules.editor.start2')}>
            <Input
              type="time"
              required
              value={value.start2}
              onChange={(e) => set({ start2: e.target.value })}
            />
          </Field>
          <Field label={t('schedules.editor.end2')}>
            <Input
              type="time"
              required
              value={value.end2}
              onChange={(e) => set({ end2: e.target.value })}
            />
          </Field>
        </div>
      )}
      <Field
        label={t('schedules.editor.break')}
        error={error}
        hint={
          'minutes' in result
            ? t('schedules.editor.length', { time: formatDuration(result.minutes) })
            : undefined
        }
      >
        <Input
          inputMode="numeric"
          pattern="[0-9]*"
          className="max-w-28"
          value={value.breakMinutes}
          onChange={(e) => set({ breakMinutes: e.target.value })}
        />
      </Field>
    </div>
  )
}
