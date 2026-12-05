import type { QueryClient } from '@tanstack/react-query'
import { recordTemperature } from '@/features/haccp/api'
import { setQuickStatus } from '@/features/inventory/api'
import { setPrepProgress, setRunItem } from '@/features/operations/api'
import { recordWaste } from '@/features/waste/api'
import { supabase } from '@/lib/supabase'
import type { UserDb } from './db'
import {
  MAX_OP_AGE,
  backoff,
  classify,
  mayHaveArrived,
  planEnqueue,
  withoutReference,
  type NewOp,
  type OpKind,
  type OutboxOp,
} from './logic'

class ConflictError extends Error {
  constructor() {
    super('conflict')
  }
}

/** The access token is the one checked for the op's owner (never the client's current one). */
type Executor = (op: OutboxOp, accessToken: string) => Promise<void>

/** How each kind of queued change is delivered (same RPCs as online, idempotent by op id). */
const EXECUTORS: { [K in OpKind]: Executor } = {
  quick_status: async (op, accessToken) => {
    const p = (op as OutboxOp<'quick_status'>).payload
    const result = await setQuickStatus({
      productId: p.productId,
      status: p.status,
      operationId: op.id,
      accessToken,
      ...(p.expectedVersion !== null ? { expectedVersion: p.expectedVersion } : {}),
    })
    if (result.conflict) throw new ConflictError()
  },
  run_item: async (op, accessToken) => {
    const p = (op as OutboxOp<'run_item'>).payload
    await setRunItem({
      itemId: p.itemId,
      done: p.done,
      valueNumber: p.valueNumber,
      valueText: p.valueText,
      result: p.result,
      issueNote: p.issueNote,
      operationId: op.id,
      expectedRevision: p.expectedRevision,
      accessToken,
    })
  },
  prep_progress: async (op, accessToken) => {
    const p = (op as OutboxOp<'prep_progress'>).payload
    await setPrepProgress({
      taskId: p.taskId,
      status: p.status,
      quantityDone: p.quantityDone,
      blockReason: p.blockReason,
      operationId: op.id,
      expectedRevision: p.expectedRevision,
      accessToken,
    })
  },
  temperature: async (op, accessToken) => {
    const p = (op as OutboxOp<'temperature'>).payload
    await recordTemperature({
      equipmentId: p.equipmentId,
      value: p.value,
      operationId: op.id,
      notes: p.notes,
      action: p.action,
      measuredAt: p.measuredAt,
      accessToken,
    })
  },
  waste: async (op, accessToken) => {
    await recordWaste(op.restaurantId, op.id, (op as OutboxOp<'waste'>).payload.draft, accessToken)
  },
}

/** Adds a change to the queue (merged with a waiting change for the same thing). */
export async function enqueue(
  db: UserDb,
  userId: string,
  next: NewOp,
  opts: { attempted?: boolean } = {},
): Promise<OutboxOp | null> {
  return db.transaction('rw', db.outbox, async () => {
    const existing = await db.outbox.where('entity').equals(next.entity).first()
    const plan = planEnqueue(existing?.userId === userId ? existing : undefined, next, {
      userId,
      now: Date.now(),
      newId: () => crypto.randomUUID(),
      attempted: opts.attempted,
    })
    if (plan.remove.length) await db.outbox.bulkDelete(plan.remove)
    if (plan.put) await db.outbox.put(plan.put)
    return plan.put
  })
}

export type FailedRef = { id: string; rev: number }

/** Conflicts/rejections for an entity, as they are right now (before an online change). */
export async function failedFor(db: UserDb, entity: string): Promise<FailedRef[]> {
  const ops = await db.outbox.where('entity').equals(entity).toArray()
  return ops
    .filter((o) => o.status === 'conflict' || o.status === 'error')
    .map((o) => ({ id: o.id, rev: o.rev }))
}

/**
 * The person changed it online over the current state: the failed changes they saw are
 * superseded. Only those exact versions go (a retry started meanwhile in another tab stays).
 */
export async function supersede(db: UserDb, seen: FailedRef[]): Promise<void> {
  if (seen.length === 0) return
  await db.transaction('rw', db.outbox, async () => {
    for (const ref of seen) {
      const op = await db.outbox.get(ref.id)
      if (op && op.rev === ref.rev && (op.status === 'conflict' || op.status === 'error'))
        await db.outbox.delete(ref.id)
    }
  })
}

/** The person chose to send it again (error) or to apply it over the newer change (conflict). */
export async function retryOp(db: UserDb, id: string, force: boolean): Promise<void> {
  await db.transaction('rw', db.outbox, async () => {
    const op = await db.outbox.get(id)
    if (!op || (op.status !== 'conflict' && op.status !== 'error') || op.error === 'expired') return
    await db.outbox.put(
      force
        ? withoutReference(op)
        : { ...op, status: 'pending', rev: op.rev + 1, nextAttemptAt: 0, error: null },
    )
  })
}

export type DiscardResult = 'done' | 'sending' | 'changed'

/**
 * Removes a change unless it is being delivered right now, or it changed since the person was
 * asked (e.g. it was sent meanwhile and may now be on the server): then they are asked again.
 */
