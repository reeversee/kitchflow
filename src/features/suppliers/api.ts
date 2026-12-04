import { useQuery } from '@tanstack/react-query'
import { useActiveMembership } from '@/features/restaurant/RestaurantProvider'
import { supabase } from '@/lib/supabase'

export interface Supplier {
  id: string
  name: string
  contact_name: string | null
  phone: string | null
  whatsapp: string | null
  email: string | null
  website: string | null
  app_url: string | null
  delivery_days: number[]
  delivery_notes: string | null
  min_order_note: string | null
  notes: string | null
  archived_at: string | null
}

export interface SupplierLink {
  supplier_id: string
  product_id: string
  is_primary: boolean
}

export type SupplierInput = Omit<Supplier, 'id' | 'archived_at'>

export const supplierKeys = {
  all: (rid: string) => ['suppliers', rid] as const,
  links: (rid: string) => ['suppliers', rid, 'links'] as const,
}

const COLUMNS =
  'id, name, contact_name, phone, whatsapp, email, website, app_url, delivery_days, delivery_notes, min_order_note, notes, archived_at'

export async function fetchSuppliers(restaurantId: string): Promise<Supplier[]> {
  const { data, error } = await supabase
    .from('suppliers')
    .select(COLUMNS)
    .eq('restaurant_id', restaurantId)
    .order('name')
  if (error) throw error
  return data as Supplier[]
}

export async function fetchSupplierLinks(restaurantId: string): Promise<SupplierLink[]> {
  const { data, error } = await supabase
    .from('supplier_products')
    .select('supplier_id, product_id, is_primary')
    .eq('restaurant_id', restaurantId)
  if (error) throw error
  return data as SupplierLink[]
}

export async function createSupplier(restaurantId: string, input: SupplierInput): Promise<string> {
  const { data, error } = await supabase
    .from('suppliers')
    .insert({ restaurant_id: restaurantId, ...input })
    .select('id')
    .single()
  if (error) throw error
  return (data as { id: string }).id
}

export async function updateSupplier(
  id: string,
  input: Partial<SupplierInput> & { archived_at?: string | null },
) {
  const { data, error } = await supabase.from('suppliers').update(input).eq('id', id).select('id')
  if (error) throw error
  if (!data || data.length === 0) throw Object.assign(new Error('not_saved'), { code: 'not_saved' })
}

export async function setPrimarySupplier(productId: string, supplierId: string | null) {
  const { error } = await supabase.rpc('set_primary_supplier', {
    p_product_id: productId,
    p_supplier_id: supplierId,
  })
  if (error) throw error
}

export function useSuppliers() {
  const { restaurant_id: rid } = useActiveMembership()
  return useQuery({
    queryKey: supplierKeys.all(rid),
    queryFn: () => fetchSuppliers(rid),
    staleTime: 5 * 60_000,
  })
}

export function useSupplierLinks() {
  const { restaurant_id: rid } = useActiveMembership()
  return useQuery({ queryKey: supplierKeys.links(rid), queryFn: () => fetchSupplierLinks(rid) })
}

/** product id → primary supplier id */
export function primaryMap(links: SupplierLink[] | undefined): Map<string, string> {
  return new Map(
    (links ?? []).filter((l) => l.is_primary).map((l) => [l.product_id, l.supplier_id]),
  )
}
