import type { TFunction } from 'i18next'
import { useActiveLots } from '@/features/expiry/api'
import { expiryState } from '@/features/expiry/logic'
import { usePendingActions, useEquipment, useRecentRecords } from '@/features/haccp/api'
import { computeSlots } from '@/features/haccp/slots'
import { useActiveMembership, useRestaurant } from '@/features/restaurant/RestaurantProvider'
import { useNow } from '@/lib/useNow'
import { useEnsureToday, useLocalToday, usePrepTasks, useRuns } from './api'
import { isOverdue, runProgress } from './RunsBoard'

export interface ModuleSummary {
  total: number
  /** Finished today (only for countable work: runs, prep, temperature checks). */
  done: number
  pending: number
  overdue: number
  /** Items waiting for a lead's review (temperature deviations). */
  review?: number
  /** Next scheduled time today ("HH:MM"), when nothing is pending now. */
  next?: string
  loading: boolean
  /** Never show "nothing pending" when the data could not be loaded. */
  error: boolean
  /** Module-specific wording for the overdue / pending lines (i18n keys with {{count}}). */
  labels?: { overdue: 'expiry.summary.expired'; pending: 'expiry.summary.attention' }
}

export type SummaryKey = 'mise_en_place' | 'checklists' | 'cleaning' | 'haccp' | 'expiry'

/** Today's counts for the daily-work modules (real data only). */
export function useTodaySummary() {
  const { timezone } = useActiveMembership()
  const { moduleEnabled, can } = useRestaurant()
  const ensure = useEnsureToday()
  const today = useLocalToday(timezone)
  const runs = useRuns(today)
  const prep = usePrepTasks(today)
  const haccpOn = moduleEnabled('haccp')
  const equipment = useEquipment(haccpOn)
  const records = useRecentRecords(haccpOn)
  const reviews = usePendingActions(haccpOn && can('haccp.review'))
  const lots = useActiveLots(moduleEnabled('expiry'))
  const now = useNow()

  const opsLoading = ensure.isLoading || runs.isLoading || prep.isLoading
  const opsError = ensure.isError || runs.isError || prep.isError

  const summarize = (cleaning: boolean): ModuleSummary => {
    const list = (runs.data ?? []).filter(
      (r) => (r.kind === 'cleaning') === cleaning && r.status !== 'cancelled',
    )
    return {
      total: list.length,
      done: list.filter((r) => r.status === 'completed').length,
      pending: list.filter((r) => r.status === 'open').length,
      overdue: list.filter((r) => isOverdue(r)).length,
      loading: opsLoading,
      error: opsError,
    }
  }
  const activePrep = (prep.data ?? []).filter((p) => p.status !== 'cancelled')

  const slots = (equipment.data ?? [])
    .filter((e) => e.active && !e.archived_at)
    .flatMap((e) => computeSlots(e, records.data ?? [], now, timezone))
  const haccp: ModuleSummary = {
    total: slots.length,
    // Upcoming checks are neither pending nor done: only a recorded reading counts as done.
    done: slots.filter((s) => s.state === 'done').length,
    pending: slots.filter((s) => s.state === 'due' || s.state === 'late' || s.state === 'missed')
      .length,
    overdue: slots.filter((s) => s.state === 'late' || s.state === 'missed').length,
    review: reviews.data?.length ?? 0,
    next: slots
      .filter((s) => s.state === 'upcoming')
      .map((s) => s.time)
      .toSorted()[0],
    loading: equipment.isLoading || records.isLoading,
    error: equipment.isError || records.isError || reviews.isError,
  }

  const lotStates = (lots.data ?? []).map((l) => expiryState(l, today).state)
  const expiry: ModuleSummary = {
    total: lotStates.length,
    done: 0,
    pending: lotStates.filter((s) => s !== 'ok').length,
    overdue: lotStates.filter((s) => s === 'expired').length,
    loading: lots.isLoading,
    error: lots.isError,
    labels: { overdue: 'expiry.summary.expired', pending: 'expiry.summary.attention' },
  }

  const byKey: Record<SummaryKey, ModuleSummary> = {
    checklists: summarize(false),
    cleaning: summarize(true),
    mise_en_place: {
      total: activePrep.length,
      done: activePrep.filter((p) => p.status === 'done').length,
      pending: activePrep.filter((p) => p.status !== 'done').length,
      overdue: activePrep.filter((p) => p.status === 'blocked').length,
      loading: opsLoading,
      error: opsError,
    },
    haccp,
    expiry,
  }

  return {
    loading: opsLoading,
    error: opsError,
    of: (key: string): ModuleSummary | undefined => byKey[key as SummaryKey],
    checklists: byKey.checklists,
    cleaning: byKey.cleaning,
    prep: byKey.mise_en_place,
    haccp,
    progressOf: runProgress,
  }
}

/** One-line status for a module row ("Vencidas: 2", "Todo hecho"…). */
export function summaryLine(t: TFunction, s: ModuleSummary): string | null {
  if (s.loading) return null
  if (s.error) return t('tasksHub.unavailableLine')
  if (s.overdue > 0) return t(s.labels?.overdue ?? 'tasksHub.overdueLine', { count: s.overdue })
  if ((s.review ?? 0) > 0) return t('tasksHub.reviewLine', { count: s.review })
  if (s.pending > 0) return t(s.labels?.pending ?? 'tasksHub.pendingLine', { count: s.pending })
  if (s.next) return t('tasksHub.nextLine', { time: s.next })
  if (s.total === 0) return t('tasksHub.nothingLine')
  return t('tasksHub.allDoneLine')
}

export function summaryAlert(s: ModuleSummary): boolean {
  return !s.loading && (s.error || s.overdue > 0 || (s.review ?? 0) > 0)
}
