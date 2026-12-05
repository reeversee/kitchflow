import { supabase } from '@/lib/supabase'
import type { ExportFile } from './exportFile'
import type { ImportKind } from './importRows'

/**
 * The whole restaurant (admin only, checked by the server), one consistent snapshot. The long
 * logs start at `historyFrom` (restaurant-local date; null = all): they grow every day and a
 * phone has to hold the whole file in memory.
 */
export async function fetchExport(
  restaurantId: string,
  historyFrom: string | null,
): Promise<ExportFile> {
  const { data, error } = await supabase.rpc('export_restaurant', {
    p_restaurant_id: restaurantId,
    p_history_from: historyFrom,
  })
  if (error) throw error
  return data as ExportFile
}

export interface ImportRowResult {
  row: number
  name: string | null
  status: 'new' | 'exists' | 'invalid'
  errors: string[]
}

export interface ImportResult {
  rows: ImportRowResult[]
  new: number
  exists: number
  invalid: number
  new_categories: string[]
  new_locations: string[]
  imported: number | null
  /** Fingerprint of the previewed decisions; the import refuses to run if they changed. */
  preview: string
  replayed?: boolean
}

/** Preview (dryRun) and import share one server function, so the preview is what gets imported. */
export async function importCatalog(
  restaurantId: string,
  kind: ImportKind,
  rows: Record<string, unknown>[],
  opts: { dryRun: true } | { dryRun: false; operationId: string; preview: string },
): Promise<ImportResult> {
  const { data, error } = await supabase.rpc('import_catalog', {
    p_restaurant_id: restaurantId,
    p_kind: kind,
    p_rows: rows,
    p_operation_id: opts.dryRun ? null : opts.operationId,
    p_dry_run: opts.dryRun,
    p_preview: opts.dryRun ? null : opts.preview,
  })
  if (error) throw error
  return data as ImportResult
}
