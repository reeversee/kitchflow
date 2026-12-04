import { useQuery } from '@tanstack/react-query'
import { useActiveMembership } from '@/features/restaurant/RestaurantProvider'
import { fetchAll } from '@/lib/pages'
import { supabase } from '@/lib/supabase'
import type { EntryKind, ShiftShape } from './logic'

export interface ScheduleEntry extends ShiftShape {
  id: string
  user_id: string
  work_date: string
  week_start: string
  kind: EntryKind
  template_id: string | null
  station: string | null
  note: string | null
  revision: number
  updated_at: string
}

export interface ScheduleWeek {
  week_start: string
  published_at: string | null
  published_by: string | null
  revision: number
}

export interface ShiftTemplate extends ShiftShape {
  id: string
  name: string
  sort_order: number
  archived_at: string | null
}

export interface ScheduleNotice {
  id: string
  week_start: string
  work_date: string | null
  kind: 'published' | 'changed'
  created_at: string
}

export type Visibility = 'own' | 'team'

export const scheduleKeys = {
  all: (rid: string) => ['schedules', rid] as const,
  range: (rid: string, from: string, to: string) => ['schedules', rid, 'range', from, to] as const,
  weeks: (rid: string, from: string, to: string) => ['schedules', rid, 'weeks', from, to] as const,
  templates: (rid: string) => ['schedules', rid, 'templates'] as const,
  settings: (rid: string) => ['schedules', rid, 'settings'] as const,
  notices: (rid: string) => ['schedules', rid, 'notices'] as const,
}

const ENTRY =
  'id, user_id, work_date, week_start, kind, start_time, end_time, start_time_2, end_time_2, break_minutes, template_id, station, note, revision, updated_at'

/** Entries the caller may see between two dates (RLS: drafts only for leads). */
export function useScheduleEntries(from: string, to: string) {
  const { restaurant_id: rid } = useActiveMembership()
  return useQuery({
    queryKey: scheduleKeys.range(rid, from, to),
    queryFn: () =>
      fetchAll<ScheduleEntry>((start, end) =>
        supabase
          .from('schedule_entries')
          .select(ENTRY)
          .eq('restaurant_id', rid)
          .gte('work_date', from)
          .lte('work_date', to)
          .order('work_date')
          .order('id')
          .range(start, end),
      ),
  })
}

/** Planned weeks in a range (publication state). A week without a row is an empty draft. */
export function useScheduleWeeks(from: string, to: string) {
  const { restaurant_id: rid } = useActiveMembership()
  return useQuery({
    queryKey: scheduleKeys.weeks(rid, from, to),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('schedule_weeks')
        .select('week_start, published_at, published_by, revision')
        .eq('restaurant_id', rid)
        .gte('week_start', from)
        .lte('week_start', to)
      if (error) throw error
      return new Map((data as ScheduleWeek[]).map((w) => [w.week_start, w]))
    },
  })
}

export function useShiftTemplates() {
  const { restaurant_id: rid } = useActiveMembership()
  return useQuery({
    queryKey: scheduleKeys.templates(rid),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('shift_templates')
        .select(
          'id, name, start_time, end_time, start_time_2, end_time_2, break_minutes, sort_order, archived_at',
        )
        .eq('restaurant_id', rid)
        .order('sort_order')
        .order('name')
      if (error) throw error
      return data as ShiftTemplate[]
    },
  })
}

export function useScheduleVisibility() {
  const { restaurant_id: rid } = useActiveMembership()
  return useQuery({
    queryKey: scheduleKeys.settings(rid),
    queryFn: async (): Promise<Visibility> => {
      const { data, error } = await supabase
        .from('schedule_settings')
        .select('visibility')
        .eq('restaurant_id', rid)
        .maybeSingle()
      if (error) throw error
      return (data as { visibility: Visibility } | null)?.visibility ?? 'team'
    },
  })
}

/** The caller's unseen "published / changed" notices. */
export function useScheduleNotices() {
  const { restaurant_id: rid } = useActiveMembership()
  return useQuery({
    queryKey: scheduleKeys.notices(rid),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('schedule_notices')
        .select('id, week_start, work_date, kind, created_at')
        .eq('restaurant_id', rid)
        .is('seen_at', null)
        .order('created_at', { ascending: false })
        .limit(50)
      if (error) throw error
      return data as ScheduleNotice[]
    },
  })
}

export interface EntryInput {
  kind: EntryKind
  start_time: string | null
  end_time: string | null
  start_time_2: string | null
  end_time_2: string | null
  break_minutes: number
  template_id: string | null
  station: string | null
  note: string | null
}

/**
 * Sets (or clears, with null) one person's day. expectedToken is the cell as seen: the entry's
 * revision, or minus the week revision for an empty cell. Returns the cell's new token.
 */
export async function setScheduleEntry(
  rid: string,
  userId: string,
  date: string,
  expectedToken: number,
  entry: EntryInput | null,
): Promise<number> {
  const { data, error } = await supabase.rpc('set_schedule_entry', {
    p_restaurant_id: rid,
    p_user_id: userId,
    p_work_date: date,
    p_expected_revision: expectedToken,
    p_entry: entry,
  })
  if (error) throw error
  return data as number
}

export async function copyScheduleWeek(rid: string, from: string, to: string, operationId: string) {
  const { data, error } = await supabase.rpc('copy_schedule_week', {
    p_restaurant_id: rid,
    p_from: from,
    p_to: to,
    p_operation_id: operationId,
  })
  if (error) throw error
  return data as number
}

export async function publishScheduleWeek(rid: string, weekStart: string) {
  const { error } = await supabase.rpc('publish_schedule_week', {
    p_restaurant_id: rid,
    p_week_start: weekStart,
  })
  if (error) throw error
}

export async function setScheduleVisibility(rid: string, visibility: Visibility) {
  const { error } = await supabase.rpc('set_schedule_visibility', {
    p_restaurant_id: rid,
    p_visibility: visibility,
  })
  if (error) throw error
}

export async function ackScheduleNotices(rid: string) {
  const { error } = await supabase.rpc('ack_schedule_notices', { p_restaurant_id: rid })
  if (error) throw error
}

export async function saveShiftTemplate(
  rid: string,
  id: string | null,
  values: Omit<ShiftTemplate, 'id' | 'archived_at'> & { archived_at?: string | null },
) {
  const { data, error } = id
    ? await supabase.from('shift_templates').update(values).eq('id', id).select('id')
    : await supabase
        .from('shift_templates')
        .insert({ restaurant_id: rid, ...values })
        .select('id')
  if (error) throw error
  // RLS filtered the write (0 rows): never report it as saved.
  if (!data || data.length === 0) throw new Error('not_saved')
}
