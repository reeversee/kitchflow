import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { createTestDb, expectPgError, type TestDb } from './helpers/db'

let db: TestDb
let a: { restaurantId: string; ownerId: string }
let chef: { userId: string }
let cook: { userId: string }
let cook2: { userId: string }
let fridge: string

const record = (userId: string, op: string, value: number, measuredAt: string | null) =>
  db
    .user(userId)
    .query<{ r: { id: string; replayed: boolean } }>(
      'select public.record_temperature($1, $2, $3, null, null, $4) as r',
      [fridge, value, op, measuredAt],
    )
    .then((rows) => rows[0]!.r)

const isoAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()

beforeAll(async () => {
  db = await createTestDb()
  a = await db.createRestaurant('Restaurante A', 'o-owner@test.local')
  chef = await db.addMember(a.restaurantId, 'o-chef@test.local', 'head_chef')
  cook = await db.addMember(a.restaurantId, 'o-cook@test.local', 'cook')
  cook2 = await db.addMember(a.restaurantId, 'o-cook2@test.local', 'cook')
  fridge = (
    await db.admin<{ id: string }>(
      `insert into public.haccp_equipment (restaurant_id, name, max_temp) values ($1, 'Cámara', 4) returning id`,
      [a.restaurantId],
    )
  )[0]!.id
})

