import { useTranslation } from 'react-i18next'
import { rpcErrorCode } from '@/lib/errors'
import type { Amount } from './stats'

const KNOWN_ERRORS = [
  'invalid_product',
  'product_archived',
  'invalid_name',
  'invalid_quantity',
  'invalid_unit',
  'invalid_reason',
  'note_required',
  'invalid_date',
  'invalid_location',
  'invalid_lot',
  'insufficient_stock',
  'wrong_tracking_mode',
  'operation_conflict',
  'reason_required',
  'already_voided',
  'nothing_to_restore',
  'forbidden',
] as const

export function useWasteError() {
  const { t } = useTranslation()
  return (error: unknown) => {
    if (!navigator.onLine) return t('inventory.offlineNotSaved')
    const code = rpcErrorCode(error)
    const known = KNOWN_ERRORS.find((k) => k === code)
    return known ? t(`waste.errors.${known}`) : t('inventory.saveError')
  }
}

const number = (value: number) =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 }).format(value)

/** "2,3 kg · 4 caja": one part per kind of unit, never added together. */
export const formatAmounts = (amounts: readonly Amount[]) =>
  amounts.map((a) => `${number(a.value)} ${a.symbol}`).join(' · ')

export const formatQuantity = (value: number, symbol: string | undefined) =>
  `${number(value)} ${symbol ?? ''}`.trim()
