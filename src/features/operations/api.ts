import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toNumber } from '@/features/inventory/stock'
import { useActiveMembership } from '@/features/restaurant/RestaurantProvider'
import { asUser, supabase } from '@/lib/supabase'

export type ChecklistKind =
  | 'opening'
  | 'closing'
  | 'shift_change'
  | 'service_prep'
  | 'inventory'
  | 'cleaning'
  | 'food_safety'
  | 'custom'
export type Frequency = 'daily' | 'weekly' | 'monthly' | 'once'
export type ResponseType = 'check' | 'number' | 'pass_fail' | 'text'
export type PrepStatus = 'pending' | 'in_progress' | 'done' | 'blocked' | 'cancelled'
export type Shift = 'morning' | 'afternoon' | 'evening'
export type Priority = 'low' | 'normal' | 'high'

export interface Zone {
  id: string
  name: string
  sort_order: number
  archived_at: string | null
}

export interface TemplateItem {
  id: string
  position: number
  text: string
  description: string | null
  response_type: ResponseType
  unit_label: string | null
  required: boolean
  archived_at: string | null
}

export interface ChecklistTemplate {
  id: string
  name: string
  description: string | null
  kind: ChecklistKind
  zone_id: string | null
  frequency: Frequency
  weekdays: number[]
  month_day: number | null
  once_date: string | null
  due_time: string | null
  assigned_to: string | null
  active: boolean
  archived_at: string | null
  items: TemplateItem[]
}

export interface RunItem {
  id: string
  position: number
  text: string
  description: string | null
  response_type: ResponseType
  unit_label: string | null
  required: boolean
  done: boolean
  value_number: number | null
  value_text: string | null
  result: 'ok' | 'fail' | null
  issue_note: string | null
  done_by: string | null
  done_at: string | null
  /** Bumped by the server on every change of the answer (offline concurrency reference). */
  revision: number
}

export interface Run {
  id: string
  template_id: string
  run_date: string
  title: string
  kind: ChecklistKind
  zone_id: string | null
  due_at: string | null
  assigned_to: string | null
  status: 'open' | 'completed' | 'cancelled'
  completed_at: string | null
  completed_by: string | null
  items: RunItem[]
}

export interface PrepTask {
  id: string
  template_id: string | null
  task_date: string
  name: string
  description: string | null
  quantity_target: number | null
  quantity_done: number
  unit_id: string | null
  zone_id: string | null
  shift: Shift | null
  priority: Priority
  assigned_to: string | null
  status: PrepStatus
  block_reason: string | null
  notes: string | null
  completed_by: string | null
  completed_at: string | null
  /** Bumped by the server on every change of the progress (offline concurrency reference). */
  revision: number
}

export const opsKeys = {
  today: (rid: string, date: string) => ['ops', rid, 'today', date] as const,
  zones: (rid: string) => ['ops', rid, 'zones'] as const,
  templates: (rid: string) => ['ops', rid, 'templates'] as const,
  runs: (rid: string, date: string) => ['ops', rid, 'runs', date] as const,
  run: (id: string) => ['ops', 'run', id] as const,
  prep: (rid: string, date: string) => ['ops', rid, 'prep', date] as const,
  lastCleaning: (rid: string) => ['ops', rid, 'last-cleaning'] as const,
}

/**
 * Local calendar date (YYYY-MM-DD) in the restaurant's time zone, plus whole CALENDAR days
 * (DST-safe: never adds 24h to an instant, which skips or repeats days around clock changes).
 */
export function localDate(timeZone: string, offsetDays = 0, now = new Date()): string {
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
  if (offsetDays === 0) return today
  const [y, m, d] = today.split('-').map(Number) as [number, number, number]
  return new Date(Date.UTC(y, m - 1, d + offsetDays)).toISOString().slice(0, 10)
}

/** Adds calendar days to a YYYY-MM-DD date. */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

/** Restaurant-local date that rolls over at local midnight while the page stays open. */
export function useLocalToday(timeZone: string): string {
  const [today, setToday] = useState(() => localDate(timeZone))
  useEffect(() => {
    const id = window.setInterval(() => {
      const next = localDate(timeZone)
      setToday((cur) => (cur === next ? cur : next))
    }, 60_000)
    return () => window.clearInterval(id)
  }, [timeZone])
  return today
}

/**
 * Makes sure today's runs and recurring preparations exist (server-side, idempotent), then
 * refreshes the views. Runs once per restaurant and session; cheap when nothing is due.
 */
