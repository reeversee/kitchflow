import type { Route } from '@playwright/test'

/** Stateful fake of the inventory tables/RPCs (response shapes only; rules are tested in SQL). */
export interface MockProduct {
  id: string
  name: string
  category_id: string | null
  tracking_mode: 'quick' | 'exact'
  base_unit_id: string
  min_stock: number | null
  target_stock: number | null
  default_location_id: string | null
  quick_status: 'ok' | 'low' | 'out' | 'unknown'
  quantity: number
  counted: boolean
  /** stock_version on the "server" (default 1). */
  version?: number
}

export const UNITS = [
  {
    id: 'u-kg',
    code: 'kg',
    name: 'Kilogramo',
    symbol: 'kg',
    dimension: 'mass',
    factor_to_si: 1000,
    allows_decimals: true,
    sort_order: 10,
    archived_at: null,
  },
  {
    id: 'u-l',
    code: 'l',
    name: 'Litro',
    symbol: 'l',
    dimension: 'volume',
    factor_to_si: 1000,
    allows_decimals: true,
    sort_order: 30,
    archived_at: null,
  },
  {
    id: 'u-ud',
    code: 'unit',
    name: 'Unidad',
    symbol: 'ud',
    dimension: 'count',
    factor_to_si: null,
    allows_decimals: false,
    sort_order: 50,
    archived_at: null,
  },
  {
    id: 'u-box',
    code: 'box',
    name: 'Caja',
    symbol: 'caja',
    dimension: 'count',
    factor_to_si: null,
    allows_decimals: true,
    sort_order: 60,
    archived_at: null,
  },
]
export const CATEGORIES = [
  { id: 'c-meat', name: 'Carnes', sort_order: 10, archived_at: null },
  { id: 'c-veg', name: 'Verduras', sort_order: 30, archived_at: null },
  { id: 'c-dairy', name: 'Lácteos', sort_order: 50, archived_at: null },
  { id: 'c-dry', name: 'Productos secos', sort_order: 160, archived_at: null },
]
export const LOCATIONS = [
  {
    id: 'l-cold',
    name: 'Cámara frigorífica',
    kind: 'cold_room',
    sort_order: 10,
    archived_at: null,
  },
  { id: 'l-fridge', name: 'Nevera', kind: 'fridge', sort_order: 30, archived_at: null },
  { id: 'l-dry', name: 'Almacén seco', kind: 'dry_store', sort_order: 40, archived_at: null },
]

export function demoProducts(): MockProduct[] {
  const p = (
    id: string,
    name: string,
    cat: string,
    loc: string,
    extra: Partial<MockProduct> = {},
  ): MockProduct => ({
    id,
    name,
    category_id: cat,
    tracking_mode: 'quick',
    base_unit_id: 'u-kg',
    min_stock: null,
    target_stock: null,
    default_location_id: loc,
    quick_status: 'ok',
    quantity: 0,
    counted: true,
    ...extra,
  })
  return [
    p('p-pollo', 'Pechuga de pollo', 'c-meat', 'l-cold', {
      tracking_mode: 'exact',
      min_stock: 3,
      target_stock: 10,
      quantity: 2,
    }),
    p('p-solomillo', 'Solomillo', 'c-meat', 'l-cold', { quick_status: 'low' }),
    p('p-cebolla', 'Cebolla', 'c-veg', 'l-dry', { quick_status: 'ok' }),
    p('p-tomate', 'Tomate', 'c-veg', 'l-fridge', { quick_status: 'out' }),
    p('p-champi', 'Champiñones', 'c-veg', 'l-fridge', { quick_status: 'unknown', counted: false }),
    p('p-nata', 'Nata para cocinar', 'c-dairy', 'l-fridge', {
      tracking_mode: 'exact',
      base_unit_id: 'u-l',
      min_stock: 4,
      quantity: 12,
    }),
    p('p-parmesano', 'Parmesano', 'c-dairy', 'l-fridge', { quick_status: 'ok' }),
    p('p-harina', 'Harina', 'c-dry', 'l-dry', { quick_status: 'ok' }),
  ]
}

function statusOf(p: MockProduct) {
  if (p.tracking_mode === 'quick') return p.quick_status
  if (!p.counted) return 'unknown'
  if (p.quantity <= 0) return 'out'
  if (p.min_stock !== null && p.quantity <= p.min_stock) return 'low'
  return 'ok'
}

function row(p: MockProduct) {
  return {
    id: p.id,
    restaurant_id: 'r-1',
    name: p.name,
    description: null,
    category_id: p.category_id,
    tracking_mode: p.tracking_mode,
    base_unit_id: p.base_unit_id,
    min_stock: p.min_stock,
    target_stock: p.target_stock,
    default_location_id: p.default_location_id,
    purchase_unit_id: null,
    purchase_factor: null,
    notes: null,
    quick_status: p.quick_status,
    stock_version: p.version ?? 1,
    last_reviewed_at: null,
    last_reviewed_by: null,
    archived_at: null,
    updated_at: new Date().toISOString(),
  }
}

