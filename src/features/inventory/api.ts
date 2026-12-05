import { asUser, supabase } from '@/lib/supabase'
import { toNumber } from './stock'
import type {
  Balance,
  Catalog,
  Category,
  Location,
  Movement,
  MovementType,
  Product,
  ProductWithStock,
  StockResult,
  StockStatus,
  Unit,
} from './types'

export const inventoryKeys = {
  catalog: (rid: string) => ['inventory', rid, 'catalog'] as const,
  products: (rid: string) => ['inventory', rid, 'products'] as const,
  favorites: (rid: string) => ['inventory', rid, 'favorites'] as const,
  balances: (productId: string) => ['inventory', 'balances', productId] as const,
  movements: (productId: string) => ['inventory', 'movements', productId] as const,
}

/** Operation ids make every stock write idempotent (safe to retry, ready for the offline queue). */
export function newOperationId(): string {
  return crypto.randomUUID()
}

const PRODUCT_COLUMNS =
  'id, restaurant_id, name, description, category_id, tracking_mode, base_unit_id, min_stock, target_stock, default_location_id, purchase_unit_id, purchase_factor, notes, quick_status, stock_version, last_reviewed_at, last_reviewed_by, archived_at, updated_at'

function normalizeProduct(row: Record<string, unknown>): Product {
  return {
    ...(row as unknown as Product),
    min_stock: toNumber(row.min_stock),
    target_stock: toNumber(row.target_stock),
    purchase_factor: toNumber(row.purchase_factor),
  }
}

export async function fetchCatalog(restaurantId: string): Promise<Catalog> {
  const [units, categories, locations] = await Promise.all([
    supabase
      .from('units')
      .select(
        'id, code, name, symbol, dimension, factor_to_si, allows_decimals, sort_order, archived_at',
      )
      .eq('restaurant_id', restaurantId)
      .order('sort_order'),
    supabase
      .from('product_categories')
      .select('id, name, sort_order, archived_at')
      .eq('restaurant_id', restaurantId)
      .order('sort_order'),
    supabase
      .from('storage_locations')
      .select('id, name, kind, sort_order, archived_at')
      .eq('restaurant_id', restaurantId)
      .order('sort_order'),
  ])
  if (units.error) throw units.error
  if (categories.error) throw categories.error
  if (locations.error) throw locations.error
  return {
    units: (units.data as Unit[]).map((u) => ({ ...u, factor_to_si: toNumber(u.factor_to_si) })),
    categories: categories.data as Category[],
    locations: locations.data as Location[],
  }
}

/**
 * All active products with their derived stock. A kitchen has hundreds of products, not
 * thousands: one request keeps search instant and works from cache. Hard cap as a safeguard.
 */
export async function fetchProducts(restaurantId: string): Promise<ProductWithStock[]> {
  const [products, stock] = await Promise.all([
    supabase
      .from('products')
      .select(PRODUCT_COLUMNS)
      .eq('restaurant_id', restaurantId)
      .is('archived_at', null)
      .order('name')
      .limit(2000),
    supabase
      .from('product_stock')
      .select('product_id, status, quantity')
      .eq('restaurant_id', restaurantId)
      .limit(5000),
  ])
  if (products.error) throw products.error
  if (stock.error) throw stock.error
  const byId = new Map(
    (stock.data as { product_id: string; status: StockStatus; quantity: unknown }[]).map((s) => [
      s.product_id,
      s,
    ]),
  )
  return (products.data as Record<string, unknown>[]).map((row) => {
    const p = normalizeProduct(row)
    const s = byId.get(p.id)
    return { ...p, status: s?.status ?? 'unknown', quantity: toNumber(s?.quantity) ?? 0 }
  })
}

export async function fetchProduct(productId: string): Promise<ProductWithStock | null> {
  const [product, stock] = await Promise.all([
    supabase.from('products').select(PRODUCT_COLUMNS).eq('id', productId).maybeSingle(),
    supabase
      .from('product_stock')
      .select('status, quantity')
      .eq('product_id', productId)
      .maybeSingle(),
  ])
  if (product.error) throw product.error
  if (stock.error) throw stock.error
  if (!product.data) return null
  const s = stock.data as { status: StockStatus; quantity: unknown } | null
  return {
    ...normalizeProduct(product.data as Record<string, unknown>),
    status: s?.status ?? 'unknown',
    quantity: toNumber(s?.quantity) ?? 0,
  }
}

export async function fetchBalances(productId: string): Promise<Balance[]> {
  const { data, error } = await supabase
    .from('inventory_balances')
    .select('location_id, quantity')
    .eq('product_id', productId)
  if (error) throw error
  return (data as { location_id: string; quantity: unknown }[]).map((b) => ({
    location_id: b.location_id,
    quantity: toNumber(b.quantity) ?? 0,
  }))
}

export const MOVEMENTS_PAGE = 25

