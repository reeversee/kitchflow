import type { Route } from '@playwright/test'

/** Stateful fake of expiry lots and allergen verifications — response shapes only. */
export interface LotsState {
  lots: Record<string, unknown>[]
  events: Record<string, unknown>[]
  profiles: Record<string, unknown>[]
  allergens: Record<string, unknown>[]
  /** Store the next created lot but lose the response (as on a dropped connection). */
  loseNextCreate?: boolean
}

/** Calendar date in the restaurant's zone, shifted by whole days. */
export function canaryDay(offset = 0): string {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Atlantic/Canary' }).format(new Date())
  const d = new Date(`${today}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + offset)
  return d.toISOString().slice(0, 10)
}

export function demoLots(): LotsState {
  const now = new Date().toISOString()
  const lot = (id: string, extra: Record<string, unknown>) => ({
    id,
    kind: 'product',
    product_id: null,
    item_name: null,
    lot_code: null,
    supplier_id: null,
    received_on: canaryDay(-3),
    produced_on: null,
    opened_on: null,
    date_type: 'use_by',
    quantity: null,
    unit_id: null,
    location_id: 'l-fridge',
    notes: null,
    status: 'active',
    finished_at: null,
    finished_by: null,
    withdrawal_reason: null,
    created_by: 'u-other',
    created_at: now,
    ...extra,
  })
  return {
    lots: [
      lot('lot-nata', {
        product_id: 'p-nata',
        lot_code: 'N-221',
        expiry_date: canaryDay(-1),
        quantity: '2.000',
        unit_id: 'u-l',
      }),
      lot('lot-pollo-a', {
        product_id: 'p-pollo',
        expiry_date: canaryDay(1),
        location_id: 'l-cold',
      }),
      lot('lot-pollo-b', {
        product_id: 'p-pollo',
        expiry_date: canaryDay(6),
        location_id: 'l-cold',
      }),
      lot('lot-fondo', {
        kind: 'preparation',
        item_name: 'Fondo oscuro',
        received_on: null,
        produced_on: canaryDay(0),
        expiry_date: canaryDay(4),
      }),
    ],
    events: [],
    profiles: [
      {
        product_id: 'p-harina',
        verified_by: 'u2',
        verified_at: now,
        notes: null,
        version: 1,
      },
    ],
    allergens: [{ product_id: 'p-harina', allergen: 'gluten', status: 'contains' }],
  }
}

const now = () => new Date().toISOString()

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })

const rpcError = (route: Route, message: string) =>
  json(route, { code: '22023', message, details: null, hint: null }, 400)

function matches(row: Record<string, unknown>, key: string, raw: string): boolean {
  if (raw.startsWith('eq.')) return String(row[key]) === raw.slice(3)
  if (raw.startsWith('neq.')) return String(row[key]) !== raw.slice(4)
  const m = raw.match(/^in\.\((.*)\)$/)
  if (m)
    return m[1]!
      .split(',')
      .map((x) => x.replaceAll('"', ''))
      .includes(String(row[key]))
  return true
}

export async function handleLots(route: Route, s: LotsState, userId: string): Promise<boolean> {
  const req = route.request()
  const url = new URL(req.url())
  const path = url.pathname
  const body = (req.postDataJSON?.() ?? null) as Record<string, unknown> | null
  const single = (req.headers()['accept'] ?? '').includes('vnd.pgrst.object')
  const where = (rows: Record<string, unknown>[]) =>
    rows.filter((row) =>
      [...url.searchParams.entries()].every(
        ([key, raw]) =>
          ['select', 'order', 'limit', 'offset', 'restaurant_id'].includes(key) ||
          matches(row, key, raw),
      ),
    )
  const event = (lotId: string, kind: string, extra: Record<string, unknown> = {}) =>
    s.events.push({
      id: (body?.p_event_id as string) ?? `ev-${s.events.length + 1}`,
      lot_id: lotId,
      kind,
      from_value: null,
      to_value: null,
      note: null,
      movement_id: null,
      actor_id: userId,
      created_at: now(),
      ...extra,
    })

  if (path === '/rest/v1/product_lots') {
    const rows = where(s.lots)
    return (json(route, single ? (rows[0] ?? null) : rows), true)
  }
  if (path === '/rest/v1/lot_events') return (json(route, where(s.events)), true)
  if (path === '/rest/v1/product_allergen_profiles')
    return (
      json(
        route,
        s.profiles.map((p) => ({
          ...p,
          product_allergens: s.allergens
            .filter((a) => a.product_id === p.product_id)
            .map(({ allergen, status }) => ({ allergen, status })),
        })),
      ),
      true
    )

  if (path === '/rest/v1/rpc/create_lot') {
    const id = body?.p_lot_id as string
    const existing = s.lots.find((l) => l.id === id)
    if (existing && existing.expiry_date !== body?.p_expiry_date)
      return (await json(route, { code: 'P0001', message: 'operation_conflict' }, 400), true)
    if (!existing) {
      s.lots.unshift({
        id,
        kind: body?.p_kind,
        product_id: body?.p_product_id ?? null,
        item_name: body?.p_item_name ?? null,
        lot_code: body?.p_lot_code ?? null,
        supplier_id: body?.p_supplier_id ?? null,
        received_on: body?.p_received_on ?? null,
        produced_on: body?.p_produced_on ?? null,
        opened_on: null,
        expiry_date: body?.p_expiry_date,
        date_type: body?.p_date_type,
        quantity: body?.p_quantity ?? null,
        unit_id: body?.p_unit_id ?? null,
        location_id: body?.p_location_id ?? null,
        notes: body?.p_notes ?? null,
        status: 'active',
        finished_at: null,
        finished_by: null,
        withdrawal_reason: null,
        created_by: userId,
        created_at: now(),
      })
      event(id, 'created', {
        id: `ev-c-${id}`,
        to_value: `${body?.p_expiry_date} ${body?.p_date_type}`,
      })
      if (s.loseNextCreate) {
        s.loseNextCreate = false
        return (await route.abort('failed'), true)
      }
    }
    return (json(route, id), true)
  }

  const lot = s.lots.find((l) => l.id === body?.p_lot_id)
  if (path === '/rest/v1/rpc/open_lot') {
    const to = (body?.p_new_expiry as string | null) ?? lot!.expiry_date
    event(lot!.id as string, 'opened', { from_value: lot!.expiry_date, to_value: to })
    Object.assign(lot!, { opened_on: body?.p_opened_on, expiry_date: to })
    return (json(route, null), true)
  }
  if (path === '/rest/v1/rpc/change_lot_expiry') {
    event(lot!.id as string, 'expiry_changed', {
      from_value: `${lot!.expiry_date} ${lot!.date_type}`,
      to_value: `${body?.p_expiry_date} ${body?.p_date_type}`,
      note: body?.p_reason,
    })
    Object.assign(lot!, { expiry_date: body?.p_expiry_date, date_type: body?.p_date_type })
    return (json(route, null), true)
  }
  if (path === '/rest/v1/rpc/finish_lot') {
    if (body?.p_outcome === 'withdrawn' && !body?.p_reason)
      return (await rpcError(route, 'reason_required'), true)
    event(lot!.id as string, body?.p_outcome as string, {
      to_value: body?.p_reason ?? null,
      note: body?.p_note ?? null,
      movement_id: body?.p_waste_quantity ? 'mv-1' : null,
    })
    Object.assign(lot!, {
      status: body?.p_outcome,
      finished_at: now(),
      finished_by: userId,
      withdrawal_reason: body?.p_reason ?? null,
    })
    return (json(route, null), true)
  }
  if (path === '/rest/v1/rpc/reopen_lot') {
    event(lot!.id as string, 'reopened', { from_value: lot!.status, note: body?.p_reason })
    Object.assign(lot!, { status: 'active', finished_at: null, withdrawal_reason: null })
    return (json(route, null), true)
  }

  if (path === '/rest/v1/rpc/set_product_allergens') {
    const productId = body?.p_product_id as string
    const current = s.profiles.find((p) => p.product_id === productId)
    if ((current?.version ?? null) !== (body?.p_expected_version ?? null))
      return (await json(route, { code: '40001', message: 'stale_version' }, 400), true)
    const version = ((current?.version as number | undefined) ?? 0) + 1
    s.profiles = s.profiles.filter((p) => p.product_id !== productId)
    s.profiles.push({
      product_id: productId,
      verified_by: userId,
      verified_at: now(),
      notes: body?.p_notes ?? null,
      version,
    })
    s.allergens = s.allergens.filter((a) => a.product_id !== productId)
    for (const [allergen, status] of Object.entries(body?.p_statuses as Record<string, string>))
      if (status !== 'pending') s.allergens.push({ product_id: productId, allergen, status })
    return (json(route, version), true)
  }
  return false
}
