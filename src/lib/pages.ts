/** The API returns at most this many rows per request (Supabase "max rows"). */
export const PAGE_SIZE = 1000

/**
 * Reads every row of a query, page by page, so nothing is silently cut off at the API's row cap.
 * The query must have a deterministic order (end it with a unique column such as id).
 */
export async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
): Promise<T[]> {
  const rows: T[] = []
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1)
    if (error) throw error
    rows.push(...(data ?? []))
    if (!data || data.length < PAGE_SIZE) return rows
  }
}
