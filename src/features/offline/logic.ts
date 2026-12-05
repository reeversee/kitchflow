/**
 * Offline outbox: pure rules (no IndexedDB, no network) so they can be unit-tested.
 *
 * A queued operation is the user's intent plus the state of the server they saw when they made it
 * (`base`). The server checks that reference when the operation finally arrives, so a late change
 * never silently overwrites someone else's newer one (no blind last-write-wins).
 */
import { isAuthRetryableFetchError } from '@supabase/supabase-js'
import type { WasteDraft } from '@/features/waste/api'

export type OpKind = 'quick_status' | 'run_item' | 'prep_progress' | 'temperature' | 'waste'
export type OpStatus = 'pending' | 'syncing' | 'conflict' | 'error'

export interface OpPayloads {
  quick_status: {
    productId: string
    status: 'ok' | 'low' | 'out' | 'unknown'
    /** stock_version the person saw; null = apply regardless (chosen explicitly). */
    expectedVersion: number | null
  }
  run_item: {
    itemId: string
    runId: string
    done: boolean
    valueNumber: number | null
    valueText: string | null
    result: 'ok' | 'fail' | null
    issueNote: string | null
    /** Revision of the item the person saw; null = apply regardless (chosen explicitly). */
    expectedRevision: number | null
  }
  prep_progress: {
    taskId: string
    status: 'pending' | 'in_progress' | 'done' | 'blocked' | 'cancelled'
    quantityDone: number | null
    blockReason: string | null
    /** Revision of the task the person saw; null = apply regardless (chosen explicitly). */
    expectedRevision: number | null
  }
  temperature: {
    equipmentId: string
    value: number
    notes: string | null
    action: string | null
    /** When the reading was taken on the device (kept by the server, up to 24 h late). */
    measuredAt: string
  }
  waste: { draft: WasteDraft }
}

export interface OutboxOp<K extends OpKind = OpKind> {
  /** Operation id: also the idempotency key sent to the server. */
  id: string
  userId: string
  restaurantId: string
  kind: K
  /** What the change is about (e.g. `product:<id>`); one queued change per entity. */
  entity: string
  /** Human label shown in the sync list (product, step, equipment…). */
  label: string
  /** Data-only detail for the list (e.g. "3,5 °C", "2 kg"), already formatted. */
  detail: string | null
  /** Where the item lives in the app. */
  link: string
  payload: OpPayloads[K]
  /** Signature of the desired state and of the server state it was based on. */
  sig: string
  baseSig: string
  /** Query keys to refresh once the server has it. */
  keys: (readonly unknown[])[]
  createdAt: number
  updatedAt: number
  status: OpStatus
  /**
   * Local revision of this row: bumped whenever it changes, so a delivery only acknowledges the
   * exact version it sent.
   */
  rev: number
  /** Deliveries started of this operation. */
  attempts: number
  /**
   * An earlier version of this change (replaced by this one) may have reached the server, so
   * going back to the original state is a real change, never "nothing happened".
   */
  inherited: boolean
  nextAttemptAt: number
  /** Stable error code for conflicts and errors (translated in the UI). */
  error: string | null
}

export type NewOp<K extends OpKind = OpKind> = Pick<
  OutboxOp<K>,
  | 'restaurantId'
  | 'kind'
  | 'entity'
  | 'label'
  | 'detail'
  | 'link'
  | 'payload'
  | 'sig'
  | 'baseSig'
  | 'keys'
> & { id?: string }

/** The change (or one it replaced) may already be on the server although no answer came. */
export const mayHaveArrived = (op: Pick<OutboxOp, 'attempts' | 'inherited' | 'status' | 'error'>) =>
  op.inherited || (op.attempts > 0 && (isWaiting(op) || op.error === 'expired'))

/** Changes older than this are not sent any more (the server forgets receipts after 60 days). */
export const MAX_OP_AGE = 21 * 24 * 60 * 60_000

/** Statuses that represent a change still waiting to reach the server. */
export const isWaiting = (op: Pick<OutboxOp, 'status'>) =>
  op.status === 'pending' || op.status === 'syncing'

/**
 * Plans how a new change for an entity combines with the queue.
 *  * Nothing queued for it, or only a conflict/error the person is now superseding by acting on
 *    the current state → add it (and drop the superseded one).
 *  * A change still waiting → replace it, keeping the ORIGINAL server reference (the device has
 *    not seen the server since). If the person went back to how it was and nothing was sent
 *    yet, the change simply disappears.
 * A new id is used whenever the previous one may already have reached the server.
 */
