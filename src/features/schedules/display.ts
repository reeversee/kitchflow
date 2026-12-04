import { useTranslation } from 'react-i18next'
import { rpcErrorCode } from '@/lib/errors'
import i18n from '@/lib/i18n'
import type { ScheduleEntry } from './api'
import { describeShift } from './logic'

const KNOWN_ERRORS = [
  'invalid_shift',
  'invalid_break',
  'invalid_member',
  'invalid_template',
  'stale_version',
  'week_not_empty',
  'invalid_text',
] as const

export function useScheduleError() {
  const { t } = useTranslation()
  return (error: unknown) => {
    if (!navigator.onLine) return t('inventory.offlineNotSaved')
    const code = rpcErrorCode(error)
    const known = KNOWN_ERRORS.find((k) => k === code)
    return known ? t(`schedules.errors.${known}`) : t('inventory.saveError')
  }
}

const atNoon = (date: string) => new Date(`${date}T12:00:00Z`)

/** "lun 1 mar" in the user's language (dates are calendar days: no time zone shift). */
export const formatDay = (date: string, opts: Intl.DateTimeFormatOptions = {}) =>
  new Intl.DateTimeFormat(i18n.language, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
    ...opts,
  }).format(atNoon(date))

export const formatDayLong = (date: string) => formatDay(date, { weekday: 'long', month: 'long' })

export const formatMonth = (month: string) =>
  new Intl.DateTimeFormat(i18n.language, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(atNoon(`${month}-01`))

/** What a cell says: the shift times, or the kind of day. */
export function useEntryLabel() {
  const { t } = useTranslation()
  return (entry: ScheduleEntry | undefined) =>
    !entry
      ? t('schedules.nothing')
      : entry.kind === 'shift'
        ? describeShift(entry)
        : t(`schedules.kinds.${entry.kind}`)
}