export function useEnsureToday() {
  const { restaurant_id: rid, timezone } = useActiveMembership()
  const queryClient = useQueryClient()
  const date = useLocalToday(timezone)
  const query = useQuery({
    queryKey: opsKeys.today(rid, date),
    staleTime: 30 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('ensure_today', { p_restaurant_id: rid })
      if (error) throw error
      return data as string
    },
  })
  useEffect(() => {
    if (query.data) {
      void queryClient.invalidateQueries({ queryKey: ['ops', rid, 'runs'] })
      void queryClient.invalidateQueries({ queryKey: ['ops', rid, 'prep'] })
    }
  }, [query.data, queryClient, rid])
  return query
}

export function useZones() {
  const { restaurant_id: rid } = useActiveMembership()
  return useQuery({
    queryKey: opsKeys.zones(rid),
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('restaurant_zones')
        .select('id, name, sort_order, archived_at')
        .eq('restaurant_id', rid)
        .order('sort_order')
      if (error) throw error
      return data as Zone[]
    },
  })
}

const RUN_COLUMNS =
  'id, template_id, run_date, title, kind, zone_id, due_at, assigned_to, status, completed_at, completed_by, items:checklist_run_items(id, position, text, description, response_type, unit_label, required, done, value_number, value_text, result, issue_note, done_by, done_at, revision)'

function normalizeRun(r: Record<string, unknown>): Run {
  return {
    ...(r as unknown as Run),
    items: ((r.items as Record<string, unknown>[]) ?? [])
      .map((i) => ({ ...(i as unknown as RunItem), value_number: toNumber(i.value_number) }))
      .toSorted((a, b) => a.position - b.position),
  }
}

export function useRuns(date: string) {
  const { restaurant_id: rid } = useActiveMembership()
  return useQuery({
    queryKey: opsKeys.runs(rid, date),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('checklist_runs')
        .select(RUN_COLUMNS)
        .eq('restaurant_id', rid)
        .eq('run_date', date)
        .order('due_at', { ascending: true, nullsFirst: false })
      if (error) throw error
      return (data as Record<string, unknown>[]).map(normalizeRun)
    },
  })
}

export function useRun(id: string) {
  return useQuery({
    queryKey: opsKeys.run(id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('checklist_runs')
        .select(RUN_COLUMNS)
        .eq('id', id)
        .maybeSingle()
      if (error) throw error
      return data ? normalizeRun(data as Record<string, unknown>) : null
    },
  })
}

/** Most recent completed date per cleaning template (for "last done" in the cleaning view). */
export function useLastCleaning() {
  const { restaurant_id: rid } = useActiveMembership()
  return useQuery({
    queryKey: opsKeys.lastCleaning(rid),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('checklist_runs')
        .select('template_id, completed_at')
        .eq('restaurant_id', rid)
        .eq('kind', 'cleaning')
        .eq('status', 'completed')
        .order('completed_at', { ascending: false })
        .limit(500)
      if (error) throw error
      const map = new Map<string, string>()
      for (const r of data as { template_id: string; completed_at: string }[]) {
        if (!map.has(r.template_id)) map.set(r.template_id, r.completed_at)
      }
      return map
    },
  })
}

export function useTemplates() {
  const { restaurant_id: rid } = useActiveMembership()
  return useQuery({
    queryKey: opsKeys.templates(rid),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('checklist_templates')
        .select(
          'id, name, description, kind, zone_id, frequency, weekdays, month_day, once_date, due_time, assigned_to, active, archived_at, items:checklist_template_items(id, position, text, description, response_type, unit_label, required, archived_at)',
        )
        .eq('restaurant_id', rid)
        .is('archived_at', null)
        .order('name')
      if (error) throw error
      return (data as unknown as ChecklistTemplate[]).map((t) => ({
        ...t,
        items: t.items.filter((i) => !i.archived_at).toSorted((a, b) => a.position - b.position),
      }))
    },
  })
}

export function usePrepTasks(date: string) {
  const { restaurant_id: rid } = useActiveMembership()
  return useQuery({
    queryKey: opsKeys.prep(rid, date),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('prep_tasks')
        .select(
          'id, template_id, task_date, name, description, quantity_target, quantity_done, unit_id, zone_id, shift, priority, assigned_to, status, block_reason, notes, completed_by, completed_at, revision',
        )
        .eq('restaurant_id', rid)
        .eq('task_date', date)
        .order('created_at')
      if (error) throw error
      return (data as Record<string, unknown>[]).map((p) => ({
        ...(p as unknown as PrepTask),
        quantity_target: toNumber(p.quantity_target),
        quantity_done: toNumber(p.quantity_done) ?? 0,
      }))
    },
  })
}