export async function fetchMovements(productId: string, page: number): Promise<Movement[]> {
  const from = page * MOVEMENTS_PAGE
  const { data, error } = await supabase
    .from('inventory_movements')
    .select(
      'id, movement_type, location_id, to_location_id, quantity, quantity_before, quantity_after, status_before, status_after, reason, created_by, created_at',
    )
    .eq('product_id', productId)
    .order('created_at', { ascending: false })
    .range(from, from + MOVEMENTS_PAGE - 1)
  if (error) throw error
  return (data as Record<string, unknown>[]).map((m) => ({
    ...(m as unknown as Movement),
    quantity: toNumber(m.quantity),
    quantity_before: toNumber(m.quantity_before),
    quantity_after: toNumber(m.quantity_after),
  }))
}

export async function fetchFavorites(restaurantId: string): Promise<Set<string>> {
  const { data, error } = await supabase
    .from('product_favorites')
    .select('product_id')
    .eq('restaurant_id', restaurantId)
  if (error) throw error
  return new Set((data as { product_id: string }[]).map((f) => f.product_id))
}

export async function setFavorite(input: {
  userId: string
  restaurantId: string
  productId: string
  favorite: boolean
}) {
  if (input.favorite) {
    const { error } = await supabase.from('product_favorites').insert({
      user_id: input.userId,
      restaurant_id: input.restaurantId,
      product_id: input.productId,
    })
    if (error && error.code !== '23505') throw error
  } else {
    const { error } = await supabase
      .from('product_favorites')
      .delete()
      .eq('user_id', input.userId)
      .eq('product_id', input.productId)
    if (error) throw error
  }
}

function normalizeResult(data: unknown): StockResult {
  const r = data as StockResult
  return { ...r, quantity: toNumber(r.quantity) ?? 0 }
}

export async function setQuickStatus(input: {
  productId: string
  status: StockStatus
  operationId: string
  expectedVersion?: number
  /** Offline delivery: the token of the person who made the change. */
  accessToken?: string
}): Promise<StockResult> {
  const { data, error } = await asUser(
    supabase.rpc('set_quick_status', {
      p_product_id: input.productId,
      p_status: input.status,
      p_operation_id: input.operationId,
      p_expected_version: input.expectedVersion ?? null,
    }),
    input.accessToken,
  )
  if (error) throw error
  return normalizeResult(data)
}

export async function recordMovement(input: {
  productId: string
  type: Exclude<MovementType, 'quick_status'>
  quantity: number
  locationId: string
  operationId: string
  reason?: string | null
  toLocationId?: string | null
}): Promise<StockResult> {
  const { data, error } = await supabase.rpc('record_stock_movement', {
    p_product_id: input.productId,
    p_type: input.type,
    p_quantity: input.quantity,
    p_location_id: input.locationId,
    p_operation_id: input.operationId,
    p_reason: input.reason ?? null,
    p_to_location_id: input.toLocationId ?? null,
  })
  if (error) throw error
  return normalizeResult(data)
}

export interface ProductInput {
  name: string
  description: string | null
  category_id: string | null
  tracking_mode: 'quick' | 'exact'
  base_unit_id: string
  min_stock: number | null
  target_stock: number | null
  default_location_id: string | null
  purchase_unit_id: string | null
  purchase_factor: number | null
  notes: string | null
}

export async function createProduct(restaurantId: string, input: ProductInput): Promise<string> {
  const { data, error } = await supabase
    .from('products')
    .insert({ restaurant_id: restaurantId, ...input })
    .select('id')
    .single()
  if (error) throw error
  return (data as { id: string }).id
}

export async function updateProduct(
  productId: string,
  input: Partial<ProductInput> & { archived_at?: string | null },
) {
  const { data, error } = await supabase
    .from('products')
    .update(input)
    .eq('id', productId)
    .select('id')
  if (error) throw error
  assertUpdated(data)
}

type CatalogTable = 'product_categories' | 'storage_locations' | 'units' | 'restaurant_zones'

export async function createCatalogItem(
  table: CatalogTable,
  restaurantId: string,
  values: Record<string, unknown>,
) {
  const { error } = await supabase.from(table).insert({ restaurant_id: restaurantId, ...values })
  if (error) throw error
}

export async function updateCatalogItem(
  table: CatalogTable,
  id: string,
  values: Record<string, unknown>,
) {
  const { data, error } = await supabase.from(table).update(values).eq('id', id).select('id')
  if (error) throw error
  assertUpdated(data)
}

/**
 * RLS hides rows the caller may not change: the UPDATE then succeeds with zero rows. That must be
 * reported as "not saved" (e.g. a manager demoted while the form was open), never as success.
 */
function assertUpdated(rows: unknown[] | null) {
  if (!rows || rows.length === 0) throw Object.assign(new Error('not_saved'), { code: 'not_saved' })
}
