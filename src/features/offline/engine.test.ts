import 'fake-indexeddb/auto'
import { QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { deleteUserDb, userDb, type UserDb } from './db'
import { discardOp, enqueue, failedFor, retryOp, supersede, syncOutbox } from './engine'
import { mayHaveArrived, sig, type NewOp } from './logic'

type Rpc = (...args: unknown[]) => Promise<unknown>
const api = vi.hoisted(() => ({
  setQuickStatus: vi.fn<Rpc>(),
  recordTemperature: vi.fn<Rpc>(),
  setRunItem: vi.fn<Rpc>(),
  setPrepProgress: vi.fn<Rpc>(),
  recordWaste: vi.fn<Rpc>(),
  session: { user: { id: 'u1' }, access_token: 't-u1' } as {
    user: { id: string }
    access_token: string
  } | null,
}))
vi.mock('@/features/inventory/api', () => ({ setQuickStatus: api.setQuickStatus }))
vi.mock('@/features/haccp/api', () => ({ recordTemperature: api.recordTemperature }))
vi.mock('@/features/operations/api', () => ({
  setRunItem: api.setRunItem,
  setPrepProgress: api.setPrepProgress,
}))
vi.mock('@/features/waste/api', () => ({ recordWaste: api.recordWaste }))
vi.mock('@/lib/supabase', () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: api.session } }) } },
}))

const reading = (id: string, value: number): NewOp => ({
  id,
  restaurantId: 'r1',
  kind: 'temperature',
  entity: `temperature:${id}`,
  label: 'Cámara',
  detail: `${value} °C`,
  link: '/haccp',
  payload: {
    equipmentId: 'e1',
    value,
    notes: null,
    action: null,
    measuredAt: '2026-12-05T08:00:00Z',
  },
  sig: sig(value),
  baseSig: sig(null),
  keys: [['haccp', 'r1']],
})

const quick = (status: 'low' | 'out', version: number): NewOp => ({
  restaurantId: 'r1',
  kind: 'quick_status',
  entity: 'product:p1',
  label: 'Tomate',
  detail: null,
  link: '/inventory/p/p1',
  payload: { productId: 'p1', status, expectedVersion: version },
  sig: sig(status),
  baseSig: sig('ok'),
  keys: [['inventory', 'r1']],
})

let db: UserDb
let qc: QueryClient

beforeEach(async () => {
  for (const fn of Object.values(api)) if (typeof fn === 'function') fn.mockReset()
  api.session = { user: { id: 'u1' }, access_token: 't-u1' }
  db = (await userDb('u1'))!
  qc = new QueryClient()
})
afterEach(async () => {
  await deleteUserDb('u1')
})

