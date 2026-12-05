import { unzipSync, strFromU8 } from 'fflate'
import type { TFunction } from 'i18next'
import { describe, expect, it } from 'vitest'
import { checkExport, EXPORT_TABLES, sealExport, type ExportFile } from './exportFile'
import { buildSheets, localStamp, zipSheets } from './sheets'

function sample(): ExportFile {
  const data = Object.fromEntries(EXPORT_TABLES.map((name) => [name, []])) as ExportFile['data']
  data.members = [{ user_id: 'u1', display_name: 'Marta', role: 'admin' }]
  data.units = [{ id: 'kg', symbol: 'kg' }]
  data.product_categories = [{ id: 'c1', name: 'Verduras' }]
  data.products = [
    {
      id: 'p1',
      name: '=HYPERLINK("x")',
      category_id: 'c1',
      base_unit_id: 'kg',
      tracking_mode: 'exact',
      min_stock: 2.5,
    },
  ]
  data.inventory_balances = [
    { product_id: 'p1', quantity: 1.25 },
    { product_id: 'p1', quantity: 2 },
  ]
  data.inventory_movements = [
    {
      product_id: 'p1',
      movement_type: 'in',
      quantity: 2,
      quantity_before: 1.25,
      quantity_after: 3.25,
      created_by: 'u1',
      created_at: '2026-12-05T10:30:00Z',
    },
  ]
  return {
    format: 'kitchflow.restaurant',
    version: 1,
    exported_at: '2026-12-05T11:00:00Z',
    restaurant: { id: 'r1', name: 'Trattoria', timezone: 'Atlantic/Canary' },
    data,
  }
}

describe('restaurant copy file', () => {
  it('a saved copy checks as complete and unchanged, with counts', async () => {
    const result = await checkExport(await sealExport(sample(), '0.14.0'))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.restaurant).toBe('Trattoria')
    expect(result.appVersion).toBe('0.14.0')
    expect(result.counts.products).toBe(1)
    expect(result.counts.inventory_balances).toBe(2)
  })

  it('detects edited, truncated, foreign and newer files', async () => {
    const saved = await sealExport(sample(), '0.14.0')
    expect(await checkExport(saved.replace('Verduras', 'Frutas'))).toEqual({
      ok: false,
      problem: 'damaged',
    })
    // Not only the data: the restaurant and the dates are covered too.
    const moved = JSON.parse(saved) as ExportFile
    moved.restaurant = { ...moved.restaurant, id: 'other', name: 'Otro restaurante' }
    expect(await checkExport(JSON.stringify(moved))).toEqual({ ok: false, problem: 'damaged' })
    const redated = JSON.parse(saved) as ExportFile
    redated.exported_at = '2020-01-01T00:00:00Z'
    expect(await checkExport(JSON.stringify(redated))).toEqual({ ok: false, problem: 'damaged' })
    expect(await checkExport(saved.slice(0, -20))).toEqual({ ok: false, problem: 'not_json' })
    expect(await checkExport('{"hello":1}')).toEqual({ ok: false, problem: 'not_kitchflow' })
    const newer = JSON.parse(saved) as ExportFile
    newer.version = 2
    expect(await checkExport(JSON.stringify(newer))).toEqual({
      ok: false,
      problem: 'newer_version',
    })
    const partial = JSON.parse(saved) as ExportFile
    delete partial.data.recipes
    expect(await checkExport(JSON.stringify(partial))).toEqual({ ok: false, problem: 'incomplete' })
  })
})

describe('spreadsheets', () => {
  const t = ((key: string, opts?: { defaultValue?: string }) =>
    opts?.defaultValue ?? key) as unknown as TFunction

  it('uses names, local times and decimal commas, and neutralises formulas', () => {
    const sheets = buildSheets(sample(), t)
    const inventory = sheets['data.files.inventory.csv']!
    // Formula neutralised and quoted; exact stock summed over locations; decimal commas.
    expect(inventory.split('\r\n')[1]).toBe(`"'=HYPERLINK(""x"")";Verduras;kg;exact;;3,25;2,5;;;;;`)
  })

  it('zips one CSV per module', () => {
    const zip = unzipSync(zipSheets(buildSheets(sample(), t)))
    expect(Object.keys(zip)).toHaveLength(12)
    expect(strFromU8(zip['data.files.movements.csv']!)).toContain('2026-12-05 10:30')
  })

  it('formats instants in the restaurant time zone', () => {
    expect(localStamp('2026-07-01T10:30:00Z', 'Atlantic/Canary')).toBe('2026-07-01 11:30')
    expect(localStamp(null, 'Atlantic/Canary')).toBe('')
  })
})
