import type { Route } from '@playwright/test'
import type { MockProduct } from './mock-inventory'

/** Stateful fake of suppliers / needs / orders (response shapes only; rules are tested in SQL). */
export interface PurchasingState {
  suppliers: Record<string, unknown>[]
  links: { supplier_id: string; product_id: string; is_primary: boolean }[]
  requirements: {
    id: string
    product_id: string
    supplier_id: string | null
    quantity: number | null
    unit_id: string | null
    priority: string
    note: string | null
    source: string
    status: string
    requested_by: string | null
    created_at: string
  }[]
  orders: {
    id: string
    supplier_id: string | null
    status: string
    expected_date: string | null
    notes: string | null
    placed_at: string
    placed_by: string | null
    items: Record<string, unknown>[]
  }[]
}

export function demoPurchasing(): PurchasingState {
  const now = new Date().toISOString()
  return {
    suppliers: [
      {
        id: 's-norte',
        name: 'Distribuciones Norte',
        contact_name: 'Juan',
        phone: '+34 922 000 000',
        whatsapp: '+34 600 111 222',
        email: 'pedidos@norte.test',
        website: null,
        app_url: null,
        delivery_days: [1, 4],
        delivery_notes: 'Antes de las 11',
        min_order_note: null,
        notes: null,
        archived_at: null,
      },
    ],
    links: [{ supplier_id: 's-norte', product_id: 'p-tomate', is_primary: true }],
    requirements: [
      {
        id: 'r-tomate',
        product_id: 'p-tomate',
        supplier_id: 's-norte',
        quantity: 2,
        unit_id: 'u-box',
        priority: 'urgent',
        note: null,
        source: 'auto',
        status: 'pending',
        requested_by: null,
        created_at: now,
      },
      {
        id: 'r-solomillo',
        product_id: 'p-solomillo',
        supplier_id: 's-norte',
        quantity: null,
        unit_id: 'u-kg',
        priority: 'normal',
        note: null,
        source: 'auto',
        status: 'pending',
        requested_by: null,
        created_at: now,
      },
      {
        id: 'r-pollo',
        product_id: 'p-pollo',
        supplier_id: null,
        quantity: 2,
        unit_id: 'u-kg',
        priority: 'normal',
        note: null,
        source: 'auto',
        status: 'pending',
        requested_by: null,
        created_at: now,
      },
    ],
    orders: [],
  }
}

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })

export async function handlePurchasing(
  route: Route,
  s: PurchasingState,
  products: MockProduct[],
): Promise<boolean> {
  const req = route.request()
  const url = new URL(req.url())
  const path = url.pathname
  const method = req.method()
  const body = (req.postDataJSON?.() ?? null) as Record<string, unknown> | null
  const idEq = url.searchParams.get('id')?.replace('eq.', '')

  if (path === '/rest/v1/suppliers') {
    if (method === 'POST') {
      const id = `s-${s.suppliers.length + 1}`
      s.suppliers.push({ id, archived_at: null, delivery_days: [], ...body })
      return (json(route, { id }, 201), true)
    }
    if (method === 'PATCH') {
      const sup = s.suppliers.find((x) => x.id === idEq)
      if (sup) Object.assign(sup, body)
      return (json(route, sup ? [{ id: idEq }] : []), true)
    }
    return (json(route, s.suppliers), true)
  }
  if (path === '/rest/v1/supplier_products') return (json(route, s.links), true)
  if (path === '/rest/v1/purchase_requirements') {
    return (
      json(
        route,
        s.requirements.filter((r) => r.status === 'pending' || r.status === 'reviewed'),
      ),
      true
    )
  }
  if (path === '/rest/v1/purchase_orders') return (json(route, s.orders), true)

  if (path === '/rest/v1/rpc/add_requirement') {
    const existing = s.requirements.find(
      (r) =>
        r.product_id === body?.p_product_id && (r.status === 'pending' || r.status === 'reviewed'),
    )
    if (existing) return (json(route, { ok: true, id: existing.id, existing: true }), true)
    const id = `r-${s.requirements.length + 1}`
    s.requirements.push({
      id,
      product_id: String(body?.p_product_id),
      supplier_id:
        s.links.find((l) => l.product_id === body?.p_product_id && l.is_primary)?.supplier_id ??
        null,
      quantity: (body?.p_quantity as number) ?? null,
      unit_id: (body?.p_unit_id as string) ?? null,
      priority: String(body?.p_priority ?? 'normal'),
      note: (body?.p_note as string) ?? null,
      source: 'manual',
      status: 'pending',
      requested_by: 'u-cook',
      created_at: new Date().toISOString(),
    })
    return (json(route, { ok: true, id, existing: false }), true)
  }
  if (path === '/rest/v1/rpc/update_requirement') {
    const r = s.requirements.find((x) => x.id === body?.p_requirement_id)!
    Object.assign(r, {
      quantity: body?.p_quantity,
      unit_id: body?.p_unit_id,
      supplier_id: body?.p_supplier_id,
      priority: body?.p_priority,
      note: body?.p_note,
      status: 'reviewed',
    })
    return (json(route, null), true)
  }
  if (path === '/rest/v1/rpc/cancel_requirement') {
    const r = s.requirements.find((x) => x.id === body?.p_requirement_id)!
    r.status = 'cancelled'
    return (json(route, null), true)
  }
  if (path === '/rest/v1/rpc/place_order') {
    const ids = body?.p_requirement_ids as string[]
    const reqs = s.requirements.filter((r) => ids.includes(r.id))
    if (reqs.some((r) => r.quantity === null))
      return (json(route, { code: '22023', message: 'quantity_required' }, 400), true)
    const id = `o-${s.orders.length + 1}`
    s.orders.unshift({
      id,
      supplier_id: (body?.p_supplier_id as string) ?? null,
      status: 'placed',
      expected_date: (body?.p_expected_date as string) ?? null,
      notes: (body?.p_notes as string) ?? null,
      placed_at: new Date().toISOString(),
      placed_by: null,
      items: reqs.map((r, i) => ({
        id: `${id}-i${i}`,
        product_id: r.product_id,
        quantity_ordered: r.quantity,
        quantity_received: 0,
        unit_id: r.unit_id,
        note: r.note,
      })),
    })
    for (const r of reqs) r.status = 'ordered'
    return (json(route, id), true)
  }
  if (path === '/rest/v1/rpc/receive_order') {
    const o = s.orders.find((x) => x.id === body?.p_order_id)!
    for (const l of (body?.p_lines ?? []) as { order_item_id: string; quantity: number }[]) {
      const it = o.items.find((i) => i.id === l.order_item_id)!
      it.quantity_received = Number(it.quantity_received) + l.quantity
      const p = products.find((x) => x.id === it.product_id)
      if (p?.tracking_mode === 'quick') p.quick_status = 'ok'
    }
    o.status = o.items.every((i) => Number(i.quantity_received) >= Number(i.quantity_ordered))
      ? 'received'
      : 'partially_received'
    return (json(route, { ok: true, status: o.status, replayed: false }), true)
  }
  if (path === '/rest/v1/rpc/close_order') {
    const o = s.orders.find((x) => x.id === body?.p_order_id)!
    o.status = o.status === 'placed' ? 'cancelled' : 'closed'
    return (json(route, o.status), true)
  }
  if (path === '/rest/v1/rpc/set_primary_supplier') return (json(route, null), true)
  return false
}
