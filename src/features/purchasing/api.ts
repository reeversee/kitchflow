import { useQuery } from '@tanstack/react-query'
import { useActiveMembership } from '@/features/restaurant/RestaurantProvider'
import { toNumber } from '@/features/inventory/stock'
import { supabase } from '@/lib/supabase'

export type RequirementStatus = 'pending' | 'reviewed' | 'ordered' | 'done' | 'cancelled'
export type OrderStatus = 'placed' | 'partially_received' | 'received' | 'closed' | 'cancelled'

export interface Requirement {
  id: string
  product_id: string
  supplier_id: string | null
  quantity: number | null
  unit_id: string | null
  priority: 'normal' | 'urgent'
  note: string | null
  source: 'auto' | 'manual'
  status: RequirementStatus
  requested_by: string | null
  created_at: string
}

export interface OrderItem {
  id: string
  product_id: string
  quantity_ordered: number
  quantity_received: number
  unit_id: string
  note: string | null
}

export interface Order {
  id: string
  supplier_id: string | null
  status: OrderStatus
  expected_date: string | null
  notes: string | null
  placed_at: string
  placed_by: string | null
  items: OrderItem[]
}

export const purchasingKeys = {
  requirements: (rid: string) => ['purchasing', rid, 'requirements'] as const,
  orders: (rid: string) => ['purchasing', rid, 'orders'] as const,
}

export function newOperationId(): string {
  return crypto.randomUUID()
}

export async function fetchOpenRequirements(restaurantId: string): Promise<Requirement[]> {
  const { data, error } = await supabase
    .from('purchase_requirements')
    .select(
      'id, product_id, supplier_id, quantity, unit_id, priority, note, source, status, requested_by, created_at',
    )
    .eq('restaurant_id', restaurantId)
    .in('status', ['pending', 'reviewed'])
    .order('created_at')
    .limit(1000)
  if (error) throw error
  return (data as Record<string, unknown>[]).map((r) => ({
    ...(r as unknown as Requirement),
    quantity: toNumber(r.quantity),
  }))
}

const ORDER_COLUMNS =
  'id, supplier_id, status, expected_date, notes, placed_at, placed_by, items:purchase_order_items(id, product_id, quantity_ordered, quantity_received, unit_id, note)'

function normalizeOrder(o: Record<string, unknown>): Order {
  return {
    ...(o as unknown as Order),
    items: ((o.items as Record<string, unknown>[]) ?? []).map((i) => ({
      ...(i as unknown as OrderItem),
      quantity_ordered: toNumber(i.quantity_ordered) ?? 0,
      quantity_received: toNumber(i.quantity_received) ?? 0,
    })),
  }
}

/**
 * ALL open orders (an old pending delivery must never disappear) plus the latest closed ones as
 * history. A single order is fetched by id, so its page works however old it is.
 */
export async function fetchOrders(restaurantId: string): Promise<Order[]> {
  const [open, history] = await Promise.all([
    supabase
      .from('purchase_orders')
      .select(ORDER_COLUMNS)
      .eq('restaurant_id', restaurantId)
      .in('status', ['placed', 'partially_received'])
      .order('placed_at', { ascending: false })
      .limit(500),
    supabase
      .from('purchase_orders')
      .select(ORDER_COLUMNS)
      .eq('restaurant_id', restaurantId)
      .in('status', ['received', 'closed', 'cancelled'])
      .order('placed_at', { ascending: false })
      .limit(40),
  ])
  if (open.error) throw open.error
  if (history.error) throw history.error
  return [
    ...(open.data as Record<string, unknown>[]),
    ...(history.data as Record<string, unknown>[]),
  ].map(normalizeOrder)
}

export async function fetchOrder(orderId: string): Promise<Order | null> {
  const { data, error } = await supabase
    .from('purchase_orders')
    .select(ORDER_COLUMNS)
    .eq('id', orderId)
    .maybeSingle()
  if (error) throw error
  return data ? normalizeOrder(data as Record<string, unknown>) : null
}

export function useOrder(orderId: string) {
  return useQuery({
    queryKey: ['purchasing', 'order', orderId],
    queryFn: () => fetchOrder(orderId),
  })
}

export function useRequirements() {
  const { restaurant_id: rid } = useActiveMembership()
  return useQuery({
    queryKey: purchasingKeys.requirements(rid),
    queryFn: () => fetchOpenRequirements(rid),
  })
}

export function useOrders() {
  const { restaurant_id: rid } = useActiveMembership()
  return useQuery({ queryKey: purchasingKeys.orders(rid), queryFn: () => fetchOrders(rid) })
}

export async function addRequirement(input: {
  productId: string
  quantity?: number | null
  unitId?: string | null
  note?: string | null
  priority?: 'normal' | 'urgent'
}) {
  const { data, error } = await supabase.rpc('add_requirement', {
    p_product_id: input.productId,
    p_quantity: input.quantity ?? null,
    p_unit_id: input.unitId ?? null,
    p_note: input.note ?? null,
    p_priority: input.priority ?? 'normal',
  })
  if (error) throw error
  return data as
    { ok: true; id: string; existing: boolean } | { ok: false; error: 'already_ordered' }
}

export async function updateRequirement(input: {
  id: string
  quantity: number | null
  unitId: string | null
  supplierId: string | null
  priority: 'normal' | 'urgent'
  note: string | null
}) {
  const { error } = await supabase.rpc('update_requirement', {
    p_requirement_id: input.id,
    p_quantity: input.quantity,
    p_unit_id: input.unitId,
    p_supplier_id: input.supplierId,
    p_priority: input.priority,
    p_note: input.note,
  })
  if (error) throw error
}

export async function cancelRequirement(id: string) {
  const { error } = await supabase.rpc('cancel_requirement', { p_requirement_id: id })
  if (error) throw error
}

export async function placeOrder(input: {
  restaurantId: string
  supplierId: string | null
  requirementIds: string[]
  operationId: string
  expectedDate: string | null
  notes: string | null
}): Promise<string> {
  const { data, error } = await supabase.rpc('place_order', {
    p_restaurant_id: input.restaurantId,
    p_supplier_id: input.supplierId,
    p_requirement_ids: input.requirementIds,
    p_operation_id: input.operationId,
    p_expected_date: input.expectedDate,
    p_notes: input.notes,
  })
  if (error) throw error
  return data as string
}

export async function receiveOrder(input: {
  orderId: string
  lines: { order_item_id: string; quantity: number; location_id: string | null }[]
  operationId: string
  notes?: string | null
}) {
  const { data, error } = await supabase.rpc('receive_order', {
    p_order_id: input.orderId,
    p_lines: input.lines,
    p_operation_id: input.operationId,
    p_notes: input.notes ?? null,
  })
  if (error) throw error
  return data as { ok: true; status: OrderStatus; replayed: boolean }
}

export async function closeOrder(orderId: string): Promise<'cancelled' | 'closed'> {
  const { data, error } = await supabase.rpc('close_order', { p_order_id: orderId })
  if (error) throw error
  return data as 'cancelled' | 'closed'
}