describe('outbox delivery', () => {
  it('sends in order with the same operation id, then forgets it and refreshes the data', async () => {
    await enqueue(db, 'u1', reading('a', 3))
    await enqueue(db, 'u1', reading('b', 4))
    api.recordTemperature.mockResolvedValue({ id: 'x', in_range: true, replayed: false })
    const invalidate = vi.spyOn(qc, 'invalidateQueries')

    await syncOutbox(db, 'u1', qc)

    expect(api.recordTemperature.mock.calls.map((c) => c[0])).toEqual([
      expect.objectContaining({ operationId: 'a', value: 3, measuredAt: '2026-12-05T08:00:00Z' }),
      expect.objectContaining({ operationId: 'b', value: 4 }),
    ])
    expect(await db.outbox.count()).toBe(0)
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['haccp', 'r1'] })
  })

  it('stops at a connection problem and waits longer each time', async () => {
    await enqueue(db, 'u1', reading('a', 3))
    await enqueue(db, 'u1', reading('b', 4))
    api.recordTemperature.mockRejectedValueOnce(new TypeError('Failed to fetch'))

    await syncOutbox(db, 'u1', qc)

    expect(api.recordTemperature).toHaveBeenCalledTimes(1)
    const a = await db.outbox.get('a')
    expect(a).toMatchObject({ status: 'pending', attempts: 1, error: null })
    expect(a!.nextAttemptAt).toBeGreaterThan(Date.now())
    // Within the pause nothing is sent; when the connection comes back it is.
    await syncOutbox(db, 'u1', qc)
    expect(api.recordTemperature).toHaveBeenCalledTimes(1)
    api.recordTemperature.mockResolvedValue({ id: 'x', in_range: true, replayed: true })
    await syncOutbox(db, 'u1', qc, { ignoreBackoff: true })
    expect(await db.outbox.count()).toBe(0)
  })

  it('keeps a conflict for the person and goes on with the rest', async () => {
    await enqueue(db, 'u1', quick('low', 7))
    await enqueue(db, 'u1', reading('b', 4))
    api.setQuickStatus.mockResolvedValue({ conflict: true, status: 'out', stock_version: 8 })
    api.recordTemperature.mockResolvedValue({ id: 'x', in_range: true, replayed: false })

    await syncOutbox(db, 'u1', qc)

    const [left] = await db.outbox.toArray()
    expect(left).toMatchObject({ kind: 'quick_status', status: 'conflict', error: 'conflict' })
    expect(api.setQuickStatus).toHaveBeenCalledWith(expect.objectContaining({ expectedVersion: 7 }))
    expect(api.recordTemperature).toHaveBeenCalledTimes(1)

    // "Apply my change": sent again without the reference.
    api.setQuickStatus.mockResolvedValue({ conflict: false, status: 'low', stock_version: 9 })
    await retryOp(db, left!.id, true)
    await syncOutbox(db, 'u1', qc)
    expect(api.setQuickStatus).toHaveBeenLastCalledWith(
      expect.not.objectContaining({ expectedVersion: expect.anything() }),
    )
    expect(await db.outbox.count()).toBe(0)
  })

  it('a rejected change keeps a stable reason and is not retried by itself', async () => {
    await enqueue(db, 'u1', reading('a', 3))
    api.recordTemperature.mockRejectedValue({ code: '22023', message: 'invalid_measured_at' })
    await syncOutbox(db, 'u1', qc)
    await syncOutbox(db, 'u1', qc, { ignoreBackoff: true })
    expect(api.recordTemperature).toHaveBeenCalledTimes(1)
    expect(await db.outbox.get('a')).toMatchObject({
      status: 'error',
      error: 'invalid_measured_at',
    })
  })

  it("never sends with someone else's session (or none)", async () => {
    await enqueue(db, 'u1', reading('a', 3))
    api.session = { user: { id: 'u2' }, access_token: 't-u2' }
    await syncOutbox(db, 'u1', qc)
    api.session = null
    await syncOutbox(db, 'u1', qc)
    expect(api.recordTemperature).not.toHaveBeenCalled()
    expect(await db.outbox.get('a')).toMatchObject({ status: 'pending', attempts: 0 })
  })

  it('checks the session before every change (the account may change mid-queue)', async () => {
    await enqueue(db, 'u1', reading('a', 3))
    await enqueue(db, 'u1', reading('b', 4))
    api.recordTemperature.mockImplementationOnce(async () => {
      api.session = { user: { id: 'u2' }, access_token: 't-u2' }
      return { id: 'x', in_range: true, replayed: false }
    })
    await syncOutbox(db, 'u1', qc)
    expect(api.recordTemperature).toHaveBeenCalledTimes(1)
    // Sent with the checked person's own token, not whatever the client holds.
    expect(api.recordTemperature).toHaveBeenCalledWith(
      expect.objectContaining({ operationId: 'a', accessToken: 't-u1' }),
    )
    expect(await db.outbox.get('b')).toMatchObject({ status: 'pending', attempts: 0 })
  })

  it('an edit made while a change is being sent is kept, never acknowledged by mistake', async () => {
    await enqueue(db, 'u1', quick('low', 7))
    const [sent] = await db.outbox.toArray()
    api.setQuickStatus.mockImplementationOnce(async () => {
      // The person taps again while the first change travels: a new operation, same reference.
      await enqueue(db, 'u1', quick('out', 7))
      return { conflict: false, status: 'low', stock_version: 8 }
    })
    await syncOutbox(db, 'u1', qc)
    // The first delivery's success did not delete the newer edit.
    const [left] = await db.outbox.toArray()
    expect(left).toMatchObject({
      status: 'pending',
      payload: { status: 'out', expectedVersion: 7 },
    })
    expect(left!.id).not.toBe(sent!.id)
    api.setQuickStatus.mockResolvedValueOnce({ conflict: false, status: 'out', stock_version: 9 })
    await syncOutbox(db, 'u1', qc)
    expect(api.setQuickStatus).toHaveBeenLastCalledWith(
      expect.objectContaining({ operationId: left!.id, status: 'out' }),
    )
    expect(await db.outbox.count()).toBe(0)
  })

  it('a change being sent cannot be discarded; one left "sending" by a closed tab is sent again', async () => {
    await enqueue(db, 'u1', reading('a', 3))
    await db.outbox.update('a', { status: 'syncing', attempts: 1 })
    const seen = { rev: 0, mayHaveArrived: true }
    expect(await discardOp(db, 'a', seen)).toBe('sending')
    api.recordTemperature.mockResolvedValue({ id: 'x', in_range: true, replayed: true })
    await syncOutbox(db, 'u1', qc)
    expect(api.recordTemperature).toHaveBeenCalledWith(
      expect.objectContaining({ operationId: 'a' }),
    )
    expect(await db.outbox.count()).toBe(0)
  })

  it('discarding asks again if the change was sent meanwhile', async () => {
    await enqueue(db, 'u1', reading('a', 3))
    const seen = { rev: 0, mayHaveArrived: false }
    // A delivery starts and its answer is lost: now it may be on the server.
    api.recordTemperature.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await syncOutbox(db, 'u1', qc)
    expect(await discardOp(db, 'a', seen)).toBe('changed')
    const now = (await db.outbox.get('a'))!
    expect(await discardOp(db, 'a', { rev: now.rev, mayHaveArrived: true })).toBe('done')
  })

  it('changes older than 3 weeks are not sent and cannot be retried', async () => {
    await enqueue(db, 'u1', reading('a', 3))
    await db.outbox.update('a', { createdAt: Date.now() - 22 * 24 * 60 * 60_000 })
    await syncOutbox(db, 'u1', qc)
    expect(api.recordTemperature).not.toHaveBeenCalled()
    expect(await db.outbox.get('a')).toMatchObject({ status: 'error', error: 'expired' })
    // One that was already tried keeps warning that it may be on the server.
    await db.outbox.update('a', { attempts: 1 })
    expect(mayHaveArrived((await db.outbox.get('a'))!)).toBe(true)
    await retryOp(db, 'a', false)
    expect(await db.outbox.get('a')).toMatchObject({ status: 'error', error: 'expired' })
  })

  it('an online change supersedes only the failed versions the person saw', async () => {
    await enqueue(db, 'u1', quick('low', 7))
    const [op] = await db.outbox.toArray()
    await db.outbox.update(op!.id, { status: 'conflict', error: 'conflict' })
    const seen = await failedFor(db, 'product:p1')
    // Another tab retries it meanwhile: that retry is not deleted.
    await retryOp(db, op!.id, true)
    await supersede(db, seen)
    expect(await db.outbox.get(op!.id)).toMatchObject({ status: 'pending' })
    // Without interference, the failed change is superseded.
    await db.outbox.update(op!.id, { status: 'error', error: 'unknown' })
    await supersede(db, await failedFor(db, 'product:p1'))
    expect(await db.outbox.count()).toBe(0)
  })

  it('local data is per person and removed on sign-out', async () => {
    await enqueue(db, 'u1', reading('a', 3))
    const other = (await userDb('u2'))!
    expect(await other.outbox.count()).toBe(0)
    await deleteUserDb('u2')
    await deleteUserDb('u1')
    db = (await userDb('u1'))!
    expect(await db.outbox.count()).toBe(0)
  })
})
