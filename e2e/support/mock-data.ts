import type { Route } from '@playwright/test'
import type { MockProduct } from './mock-inventory'

/**
 * Fakes of `export_restaurant` and `import_catalog`. The real rules (roles, validation, all or
 * nothing, idempotency) are tested in SQL; these answer in the same shape so the screens can be
 * exercised. Import requests are kept for assertions.
 */
export interface DataState {
  imports: { kind: string; rows: Record<string, unknown>[]; dry: boolean; op: string | null }[]
}

export const demoData = (): DataState => ({ imports: [] })

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })

const TABLES = [
  'members',
  'units',
  'product_categories',
  'storage_locations',
  'restaurant_zones',
  'products',
  'inventory_balances',
  'inventory_movements',
  'suppliers',
  'supplier_products',
  'purchase_requirements',
  'purchase_orders',
  'purchase_order_items',
  'purchase_receipts',
  'purchase_receipt_items',
  'checklist_templates',
  'checklist_template_items',
  'checklist_runs',
  'checklist_run_items',
  'prep_templates',
  'prep_tasks',
  'haccp_equipment',
  'temperature_records',
  'corrective_actions',
  'incidents',
  'incident_events',
  'product_lots',
  'lot_events',
  'product_allergen_profiles',
  'product_allergens',
  'waste_reasons',
  'waste_records',
  'recipes',
  'recipe_versions',
  'recipe_ingredients',
  'recipe_steps',
  'recipe_version_allergens',
  'schedule_settings',
  'shift_templates',
  'schedule_weeks',
  'schedule_entries',
  'audit_logs',
]

const UNITS = ['kg', 'g', 'l', 'ml', 'unit', 'ud', 'caja']

export async function handleData(
  route: Route,
  state: DataState,
  products: MockProduct[],
  role: string,
): Promise<boolean> {
  const path = new URL(route.request().url()).pathname
  const body = (route.request().postDataJSON?.() ?? {}) as Record<string, unknown>

  if (path === '/rest/v1/rpc/export_restaurant') {
    if (role !== 'admin') {
      await json(route, { code: '42501', message: 'forbidden' }, 403)
      return true
    }
    const data: Record<string, unknown[]> = Object.fromEntries(TABLES.map((t) => [t, []]))
    data.members = [{ user_id: 'u1', display_name: 'Marco Admin', role: 'admin', status: 'active' }]
    data.units = [{ id: 'u-kg', code: 'kg', symbol: 'kg', name: 'Kilogramo' }]
    data.products = products.map((p) => ({
      id: p.id,
      name: p.name,
      tracking_mode: p.tracking_mode,
      base_unit_id: 'u-kg',
      quick_status: p.quick_status,
      min_stock: p.min_stock,
    }))
    await json(route, {
      format: 'kitchflow.restaurant',
      version: 1,
      exported_at: '2026-12-05T10:00:00Z',
      history_from: (body.p_history_from as string | null | undefined) ?? null,
      restaurant: { id: 'r-1', name: 'Trattoria del Puerto', timezone: 'Atlantic/Canary' },
      data,
    })
    return true
  }

  if (path === '/rest/v1/rpc/import_catalog') {
    const rows = (body.p_rows ?? []) as Record<string, unknown>[]
    const dry = body.p_dry_run !== false
    state.imports.push({
      kind: String(body.p_kind),
      rows,
      dry,
      op: (body.p_operation_id as string) ?? null,
    })
    const existing = new Set(products.map((p) => p.name.toLowerCase()))
    const seen = new Set<string>()
    const results = rows.map((r, i) => {
      const name = String(r.name ?? '').trim()
      const errors: string[] = []
      if (!name) errors.push('name_invalid')
      else if (seen.has(name.toLowerCase())) errors.push('duplicate_in_file')
      if (body.p_kind === 'products' && !UNITS.includes(String(r.unit ?? '').toLowerCase()))
        errors.push('unknown_unit')
      seen.add(name.toLowerCase())
      const status = errors.length ? 'invalid' : existing.has(name.toLowerCase()) ? 'exists' : 'new'
      return { row: i + 1, name, status, errors }
    })
    const count = (s: string) => results.filter((r) => r.status === s).length
    const preview = results.map((r) => r.status).join(',')
    if (!dry && body.p_preview !== preview) {
      await json(route, { code: '40001', message: 'preview_stale' }, 400)
      return true
    }
    if (!dry && count('invalid')) {
      await json(route, { code: '22023', message: 'invalid_rows' }, 400)
      return true
    }
    await json(route, {
      rows: results,
      new: count('new'),
      exists: count('exists'),
      invalid: count('invalid'),
      new_categories: [],
      new_locations: [],
      imported: dry ? null : count('new'),
      preview,
    })
    return true
  }
  return false
}
