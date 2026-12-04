import { useQuery } from '@tanstack/react-query'
import { useActiveMembership } from '@/features/restaurant/RestaurantProvider'
import { supabase } from '@/lib/supabase'

export type IncidentCategory =
  | 'breakdown'
  | 'missing_product'
  | 'cleaning'
  | 'temperature'
  | 'supplier'
  | 'equipment'
  | 'operational'
  | 'other'
export type IncidentPriority = 'low' | 'normal' | 'high' | 'urgent'
export type IncidentStatus = 'open' | 'in_review' | 'in_progress' | 'resolved' | 'closed'

export const CATEGORIES: readonly IncidentCategory[] = [
  'breakdown',
  'equipment',
  'temperature',
  'missing_product',
  'cleaning',
  'supplier',
  'operational',
  'other',
]
export const PRIORITIES: readonly IncidentPriority[] = ['low', 'normal', 'high', 'urgent']
export const ACTIVE_STATUSES: readonly IncidentStatus[] = ['open', 'in_review', 'in_progress']

export interface Incident {
  id: string
  title: string
  description: string | null
  category: IncidentCategory
  priority: IncidentPriority
  zone_id: string | null
  equipment_id: string | null
  status: IncidentStatus
  assigned_to: string | null
  resolution: string | null
  created_by: string | null
  created_at: string
  updated_at: string
  resolved_at: string | null
  resolved_by: string | null
  closed_at: string | null
}

export interface IncidentEvent {
  id: string
  kind: 'created' | 'comment' | 'status' | 'assigned' | 'priority'
  body: string | null
  from_value: string | null
  to_value: string | null
  actor_id: string | null
  created_at: string
}

const COLUMNS =
  'id, title, description, category, priority, zone_id, equipment_id, status, assigned_to, resolution, created_by, created_at, updated_at, resolved_at, resolved_by, closed_at'

export const incidentKeys = {
  all: (rid: string) => ['incidents', rid] as const,
  active: (rid: string) => ['incidents', rid, 'active'] as const,
  done: (rid: string) => ['incidents', rid, 'done'] as const,
  detail: (rid: string, id: string) => ['incidents', rid, 'detail', id] as const,
}

const PRIORITY_RANK: Record<IncidentPriority, number> = { urgent: 0, high: 1, normal: 2, low: 3 }

export function sortIncidents(list: Incident[]): Incident[] {
  return list.toSorted(
    (a, b) =>
      PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
      b.created_at.localeCompare(a.created_at),
  )
}

/** Every open / in review / in progress incident (never truncated: they are the work to do). */
export function useActiveIncidents() {
  const { restaurant_id: rid } = useActiveMembership()
  return useQuery({
    queryKey: incidentKeys.active(rid),
    refetchInterval: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('incidents')
        .select(COLUMNS)
        .eq('restaurant_id', rid)
        .in('status', ACTIVE_STATUSES as IncidentStatus[])
        .order('created_at', { ascending: false })
      if (error) throw error
      return sortIncidents(data as Incident[])
    },
  })
}

export function useDoneIncidents(enabled: boolean) {
  const { restaurant_id: rid } = useActiveMembership()
  return useQuery({
    queryKey: incidentKeys.done(rid),
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('incidents')
        .select(COLUMNS)
        .eq('restaurant_id', rid)
        .in('status', ['resolved', 'closed'])
        .order('updated_at', { ascending: false })
        .limit(100)
      if (error) throw error
      return data as Incident[]
    },
  })
}

export function useIncident(id: string) {
  const { restaurant_id: rid } = useActiveMembership()
  return useQuery({
    queryKey: incidentKeys.detail(rid, id),
    queryFn: async () => {
      const [{ data, error }, events] = await Promise.all([
        supabase.from('incidents').select(COLUMNS).eq('id', id).maybeSingle(),
        supabase
          .from('incident_events')
          .select('id, kind, body, from_value, to_value, actor_id, created_at')
          .eq('incident_id', id)
          .order('created_at'),
      ])
      if (error) throw error
      if (events.error) throw events.error
      return { incident: data as Incident | null, events: events.data as IncidentEvent[] }
    },
  })
}

export async function createIncident(input: {
  restaurantId: string
  id: string
  title: string
  category: IncidentCategory
  priority: IncidentPriority
  description: string | null
  zoneId: string | null
  equipmentId: string | null
}) {
  const { error } = await supabase.rpc('create_incident', {
    p_restaurant_id: input.restaurantId,
    p_incident_id: input.id,
    p_title: input.title,
    p_category: input.category,
    p_priority: input.priority,
    p_description: input.description,
    p_zone_id: input.zoneId,
    p_equipment_id: input.equipmentId,
  })
  if (error) throw error
  return input.id
}

export async function commentIncident(incidentId: string, eventId: string, body: string) {
  const { error } = await supabase.rpc('comment_incident', {
    p_incident_id: incidentId,
    p_event_id: eventId,
    p_body: body,
  })
  if (error) throw error
}

export async function setIncidentStatus(
  incidentId: string,
  eventId: string,
  status: IncidentStatus,
  note: string | null,
) {
  const { error } = await supabase.rpc('set_incident_status', {
    p_incident_id: incidentId,
    p_event_id: eventId,
    p_status: status,
    p_note: note,
  })
  if (error) throw error
}

export async function triageIncident(
  incidentId: string,
  eventId: string,
  assignedTo: string | null,
  priority: IncidentPriority,
) {
  const { error } = await supabase.rpc('triage_incident', {
    p_incident_id: incidentId,
    p_event_id: eventId,
    p_assigned_to: assignedTo,
    p_priority: priority,
  })
  if (error) throw error
}
