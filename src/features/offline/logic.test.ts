import { describe, expect, it } from 'vitest'
import {
  backoff,
  classify,
  isNetworkError,
  planEnqueue,
  sig,
  withoutReference,
  type NewOp,
  type OutboxOp,
} from './logic'

let n = 0
const ctx = { userId: 'u1', now: 1_000, newId: () => `new-${++n}` }

const quick = (
  status: 'ok' | 'low' | 'out',
  base: 'ok' | 'low' | 'out',
  version: number,
): NewOp => ({
  restaurantId: 'r1',
  kind: 'quick_status',
  entity: 'product:p1',
  label: 'Tomate',
  detail: null,
  link: '/inventory/p/p1',
  payload: { productId: 'p1', status, expectedVersion: version },
  sig: sig(status),
  baseSig: sig(base),
  keys: [['inventory', 'r1']],
})

const stored = (next: NewOp, extra: Partial<OutboxOp> = {}): OutboxOp =>
  ({ ...planEnqueue(undefined, { ...next, id: 'op-1' }, ctx).put!, ...extra }) as OutboxOp

describe('planEnqueue', () => {
  it('adds a first change with the server reference the person saw', () => {
    const plan = planEnqueue(undefined, { ...quick('low', 'ok', 7), id: 'op-1' }, ctx)
    expect(plan.remove).toEqual([])
    expect(plan.put).toMatchObject({
      id: 'op-1',
      userId: 'u1',
      status: 'pending',
      attempts: 0,
      payload: { status: 'low', expectedVersion: 7 },
    })
  })

  it('a second change replaces the waiting one but keeps the ORIGINAL reference', () => {
    const first = stored(quick('low', 'ok', 7))
    // The screen showed "low" (pending) and the cache may be newer: the base must not move.
    const plan = planEnqueue(first, quick('out', 'low', 9), ctx)
    expect(plan.remove).toEqual([])
    expect(plan.put).toMatchObject({
      id: 'op-1',
      createdAt: first.createdAt,
      baseSig: sig('ok'),
      payload: { status: 'out', expectedVersion: 7 },
    })
  })

  it('going back to how it was before anything was sent removes the change', () => {
    const first = stored(quick('low', 'ok', 7))
    expect(planEnqueue(first, quick('ok', 'low', 7), ctx)).toEqual({ remove: ['op-1'], put: null })
  })

  it('never reuses an id that may already have reached the server', () => {
    const tried = stored(quick('low', 'ok', 7), { attempts: 1 })
    const plan = planEnqueue(tried, quick('ok', 'low', 7), ctx)
    // Not dropped (it may have been applied): replaced by a new operation, same reference.
    expect(plan.remove).toEqual(['op-1'])
    expect(plan.put?.id).toMatch(/^new-/)
    expect(plan.put).toMatchObject({ payload: { status: 'ok', expectedVersion: 7 } })

    const sending = stored(quick('low', 'ok', 7), { status: 'syncing' })
    expect(planEnqueue(sending, quick('out', 'low', 7), ctx).put?.id).toMatch(/^new-/)
  })

  it('a change whose online response was lost is queued as possibly sent', () => {
    // Same id as the request that may have arrived (the server deduplicates by it)…
    const lost = planEnqueue(
      undefined,
      { ...quick('low', 'ok', 7), id: 'op-9' },
      {
        ...ctx,
        attempted: true,
      },
    ).put!
    expect(lost).toMatchObject({ id: 'op-9', attempts: 1 })
    // …and going back afterwards is a new change, never "nothing happened".
    const back = planEnqueue(lost, { ...quick('ok', 'low', 7), id: 'op-10' }, ctx)
    expect(back.remove).toEqual(['op-9'])
    expect(back.put).toMatchObject({ id: 'op-10', payload: { status: 'ok', expectedVersion: 7 } })
  })

  it('an edit of a possibly-sent change stays uncertain: going back is never "nothing happened"', () => {
    // ok → low (sent, answer lost) → out → ok: the server may still be at "low".
    const lost = planEnqueue(
      undefined,
      { ...quick('low', 'ok', 7), id: 'op-a' },
      {
        ...ctx,
        attempted: true,
      },
    ).put!
    const out = planEnqueue(lost, { ...quick('out', 'low', 7), id: 'op-b' }, ctx).put!
    expect(out).toMatchObject({ id: 'op-b', attempts: 0, inherited: true })
    const back = planEnqueue(out, { ...quick('ok', 'out', 7), id: 'op-c' }, ctx)
    expect(back.put).toMatchObject({ id: 'op-c', inherited: true, payload: { status: 'ok' } })
    expect(back.remove).toEqual(['op-b'])
  })

  it('an edit in place bumps the local revision', () => {
    const first = stored(quick('low', 'ok', 7))
    expect(planEnqueue(first, quick('out', 'low', 7), ctx).put).toMatchObject({
      id: 'op-1',
      rev: first.rev + 1,
    })
  })

  it('acting on the current state supersedes a conflict or a rejected change', () => {
    const conflict = stored(quick('low', 'ok', 7), { status: 'conflict', error: 'conflict' })
    const plan = planEnqueue(conflict, { ...quick('out', 'ok', 9), id: 'op-2' }, ctx)
    expect(plan.remove).toEqual(['op-1'])
    expect(plan.put).toMatchObject({
      id: 'op-2',
      payload: { expectedVersion: 9 },
      status: 'pending',
    })
  })

  it('keeps the reference of checklist and prep changes too', () => {
    const run: NewOp = {
      restaurantId: 'r1',
      kind: 'run_item',
      entity: 'run_item:i1',
      label: 'Luces',
      detail: null,
      link: '/checklists/run/x',
      payload: {
        itemId: 'i1',
        runId: 'x',
        done: true,
        valueNumber: null,
        valueText: null,
        result: null,
        issueNote: null,
        expectedRevision: 3,
      },
      sig: sig(true),
      baseSig: sig(false),
      keys: [],
    }
    const first = stored(run, { attempts: 1 })
    const plan = planEnqueue(
      first,
      { ...run, payload: { ...run.payload, done: false, expectedRevision: 5 } },
      ctx,
    )
    expect(plan.put?.payload).toMatchObject({ done: false, expectedRevision: 3 })
  })
})

