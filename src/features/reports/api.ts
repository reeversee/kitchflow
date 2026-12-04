import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useActiveMembership } from '@/features/restaurant/RestaurantProvider'
import { supabase } from '@/lib/supabase'

export interface Named {
  name: string
  count: number
}

export interface ReportProduct {
  id: string
  name: string
  category: string | null
}

/** What `report_overview` returns: counts of what was recorded (see the migration for each rule). */
export interface Report {
  from: string
  to: string
  today: string
  timezone: string
  generated_at: string
  stock: { total: number; unknown: number; out: ReportProduct[]; low: ReportProduct[] }
  waste: { records: number; voided: number; by_reason: Named[]; top_items: Named[] }
  checklists: {
    total: number
    completed: number
    missed: number
    cleaning_total: number
    cleaning_completed: number
    cleaning_missed: number
    open_today: number
    failed_items: number
  }
  prep: {
    total: number
    done: number
    in_progress: number
    blocked: number
    pending: number
    overdue: number
  }
  orders: {
    placed: number
    open: number
    partial: number
    received: number
    closed: number
    cancelled: number
    late: number
    by_supplier: Named[]
  }
  haccp: {
    readings: number
    out_of_range: number
    without_action: number
    pending_review: number
    equipment: {
      name: string
      readings: number
      out_of_range: number
      days_without: number | null
    }[]
  }
  expiry: {
    registered: number
    consumed: number
    withdrawn: number
    withdrawn_by_reason: { reason: string; count: number }[]
    expired_now: number
    best_before_past_now: number
    expiring_soon_now: number
  }
  incidents: {
    created: number
    resolved: number
    open_now: number
    urgent_open_now: number
    median_hours_to_resolve: number | null
    by_category: { category: string; count: number }[]
    top_equipment: Named[]
  }
  activity: Record<ActivityKey, number>
}

export const ACTIVITY_KEYS = [
  'stock_movements',
  'temperature_readings',
  'checklists_completed',
  'prep_done',
  'waste_records',
  'orders_placed',
  'receipts',
  'incidents_created',
  'lots_registered',
] as const
export type ActivityKey = (typeof ACTIVITY_KEYS)[number]

export interface ReportFilters {
  category: string | null
  zone: string | null
  supplier: string | null
}

export const reportKeys = {
  overview: (rid: string, from: string, to: string, f: ReportFilters) =>
    ['reports', rid, from, to, f.category, f.zone, f.supplier] as const,
}

export function useReport(from: string, to: string, filters: ReportFilters, enabled: boolean) {
  const { restaurant_id: rid } = useActiveMembership()
  return useQuery({
    queryKey: reportKeys.overview(rid, from, to, filters),
    enabled,
    staleTime: 60_000,
    // Changing a filter keeps the previous figures on screen until the new ones arrive.
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('report_overview', {
        p_restaurant_id: rid,
        p_from: from,
        p_to: to,
        p_category_id: filters.category,
        p_zone_id: filters.zone,
        p_supplier_id: filters.supplier,
      })
      if (error) throw error
      return data as Report
    },
  })
}