const appliedOps = new Set<string>()

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })

/** Returns true when the request was handled. */
export async function handleInventory(
  route: Route,
  products: MockProduct[],
  favorites: Set<string>,
): Promise<boolean> {
  const req = route.request()
  const url = new URL(req.url())
  const path = url.pathname
  const method = req.method()
  const single = (req.headers()['accept'] ?? '').includes('vnd.pgrst.object')
  const idEq =
    url.searchParams.get('id')?.replace('eq.', '') ??
    url.searchParams.get('product_id')?.replace('eq.', '')
  const body = (req.postDataJSON?.() ?? null) as Record<string, unknown> | null

  if (path === '/rest/v1/units') return (json(route, UNITS), true)
  if (path === '/rest/v1/product_categories') return (json(route, CATEGORIES), true)
  if (path === '/rest/v1/storage_locations') return (json(route, LOCATIONS), true)
  if (path === '/rest/v1/product_favorites') {
    if (method === 'POST') favorites.add(String(body?.product_id))
    if (method === 'DELETE') favorites.delete(idEq ?? '')
    return (
      json(
        route,
        [...favorites].map((product_id) => ({ product_id })),
      ),
      true
    )
  }
  if (path === '/rest/v1/products') {
    if (method === 'POST') {
      const p: MockProduct = {
        id: `p-new-${products.length}`,
        name: String(body?.name),
        category_id: (body?.category_id as string) ?? null,
        tracking_mode: (body?.tracking_mode as 'quick' | 'exact') ?? 'quick',
        base_unit_id: String(body?.base_unit_id),
        min_stock: (body?.min_stock as number) ?? null,
        target_stock: (body?.target_stock as number) ?? null,
        default_location_id: (body?.default_location_id as string) ?? null,
        quick_status: 'unknown',
        quantity: 0,
        counted: false,
      }
      products.push(p)
      return (json(route, single ? { id: p.id } : [{ id: p.id }], 201), true)
    }
    if (method === 'PATCH') return (json(route, idEq ? [{ id: idEq }] : []), true)
    const list = idEq ? products.filter((p) => p.id === idEq) : products
    return (json(route, single ? (list[0] ? row(list[0]) : null) : list.map(row)), true)
  }
  if (path === '/rest/v1/product_stock') {
    const list = (idEq ? products.filter((p) => p.id === idEq) : products).map((p) => ({
      product_id: p.id,
      status: statusOf(p),
      quantity: p.quantity,
    }))
    return (json(route, single ? (list[0] ?? null) : list), true)
  }
  if (path === '/rest/v1/inventory_balances') {
    const p = products.find((x) => x.id === idEq)
    return (
      json(
        route,
        p && p.counted && p.tracking_mode === 'exact'
          ? [{ location_id: p.default_location_id, quantity: p.quantity }]
          : [],
      ),
      true
    )
  }
  if (path === '/rest/v1/inventory_movements') return (json(route, []), true)
  if (path === '/rest/v1/profiles') return (json(route, []), true)
  if (path === '/rest/v1/rpc/set_quick_status') {
    const p = products.find((x) => x.id === body?.p_product_id)!
    const result = (extra: Record<string, unknown>) =>
      json(route, {
        product_id: p.id,
        status: statusOf(p),
        quantity: 0,
        stock_version: p.version ?? 1,
        ...extra,
      })
    // Same operation again (lost response): the first result, nothing applied twice.
    if (appliedOps.has(String(body?.p_operation_id))) return (result({ replayed: true }), true)
    const expected = body?.p_expected_version
    if (expected !== null && expected !== undefined && expected !== (p.version ?? 1))
      return (result({ replayed: false, conflict: true }), true)
    appliedOps.add(String(body?.p_operation_id))
    p.quick_status = body?.p_status as MockProduct['quick_status']
    p.version = (p.version ?? 1) + 1
    return (result({ replayed: false }), true)
  }
  if (path === '/rest/v1/rpc/record_stock_movement') {
    const p = products.find((x) => x.id === body?.p_product_id)!
    const q = Number(body?.p_quantity)
    const type = String(body?.p_type)
    const next = type === 'count' ? q : type === 'in' ? p.quantity + q : p.quantity - q
    if (next < 0) return (json(route, { code: '22023', message: 'insufficient_stock' }, 400), true)
    p.quantity = next
    p.counted = true
    return (
      json(route, {
        product_id: p.id,
        status: statusOf(p),
        quantity: p.quantity,
        stock_version: 2,
        replayed: false,
      }),
      true
    )
  }
  return false
}
