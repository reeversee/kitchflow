import { QueryClient } from '@tanstack/react-query'

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 10 * 60_000,
      retry: (failureCount, error) => {
        // Never retry permission errors; retry transient ones once.
        const code = (error as { code?: string } | null)?.code
        if (code === '42501' || code === 'PGRST301') return false
        return failureCount < 1
      },
      refetchOnWindowFocus: true,
    },
    mutations: { retry: false },
  },
})
