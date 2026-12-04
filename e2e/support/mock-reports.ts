import type { Route } from '@playwright/test'

/**
 * Fake of `report_overview`: echoes the period and filters it was asked for and answers with fixed
 * figures (the real aggregation is tested in SQL). Requests are kept for assertions.
 */
export interface ReportsState {
  requests: Record<string, unknown>[]
  /** Answer with a forbidden error (as the database does for cooks). */
  forbidden?: boolean
  /** Hold every answer until this promise settles (to look at the screen while loading). */
  hold?: Promise<void>
}

export const demoReports = (): ReportsState => ({ requests: [] })

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })

export function demoReport(from: string, to: string, filtered: boolean) {
  return {
    from,
    to,
    today: to,
    timezone: 'Atlantic/Canary',
    generated_at: new Date().toISOString(),
    stock: {
      total: filtered ? 4 : 12,
      unknown: 1,
      out: [{ id: 'p-solomillo', name: 'Solomillo de cerdo', category: 'Carnes' }],
      low: filtered
        ? []
        : [
            { id: 'p-pollo', name: 'Pechuga de pollo', category: 'Carnes' },
            { id: 'p-nata', name: 'Nata 35 %', category: 'Lácteos' },
          ],
    },
    waste: {
      records: 9,
      voided: 1,
      by_reason: [
        { name: 'Caducado', count: 5 },
        { name: 'Sobreproducción', count: 4 },
      ],
      top_items: [
        { name: 'Pechuga de pollo', count: 3 },
        { name: 'Salsa brava', count: 2 },
        { name: '=1+1', count: 1 },
      ],
    },
    checklists: {
      total: 14,
      completed: 12,
      missed: 2,
      cleaning_total: 7,
      cleaning_completed: 7,
      cleaning_missed: 0,
      open_today: 1,
      failed_items: 1,
    },
    prep: { total: 20, done: 17, in_progress: 1, blocked: 0, pending: 1, overdue: 1 },
    orders: {
      placed: 6,
      open: 2,
      partial: 1,
      received: 3,
      closed: 0,
      cancelled: 0,
      late: 1,
      by_supplier: [
        { name: 'Cárnicas Teide', count: 3 },
        { name: 'Frutas La Orotava', count: 3 },
      ],
    },
    haccp: {
      readings: 41,
      out_of_range: 2,
      without_action: 1,
      pending_review: 1,
      equipment: [
        { name: 'Cámara de carnes', readings: 14, out_of_range: 2, days_without: 0 },
        { name: 'Congelador', readings: 12, out_of_range: 0, days_without: 2 },
        { name: 'Mesa fría', readings: 15, out_of_range: 0, days_without: null },
      ],
    },
    expiry: {
      registered: 8,
      consumed: 5,
      withdrawn: 1,
      withdrawn_by_reason: [{ reason: 'expired', count: 1 }],
      expired_now: 1,
      best_before_past_now: 0,
      expiring_soon_now: 2,
    },
    incidents: {
      created: 3,
      resolved: 2,
      open_now: 2,
      urgent_open_now: 1,
      median_hours_to_resolve: 5.5,
      by_category: [
        { category: 'breakdown', count: 2 },
        { category: 'supplier', count: 1 },
      ],
      top_equipment: [{ name: 'Cámara de carnes', count: 2 }],
    },
    activity: {
      stock_movements: 57,
      temperature_readings: 42,
      checklists_completed: 19,
      prep_done: 17,
      waste_records: 10,
      orders_placed: 6,
      receipts: 4,
      incidents_created: 3,
      lots_registered: 8,
    },
  }
}

export async function handleReports(route: Route, s: ReportsState): Promise<boolean> {
  const url = new URL(route.request().url())
  if (url.pathname !== '/rest/v1/rpc/report_overview') return false
  const body = (route.request().postDataJSON?.() ?? {}) as Record<string, unknown>
  s.requests.push(body)
  if (s.hold) await s.hold
  if (s.forbidden)
    return (
      json(route, { code: '42501', message: 'forbidden', details: null, hint: null }, 403),
      true
    )
  const filtered = Boolean(body.p_category_id || body.p_zone_id || body.p_supplier_id)
  return (json(route, demoReport(String(body.p_from), String(body.p_to), filtered)), true)
}