export async function setRunItem(input: {
  itemId: string
  done: boolean
  valueNumber?: number | null
  valueText?: string | null
  result?: 'ok' | 'fail' | null
  issueNote?: string | null
  /** Idempotency key: a repeated delivery is acknowledged, never applied twice. */
  operationId?: string
  /** Offline delivery: the item must still be at the revision the person saw. */
  expectedRevision?: number | null
  accessToken?: string
}) {
  const { data, error } = await asUser(
    supabase.rpc('set_run_item', {
      p_item_id: input.itemId,
      p_done: input.done,
      p_value_number: input.valueNumber ?? null,
      p_value_text: input.valueText ?? null,
      p_result: input.result ?? null,
      p_issue_note: input.issueNote ?? null,
      p_operation_id: input.operationId ?? null,
      p_expected_revision: input.expectedRevision ?? null,
    }),
    input.accessToken,
  )
  if (error) throw error
  return data as { remaining: number; status: Run['status']; replayed: boolean; revision: number }
}

export async function cancelRun(runId: string) {
  const { error } = await supabase.rpc('cancel_run', { p_run_id: runId })
  if (error) throw error
}

export async function setPrepProgress(input: {
  taskId: string
  status: PrepStatus
  quantityDone?: number | null
  blockReason?: string | null
  /** Idempotency key: a repeated delivery is acknowledged, never applied twice. */
  operationId?: string
  /** Offline delivery: the task must still be at the revision the person saw. */
  expectedRevision?: number | null
  accessToken?: string
}): Promise<number> {
  const { data, error } = await asUser(
    supabase.rpc('set_prep_progress', {
      p_task_id: input.taskId,
      p_status: input.status,
      p_quantity_done: input.quantityDone ?? null,
      p_block_reason: input.blockReason ?? null,
      p_operation_id: input.operationId ?? null,
      p_expected_revision: input.expectedRevision ?? null,
    }),
    input.accessToken,
  )
  if (error) throw error
  /** The task's revision after the change. */
  return Number(data)
}

function assertRows(rows: unknown[] | null) {
  if (!rows || rows.length === 0) throw Object.assign(new Error('not_saved'), { code: 'not_saved' })
}

export interface TemplateDraft {
  name: string
  description: string | null
  kind: ChecklistKind
  zone_id: string | null
  frequency: Frequency
  weekdays: number[]
  month_day: number | null
  once_date: string | null
  due_time: string | null
  assigned_to: string | null
  active: boolean
  items: {
    id?: string
    text: string
    description: string | null
    response_type: ResponseType
    unit_label: string | null
    required: boolean
  }[]
}

/**
 * Saves a template and all its steps atomically (one RPC, one transaction). Ids are generated on
 * the client so a retried save updates the same rows instead of duplicating them.
 */
export async function saveTemplate(restaurantId: string, templateId: string, draft: TemplateDraft) {
  const { items, ...fields } = draft
  const { error } = await supabase.rpc('save_checklist_template', {
    p_restaurant_id: restaurantId,
    p_template_id: templateId,
    p_fields: fields,
    p_items: items,
  })
  if (error) throw error
  return templateId
}

export async function archiveTemplate(id: string) {
  const { data, error } = await supabase
    .from('checklist_templates')
    .update({ archived_at: new Date().toISOString() })
    .eq('id', id)
    .select('id')
  if (error) throw error
  assertRows(data)
}

export async function createPrep(input: {
  restaurantId: string
  date: string
  name: string
  quantity: number | null
  unitId: string | null
  zoneId: string | null
  shift: Shift | null
  priority: Priority
  assignedTo: string | null
  notes: string | null
  weekdays: number[]
}) {
  if (input.weekdays.length > 0) {
    // Recurring: the template creates today's task through ensure_today (no duplicates).
    const { error } = await supabase.from('prep_templates').insert({
      restaurant_id: input.restaurantId,
      name: input.name,
      quantity: input.quantity,
      unit_id: input.unitId,
      zone_id: input.zoneId,
      shift: input.shift,
      priority: input.priority,
      assigned_to: input.assignedTo,
      weekdays: input.weekdays,
    })
    if (error) throw error
    return 'template' as const
  }
  const { error } = await supabase.from('prep_tasks').insert({
    restaurant_id: input.restaurantId,
    task_date: input.date,
    name: input.name,
    quantity_target: input.quantity,
    unit_id: input.unitId,
    zone_id: input.zoneId,
    shift: input.shift,
    priority: input.priority,
    assigned_to: input.assignedTo,
    notes: input.notes,
  })
  if (error) throw error
  return 'task' as const
}

/** Re-runs generation and refreshes, e.g. after creating a recurring template. */
export function useRefreshToday() {
  const { restaurant_id: rid } = useActiveMembership()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc('ensure_today', { p_restaurant_id: rid })
      if (error) throw error
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['ops', rid] })
    },
  })
}
