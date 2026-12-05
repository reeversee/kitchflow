import { useQuery } from '@tanstack/react-query'
import { toNumber } from '@/features/inventory/stock'
import { useActiveMembership } from '@/features/restaurant/RestaurantProvider'
import { asUser, supabase } from '@/lib/supabase'

export type EquipmentType =
  'fridge' | 'cold_room' | 'freezer' | 'refrigerated_table' | 'hot_holding' | 'other'

export const EQUIPMENT_TYPES: readonly EquipmentType[] = [
  'fridge',
  'cold_room',
  'freezer',
  'refrigerated_table',
  'hot_holding',
  'other',
]

export interface Equipment {
  id: string
  name: string
  type: EquipmentType
  zone_id: string | null
  min_temp: number | null
  max_temp: number | null
  /** Local times of day, "HH:MM:SS", sorted. */
  check_times: string[]
  active: boolean
  archived_at: string | null
}

export interface TemperatureRecord {
  id: string
  equipment_id: string
  value: number
  min_temp: number | null
  max_temp: number | null
  in_range: boolean
  measured_at: string
  notes: string | null
  recorded_by: string | null
  created_at: string
  root_id: string
  corrects_id: string | null
  correction_reason: string | null
}

export interface CorrectiveAction {
  id: string
  record_id: string
  action: string
  created_by: string | null
  created_at: string
  status: 'pending_review' | 'reviewed'
  reviewed_by: string | null
  reviewed_at: string | null
  review_note: string | null
}

export const haccpKeys = {
  all: (rid: string) => ['haccp', rid] as const,
  equipment: (rid: string) => ['haccp', rid, 'equipment'] as const,
  recent: (rid: string) => ['haccp', rid, 'recent'] as const,
  history: (rid: string, equipmentId: string) => ['haccp', rid, 'history', equipmentId] as const,
  pending: (rid: string) => ['haccp', rid, 'pending-actions'] as const,
}

const EQUIPMENT_COLUMNS =
  'id, name, type, zone_id, min_temp, max_temp, check_times, active, archived_at'
const RECORD_COLUMNS =
  'id, equipment_id, value, min_temp, max_temp, in_range, measured_at, notes, recorded_by, created_at, root_id, corrects_id, correction_reason'
const ACTION_COLUMNS =
  'id, record_id, action, created_by, created_at, status, reviewed_by, reviewed_at, review_note'

function normalizeEquipment(e: Record<string, unknown>): Equipment {
  return {
    ...(e as unknown as Equipment),
    min_temp: toNumber(e.min_temp),
    max_temp: toNumber(e.max_temp),
    check_times: (e.check_times as string[] | null) ?? [],
  }
}

function normalizeRecord(r: Record<string, unknown>): TemperatureRecord {
  return {
    ...(r as unknown as TemperatureRecord),
    value: toNumber(r.value) ?? 0,
    min_temp: toNumber(r.min_temp),
    max_temp: toNumber(r.max_temp),
  }
}

/** All equipment, archived included (history needs their names); the UI filters. */
export function useEquipment(enabled = true) {
  const { restaurant_id: rid } = useActiveMembership()
  return useQuery({
    queryKey: haccpKeys.equipment(rid),
    enabled,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('haccp_equipment')
        .select(EQUIPMENT_COLUMNS)
        .eq('restaurant_id', rid)
        .order('name')
      if (error) throw error
      return (data as Record<string, unknown>[]).map(normalizeEquipment)
    },
  })
}

/**
 * Readings of the last 36 hours (covers "today" in any time zone, and the last reading of each
 * piece of equipment for the board). Filtering by local day happens in `slots.ts`.
 */
