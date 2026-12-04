import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { createTestDb, expectPgError, type TestDb } from './helpers/db'

let db: TestDb
let a: { restaurantId: string; ownerId: string }
let b: { restaurantId: string; ownerId: string }
let chefA: { userId: string; membershipId: string }
let cookA: { userId: string; membershipId: string }
let cook2A: { userId: string; membershipId: string }
let chefB: { userId: string; membershipId: string }

// 2027-03-01 is a Monday.
const MON = '2027-03-01'
const day = (offset: number, from = MON) => {
  const d = new Date(`${from}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + offset)
  return d.toISOString().slice(0, 10)
}

type Entry = Record<string, unknown> | null
const shift = (start = '08:00', end = '16:00', extra: Record<string, unknown> = {}) => ({
  kind: 'shift',
  start_time: start,
  end_time: end,
  break_minutes: 30,
  ...extra,
})

const set = (
  userId: string,
  target: string,
  date: string,
  entry: Entry,
  expected: number,
  rid = a.restaurantId,
) =>
  db
    .user(userId)
    .query<{ r: number }>('select public.set_schedule_entry($1, $2, $3, $4, $5) as r', [
      rid,
      target,
      date,
      expected,
      entry === null ? null : JSON.stringify(entry),
    ])
    .then((r) => r[0]!.r)

const publish = (userId: string, week: string, rid = a.restaurantId) =>
  db.user(userId).query('select public.publish_schedule_week($1, $2)', [rid, week])

const visible = (userId: string, week: string) =>
  db.user(userId).query<{ user_id: string; work_date: string }>(
    `select user_id, work_date::text as work_date from public.schedule_entries
       where restaurant_id = $1 and week_start = $2 order by work_date, user_id`,
    [a.restaurantId, week],
  )

const minutes = async (
  s1: string,
  e1: string,
  s2: string | null = null,
  e2: string | null = null,
) =>
  (
    await db.admin<{ m: number | null }>(
      'select private.shift_minutes($1::time, $2::time, $3::time, $4::time) as m',
      [s1, e1, s2, e2],
    )
  )[0]!.m

beforeAll(async () => {
  db = await createTestDb()
  a = await db.createRestaurant('Restaurante A', 's-owner-a@test.local')
  b = await db.createRestaurant('Restaurante B', 's-owner-b@test.local')
  chefA = await db.addMember(a.restaurantId, 's-chef-a@test.local', 'head_chef')
  cookA = await db.addMember(a.restaurantId, 's-cook-a@test.local', 'cook')
  cook2A = await db.addMember(a.restaurantId, 's-cook2-a@test.local', 'cook')
  chefB = await db.addMember(b.restaurantId, 's-chef-b@test.local', 'head_chef')
})

describe('schedules', () => {
  it('shift shapes: split, past midnight, never overlapping or longer than a day', async () => {
    expect(await minutes('08:00', '16:00')).toBe(480)
    expect(await minutes('22:00', '02:00')).toBe(240)
    expect(await minutes('11:00', '15:00', '19:00', '23:30')).toBe(510)
    expect(await minutes('18:00', '23:00', '23:30', '01:00')).toBe(390)
    expect(await minutes('08:00', '08:00')).toBeNull()
    expect(await minutes('11:00', '15:00', '14:00', '18:00')).toBeNull()
    expect(await minutes('20:00', '08:00', '09:00', '21:00')).toBeNull()
  })

  it('only leads of the restaurant plan, and only for its active members', async () => {
    const week = day(0)
    await expectPgError(set(cookA.userId, cookA.userId, week, shift(), 0), 'forbidden')
    await expectPgError(set(chefB.userId, cookA.userId, week, shift(), 0), 'forbidden')
    await expectPgError(set(chefA.userId, chefB.userId, week, shift(), 0), 'invalid_member')
    await expectPgError(
      set(chefB.userId, cookA.userId, week, shift(), 0, b.restaurantId),
      'invalid_member',
    )
    await expectPgError(
      set(chefA.userId, cookA.userId, week, shift('08:00', '08:00'), 0),
      'invalid_shift',
    )
    await expectPgError(
      set(chefA.userId, cookA.userId, week, shift('08:00', '09:00', { break_minutes: 60 }), 0),
      'invalid_break',
    )
    await expectPgError(
      set(chefA.userId, cookA.userId, week, shift('08:00', '16:00', { break_minutes: 10.5 }), 0),
      'invalid_break',
    )
    const [templateB] = await db
      .user(chefB.userId)
      .query<{ id: string }>(
        `insert into public.shift_templates (restaurant_id, name, start_time, end_time) values ($1, 'B', '08:00', '16:00') returning id`,
        [b.restaurantId],
      )
    await expectPgError(
      set(
        chefA.userId,
        cookA.userId,
        week,
        shift('08:00', '16:00', { template_id: templateB!.id }),
        0,
      ),
      'invalid_template',
    )
    // Days off carry no times, whatever is sent.
    expect(
      await set(chefA.userId, cookA.userId, day(6), { kind: 'day_off', start_time: '08:00' }, 0),
    ).toBeGreaterThan(0)
    const [off] = await db.admin<{ start_time: string | null }>(
      'select start_time from public.schedule_entries where user_id = $1 and work_date = $2',
      [cookA.userId, day(6)],
    )
    expect(off!.start_time).toBeNull()
  })

  it('drafts are for leads; published weeks follow the visibility setting', async () => {
    const week = day(7)
    await set(chefA.userId, cookA.userId, week, shift(), 0)
    await set(chefA.userId, cook2A.userId, day(1, week), shift('16:00', '00:30'), 0)
    expect(await visible(chefA.userId, week)).toHaveLength(2)
    expect(await visible(cookA.userId, week)).toHaveLength(0)
    const weekRow = (userId: string) =>
      db
        .user(userId)
        .query(
          'select revision from public.schedule_weeks where restaurant_id = $1 and week_start = $2',
          [a.restaurantId, week],
        )
    // Not even the draft's existence or activity is visible to cooks.
    expect(await weekRow(cookA.userId)).toHaveLength(0)
    expect(await weekRow(chefA.userId)).toHaveLength(1)
    await expectPgError(publish(cookA.userId, week), 'forbidden')
    await publish(chefA.userId, week)
    expect(await weekRow(cookA.userId)).toHaveLength(1)
    expect(await visible(cookA.userId, week)).toHaveLength(2)
    expect(await visible(chefB.userId, week)).toHaveLength(0)

    await expectPgError(
      db
        .user(cookA.userId)
        .query('select public.set_schedule_visibility($1, $2)', [a.restaurantId, 'own']),
      'forbidden',
    )
    await db
      .user(chefA.userId)
      .query('select public.set_schedule_visibility($1, $2)', [a.restaurantId, 'own'])
    expect(await visible(cookA.userId, week)).toEqual([{ user_id: cookA.userId, work_date: week }])
    expect(await visible(chefA.userId, week)).toHaveLength(2)
    await db
      .user(a.ownerId)
      .query('select public.set_schedule_visibility($1, $2)', [a.restaurantId, 'team'])
    // No direct writes, even for leads.
    await expectPgError(
      db
        .user(chefA.userId)
        .query(`delete from public.schedule_entries where restaurant_id = $1`, [a.restaurantId]),
      'permission denied',
    )
  })

  it('stale editors are refused; retries and identical changes are no-ops', async () => {
    const date = day(14)
    const r1 = await set(chefA.userId, cookA.userId, date, shift(), 0)
    expect(r1).toBeGreaterThan(0)
    // The same request again (lost answer) returns the same revision.
    expect(await set(chefA.userId, cookA.userId, date, shift(), 0)).toBe(r1)
    // Another lead changes it; the first one's later edit based on r1… is fine if r1 is current…
    const r2 = await set(a.ownerId, cookA.userId, date, shift('09:00', '17:00'), r1)
    // …but an edit still based on r1 is refused.
    await expectPgError(
      set(chefA.userId, cookA.userId, date, shift('10:00', '18:00'), r1),
      'stale_version',
    )
    // Cleared: the token of an empty cell is minus the week revision.
    const cleared = await set(chefA.userId, cookA.userId, date, null, r2)
    expect(cleared).toBeLessThan(-r2 + 1)
    // A late retry of the very first creation (it saw the cell empty, week untouched) cannot
    // bring the shift back, nor can an editor who saw the cell before it was emptied.
    await expectPgError(set(chefA.userId, cookA.userId, date, shift(), 0), 'stale_version')
    await expectPgError(set(chefA.userId, cookA.userId, date, shift(), -r1), 'stale_version')
    // Created again from the current view; an editor who saw the old entry is still stale.
    const r3 = await set(chefA.userId, cookA.userId, date, { kind: 'vacation' }, cleared)
    await expectPgError(set(a.ownerId, cookA.userId, date, shift(), r2), 'stale_version')
    // An editor who saw the cell empty is stale once it is filled.
    await expectPgError(set(a.ownerId, cookA.userId, date, shift(), cleared), 'stale_version')
    expect(r3).toBeGreaterThan(r2)
  })

  it('times are whole minutes', async () => {
    await expectPgError(
      set(chefA.userId, cookA.userId, day(15), shift('08:00:01', '08:00:02'), 0),
      'invalid_shift',
    )
    await expectPgError(
      db
        .user(chefA.userId)
        .query(
          `insert into public.shift_templates (restaurant_id, name, start_time, end_time) values ($1, 'S', '08:00:30', '16:00')`,
          [a.restaurantId],
        ),
      'shift_templates_shape',
    )
  })

  it('people are told when their published schedule is published or changes, once per day', async () => {
    const week = day(21)
    await set(chefA.userId, cookA.userId, week, shift(), 0)
    await set(chefA.userId, chefA.userId, week, shift(), 0)
    await publish(chefA.userId, week)
    await publish(chefA.userId, week) // idempotent
    const notices = (userId: string) =>
      db.user(userId).query<{ kind: string; work_date: string | null }>(
        `select kind, work_date::text as work_date from public.schedule_notices
           where restaurant_id = $1 and week_start = $2 and seen_at is null order by created_at`,
        [a.restaurantId, week],
      )
    expect(await notices(cookA.userId)).toEqual([{ kind: 'published', work_date: null }])
    expect(await notices(chefA.userId)).toEqual([]) // nobody is told about their own action
    const [cur] = await db.admin<{ revision: number }>(
      'select revision from public.schedule_entries where user_id = $1 and work_date = $2',
      [cookA.userId, week],
    )
    const r = await set(chefA.userId, cookA.userId, week, shift('10:00', '18:00'), cur!.revision)
    await set(chefA.userId, cookA.userId, week, shift('11:00', '19:00'), r)
    expect(await notices(cookA.userId)).toEqual([
      { kind: 'published', work_date: null },
      { kind: 'changed', work_date: week },
    ])
    // Only the person sees their notices; acknowledging clears them.
    expect(await notices(cook2A.userId)).toEqual([])
    await db.user(cookA.userId).query('select public.ack_schedule_notices($1)', [a.restaurantId])
    expect(await notices(cookA.userId)).toEqual([])
    await expectPgError(
      db.user(chefB.userId).query('select public.ack_schedule_notices($1)', [a.restaurantId]),
      'forbidden',
    )
  })

  it('copies a week into an empty one, once, without removed members', async () => {
    const from = day(28)
    const to = day(35)
    const leaver = await db.addMember(a.restaurantId, 's-leaver-a@test.local', 'cook')
    await set(chefA.userId, cookA.userId, from, shift('22:00', '06:00'), 0)
    await set(chefA.userId, cookA.userId, day(2, from), { kind: 'day_off' }, 0)
    await set(chefA.userId, leaver.userId, from, shift(), 0)
    await db.user(a.ownerId).query('select public.remove_member($1)', [leaver.membershipId])

    const copy = (op: string) =>
      db
        .user(chefA.userId)
        .query<{ n: number }>('select public.copy_schedule_week($1, $2, $3, $4) as n', [
          a.restaurantId,
          from,
          to,
          op,
        ])
        .then((r) => r[0]!.n)
    await expectPgError(
      db
        .user(cookA.userId)
        .query('select public.copy_schedule_week($1, $2, $3, $4)', [
          a.restaurantId,
          from,
          to,
          randomUUID(),
        ]),
      'forbidden',
    )
    const op = randomUUID()
    expect(await copy(op)).toBe(2)
    expect(await copy(op)).toBe(2) // retry of the same copy
    await expectPgError(copy(randomUUID()), 'week_not_empty')
    // The same id for other weeks is a different operation.
    await expectPgError(
      db
        .user(chefA.userId)
        .query('select public.copy_schedule_week($1, $2, $3, $4)', [
          a.restaurantId,
          from,
          day(7, to),
          op,
        ]),
      'operation_conflict',
    )
    const copied = await db.admin<{ work_date: string; kind: string; end_time: string | null }>(
      `select work_date::text as work_date, kind, end_time::text as end_time from public.schedule_entries
       where restaurant_id = $1 and week_start = $2 order by work_date`,
      [a.restaurantId, to],
    )
    expect(copied).toEqual([
      { work_date: to, kind: 'shift', end_time: '06:00:00' },
      { work_date: day(2, to), kind: 'day_off', end_time: null },
    ])
    await expectPgError(
      db
        .user(chefA.userId)
        .query('select public.copy_schedule_week($1, $2, $3, $4)', [
          a.restaurantId,
          from,
          day(1, to),
          randomUUID(),
        ]),
      'invalid_week',
    )
  })

  it('shift templates: leads manage them, everyone reads them, shapes are checked', async () => {
    await expectPgError(
      db
        .user(cookA.userId)
        .query(
          `insert into public.shift_templates (restaurant_id, name, start_time, end_time) values ($1, 'X', '08:00', '16:00')`,
          [a.restaurantId],
        ),
      'row-level security',
    )
    await db
      .user(chefA.userId)
      .query(
        `insert into public.shift_templates (restaurant_id, name, start_time, end_time, start_time_2, end_time_2, break_minutes) values ($1, 'Partido', '11:00', '15:00', '19:00', '23:30', 0)`,
        [a.restaurantId],
      )
    await expectPgError(
      db
        .user(chefA.userId)
        .query(
          `insert into public.shift_templates (restaurant_id, name, start_time, end_time, start_time_2, end_time_2) values ($1, 'Mal', '11:00', '15:00', '14:00', '18:00')`,
          [a.restaurantId],
        ),
      'shift_templates_shape',
    )
    expect(
      await db
        .user(cookA.userId)
        .query('select name from public.shift_templates where restaurant_id = $1', [
          a.restaurantId,
        ]),
    ).toEqual([{ name: 'Partido' }])
    expect(
      await db
        .user(chefB.userId)
        .query('select 1 from public.shift_templates where restaurant_id = $1', [a.restaurantId]),
    ).toHaveLength(0)
  })
})
