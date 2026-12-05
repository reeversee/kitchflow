import { describe, expect, it } from 'vitest'
import { normalizeNumber, parseDays, parseImport, TEMPLATE_COLUMNS } from './importRows'

describe('parseImport', () => {
  it('maps Spanish headers and normalises units, tracking and decimal commas', () => {
    const csv =
      'Nombre;Categoría;Unidad;Control;Mínimo;Objetivo;Ubicación;Proveedor;Notas\n' +
      'Tomate pera;Verduras;kilos;Rápido;2,5;10;Cámara;Frutas Sol;\n' +
      'Aceite;;litros;exacto;1;;;;Virgen extra\n'
    expect(parseImport('products', csv)).toEqual({
      rows: [
        {
          name: 'Tomate pera',
          category: 'Verduras',
          unit: 'kg',
          tracking: 'quick',
          min_stock: '2.5',
          target_stock: '10',
          location: 'Cámara',
          supplier: 'Frutas Sol',
        },
        { name: 'Aceite', unit: 'l', tracking: 'exact', min_stock: '1', notes: 'Virgen extra' },
      ],
      ignored: [],
      missingName: false,
    })
  })

  it('maps Italian headers and reports unknown columns instead of dropping them silently', () => {
    const csv = 'Nome,Unità,Scorta minima,Colore\nMozzarella,pezzi,3,bianco\n'
    expect(parseImport('products', csv)).toEqual({
      rows: [{ name: 'Mozzarella', unit: 'unit', min_stock: '3' }],
      ignored: ['Colore'],
      missingName: false,
    })
  })

  it('keeps unreadable values as typed so the server can explain them', () => {
    const { rows } = parseImport(
      'products',
      'nombre;unidad;control;mínimo\nSal;cucharada;rápidísimo;1.000,5\n',
    )
    expect(rows[0]).toEqual({
      name: 'Sal',
      unit: 'cucharada',
      tracking: 'rápidísimo',
      min_stock: '1.000,5',
    })
  })

  it('detects a file without a name column', () => {
    expect(parseImport('products', 'unidad;minimo\nkg;1\n').missingName).toBe(true)
  })

  it('maps supplier columns and delivery days', () => {
    const csv =
      'Proveedor;Teléfono;Correo;Días de reparto\nFrutas Sol;+34 600 111 222;ventas@sol.es;L, X, V\n'
    expect(parseImport('suppliers', csv).rows).toEqual([
      {
        name: 'Frutas Sol',
        phone: '+34 600 111 222',
        email: 'ventas@sol.es',
        delivery_days: [1, 3, 5],
      },
    ])
  })
})

describe('parseDays', () => {
  it('reads Spanish and Italian names, initials and numbers', () => {
    expect(parseDays('lunes, miércoles y viernes')).toEqual([1, 3, 5])
    expect(parseDays('lun mer gio')).toEqual([1, 3, 4])
    expect(parseDays('martes jueves sábado domingo')).toEqual([2, 4, 6, 7])
    expect(parseDays('1 4')).toEqual([1, 4])
    expect(parseDays('lun, zz')).toEqual([1, 0])
    expect(parseDays('')).toBeUndefined()
  })
})

describe('normalizeNumber', () => {
  it('accepts a decimal comma or point', () => {
    expect(normalizeNumber('2,5')).toBe('2.5')
    expect(normalizeNumber(' 3 ')).toBe('3')
    expect(normalizeNumber('1.000,5')).toBe('1.000,5')
  })
})

describe('templates', () => {
  it('every column of the Spanish and Italian templates is recognised', async () => {
    const { default: es } = await import('@/locales/es')
    const { default: it_ } = await import('@/locales/it')
    for (const locale of [es, it_]) {
      for (const kind of ['products', 'suppliers'] as const) {
        const names = locale.data.import.columns[kind] as Record<string, string>
        const header = TEMPLATE_COLUMNS[kind].map((c) => names[c]!)
        const line = TEMPLATE_COLUMNS[kind].map((c) => (c === 'delivery_days' ? '1' : 'x'))
        const parsed = parseImport(kind, `${header.join(';')}\n${line.join(';')}\n`)
        expect(parsed.ignored).toEqual([])
        expect(Object.keys(parsed.rows[0]!).toSorted()).toEqual(
          [...TEMPLATE_COLUMNS[kind]].toSorted(),
        )
      }
    }
  })
})
