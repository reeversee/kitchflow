import i18n from './i18n'

/** Formats an instant in the restaurant's time zone and the user's language. */
export function formatDateTime(
  iso: string | Date,
  timeZone: string,
  opts?: Intl.DateTimeFormatOptions,
): string {
  const date = typeof iso === 'string' ? new Date(iso) : iso
  return new Intl.DateTimeFormat(i18n.language, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone,
    ...opts,
  }).format(date)
}

export function formatTime(iso: string | Date, timeZone: string): string {
  return formatDateTime(iso, timeZone, { dateStyle: undefined, timeStyle: 'short' })
}

export function formatLongDate(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat(i18n.language, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone,
  }).format(date)
}

/** A calendar date (YYYY-MM-DD, no time zone involved) with its year: "5 de septiembre de 2026". */
export function formatCalendarDate(ymd: string): string {
  return new Intl.DateTimeFormat(i18n.language, { dateStyle: 'long', timeZone: 'UTC' }).format(
    new Date(`${ymd}T12:00:00Z`),
  )
}

/** Hour of day (0-23) in a given zone — used for greetings and shifts. */
export function hourInZone(date: Date, timeZone: string): number {
  const h = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    hourCycle: 'h23',
    timeZone,
  }).format(date)
  return Number(h)
}

/** "hace 5 min" / "5 min fa" — relative to now, in the user's language. */
export function formatRelative(iso: string, now = Date.now()): string {
  const diffSec = Math.round((new Date(iso).getTime() - now) / 1000)
  const abs = Math.abs(diffSec)
  const rtf = new Intl.RelativeTimeFormat(i18n.language, { numeric: 'auto', style: 'short' })
  if (abs < 60) return rtf.format(diffSec, 'second')
  if (abs < 3600) return rtf.format(Math.round(diffSec / 60), 'minute')
  if (abs < 86400) return rtf.format(Math.round(diffSec / 3600), 'hour')
  return rtf.format(Math.round(diffSec / 86400), 'day')
}