describe('late deliveries from an offline device', () => {
  it('a reading keeps the time it was taken; the server time still shows it arrived late', async () => {
    const op = randomUUID()
    const taken = isoAgo(90)
    const first = await record(cook.userId, op, 3, taken)
    expect(first.replayed).toBe(false)
    // The same delivery again (lost response): same record, nothing new.
    expect(await record(cook.userId, op, 3, taken)).toMatchObject({ id: first.id, replayed: true })
    // Re-delivered with another time (lost online response, retried from the queue): the first one.
    expect(await record(cook.userId, op, 3, isoAgo(30))).toMatchObject({
      id: first.id,
      replayed: true,
    })
    // Same id with another value is a different reading: refused, never reported as saved.
    await expectPgError(record(cook.userId, op, 4, taken), 'operation_conflict')
    const [row] = await db.admin<{ late: boolean; measured: string }>(
      `select created_at - measured_at > interval '80 minutes' as late, measured_at::text as measured
       from public.temperature_records where id = $1`,
      [first.id],
    )
    expect(row!.late).toBe(true)
    expect(new Date(row!.measured).getTime()).toBe(new Date(taken).getTime())
    // Never from the future, never older than a day.
    await expectPgError(
      record(cook.userId, randomUUID(), 3, new Date(Date.now() + 10 * 60_000).toISOString()),
      'invalid_measured_at',
    )
    await expectPgError(
      record(cook.userId, randomUUID(), 3, isoAgo(25 * 60)),
      'invalid_measured_at',
    )
    // Online calls (no time given) are stamped by the server as before.
    const online = await record(cook.userId, randomUUID(), 3, null)
    const [now] = await db.admin<{ fresh: boolean }>(
      `select now() - measured_at < interval '1 minute' as fresh from public.temperature_records where id = $1`,
      [online.id],
    )
    expect(now!.fresh).toBe(true)
  })

  it('checklist answers: a lost response retried later is a no-op, never a revert (A→B→A)', async () => {
    const [tpl] = await db
      .user(chef.userId)
      .query<{ id: string }>(
        `insert into public.checklist_templates (restaurant_id, name, kind) values ($1, 'Apertura', 'opening') returning id`,
        [a.restaurantId],
      )
    await db.user(chef.userId).query(
      `insert into public.checklist_template_items (restaurant_id, template_id, position, text, response_type)
       values ($1, $2, 0, 'Luces', 'check'), ($1, $2, 1, 'Cámara', 'number')`,
      [a.restaurantId, tpl!.id],
    )
    await db.user(cook.userId).query('select public.ensure_today($1)', [a.restaurantId])
    const items = await db.admin<{ id: string }>(
      `select i.id from public.checklist_run_items i join public.checklist_runs r on r.id = i.run_id
       where r.template_id = $1 order by i.position`,
      [tpl!.id],
    )
    const [lights, temp] = items
    const answer = (
      userId: string,
      itemId: string,
      done: boolean,
      num: number | null,
      op: string | null,
      expected: number | null,
    ) =>
      db
        .user(userId)
        .query<{ r: { remaining: number; replayed: boolean; revision: number } }>(
          'select public.set_run_item($1, $2, $3, null, null, null, $4, $5) as r',
          [itemId, done, num, op, expected],
        )
        .then((rows) => rows[0]!.r)
    const state = async (itemId: string) =>
      (
        await db.admin<{ done: boolean; revision: number }>(
          'select done, revision from public.checklist_run_items where id = $1',
          [itemId],
        )
      )[0]!

    expect(await state(lights!.id)).toEqual({ done: false, revision: 0 })
    // The cook ticks it (revision 0 seen); the response is lost.
    const tick = randomUUID()
    // The answer tells the app the new revision (its reference for the next change).
    expect(await answer(cook.userId, lights!.id, true, null, tick, 0)).toMatchObject({
      replayed: false,
      revision: 1,
    })
    expect(await state(lights!.id)).toEqual({ done: true, revision: 1 })
    // Meanwhile another cook unticks it: the item looks exactly like before (A → B → A)…
    await answer(cook2.userId, lights!.id, false, null, randomUUID(), 1)
    expect(await state(lights!.id)).toEqual({ done: false, revision: 2 })
    // …but the queued retry of the first tick is recognised and changes nothing.
    expect((await answer(cook.userId, lights!.id, true, null, tick, 0)).replayed).toBe(true)
    expect(await state(lights!.id)).toEqual({ done: false, revision: 2 })
    // A new change made on what the device saw earlier is a conflict for the person.
    await expectPgError(
      answer(cook.userId, lights!.id, true, null, randomUUID(), 0),
      'stale_version',
    )
    // An id is one operation: other content, or someone else, is refused (never "saved").
    await expectPgError(answer(cook.userId, lights!.id, false, null, tick, 2), 'operation_conflict')
    await expectPgError(answer(cook2.userId, lights!.id, true, null, tick, 0), 'operation_conflict')

    // A different value is a change (revision moves); the same answer again is not.
    await answer(cook.userId, temp!.id, true, 3, randomUUID(), 0)
    await expectPgError(answer(cook2.userId, temp!.id, true, 5, randomUUID(), 0), 'stale_version')
    await answer(cook2.userId, temp!.id, true, 5, randomUUID(), 1)
    expect(await state(temp!.id)).toEqual({ done: true, revision: 2 })
    // Online calls without the new parameters behave as before.
    await db.user(cook2.userId).query('select public.set_run_item($1, true, 6)', [temp!.id])
    expect((await state(temp!.id)).revision).toBe(3)
    // Nobody writes the revision directly.
    await db.admin('update public.checklist_run_items set revision = 0 where id = $1', [temp!.id])
    expect((await state(temp!.id)).revision).toBe(3)
  })

  it('prep progress: replays are no-ops, any change meanwhile (even of the reason) is a conflict', async () => {
    const [task] = await db.admin<{ id: string }>(
      `insert into public.prep_tasks (restaurant_id, task_date, name, quantity_target)
       values ($1, current_date, 'Sofrito', 4) returning id`,
      [a.restaurantId],
    )
    const progress = (
      userId: string,
      status: string,
      qty: number | null,
      reason: string | null,
      op: string | null,
      expected: number | null,
    ) =>
      db
        .user(userId)
        .query('select public.set_prep_progress($1, $2, $3, $4, $5, $6)', [
          task!.id,
          status,
          qty,
          reason,
          op,
          expected,
        ])
    const row = async () =>
      (
        await db.admin<{ status: string; q: number; revision: number; reason: string | null }>(
          `select status, quantity_done::float8 as q, revision, block_reason as reason
           from public.prep_tasks where id = $1`,
          [task!.id],
        )
      )[0]!

    const start = randomUUID()
    await progress(cook.userId, 'in_progress', 2, null, start, 0)
    await progress(cook.userId, 'in_progress', 2, null, start, 0) // retry: no-op
    expect(await row()).toMatchObject({ status: 'in_progress', q: 2, revision: 1 })
    await expectPgError(progress(cook2.userId, 'done', 4, null, randomUUID(), 0), 'stale_version')
    await expectPgError(progress(cook.userId, 'done', 4, null, start, 1), 'operation_conflict')

    // Blocked for one reason, then for another: the same status, still a change.
    await progress(cook.userId, 'blocked', null, 'Falta cebolla', randomUUID(), 1)
    await progress(cook2.userId, 'blocked', null, 'Falta aceite', randomUUID(), 2)
    await expectPgError(
      progress(cook.userId, 'in_progress', 3, null, randomUUID(), 2),
      'stale_version',
    )
    await progress(cook.userId, 'done', 4, null, randomUUID(), 3)
    expect(await row()).toMatchObject({ status: 'done', q: 4, revision: 4, reason: null })

    // A head chef editing the plan does not move the revision, and cannot set it.
    await db
      .user(chef.userId)
      .query("update public.prep_tasks set name = 'Sofrito base' where id = $1", [task!.id])
    expect((await row()).revision).toBe(4)
    await expectPgError(
      db
        .user(chef.userId)
        .query('update public.prep_tasks set revision = 0 where id = $1', [task!.id]),
      'permission denied',
    )
  })
})
