import { parseCsv } from '@/lib/csvParse'

export type ImportKind = 'products' | 'suppliers'

export const IMPORT_MAX_ROWS = 500
export const IMPORT_MAX_BYTES = 1_000_000

/** Column → accepted header names (Spanish, Italian, English), compared without accents/case. */
const HEADERS: Record<ImportKind, Record<string, string[]>> = {
  products: {
    name: ['nombre', 'producto', 'nome', 'prodotto', 'name', 'product'],
    category: ['categoria', 'category'],
    unit: ['unidad', 'unidad base', 'unita', 'unita di misura', 'unit'],
    tracking: ['control', 'control de stock', 'modo', 'controllo', 'modalita', 'tracking'],
    min_stock: ['minimo', 'stock minimo', 'scorta minima', 'min', 'minimum', 'min stock'],
    target_stock: [
      'objetivo',
      'stock objetivo',
      'ideal',
      'obiettivo',
      'scorta ideale',
      'target',
      'target stock',
    ],
    location: ['ubicacion', 'almacen', 'ubicazione', 'posizione', 'magazzino', 'location'],
    supplier: ['proveedor', 'fornitore', 'supplier'],
    notes: ['notas', 'note', 'notes'],
  },
  suppliers: {
    name: ['nombre', 'proveedor', 'nome', 'fornitore', 'name', 'supplier'],
    contact_name: ['contacto', 'persona de contacto', 'contatto', 'referente', 'contact'],
    phone: ['telefono', 'phone'],
    whatsapp: ['whatsapp'],
    email: ['email', 'e mail', 'correo', 'correo electronico', 'mail'],
    website: ['web', 'pagina web', 'sitio web', 'sito', 'sito web', 'website'],
    delivery_days: [
      'dias de reparto',
      'dias',
      'reparto',
      'giorni di consegna',
      'giorni',
      'consegna',
      'delivery days',
    ],
    delivery_notes: ['notas de reparto', 'notas reparto', 'note consegna', 'delivery notes'],
    notes: ['notas', 'note', 'notes'],
  },
}

/** Template columns in the order offered for download. */
export const TEMPLATE_COLUMNS: Record<ImportKind, string[]> = {
  products: [
    'name',
    'category',
    'unit',
    'tracking',
    'min_stock',
    'target_stock',
    'location',
    'supplier',
    'notes',
  ],
  suppliers: [
    'name',
    'contact_name',
    'phone',
    'whatsapp',
    'email',
    'website',
    'delivery_days',
    'delivery_notes',
    'notes',
  ],
}

export const fold = (s: string) =>
  s
    .normalize('NFD')
    .replaceAll(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, ' ')
    .trim()

/** Unit words in both languages → unit code; the server also matches each unit's code, symbol and name. */
const UNIT_WORDS: Record<string, string[]> = {
  kg: ['kilo', 'kilos', 'kilogramo', 'kilogramos', 'chilo', 'chili', 'chilogrammo', 'chilogrammi'],
  g: ['gr', 'gramo', 'gramos', 'grammo', 'grammi'],
  l: ['lt', 'litro', 'litros', 'litri'],
  ml: ['mililitro', 'mililitros', 'millilitro', 'millilitri'],
  unit: ['ud', 'uds', 'unidad', 'unidades', 'u', 'pz', 'pezzo', 'pezzi', 'unita'],
  box: ['caja', 'cajas', 'cassa', 'casse'],
  bag: ['bolsa', 'bolsas', 'busta', 'buste'],
  bottle: ['botella', 'botellas', 'bottiglia', 'bottiglie'],
  pack: ['paquete', 'paquetes', 'confezione', 'confezioni'],
  tray: ['bandeja', 'bandejas', 'vaschetta', 'vaschette'],
  can: ['lata', 'latas', 'lattina', 'lattine'],
  jar: ['bote', 'botes', 'tarro', 'tarros', 'barattolo', 'barattoli'],
}

function normalizeUnit(value: string): string {
  const key = fold(value)
  for (const [code, words] of Object.entries(UNIT_WORDS)) if (words.includes(key)) return code
  return value.trim()
}

function normalizeTracking(value: string): string | undefined {
  const key = fold(value)
  if (!key) return undefined
  if (['rapido', 'rapida', 'quick', 'veloce'].includes(key)) return 'quick'
  if (['exacto', 'exacta', 'esatto', 'esatta', 'exact'].includes(key)) return 'exact'
  return value.trim() // the server explains it as tracking_invalid
}

/** "1,5" or "1.5" → "1.5"; anything else is sent as typed and explained by the server. */
export function normalizeNumber(value: string): string {
  const v = value.trim()
  return /^\d+([.,]\d+)?$/.test(v) ? v.replace(',', '.') : v
}

/** ISO weekday (1 = Monday) from Spanish/Italian names, initials (L M X J V S D) or numbers. */
const DAY_PREFIXES: [string, number][] = [
  ['lu', 1],
  ['ma', 2],
  ['mi', 3],
  ['me', 3],
  ['ju', 4],
  ['gi', 4],
  ['vi', 5],
  ['ve', 5],
  ['sa', 6],
  ['do', 7],
]
const DAY_LETTERS: Record<string, number> = { l: 1, m: 2, x: 3, j: 4, v: 5, s: 6, d: 7 }

export function parseDays(value: string): number[] | undefined {
  // "y" / "e" / "and" join a list ("lunes y jueves"); they are not days.
  const tokens = fold(value)
    .split(' ')
    .filter((x) => x && !['y', 'e', 'and'].includes(x))
  if (!tokens.length) return undefined
  const days: number[] = []
  for (const token of tokens) {
    const day = /^[1-7]$/.test(token)
      ? Number(token)
      : token.length === 1
        ? DAY_LETTERS[token]
        : DAY_PREFIXES.find(([p]) => token.startsWith(p))?.[1]
    // An unreadable day is sent as 0 so the server reports days_invalid on that row.
    days.push(day ?? 0)
  }
  return days
}

export interface ParsedImport {
  rows: Record<string, unknown>[]
  /** Header cells that match no known column (shown so nothing is silently ignored). */
  ignored: string[]
  /** No column for the name was found. */
  missingName: boolean
}

export function parseImport(kind: ImportKind, text: string): ParsedImport {
  const [header = [], ...lines] = parseCsv(text)
  const aliases = HEADERS[kind]
  const columns = header.map((cell) => {
    const key = fold(cell)
    return Object.entries(aliases).find(([, names]) => names.includes(key))?.[0] ?? null
  })
  const ignored = header.filter((cell, i) => columns[i] === null && cell.trim() !== '')
  const rows = lines.map((line) => {
    const row: Record<string, unknown> = {}
    columns.forEach((column, i) => {
      if (!column || row[column] !== undefined) return
      const raw = (line[i] ?? '').trim()
      if (!raw && column !== 'name') return
      switch (column) {
        case 'unit':
          row.unit = normalizeUnit(raw)
          break
        case 'tracking':
          row.tracking = normalizeTracking(raw)
          break
        case 'min_stock':
        case 'target_stock':
          row[column] = normalizeNumber(raw)
          break
        case 'delivery_days':
          row.delivery_days = parseDays(raw)
          break
        default:
          row[column] = raw
      }
    })
    return row
  })
  return { rows, ignored, missingName: !columns.includes('name') }
}
