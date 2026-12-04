import { useActiveMembership } from '@/features/restaurant/RestaurantProvider'
import { useEnsureToday, useLocalToday, usePrepTasks, useRuns } from './api'
import { isOverdue, runProgress } from './RunsBoard'

export interface ModuleSummary {
  total: number
  pending: number
  overdue: number
}

/** Today's counts for checklists, cleaning and mise en place (real data only). */
export function useTodaySummary() {
  const { timezone } = useActiveMembership()
  const ensure = useEnsureToday()
  const today = useLocalToday(timezone)
  const runs = useRuns(today)
  const prep = usePrepTasks(today)
  const summarize = (cleaning: boolean): ModuleSummary => {
    const list = (runs.data ?? []).filter(
      (r) => (r.kind === 'cleaning') === cleaning && r.status !== 'cancelled',
    )
    return {
      total: list.length,
      pending: list.filter((r) => r.status === 'open').length,
      overdue: list.filter((r) => isOverdue(r)).length,
    }
  }
  const activePrep = (prep.data ?? []).filter((p) => p.status !== 'cancelled')
  return {
    loading: ensure.isLoading || runs.isLoading || prep.isLoading,
    // Never show "nothing pending" when the data could not be loaded.
    error: ensure.isError || runs.isError || prep.isError,
    retry: () => {
      void ensure.refetch()
      void runs.refetch()
      void prep.refetch()
    },
    checklists: summarize(false),
    cleaning: summarize(true),
    prep: {
      total: activePrep.length,
      pending: activePrep.filter((p) => p.status !== 'done').length,
      overdue: activePrep.filter((p) => p.status === 'blocked').length,
    } satisfies ModuleSummary,
    progressOf: runProgress,
  }
}