export function planEnqueue(
  existing: OutboxOp | undefined,
  next: NewOp,
  ctx: {
    userId: string
    now: number
    newId: () => string
    /** The change was already sent once (the response was lost): it may be on the server. */
    attempted?: boolean
  },
): { remove: string[]; put: OutboxOp | null } {
  const fresh = (base: Partial<OutboxOp>): OutboxOp => ({
    id: next.id ?? ctx.newId(),
    userId: ctx.userId,
    restaurantId: next.restaurantId,
    kind: next.kind,
    entity: next.entity,
    label: next.label,
    detail: next.detail,
    link: next.link,
    payload: next.payload,
    sig: next.sig,
    baseSig: next.baseSig,
    keys: next.keys,
    createdAt: ctx.now,
    updatedAt: ctx.now,
    status: 'pending',
    rev: 0,
    attempts: ctx.attempted ? 1 : 0,
    inherited: false,
    nextAttemptAt: 0,
    error: null,
    ...base,
  })
  if (!existing || !isWaiting(existing)) {
    return { remove: existing ? [existing.id] : [], put: fresh({}) }
  }
  // Never sent: it can still be changed in place, or dropped if the person went back.
  const untouched =
    existing.attempts === 0 &&
    existing.status === 'pending' &&
    !existing.inherited &&
    !ctx.attempted
  if (untouched && next.sig === existing.baseSig) return { remove: [existing.id], put: null }
  const merged = fresh({
    // A sent change is never edited in place: the edit is a new operation.
    id: untouched ? existing.id : (next.id ?? ctx.newId()),
    rev: untouched ? existing.rev + 1 : 0,
    inherited: !untouched || existing.inherited,
    createdAt: existing.createdAt,
    baseSig: existing.baseSig,
    payload: keepReference(existing, next),
  })
  return { remove: merged.id === existing.id ? [] : [existing.id], put: merged }
}

/** The replacement carries the new desired state but the first change's server reference. */
function keepReference(existing: OutboxOp, next: NewOp): OpPayloads[OpKind] {
  const a = existing.payload as Record<string, unknown>
  const b = { ...(next.payload as Record<string, unknown>) }
  for (const k of ['expectedVersion', 'expectedRevision']) if (k in a) b[k] = a[k]
  return b as unknown as OpPayloads[OpKind]
}

/** The same change without its concurrency reference ("apply anyway", chosen by the person). */
export function withoutReference(op: OutboxOp): OutboxOp {
  const p = { ...(op.payload as Record<string, unknown>) }
  if ('expectedVersion' in p) p.expectedVersion = null
  if ('expectedRevision' in p) p.expectedRevision = null
  return {
    ...op,
    payload: p as unknown as OpPayloads[OpKind],
    status: 'pending',
    rev: op.rev + 1,
    nextAttemptAt: 0,
    error: null,
  }
}

export type Outcome = 'retry' | 'conflict' | 'error'

/** Codes that mean "someone else changed it meanwhile". */
const CONFLICT = new Set(['stale_version', 'conflict'])
/** PostgREST JWT problems: the session refreshes by itself, try again later. */
const AUTH = new Set(['PGRST301', 'PGRST302', 'PGRST303'])

export function errorCode(error: unknown): string {
  if (error && typeof error === 'object') {
    const e = error as { message?: unknown; code?: unknown }
    if (typeof e.message === 'string' && /^[a-z_]+$/.test(e.message)) return e.message
    if (e.code === '42501') return 'forbidden'
  }
  return 'unknown'
}

export function isNetworkError(error: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true
  if (error instanceof TypeError) return true
  if (isAuthRetryableFetchError(error)) return true
  if (!error || typeof error !== 'object') return false
  const e = error as { message?: unknown; code?: unknown; name?: unknown }
  const message = typeof e.message === 'string' ? e.message : ''
  // postgrest-js turns a failed fetch into { code: '', message: 'TypeError: Failed to fetch' }
  // (Safari: "Load failed", Firefox: "NetworkError…").
  return (
    (e.code === '' || e.code === undefined) &&
    /failed to fetch|load failed|networkerror|network request failed|fetcherror|aborterror|timeout/i.test(
      `${String(e.name ?? '')} ${message}`,
    )
  )
}

export function classify(error: unknown): { outcome: Outcome; code: string } {
  if (isNetworkError(error)) return { outcome: 'retry', code: 'network' }
  const code = (error as { code?: unknown } | null)?.code
  if (typeof code === 'string' && AUTH.has(code)) return { outcome: 'retry', code: 'auth' }
  const c = errorCode(error)
  if (CONFLICT.has(c)) return { outcome: 'conflict', code: c }
  return { outcome: 'error', code: c }
}

/** 2 s, 4 s, 8 s… up to 5 minutes. */
export const backoff = (attempts: number) =>
  Math.min(2_000 * 2 ** Math.max(0, attempts - 1), 300_000)

/** Signature helper: stable text for a desired/observed state. */
export const sig = (...parts: unknown[]) => JSON.stringify(parts)
