import { strToU8, zipSync } from 'fflate'
import type { TFunction } from 'i18next'
import { csvDocument } from '@/lib/csv'
import type { ExportFile, Row } from './exportFile'

type Cell = string | number | null | undefined

/**
 * Translator for keys built at run time (database codes, column names). Unknown codes fall back
 * to defaultValue, so a value added later still shows up (untranslated) instead of breaking.
 */
export type LooseT = (key: string, opts?: Record<string, unknown>) => string
export const loose = (t: TFunction) => t as unknown as LooseT

/** "2026-12-05 11:52" in the restaurant's zone: sortable and readable in any spreadsheet. */
export function localStamp(iso: unknown, timeZone: string): string {
  if (typeof iso !== 'string' || !iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(d)
}

/** Numbers with a decimal comma, as Spanish/Italian spreadsheets expect. */
const num = (v: unknown): string =>
  v === null || v === undefined || v === '' ? '' : String(v).replace('.', ',')
const str = (v: unknown): string => (v === null || v === undefined ? '' : String(v))

const lookup = (map: Map<string, string>, id: unknown) => (id ? (map.get(str(id)) ?? '') : '')

/** "08:00–12:00 + 19:00–23:00" for split shifts. */
const shifts = (e: Row) =>
  [
    e.start_time && e.end_time
      ? `${str(e.start_time).slice(0, 5)}–${str(e.end_time).slice(0, 5)}`
      : '',
    e.start_time_2 && e.end_time_2
      ? `${str(e.start_time_2).slice(0, 5)}–${str(e.end_time_2).slice(0, 5)}`
      : '',
  ]
    .filter(Boolean)
    .join(' + ')

/**
 * Readable spreadsheets (one CSV per module, names instead of ids, local times) built from a
 * restaurant export, zipped. Everything happens on the device.
 */
export function buildSheets(file: ExportFile, typedT: TFunction): Record<string, string> {
  const t = loose(typedT)
  const tz = typeof file.restaurant.timezone === 'string' ? file.restaurant.timezone : 'UTC'
  const d = (name: string): Row[] => file.data[name] ?? []
  const index = (name: string, label: (r: Row) => string) =>
    new Map(d(name).map((r) => [str(r.id), label(r)]))
  const units = index('units', (r) => str(r.symbol))
  const categories = index('product_categories', (r) => str(r.name))
  const locations = index('storage_locations', (r) => str(r.name))
  const zones = index('restaurant_zones', (r) => str(r.name))
  const suppliers = index('suppliers', (r) => str(r.name))
  const products = index('products', (r) => str(r.name))
  const equipment = index('haccp_equipment', (r) => str(r.name))
  const reasons = index('waste_reasons', (r) => str(r.name))
  const recipes = index('recipes', (r) => str(r.name))
  const baseUnit = new Map(d('products').map((p) => [str(p.id), p.base_unit_id]))
  const people = new Map(d('members').map((m) => [str(m.user_id), str(m.display_name)]))
  const who = (id: unknown) => lookup(people, id)
  const at = (iso: unknown) => localStamp(iso, tz)
  const tr = (key: string, code: unknown) =>
    code === null || code === undefined || code === '' ? '' : t(key, { defaultValue: str(code) })
  const h = (keys: string[]) => keys.map((k) => t(`data.cols.${k}`))

  const primarySupplier = new Map(
    d('supplier_products')
      .filter((sp) => sp.is_primary)
      .map((sp) => [str(sp.product_id), lookup(suppliers, sp.supplier_id)]),
  )
  const exactStock = new Map<string, number>()
  for (const b of d('inventory_balances')) {
    const id = str(b.product_id)
    exactStock.set(id, (exactStock.get(id) ?? 0) + Number(b.quantity ?? 0))
  }

  const sheets: Record<string, Cell[][]> = {}

  sheets.inventory = [
    h([
      'product',
      'category',
      'unit',
      'tracking',
      'status',
      'stock',
      'min',
      'target',
      'location',
      'supplier',
      'notes',
      'archived',
    ]),
    ...d('products').map((p) => [
      str(p.name),
      lookup(categories, p.category_id),
      lookup(units, p.base_unit_id),
      tr(`inventory.modes.${str(p.tracking_mode)}`, p.tracking_mode),
      p.tracking_mode === 'quick'
        ? tr(`inventory.status.${str(p.quick_status)}`, p.quick_status)
        : '',
      p.tracking_mode === 'exact'
        ? num(Math.round((exactStock.get(str(p.id)) ?? 0) * 1000) / 1000)
        : '',
      num(p.min_stock),
      num(p.target_stock),
      lookup(locations, p.default_location_id),
      primarySupplier.get(str(p.id)) ?? '',
      str(p.notes),
      at(p.archived_at),
    ]),
  ]

  sheets.movements = [
    h([
      'date',
      'product',
      'type',
      'quantity',
      'unit',
      'before',
      'after',
      'location',
      'toLocation',
      'reason',
      'person',
    ]),
    ...d('inventory_movements')
      .toSorted((x, y) => str(x.created_at).localeCompare(str(y.created_at)))
      .map((m) => {
        const unitId = baseUnit.get(str(m.product_id))
        return [
          at(m.created_at),
          lookup(products, m.product_id),
          tr(`inventory.movement.types.${str(m.movement_type)}`, m.movement_type),
          num(m.quantity),
          lookup(units, unitId),
          m.status_before
            ? tr(`inventory.status.${str(m.status_before)}`, m.status_before)
            : num(m.quantity_before),
          m.status_after
            ? tr(`inventory.status.${str(m.status_after)}`, m.status_after)
            : num(m.quantity_after),
          lookup(locations, m.location_id),
          lookup(locations, m.to_location_id),
          str(m.reason),
          who(m.created_by),
        ]
      }),
  ]

  sheets.suppliers = [
    h([
      'supplier',
      'contact',
      'phone',
      'whatsapp',
      'email',
      'website',
      'days',
      'deliveryNotes',
      'notes',
      'archived',
    ]),
    ...d('suppliers').map((s) => [
      str(s.name),
      str(s.contact_name),
      str(s.phone),
      str(s.whatsapp),
      str(s.email),
      str(s.website),
      (Array.isArray(s.delivery_days) ? s.delivery_days : [])
        .map((n) => t(`weekdays.d${Number(n)}`, { defaultValue: String(n) }))
        .join(', '),
      str(s.delivery_notes),
      str(s.notes),
      at(s.archived_at),
    ]),
  ]

  const orders = new Map(d('purchase_orders').map((o) => [str(o.id), o]))
  sheets.orders = [
    h([
      'date',
      'supplier',
      'status',
      'product',
      'ordered',
      'received',
      'unit',
      'expected',
      'person',
      'notes',
    ]),
    ...d('purchase_order_items')
      .map((i) => ({ i, o: orders.get(str(i.order_id)) ?? {} }))
      .toSorted((x, y) => str(x.o.placed_at).localeCompare(str(y.o.placed_at)))
      .map(({ i, o }) => [
        at(o.placed_at),
        lookup(suppliers, o.supplier_id),
        tr(`purchasing.orders.status.${str(o.status)}`, o.status),
        lookup(products, i.product_id),
        num(i.quantity_ordered),
        num(i.quantity_received),
        lookup(units, i.unit_id),
        str(o.expected_date),
        who(o.placed_by),
        str(o.notes),
      ]),
  ]

  const currentVersions = new Map(d('recipes').map((r) => [str(r.current_version_id), r]))
  const versions = new Map(d('recipe_versions').map((v) => [str(v.id), v]))
  sheets.recipes = [
    h([
      'recipe',
      'category',
      'version',
      'servings',
      'ingredient',
      'quantity',
      'unit',
      'notes',
      'archived',
    ]),
    ...d('recipe_ingredients')
      .filter((i) => currentVersions.has(str(i.version_id)))
      .toSorted(
        (x, y) =>
          str(currentVersions.get(str(x.version_id))?.name).localeCompare(
            str(currentVersions.get(str(y.version_id))?.name),
          ) || Number(x.position) - Number(y.position),
      )
      .map((i) => {
        const recipe = currentVersions.get(str(i.version_id))!
        const version = versions.get(str(i.version_id)) ?? {}
        return [
          str(recipe.name),
          str(recipe.category),
          str(recipe.current_version),
          num(version.servings),
          i.kind === 'product'
            ? lookup(products, i.product_id)
            : i.kind === 'subrecipe'
              ? lookup(recipes, i.subrecipe_id)
              : str(i.name),
          num(i.quantity),
          lookup(units, i.unit_id),
          str(i.note),
          at(recipe.archived_at),
        ]
      }),
  ]

  sheets.checklists = [
    h(['date', 'title', 'kind', 'zone', 'status', 'completed', 'person']),
    ...d('checklist_runs')
      .toSorted((x, y) => str(x.run_date).localeCompare(str(y.run_date)))
      .map((r) => [
        str(r.run_date),
        str(r.title),
        tr(`operations.kinds.${str(r.kind)}`, r.kind),
        lookup(zones, r.zone_id),
        tr(`data.runStatus.${str(r.status)}`, r.status),
        at(r.completed_at),
        who(r.completed_by),
      ]),
  ]

  sheets.prep = [
    h([
      'date',
      'title',
      'quantity',
      'done',
      'unit',
      'zone',
      'priority',
      'status',
      'assignedTo',
      'completed',
    ]),
    ...d('prep_tasks')
      .toSorted((x, y) => str(x.task_date).localeCompare(str(y.task_date)))
      .map((p) => [
        str(p.task_date),
        str(p.name),
        num(p.quantity_target),
        num(p.quantity_done),
        lookup(units, p.unit_id),
        lookup(zones, p.zone_id),
        tr(`prep.priorities.${str(p.priority)}`, p.priority),
        tr(`prep.status.${str(p.status)}`, p.status),
        who(p.assigned_to),
        at(p.completed_at),
      ]),
  ]

  const actions = new Map<string, Row[]>()
  for (const a of d('corrective_actions')) {
    const list = actions.get(str(a.record_id)) ?? []
    list.push(a)
    actions.set(str(a.record_id), list)
  }
  sheets.temperatures = [
    h([
      'measuredAt',
      'equipment',
      'value',
      'minTemp',
      'maxTemp',
      'inRange',
      'person',
      'notes',
      'correctionOf',
      'correctiveAction',
      'recordedAt',
    ]),
    ...d('temperature_records')
      .toSorted((x, y) => str(x.measured_at).localeCompare(str(y.measured_at)))
      .map((r) => [
        at(r.measured_at),
        lookup(equipment, r.equipment_id),
        num(r.value),
        num(r.min_temp),
        num(r.max_temp),
        r.in_range ? t('data.yes') : t('data.no'),
        who(r.recorded_by),
        str(r.notes),
        r.corrects_id ? str(r.correction_reason) : '',
        (actions.get(str(r.id)) ?? []).map((a) => str(a.action)).join(' | '),
        at(r.created_at),
      ]),
  ]

  sheets.incidents = [
    h([
      'date',
      'title',
      'priority',
      'status',
      'zone',
      'equipment',
      'assignedTo',
      'resolution',
      'person',
      'closed',
    ]),
    ...d('incidents')
      .toSorted((x, y) => str(x.created_at).localeCompare(str(y.created_at)))
      .map((i) => [
        at(i.created_at),
        str(i.title),
        tr(`incidents.priorities.${str(i.priority)}`, i.priority),
        tr(`incidents.status.${str(i.status)}`, i.status),
        lookup(zones, i.zone_id),
        lookup(equipment, i.equipment_id),
        who(i.assigned_to),
        str(i.resolution),
        who(i.created_by),
        at(i.closed_at ?? i.resolved_at),
      ]),
  ]

  sheets.lots = [
    h([
      'product',
      'lot',
      'expiry',
      'dateType',
      'quantity',
      'unit',
      'location',
      'supplier',
      'status',
      'received',
      'opened',
    ]),
    ...d('product_lots')
      .toSorted((x, y) => str(x.expiry_date).localeCompare(str(y.expiry_date)))
      .map((l) => [
        l.product_id ? lookup(products, l.product_id) : str(l.item_name),
        str(l.lot_code),
        str(l.expiry_date),
        tr(`expiry.dateType.${str(l.date_type)}`, l.date_type),
        num(l.quantity),
        lookup(units, l.unit_id),
        lookup(locations, l.location_id),
        lookup(suppliers, l.supplier_id),
        tr(`expiry.status.${str(l.status)}`, l.status),
        str(l.received_on ?? l.produced_on),
        str(l.opened_on),
      ]),
  ]

  sheets.waste = [
    h([
      'date',
      'product',
      'quantity',
      'unit',
      'reason',
      'location',
      'notes',
      'person',
      'voided',
      'voidReason',
    ]),
    ...d('waste_records')
      .toSorted((x, y) => str(x.occurred_on).localeCompare(str(y.occurred_on)))
      .map((w) => [
        str(w.occurred_on),
        w.product_id ? lookup(products, w.product_id) : str(w.item_name),
        num(w.quantity),
        lookup(units, w.unit_id),
        lookup(reasons, w.reason_id),
        lookup(locations, w.location_id),
        str(w.notes),
        who(w.created_by),
        at(w.voided_at),
        str(w.void_reason),
      ]),
  ]

  sheets.schedules = [
    h(['date', 'person', 'kind', 'hours', 'break', 'station', 'notes']),
    ...d('schedule_entries')
      .toSorted((x, y) => str(x.work_date).localeCompare(str(y.work_date)))
      .map((e) => [
        str(e.work_date),
        who(e.user_id),
        tr(`schedules.kinds.${str(e.kind)}`, e.kind),
        shifts(e),
        num(e.break_minutes),
        str(e.station),
        str(e.note),
      ]),
  ]

  return Object.fromEntries(
    Object.entries(sheets).map(([key, rows]) => [
      `${t(`data.files.${key}`)}.csv`,
      csvDocument(rows),
    ]),
  )
}

/** One ZIP with every sheet (a single download works on every phone, iPhone included). */
export function zipSheets(sheets: Record<string, string>): Uint8Array {
  return zipSync(
    Object.fromEntries(Object.entries(sheets).map(([name, csv]) => [name, strToU8(csv)])),
    { level: 6 },
  )
}
