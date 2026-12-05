import { beforeAll, describe, expect, it } from 'vitest'
import i18n, { ensureLocale } from '@/lib/i18n'
import {
  buildOrderMessage,
  formatDeliveryDays,
  formatOrderQuantity,
  telLink,
  whatsappLink,
  whatsappNumber,
} from './format'

const t = i18n.getFixedT('es')
const box = { code: 'box', symbol: 'caja', name: 'Caja' }
const kg = { code: 'kg', symbol: 'kg', name: 'Kilogramo' }
const custom = { code: null, symbol: 'lonch.', name: 'Loncha' }

beforeAll(() => ensureLocale('it'))

describe('order formatting', () => {
  it('pluralises count units and keeps symbols for weights', () => {
    expect(formatOrderQuantity(1, box, t, 'es')).toBe('1 caja')
    expect(formatOrderQuantity(2, box, t, 'es')).toBe('2 cajas')
    expect(formatOrderQuantity(1.5, kg, t, 'es')).toBe('1,5 kg')
    expect(formatOrderQuantity(3, custom, t, 'es')).toBe('3 loncha')
    expect(formatOrderQuantity(2, box, i18n.getFixedT('it'), 'it')).toBe('2 casse')
  })

  it('builds the WhatsApp message in the expected layout', () => {
    expect(
      buildOrderMessage({
        t,
        restaurant: 'Restaurante Ejemplo',
        supplier: 'Distribuciones Ejemplo',
        lines: [
          { name: 'Pechuga de pollo', quantity: '5 kg' },
          { name: 'Tomate', quantity: '2 cajas', note: 'maduro' },
        ],
        notes: ' entrega preferiblemente por la mañana ',
      }),
    ).toBe(
      [
        'PEDIDO — Restaurante Ejemplo',
        'Proveedor: Distribuciones Ejemplo',
        '',
        '• Pechuga de pollo: 5 kg',
        '• Tomate: 2 cajas (maduro)',
        '',
        'Observaciones: entrega preferiblemente por la mañana',
      ].join('\n'),
    )
  })

  it('only builds wa.me numbers with an international prefix', () => {
    expect(whatsappNumber('+34 600 12 34 56')).toBe('34600123456')
    expect(whatsappNumber('0039 333 1234567')).toBe('393331234567')
    expect(whatsappNumber('600123456')).toBeNull()
    expect(whatsappLink('Hola & adiós', '+34600123456')).toBe(
      'https://wa.me/34600123456?text=Hola%20%26%20adi%C3%B3s',
    )
    expect(whatsappLink('x', null)).toBe('https://wa.me/?text=x')
    expect(telLink('+34 922-000-000')).toBe('tel:+34922000000')
  })

  it('formats delivery days in order', () => {
    expect(formatDeliveryDays([4, 1], t)).toBe('lun, jue')
  })
})