export async function discardOp(
  db: UserDb,
  id: string,
  seen: { rev: number; mayHaveArrived: boolean },
): Promise<DiscardResult> {
  return db.transaction('rw', db.outbox, async () => {
    const op = await db.outbox.get(id)
    if (!op) return 'done'
    if (op.status === 'syncing') return 'sending'
    if (op.rev !== seen.rev || mayHaveArrived(op) !== seen.mayHaveArrived) return 'changed'
    await db.outbox.delete(id)
    return 'done'
  })
}

/** Runs one exclusive pass at a time per user, also across tabs when the browser allows it. */
async function exclusive(name: string, fn: () => Promise<void>): Promise<void> {
  const locks = (navigator as Navigator & { locks?: LockManager }).locks
  if (locks?.request) {
    await locks.request(name, { ifAvailable: true }, async (lock) => {
      if (lock) await fn()
    })
    return
  }
  if (running.has(name)) return
  running.add(name)
  try {
    await fn()
  } finally {
    running.delete(name)
  }
}
const running = new Set<string>()

type Claim = { op: OutboxOp } | { wait: true } | null

/**
 * Marks the next delivery atomically: the row is read and set to "sending" in one transaction,
 * and the snapshot sent is exactly that version (`rev`). Starting a delivery counts as an
 * attempt: from then on the change may be on the server.
 */
async function claim(db: UserDb, id: string, ignoreBackoff: boolean): Promise<Claim> {
  return db.transaction('rw', db.outbox, async () => {
    const current = await db.outbox.get(id)
    if (!current || current.status !== 'pending') return null
    if (Date.now() - current.createdAt > MAX_OP_AGE) {
      // Too old to send safely: the person sees it and can only discard it.
      await db.outbox.put({
        ...current,
        status: 'error',
        error: 'expired',
        rev: current.rev + 1,
        updatedAt: Date.now(),
      })
      return null
    }
    if (!ignoreBackoff && current.nextAttemptAt > Date.now()) return { wait: true }
    const op: OutboxOp = {
      ...current,
      status: 'syncing',
      attempts: current.attempts + 1,
      updatedAt: Date.now(),
    }
    await db.outbox.put(op)
    return { op }
  })
}

/** Applies the result only if the row is still the version that was sent. */
async function settle(db: UserDb, sent: OutboxOp, change: Partial<OutboxOp> | 'delete') {
  return db.transaction('rw', db.outbox, async () => {
    const current = await db.outbox.get(sent.id)
    if (!current || current.rev !== sent.rev || current.status !== 'syncing') return false
    if (change === 'delete') await db.outbox.delete(sent.id)
    else await db.outbox.put({ ...current, ...change, updatedAt: Date.now() })
    return true
  })
}

/**
 * Sends waiting changes in order. Stops at the first connection problem (and waits with growing
 * pauses); a conflict or a rejected change is kept for the person to decide and the rest go on.
 * Only ever sends with the same person's live session, checked before every change.
 */
export async function syncOutbox(
  db: UserDb,
  userId: string,
  qc: QueryClient,
  opts: { ignoreBackoff?: boolean } = {},
): Promise<void> {
  if (!navigator.onLine) return
  await exclusive(`kitchflow-sync-${userId}`, async () => {
    // Inside the lock no other pass is delivering: a "sending" row was left by a closed tab.
    await recoverInterrupted(db)
    const ids = (await db.outbox.orderBy('createdAt').toArray())
      .filter((o) => o.userId === userId && o.status === 'pending')
      .map((o) => o.id)
    for (const id of ids) {
      // The account may change while a long queue is sent: never deliver with another session.
      const { data } = await supabase.auth.getSession()
      const session = data.session
      if (session?.user.id !== userId) return
      const claimed = await claim(db, id, opts.ignoreBackoff ?? false)
      if (!claimed) continue
      if ('wait' in claimed) break
      const sent = claimed.op
      try {
        // Bound to the checked person's token: a switch of account meanwhile cannot change who
        // the request is sent as.
        await EXECUTORS[sent.kind](sent, session.access_token)
        await settle(db, sent, 'delete')
        for (const key of sent.keys) void qc.invalidateQueries({ queryKey: key })
      } catch (error) {
        const { outcome, code } =
          error instanceof ConflictError
            ? { outcome: 'conflict' as const, code: 'conflict' }
            : classify(error)
        await settle(db, sent, {
          status: outcome === 'retry' ? 'pending' : outcome,
          nextAttemptAt: outcome === 'retry' ? Date.now() + backoff(sent.attempts) : 0,
          error: outcome === 'retry' ? null : code,
        })
        if (outcome === 'retry') break
        for (const key of sent.keys) void qc.invalidateQueries({ queryKey: key })
      }
    }
  })
}

/** A change left "sending" (closed tab, crash) is waiting again; it may already be on the server. */
export async function recoverInterrupted(db: UserDb): Promise<void> {
  await db.outbox.toCollection().modify((o) => {
    if (o.status === 'syncing') {
      o.status = 'pending'
      o.rev += 1
    }
  })
}
