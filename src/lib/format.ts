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

/** Hour of day (0-23) in a given zone — used for greetings and shifts. */
export function hourInZone(date: Date, timeZone: string): number {
  const h = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    hourCycle: 'h23',
    timeZone,
  }).format(date)
  return Number(h)
}