export function useRecentRecords(enabled = true) {
  const { restaurant_id: rid } = useActiveMembership()
  return useQuery({
    queryKey: haccpKeys.recent(rid),
    enabled,
    refetchInterval: 5 * 60_000,
    queryFn: async () => {
      const since = new Date(Date.now() - 36 * 3600_000).toISOString()
      const { data, error } = await supabase
        .from('temperature_records')
        .select(RECORD_COLUMNS)
        .eq('restaurant_id', rid)
        .gte('measured_at', since)
        .order('measured_at', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(1000)
      if (error) throw error
      return (data as Record<string, unknown>[]).map(normalizeRecord)
    },
  })
}

export function useEquipmentHistory(equipmentId: string) {
  const { restaurant_id: rid } = useActiveMembership()
  return useQuery({
    queryKey: haccpKeys.history(rid, equipmentId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('temperature_records')
        .select(RECORD_COLUMNS)
        .eq('equipment_id', equipmentId)
        .order('measured_at', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(200)
      if (error) throw error
      const records = (data as Record<string, unknown>[]).map(normalizeRecord)
      const roots = [...new Set(records.map((r) => r.root_id))]
      const actions = await fetchActions(roots)
      return { records, actions }
    },
  })
}

async function fetchActions(rootIds: string[]): Promise<CorrectiveAction[]> {
  if (rootIds.length === 0) return []
  const out: CorrectiveAction[] = []
  // Keep URLs short: query in chunks.
  for (let i = 0; i < rootIds.length; i += 100) {
    const { data, error } = await supabase
      .from('corrective_actions')
      .select(ACTION_COLUMNS)
      .in('record_id', rootIds.slice(i, i + 100))
    if (error) throw error
    out.push(...(data as CorrectiveAction[]))
  }
  return out
}

/** Corrective actions waiting for a lead's review, with the reading that caused them. */
export function usePendingActions(enabled = true) {
  const { restaurant_id: rid } = useActiveMembership()
  return useQuery({
    queryKey: haccpKeys.pending(rid),
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('corrective_actions')
        .select(ACTION_COLUMNS)
        .eq('restaurant_id', rid)
        .eq('status', 'pending_review')
        .order('created_at', { ascending: false })
        .limit(100)
      if (error) throw error
      const actions = data as CorrectiveAction[]
      if (actions.length === 0) return []
      const { data: recs, error: e2 } = await supabase
        .from('temperature_records')
        .select(RECORD_COLUMNS)
        .in(
          'root_id',
          actions.map((a) => a.record_id),
        )
      if (e2) throw e2
      const records = (recs as Record<string, unknown>[]).map(normalizeRecord)
      return actions.map((a) => ({
        action: a,
        records: records.filter((r) => r.root_id === a.record_id),
      }))
    },
  })
}

export interface RecordResult {
  id: string
  in_range: boolean
  replayed: boolean
}

export async function recordTemperature(input: {
  equipmentId: string
  value: number
  operationId: string
  notes: string | null
  action: string | null
  /** When the reading was taken (offline delivery); default: now, set by the server. */
  measuredAt?: string | null
  /** Offline delivery: the token of the person who took the reading. */
  accessToken?: string
}): Promise<RecordResult> {
  const { data, error } = await asUser(
    supabase.rpc('record_temperature', {
      p_equipment_id: input.equipmentId,
      p_value: input.value,
      p_operation_id: input.operationId,
      p_notes: input.notes,
      p_action: input.action,
      p_measured_at: input.measuredAt ?? null,
    }),
    input.accessToken,
  )
  if (error) throw error
  return data as RecordResult
}

export async function correctTemperature(input: {
  recordId: string
  value: number
  reason: string
  operationId: string
  action: string | null
}): Promise<RecordResult> {
  const { data, error } = await supabase.rpc('correct_temperature', {
    p_record_id: input.recordId,
    p_value: input.value,
    p_reason: input.reason,
    p_operation_id: input.operationId,
    p_action: input.action,
  })
  if (error) throw error
  return data as RecordResult
}

export async function reviewAction(actionId: string, note: string | null) {
  const { error } = await supabase.rpc('review_corrective_action', {
    p_action_id: actionId,
    p_note: note,
  })
  if (error) throw error
}

export interface EquipmentDraft {
  name: string
  type: EquipmentType
  zone_id: string | null
  min_temp: number | null
  max_temp: number | null
  check_times: string[]
  active: boolean
}

/**
 * Creates or updates equipment. New equipment gets its id from the client: if the response of a
 * creation is lost, the retry hits the primary key and becomes an update instead of a duplicate.
 */
export async function saveEquipment(
  restaurantId: string,
  id: string,
  isNew: boolean,
  draft: EquipmentDraft,
) {
  if (isNew) {
    const { error } = await supabase
      .from('haccp_equipment')
      .insert({ ...draft, id, restaurant_id: restaurantId })
    if (!error) return id
    if (error.code !== '23505' || !error.message.includes('pkey')) throw error
  }
  const { data, error } = await supabase
    .from('haccp_equipment')
    .update(draft)
    .eq('id', id)
    .select('id')
  if (error) throw error
  if (!data?.length) throw new Error('not_saved')
  return id
}

export async function archiveEquipment(id: string) {
  const { data, error } = await supabase
    .from('haccp_equipment')
    .update({ archived_at: new Date().toISOString() })
    .eq('id', id)
    .select('id')
  if (error) throw error
  if (!data?.length) throw new Error('not_saved')
}

/** Records of a calendar month (local), oldest first, with their corrective actions. */
export async function fetchMonth(restaurantId: string, month: string) {
  const [y, m] = month.split('-').map(Number) as [number, number]
  // A day of margin on each side: the exact local boundaries are applied by the caller.
  const from = new Date(Date.UTC(y, m - 1, 0)).toISOString()
  const to = new Date(Date.UTC(y, m, 2)).toISOString()
  const records: TemperatureRecord[] = []
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabase
      .from('temperature_records')
      .select(RECORD_COLUMNS)
      .eq('restaurant_id', restaurantId)
      .gte('measured_at', from)
      .lt('measured_at', to)
      .order('measured_at')
      .order('created_at')
      .range(offset, offset + 999)
    if (error) throw error
    const page = (data as Record<string, unknown>[]).map(normalizeRecord)
    records.push(...page)
    if (page.length < 1000) break
  }
  const actions = await fetchActions([...new Set(records.map((r) => r.root_id))])
  return { records, actions }
}
