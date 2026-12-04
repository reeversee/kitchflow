import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'

/** Display names for a set of user ids (RLS: only colleagues are visible). */
export function useProfileNames(ids: (string | null | undefined)[]) {
  const unique = [...new Set(ids.filter((x): x is string => Boolean(x)))].toSorted()
  return useQuery({
    queryKey: ['profile-names', unique],
    enabled: unique.length > 0,
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, display_name')
        .in('id', unique)
      if (error) throw error
      return new Map(
        (data as { id: string; display_name: string }[]).map((p) => [p.id, p.display_name]),
      )
    },
  })
}
