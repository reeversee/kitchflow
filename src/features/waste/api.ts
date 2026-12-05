import { useQuery } from '@tanstack/react-query'
import { toNumber } from '@/features/inventory/stock'
import { useActiveMembership } from '@/features/restaurant/RestaurantProvider'
import { fetchAll } from '@/lib/pages'
import { asUser, supabase } from '@/lib/supabase'

export type WasteKind = 'product' | 'preparation'
export type ReasonCode =
  | 'expired'
  | 'spoiled'
  | 'prep_error'
  | 'overproduction'
  | 'damaged'
  | 'returned'
  | 'breakage'
  | 'other'

export interface WasteReason {
  id: string
  code: ReasonCode | null
  name: string
  sort_order: number
  archived_at: string | null
}

export interface WasteRecord {
  id: string
  kind: WasteKind
  product_id: string | null
  item_name: string | null
  lot_id: string | null
  quantity: number
  unit_id: string
  reason_id: string
  location_id: string | null
  occurred_on: string
  notes: string | null
  movement_id: string | null
  source: 'manual' | 'lot_withdrawal'
  voided_at: string | null
  voided_by: string | null
  void_reason: string | null
  restore_movement_id: string | null
  created_by: string | null
  created_at: string
  /** Embedded so archived products keep their name in the history. */
  product: { name: string } | null
}

const COLUMNS =
  'id, kind, product_id, item_name, lot_id, quantity, unit_id, reason_id, location_id, occurred_on, notes, movement_id, source, voided_at, voided_by, void_reason, restore_movement_id, created_by, created_at, product:products(name)'

export const wasteKeys = {
  all: (rid: string) => ['waste', rid] as const,
  reasons: (rid: string) => ['waste', rid, 'reasons'] as const,
  records: (rid: string, from: string, to: string) => ['waste', rid, 'records', from, to] as const,
}

export function useWasteReasons() {
  const { restaurant_id: rid } = useActiveMembership()
  return useQuery({
    queryKey: wasteKeys.reasons(rid),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('waste_reasons')
        .select('id, code, name, sort_order, archived_at')
        .eq('restaurant_id', rid)
        .order('sort_order')
        .order('name')
      if (error) throw error
      return data as WasteReason[]
    },
  })
}

/** Every record between two local dates (inclusive), newest first — never cut off. */
export function useWasteRecords(from: string, to: string) {
  const { restaurant_id: rid } = useActiveMembership()
  return useQuery({
    queryKey: wasteKeys.records(rid, from, to),
    queryFn: async () => {
      const rows = await fetchAll<Record<string, unknown>>((a, b) =>
        supabase
          .from('waste_records')
          .select(COLUMNS)
          .eq('restaurant_id', rid)
          .gte('occurred_on', from)
          .lte('occurred_on', to)
          .order('occurred_on', { ascending: false })
          .order('created_at', { ascending: false })
          .order('id')
          .range(a, b),
      )
      return rows.map((r) => ({
        ...(r as unknown as WasteRecord),
        quantity: toNumber(r.quantity) ?? 0,
      }))
    },
  })
}

export interface WasteDraft {
  kind: WasteKind
  productId: string | null
  itemName: string | null
  quantity: number
  unitId: string
  reasonId: string
  locationId: string | null
  occurredOn: string
  notes: string | null
  lotId: string | null
  takeFromStock: boolean
}

export async function recordWaste(
  restaurantId: string,
  id: string,
  d: WasteDraft,
  /** Offline delivery: the token of the person who recorded it. */
  accessToken?: string,
) {
  const { data, error } = await asUser(
    supabase.rpc('record_waste', {
      p_restaurant_id: restaurantId,
      p_id: id,
      p_kind: d.kind,
      p_product_id: d.productId,
      p_item_name: d.itemName,
      p_quantity: d.quantity,
      p_unit_id: d.unitId,
      p_reason_id: d.reasonId,
      p_location_id: d.locationId,
      p_occurred_on: d.occurredOn,
      p_notes: d.notes,
      p_lot_id: d.lotId,
      p_take_from_stock: d.takeFromStock,
    }),
    accessToken,
  )
  if (error) throw error
  return data as string
}

export async function voidWaste(id: string, reason: string, restoreStock: boolean) {
  const { error } = await supabase.rpc('void_waste', {
    p_id: id,
    p_reason: reason,
    p_restore_stock: restoreStock,
  })
  if (error) throw error
}

export async function saveReason(
  restaurantId: string,
  id: string | null,
  values: { name?: string; sort_order?: number; archived_at?: string | null },
) {
  const query = id
    ? supabase.from('waste_reasons').update(values).eq('id', id).select('id')
    : supabase
        .from('waste_reasons')
        .insert({ restaurant_id: restaurantId, ...values })
        .select('id')
  const { data, error } = await query
  if (error) throw error
  // RLS hides rows the user may not change: zero rows means nothing was saved.
  if (!data?.length) throw new Error('not_saved')
}
