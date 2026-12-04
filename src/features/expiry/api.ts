import { useQuery } from '@tanstack/react-query'
import { toNumber } from '@/features/inventory/stock'
import { useActiveMembership } from '@/features/restaurant/RestaurantProvider'
import { fetchAll } from '@/lib/pages'
import { supabase } from '@/lib/supabase'
import type { DateType } from './logic'

export type LotKind = 'product' | 'preparation'
export type LotStatus = 'active' | 'consumed' | 'withdrawn'
export type WithdrawalReason = 'expired' | 'spoiled' | 'recall' | 'damaged' | 'other'

export const WITHDRAWAL_REASONS: readonly WithdrawalReason[] = [
  'expired',
  'spoiled',
  'damaged',
  'other',
  'recall',
]

export interface Lot {
  id: string
  kind: LotKind
  product_id: string | null
  item_name: string | null
  lot_code: string | null
  supplier_id: string | null
  received_on: string | null
  produced_on: string | null
  opened_on: string | null
  expiry_date: string
  date_type: DateType
  quantity: number | null
  unit_id: string | null
  location_id: string | null
  notes: string | null
  status: LotStatus
  finished_at: string | null
  finished_by: string | null
  withdrawal_reason: WithdrawalReason | null
  created_by: string | null
  created_at: string
}

export interface LotEvent {
  id: string
  kind: 'created' | 'opened' | 'expiry_changed' | 'consumed' | 'withdrawn' | 'reopened'
  from_value: string | null
  to_value: string | null
  note: string | null
  movement_id: string | null
  actor_id: string | null
  created_at: string
}

const COLUMNS =
  'id, kind, product_id, item_name, lot_code, supplier_id, received_on, produced_on, opened_on, expiry_date, date_type, quantity, unit_id, location_id, notes, status, finished_at, finished_by, withdrawal_reason, created_by, created_at'

export const expiryKeys = {
  all: (rid: string) => ['expiry', rid] as const,
  active: (rid: string) => ['expiry', rid, 'active'] as const,
  history: (rid: string) => ['expiry', rid, 'history'] as const,
  detail: (rid: string, id: string) => ['expiry', rid, 'detail', id] as const,
}

const normalize = (row: Record<string, unknown>): Lot => ({
  ...(row as unknown as Lot),
  quantity: toNumber(row.quantity),
})

/** Every active lot (never truncated: each one is something in the kitchen to watch). */
export function useActiveLots(enabled = true) {
  const { restaurant_id: rid } = useActiveMembership()
  return useQuery({
    queryKey: expiryKeys.active(rid),
    enabled,
    refetchInterval: 10 * 60_000,
    queryFn: async () => {
      const rows = await fetchAll<Record<string, unknown>>((from, to) =>
        supabase
          .from('product_lots')
          .select(COLUMNS)
          .eq('restaurant_id', rid)
          .eq('status', 'active')
          .order('expiry_date')
          .order('id')
          .range(from, to),
      )
      return rows.map(normalize)
    },
  })
}

/** Finished lots, most recent first (the history is kept forever; the screen shows 100). */
export function useLotHistory(enabled: boolean) {
  const { restaurant_id: rid } = useActiveMembership()
  return useQuery({
    queryKey: expiryKeys.history(rid),
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('product_lots')
        .select(COLUMNS)
        .eq('restaurant_id', rid)
        .neq('status', 'active')
        .order('finished_at', { ascending: false })
        .limit(100)
      if (error) throw error
      return (data as Record<string, unknown>[]).map(normalize)
    },
  })
}

export function useLot(id: string) {
  const { restaurant_id: rid } = useActiveMembership()
  return useQuery({
    queryKey: expiryKeys.detail(rid, id),
    queryFn: async () => {
      const [lot, events] = await Promise.all([
        supabase.from('product_lots').select(COLUMNS).eq('id', id).maybeSingle(),
        supabase
          .from('lot_events')
          .select('id, kind, from_value, to_value, note, movement_id, actor_id, created_at')
          .eq('lot_id', id)
          .order('created_at'),
      ])
      if (lot.error) throw lot.error
      if (events.error) throw events.error
      return {
        lot: lot.data ? normalize(lot.data as Record<string, unknown>) : null,
        events: events.data as LotEvent[],
      }
    },
  })
}

export interface LotDraft {
  kind: LotKind
  productId: string | null
  itemName: string | null
  expiryDate: string
  dateType: DateType
  lotCode: string | null
  supplierId: string | null
  receivedOn: string | null
  producedOn: string | null
  quantity: number | null
  unitId: string | null
  locationId: string | null
  notes: string | null
}

export async function createLot(restaurantId: string, id: string, d: LotDraft) {
  const { error } = await supabase.rpc('create_lot', {
    p_restaurant_id: restaurantId,
    p_lot_id: id,
    p_kind: d.kind,
    p_product_id: d.productId,
    p_item_name: d.itemName,
    p_expiry_date: d.expiryDate,
    p_date_type: d.dateType,
    p_lot_code: d.lotCode,
    p_supplier_id: d.supplierId,
    p_received_on: d.receivedOn,
    p_produced_on: d.producedOn,
    p_quantity: d.quantity,
    p_unit_id: d.unitId,
    p_location_id: d.locationId,
    p_notes: d.notes,
  })
  if (error) throw error
  return id
}

export async function openLot(
  lotId: string,
  eventId: string,
  openedOn: string,
  newExpiry: string | null,
) {
  const { error } = await supabase.rpc('open_lot', {
    p_lot_id: lotId,
    p_event_id: eventId,
    p_opened_on: openedOn,
    p_new_expiry: newExpiry,
  })
  if (error) throw error
}

export async function changeLotExpiry(
  lotId: string,
  eventId: string,
  expiryDate: string,
  dateType: DateType,
  reason: string,
) {
  const { error } = await supabase.rpc('change_lot_expiry', {
    p_lot_id: lotId,
    p_event_id: eventId,
    p_expiry_date: expiryDate,
    p_date_type: dateType,
    p_reason: reason,
  })
  if (error) throw error
}

export async function finishLot(
  lotId: string,
  eventId: string,
  input: {
    outcome: 'consumed' | 'withdrawn'
    reason: WithdrawalReason | null
    note: string | null
    wasteQuantity: number | null
    wasteLocationId: string | null
  },
) {
  const { error } = await supabase.rpc('finish_lot', {
    p_lot_id: lotId,
    p_event_id: eventId,
    p_outcome: input.outcome,
    p_reason: input.reason,
    p_note: input.note,
    p_waste_quantity: input.wasteQuantity,
    p_waste_location_id: input.wasteLocationId,
  })
  if (error) throw error
}

export async function reopenLot(lotId: string, eventId: string, reason: string) {
  const { error } = await supabase.rpc('reopen_lot', {
    p_lot_id: lotId,
    p_event_id: eventId,
    p_reason: reason,
  })
  if (error) throw error
}
