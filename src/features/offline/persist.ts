import { dehydrate, hydrate, type Query, type QueryClient } from '@tanstack/react-query'
import type { UserDb } from './db'

/** Data worth having without connection (what a cook needs during service). */
const ROOTS = new Set([
  'my-context',
  'inventory',
  'ops',
  'recipes',
  'allergens',
  'expiry',
  'haccp',
  'waste',
  'schedules',
  'profile-names',
])
export const MAX_AGE = 7 * 24 * 60 * 60_000
const BUSTER = KITCHFLOW_BUILD_ID

export const shouldPersist = (q: Pick<Query, 'queryKey' | 'state'>) =>
  q.state.status === 'success' && ROOTS.has(String(q.queryKey[0]))

/** Loads the last saved data into the cache; fresher data already in memory always wins. */
export async function restoreCache(
  db: UserDb,
  qc: QueryClient,
  /** False once the person changed (sign-out, other account) while the copy was being read. */
  isCurrent: () => boolean,
): Promise<void> {
  try {
    const row = await db.cache.get('queries')
    if (!row) return
    if (row.buster !== BUSTER || Date.now() - row.savedAt > MAX_AGE) {
      await db.cache.delete('queries')
      return
    }
    if (!isCurrent()) return
    hydrate(qc, row.state)
  } catch {
    /* a broken cache is just an empty cache */
  }
}

/** Saves the cache (throttled) while it changes, and when the app goes to the background. */
export function startPersisting(db: UserDb, qc: QueryClient): () => void {
  let timer: number | undefined
  let stopped = false
  const save = async () => {
    timer = undefined
    if (stopped) return
    try {
      const state = dehydrate(qc, {
        shouldDehydrateQuery: shouldPersist,
        shouldDehydrateMutation: () => false,
      })
      await db.cache.put({ id: 'queries', savedAt: Date.now(), buster: BUSTER, state })
    } catch {
      /* quota or private mode: keep working without the offline copy */
    }
  }
  const schedule = () => {
    if (timer === undefined && !stopped) timer = window.setTimeout(() => void save(), 2_000)
  }
  const unsubscribe = qc.getQueryCache().subscribe((event) => {
    if (event.type === 'updated' && event.action.type === 'success') schedule()
    if (event.type === 'removed') schedule()
  })
  const flush = () => {
    if (document.visibilityState === 'hidden' && timer !== undefined) {
      window.clearTimeout(timer)
      void save()
    }
  }
  document.addEventListener('visibilitychange', flush)
  return () => {
    stopped = true
    unsubscribe()
    document.removeEventListener('visibilitychange', flush)
    if (timer !== undefined) window.clearTimeout(timer)
  }
}
