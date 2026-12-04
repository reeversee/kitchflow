import type { Route } from '@playwright/test'
import { canaryDay } from './mock-lots'

/** Stateful fake of waste reasons and records — response shapes only (authorization is in SQL). */
export interface WasteState {
  reasons: Record<string, unknown>[]
  records: Record<string, unknown>[]
  /** Names of products the inventory list no longer returns (archived). */
  archivedNames?: Record<string, string>
}

const REASONS: [string, string][] = [
  ['expired', 'Caducidad'],
  ['spoiled', 'Deterioro'],
  ['prep_error', 'Error de preparación'],
  ['overproduction', 'Sobreproducción'],
  ['damaged', 'Producto dañado'],
  ['returned', 'Devolución'],
  ['breakage', 'Rotura'],
  ['other', 'Otros'],
]

const demoRecord = (id: string, extra: Record<string, unknown>) => ({
  id,
  kind: 'product',
  product_id: null,
  item_name: null,
  lot_id: null,
  quantity: '1.000',
  unit_id: 'u-kg',
  reason_id: 'wr-spoiled',
  location_id: 'l-cold',
  occurred_on: canaryDay(0),
  notes: null,
  movement_id: null,
  source: 'manual',
  voided_at: null,
  voided_by: null,
  void_reason: null,
  restore_movement_id: null,
  created_by: 'u-other',
  created_at: new Date().toISOString(),
  ...extra,
})

export function demoWaste(): WasteState {
  return {
    reasons: REASONS.map(([code, name], i) => ({
      id: `wr-${code}`,
      code,
      name,
      sort_order: (i + 1) * 10,
      archived_at: null,
    })),
    records: [
      demoRecord('w-1', { product_id: 'p-pollo', quantity: '1.500', movement_id: 'mv-w1' }),
      demoRecord('w-2', {
        kind: 'preparation',
        item_name: 'Fondo oscuro',
        quantity: '2.000',
        unit_id: 'u-l',
        reason_id: 'wr-overproduction',
        occurred_on: canaryDay(-2),
      }),
      demoRecord('w-3', { product_id: 'p-pollo', quantity: '0.500', occurred_on: canaryDay(-3) }),
      demoRecord('w-old', { product_id: 'p-tomate', occurred_on: canaryDay(-20) }),
    ],
  }
}

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })

function inRange(row: Record<string, unknown>, params: URLSearchParams) {
  const day = String(row.occurred_on)
  // supabase-js sends two filters for the same column: occurred_on=gte.X&occurred_on=lte.Y
  return params
    .getAll('occurred_on')
    .every((f) =>
      f.startsWith('gte.') ? day >= f.slice(4) : f.startsWith('lte.') ? day <= f.slice(4) : true,
    )
}

export async function handleWaste(
  route: Route,
  s: WasteState,
  userId: string,
  stock: {
    take: (productId: string, quantity: number) => boolean
    name: (productId: string) => string | undefined
  },
): Promise<boolean> {
  const req = route.request()
  const url = new URL(req.url())
  const path = url.pathname
  const body = (req.postDataJSON?.() ?? null) as Record<string, unknown> | null

  if (path === '/rest/v1/waste_reasons') {
    if (req.method() === 'GET') return (json(route, s.reasons), true)
    if (req.method() === 'POST') {
      const row = { id: `wr-${s.reasons.length + 1}`, code: null, archived_at: null, ...body }
      s.reasons.push(row)
      return (json(route, [{ id: row.id }], 201), true)
    }
    if (req.method() === 'PATCH') {
      const id = (url.searchParams.get('id') ?? '').replace('eq.', '')
      const row = s.reasons.find((r) => r.id === id)
      if (row) Object.assign(row, body)
      return (json(route, row ? [{ id }] : []), true)
    }
  }
  if (path === '/rest/v1/waste_records')
    return (
      json(
        route,
        s.records
          .filter((r) => inRange(r, url.searchParams))
          .map((r) => ({
            ...r,
            product: r.product_id
              ? {
                  name:
                    stock.name(r.product_id as string) ??
                    s.archivedNames?.[r.product_id as string] ??
                    '?',
                }
              : null,
          })),
      ),
      true
    )

  if (path === '/rest/v1/rpc/record_waste') {
    const id = body?.p_id as string
    if (!s.records.some((r) => r.id === id)) {
      if (
        body?.p_take_from_stock &&
        !stock.take(body.p_product_id as string, Number(body.p_quantity))
      )
        return (
          json(
            route,
            { code: '22023', message: 'insufficient_stock', details: null, hint: null },
            400,
          ),
          true
        )
      s.records.unshift({
        id,
        kind: body?.p_kind,
        product_id: body?.p_product_id ?? null,
        item_name: body?.p_item_name ?? null,
        lot_id: body?.p_lot_id ?? null,
        quantity: String(body?.p_quantity),
        unit_id: body?.p_unit_id,
        reason_id: body?.p_reason_id,
        location_id: body?.p_location_id ?? null,
        occurred_on: body?.p_occurred_on,
        notes: body?.p_notes ?? null,
        movement_id: body?.p_take_from_stock ? `mv-${id}` : null,
        source: 'manual',
        voided_at: null,
        voided_by: null,
        void_reason: null,
        restore_movement_id: null,
        created_by: userId,
        created_at: new Date().toISOString(),
      })
    }
    return (json(route, id), true)
  }
  if (path === '/rest/v1/rpc/void_waste') {
    const row = s.records.find((r) => r.id === body?.p_id)!
    Object.assign(row, {
      voided_at: new Date().toISOString(),
      voided_by: userId,
      void_reason: body?.p_reason,
      restore_movement_id: body?.p_restore_stock ? `mv-r-${row.id}` : null,
    })
    return (json(route, null), true)
  }
  return false
}
