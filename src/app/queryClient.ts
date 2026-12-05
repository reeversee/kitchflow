import { QueryClient } from '@tanstack/react-query'

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      // Kept a day in memory so the copy saved for offline use (features/offline) still holds
      // screens opened earlier in the shift.
      gcTime: 24 * 60 * 60_000,
      retry: (failureCount, error) => {
        // Never retry permission errors; retry transient ones once.
        const code = (error as { code?: string } | null)?.code
        if (code === '42501' || code === 'PGRST301') return false
        return failureCount < 1
      },
      refetchOnWindowFocus: true,
    },
    // Writes always run: the offline layer (features/offline) queues the ones that can wait, and
    // the rest fail at once with a clear "not saved" message instead of hanging while offline.
    mutations: { retry: false, networkMode: 'always' },
  },
})
