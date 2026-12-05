import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { liveQuery } from 'dexie'
import { useAuth } from '@/features/auth/AuthProvider'
import { supabase } from '@/lib/supabase'
import { userDb, type UserDb } from './db'
import {
  discardOp,
  enqueue,
  failedFor,
  retryOp,
  supersede,
  syncOutbox,
  type DiscardResult,
} from './engine'
import {
  isNetworkError,
  isWaiting,
  mayHaveArrived,
  type NewOp,
  type OpKind,
  type OutboxOp,
} from './logic'
import { restoreCache, startPersisting } from './persist'

interface OfflineState {
  /** False when this browser cannot store data locally (then writes are online-only). */
  available: boolean
  ops: OutboxOp[]
  sync: () => void
  retry: (id: string, force: boolean) => Promise<void>
  /** Refused while it is being sent, or if it changed since the person saw it. */
  discard: (op: OutboxOp) => Promise<DiscardResult>
  /**
   * Online first. The change is queued instead when there is no connection, when a change for
   * the same thing is already waiting (so they arrive in order), or when the connection fails
   * mid-request (the server deduplicates by operation id if it did arrive).
   */
  write: <T>(
    op: NewOp,
    online: (operationId: string) => Promise<T>,
  ) => Promise<{ queued: true } | { queued: false; value: T }>
}

const OfflineContext = createContext<OfflineState | null>(null)

const wait = <T,>(ms: number, value: T) =>
  new Promise<T>((resolve) => window.setTimeout(() => resolve(value), ms))

export function OfflineProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth()
  const userId = session?.user.id
  const qc = useQueryClient()
  const [store, setStore] = useState<{ userId: string; db: UserDb | null } | null>(null)
  const [ops, setOps] = useState<OutboxOp[]>([])
  const db = store && store.userId === userId ? store.db : null
  const ready = !userId || store?.userId === userId

  // Open this person's local data and load the last saved copy BEFORE the app renders, so a
  // start without connection shows the last data instead of empty screens.
  useEffect(() => {
    if (!userId) return
    let cancelled = false
    let stop = () => {}
    void (async () => {
      const opened = await Promise.race([userDb(userId), wait(2_000, null)])
      if (opened) {
        // Late reads must never fill the cache of whoever is signed in by then.
        await Promise.race([restoreCache(opened, qc, () => !cancelled), wait(1_500, undefined)])
      }
      if (cancelled) return
      if (opened) stop = startPersisting(opened, qc)
      setStore({ userId, db: opened })
    })()
    return () => {
      cancelled = true
      stop()
    }
  }, [userId, qc])

  useEffect(() => {
    if (!db || !userId) return
    const sub = liveQuery(() => db.outbox.where('userId').equals(userId).toArray()).subscribe({
      next: (rows) => setOps(rows.toSorted((a, b) => a.createdAt - b.createdAt)),
      error: () => setOps([]),
    })
    return () => {
      sub.unsubscribe()
      setOps([])
    }
  }, [db, userId])

  const sync = useCallback(
    (ignoreBackoff = false) => {
      if (db && userId) void syncOutbox(db, userId, qc, { ignoreBackoff }).catch(() => {})
    },
    [db, userId, qc],
  )

  // Send when the connection comes back, when the app returns to the foreground, after the
  // session is refreshed, and periodically while something is waiting.
  useEffect(() => {
    if (!db) return
    sync()
    const online = () => sync(true)
    const visible = () => {
      if (document.visibilityState === 'visible') sync()
    }
    window.addEventListener('online', online)
    document.addEventListener('visibilitychange', visible)
    const timer = window.setInterval(() => sync(), 15_000)
    return () => {
      window.removeEventListener('online', online)
      document.removeEventListener('visibilitychange', visible)
      window.clearInterval(timer)
    }
  }, [db, sync])

  // A refreshed or new session (e.g. the connection came back after an expired token).
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'TOKEN_REFRESHED' || event === 'SIGNED_IN') sync(true)
    })
    return () => data.subscription.unsubscribe()
  }, [sync])

  const value = useMemo<OfflineState>(
    () => ({
      available: Boolean(db),
      ops,
      sync: () => sync(true),
      retry: async (id, force) => {
        if (!db) return
        await retryOp(db, id, force)
        sync(true)
      },
      discard: async (op) =>
        db ? discardOp(db, op.id, { rev: op.rev, mayHaveArrived: mayHaveArrived(op) }) : 'done',
      write: async (op, online) => {
        const id = op.id ?? crypto.randomUUID()
        if (!db || !userId) return { queued: false, value: await online(id) }
        const queue = async (attempted: boolean) => {
          await enqueue(db, userId, { ...op, id }, { attempted })
          sync()
          return { queued: true as const }
        }
        const waiting = await db.outbox.where('entity').equals(op.entity).toArray()
        if (!navigator.onLine || waiting.some(isWaiting)) return queue(false)
        // Failed changes the person is now replacing by acting on the current state.
        const seen = await failedFor(db, op.entity)
        try {
          const result = await online(id)
          await supersede(db, seen)
          return { queued: false, value: result }
        } catch (error) {
          // The request may have reached the server (only the response was lost): the queued
          // copy keeps the same id, and is never dropped as if it had not been sent.
          if (isNetworkError(error)) return queue(true)
          throw error
        }
      },
    }),
    [db, ops, sync, userId],
  )

  if (!ready) return null
  return <OfflineContext.Provider value={value}>{children}</OfflineContext.Provider>
}

export function useOffline(): OfflineState {
  const ctx = useContext(OfflineContext)
  if (!ctx) throw new Error('useOffline must be used inside OfflineProvider')
  return ctx
}

/** Queued changes of one kind in a restaurant, by entity (for "pending" marks in lists). */
export function useQueued<K extends OpKind>(kind: K, restaurantId: string) {
  const { ops } = useOffline()
  return useMemo(() => {
    const map = new Map<string, OutboxOp<K>>()
    for (const op of ops)
      if (op.kind === kind && op.restaurantId === restaurantId)
        map.set(op.entity, op as OutboxOp<K>)
    return map
  }, [ops, kind, restaurantId])
}
