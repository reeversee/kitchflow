import { useTranslation } from 'react-i18next'
import { CircleAlert, CircleCheck, Clock, TriangleAlert, type LucideIcon } from 'lucide-react'
import type { Tone } from '@/components/ui'
import { rpcErrorCode } from '@/lib/errors'
import i18n from '@/lib/i18n'
import type { Lot } from './api'
import { daysBetween, type ExpiryState } from './logic'

export const STATE_TONE: Record<ExpiryState, Tone> = {
  expired: 'danger',
  past_best: 'warning',
  today: 'warning',
  soon: 'warning',
  ok: 'neutral',
}

/** Icon per state: the state is never conveyed by colour alone. */
export const STATE_ICON: Record<ExpiryState, LucideIcon> = {
  expired: CircleAlert,
  past_best: TriangleAlert,
  today: Clock,
  soon: Clock,
  ok: CircleCheck,
}

/** "12 dic" for a calendar date (no time zone shift: it is a date, not an instant). */
export function formatDay(date: string, withYear = false): string {
  return new Intl.DateTimeFormat(i18n.language, {
    day: 'numeric',
    month: 'short',
    year: withYear ? 'numeric' : undefined,
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00Z`))
}

/** Display name: the inventory product, or the preparation's name. */
export function lotName(lot: Pick<Lot, 'product_id' | 'item_name'>, products: Map<string, string>) {
  return lot.product_id ? (products.get(lot.product_id) ?? '…') : (lot.item_name ?? '')
}

export function useExpiryText() {
  const { t } = useTranslation()
  /** "hoy", "mañana", "en 3 días", "ayer", "hace 2 días". */
  const relative = (today: string, date: string) => {
    const days = daysBetween(today, date)
    if (days === 0) return t('expiry.rel.today')
    if (days === 1) return t('expiry.rel.tomorrow')
    if (days === -1) return t('expiry.rel.yesterday')
    return days > 0 ? t('expiry.rel.in', { count: days }) : t('expiry.rel.ago', { count: -days })
  }
  /** "Caducidad: mañana (6 dic)". */
  const dateLine = (lot: Pick<Lot, 'expiry_date' | 'date_type'>, today: string) =>
    t('expiry.dateLine', {
      type: t(`expiry.dateType.${lot.date_type}`),
      when: relative(today, lot.expiry_date),
      date: formatDay(lot.expiry_date),
    })
  /** "ayer (3 dic)" — for rows already labelled with the type of date. */
  const whenLine = (lot: Pick<Lot, 'expiry_date'>, today: string) =>
    `${relative(today, lot.expiry_date)} (${formatDay(lot.expiry_date)})`
  return { relative, dateLine, whenLine }
}

const KNOWN_ERRORS = [
  'expiry_required',
  'expiry_before_start',
  'invalid_date',
  'extend_forbidden',
  'reason_required',
  'note_required',
  'no_change',
  'lot_finished',
  'already_opened',
  'invalid_name',
  'invalid_product',
  'insufficient_stock',
  'wrong_tracking_mode',
  'invalid_quantity',
  'invalid_unit',
  'invalid_location',
  'unit_mismatch',
  'operation_conflict',
] as const

export function useLotError() {
  const { t } = useTranslation()
  return (error: unknown) => {
    if (!navigator.onLine) return t('inventory.offlineNotSaved')
    const code = rpcErrorCode(error)
    const known = KNOWN_ERRORS.find((k) => k === code)
    return known ? t(`expiry.errors.${known}`) : t('inventory.saveError')
  }
}
