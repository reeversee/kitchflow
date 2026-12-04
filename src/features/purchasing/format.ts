import type { TFunction } from 'i18next'
import type { Unit } from '@/features/inventory/types'

const COUNT_CODES = ['unit', 'box', 'bag', 'bottle', 'pack', 'tray', 'can', 'jar'] as const
type CountCode = (typeof COUNT_CODES)[number]

/** "2 cajas", "1 caja", "1,5 kg", "3 loncha" (custom units keep their own name). */
export function formatOrderQuantity(
  qty: number,
  unit: Pick<Unit, 'code' | 'symbol' | 'name'> | undefined,
  t: TFunction,
  locale: string,
): string {
  const n = qty.toLocaleString(locale, { maximumFractionDigits: 3 })
  if (!unit) return n
  if (unit.code && (COUNT_CODES as readonly string[]).includes(unit.code)) {
    const form = qty === 1 ? 'one' : 'other'
    return `${n} ${t(`units.${unit.code as CountCode}_${form}`)}`
  }
  return `${n} ${unit.code ? unit.symbol : unit.name.toLowerCase()}`
}

/**
 * wa.me needs the full international number without "+" or spaces. Numbers without an
 * international prefix are refused (we never guess the country).
 */
export function whatsappNumber(raw: string | null | undefined): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  const digits = trimmed.replace(/\D/g, '')
  if (trimmed.startsWith('+')) return digits.length >= 8 ? digits : null
  if (trimmed.startsWith('00')) return digits.length >= 10 ? digits.slice(2) : null
  return null
}

export function whatsappLink(text: string, phone?: string | null): string {
  const number = whatsappNumber(phone)
  return `https://wa.me/${number ?? ''}?text=${encodeURIComponent(text)}`
}

/** Phone link safe for tel: (digits and leading +). */
export function telLink(raw: string): string {
  const plus = raw.trim().startsWith('+') ? '+' : ''
  return `tel:${plus}${raw.replace(/\D/g, '')}`
}

export function formatDeliveryDays(days: readonly number[], t: TFunction): string {
  return [...days]
    .toSorted((a, b) => a - b)
    .map((d) => t(`weekdays.d${d as 1 | 2 | 3 | 4 | 5 | 6 | 7}`))
    .join(', ')
}

export interface OrderLine {
  name: string
  quantity: string
  note?: string | null
}

/** Plain text order, ready for WhatsApp, e-mail or a supplier's app. */
export function buildOrderMessage(input: {
  t: TFunction
  restaurant: string
  supplier: string | null
  lines: OrderLine[]
  notes?: string | null
  deliveryDate?: string | null
}): string {
  const { t } = input
  const out = [t('purchasing.prepareView.header', { restaurant: input.restaurant })]
  if (input.supplier)
    out.push(t('purchasing.prepareView.supplierLine', { supplier: input.supplier }))
  if (input.deliveryDate)
    out.push(t('purchasing.prepareView.deliveryLine', { date: input.deliveryDate }))
  out.push('')
  for (const l of input.lines) out.push(`• ${l.name}: ${l.quantity}${l.note ? ` (${l.note})` : ''}`)
  if (input.notes?.trim()) {
    out.push('')
    out.push(t('purchasing.prepareView.notesLine', { notes: input.notes.trim() }))
  }
  return out.join('\n')
}