describe('withoutReference ("apply my change")', () => {
  it('drops only the concurrency reference and makes it pending again', () => {
    const op = stored(quick('low', 'ok', 7), { status: 'conflict', error: 'conflict', attempts: 2 })
    expect(withoutReference(op)).toMatchObject({
      id: 'op-1',
      status: 'pending',
      rev: op.rev + 1,
      error: null,
      payload: { status: 'low', expectedVersion: null },
    })
  })
})

describe('classify', () => {
  it('connection problems are retried later', () => {
    expect(classify(new TypeError('Failed to fetch'))).toEqual({
      outcome: 'retry',
      code: 'network',
    })
    expect(classify({ code: '', message: 'TypeError: Load failed' }).outcome).toBe('retry')
    expect(classify({ code: 'PGRST303', message: 'JWT expired' })).toEqual({
      outcome: 'retry',
      code: 'auth',
    })
  })

  it('a newer change by someone else is a conflict for the person to decide', () => {
    expect(classify({ code: '40001', message: 'stale_version' })).toEqual({
      outcome: 'conflict',
      code: 'stale_version',
    })
  })

  it('anything else is an error with a stable code (never raw server text)', () => {
    expect(classify({ code: '42501', message: 'permission denied for function x' })).toEqual({
      outcome: 'error',
      code: 'forbidden',
    })
    expect(classify({ code: '22023', message: 'invalid_measured_at' })).toEqual({
      outcome: 'error',
      code: 'invalid_measured_at',
    })
    expect(classify({ code: 'XX000', message: 'Something odd happened' }).code).toBe('unknown')
  })

  it('a validation error is not mistaken for a connection problem', () => {
    expect(isNetworkError({ code: '22023', message: 'invalid_value' })).toBe(false)
  })
})

describe('backoff', () => {
  it('grows and is capped at 5 minutes', () => {
    expect(backoff(1)).toBe(2_000)
    expect(backoff(2)).toBe(4_000)
    expect(backoff(4)).toBe(16_000)
    expect(backoff(30)).toBe(300_000)
  })
})
