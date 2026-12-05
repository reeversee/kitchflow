/** One database row as exported (column → value). */
export type Row = Record<string, unknown>

export const EXPORT_FORMAT = 'kitchflow.restaurant'
/** Bump when the shape changes; older apps then refuse newer files instead of misreading them. */
export const EXPORT_VERSION = 1

export interface ExportFile {
  format: typeof EXPORT_FORMAT
  version: number
  exported_at: string
  /** First day of the logs (movements, temperatures, checklists…); null = complete history. */
  history_from?: string | null
  app_version?: string
  /**
   * SHA-256 (hex) of the JSON of every other field, in file order: detects a damaged or edited
   * file, including its restaurant, dates and version.
   */
  checksum?: string
  restaurant: Row & { id: string; name: string; timezone?: string }
  data: Record<string, Row[]>
}

/** Tables every export of this version contains (an incomplete file is rejected). */
export const EXPORT_TABLES = [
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
] as const

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** The checksum covers the whole file except the checksum itself (key order as saved). */
function withoutChecksum(file: Partial<ExportFile>): string {
  const { checksum: _, ...rest } = file
  return JSON.stringify(rest)
}

/** The file as saved: the server export plus the app version and a checksum of all of it. */
export async function sealExport(file: ExportFile, appVersion: string): Promise<string> {
  const unsealed: ExportFile = {
    format: file.format,
    version: file.version,
    exported_at: file.exported_at,
    history_from: file.history_from ?? null,
    app_version: appVersion,
    restaurant: file.restaurant,
    data: file.data,
  }
  // Serialised once (a year of history is tens of MB on a phone): the checksum covers exactly
  // this text, then goes last, as JSON.stringify({ ...unsealed, checksum }) would put it.
  const body = JSON.stringify(unsealed)
  return `${body.slice(0, -1)},"checksum":"${await sha256(body)}"}`
}

export type CheckProblem = 'not_json' | 'not_kitchflow' | 'newer_version' | 'incomplete' | 'damaged'

export type CheckResult =
  | {
      ok: true
      restaurant: string
      exportedAt: string
      historyFrom: string | null
      appVersion: string | null
      counts: Record<string, number>
      file: ExportFile
    }
  | { ok: false; problem: CheckProblem }

/** Reads a saved copy back and says whether it is complete and unchanged. */
export async function checkExport(text: string): Promise<CheckResult> {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { ok: false, problem: 'not_json' }
  }
  const file = parsed as Partial<ExportFile> | null
  if (!file || typeof file !== 'object' || file.format !== EXPORT_FORMAT) {
    return { ok: false, problem: 'not_kitchflow' }
  }
  if (typeof file.version !== 'number' || file.version > EXPORT_VERSION) {
    return { ok: false, problem: 'newer_version' }
  }
  const data = file.data
  if (
    !data ||
    typeof data !== 'object' ||
    !file.restaurant ||
    typeof file.restaurant.name !== 'string' ||
    typeof file.exported_at !== 'string' ||
    EXPORT_TABLES.some((name) => !Array.isArray(data[name]))
  ) {
    return { ok: false, problem: 'incomplete' }
  }
  if (!file.checksum || (await sha256(withoutChecksum(file))) !== file.checksum) {
    return { ok: false, problem: 'damaged' }
  }
  return {
    ok: true,
    restaurant: file.restaurant.name,
    exportedAt: file.exported_at,
    historyFrom: typeof file.history_from === 'string' ? file.history_from : null,
    appVersion: typeof file.app_version === 'string' ? file.app_version : null,
    counts: Object.fromEntries(EXPORT_TABLES.map((name) => [name, data[name]!.length])),
    file: file as ExportFile,
  }
}
