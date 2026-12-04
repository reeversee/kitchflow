import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { createTestDb, expectPgError, type TestDb } from './helpers/db'

let db: TestDb
let a: { restaurantId: string; ownerId: string }
let b: { restaurantId: string; ownerId: string }
let chefA: { userId: string }
let cookA: { userId: string; membershipId: string }
let cook2A: { userId: string }
let cookB: { userId: string }
let fridgeA: string
let fridgeB: string

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  return (await db.admin<T>(sql, params))[0]!
}

async function equipment(
  userId: string,
  rid: string,
  name: string,
  min: number | null,
  max: number | null,
) {
  const [row] = await db.user(userId).query<{ id: string }>(
    `insert into public.haccp_equipment (restaurant_id, name, type, min_temp, max_temp, check_times)
     values ($1, $2, 'fridge', $3, $4, array['17:00', '09:00', '09:00']::time[]) returning id`,
    [rid, name, min, max],
  )
  return row!.id
}

type RecordResult = { id: string; in_range: boolean; replayed: boolean }

const record = (
  userId: string,
  equipmentId: string,
  value: number,
  opts: { op?: string; notes?: string; action?: string } = {},
) =>
  db
    .user(userId)
    .query<{ r: RecordResult }>('select public.record_temperature($1, $2, $3, $4, $5) as r', [
      equipmentId,
      value,
      opts.op ?? randomUUID(),
      opts.notes ?? null,
      opts.action ?? null,
    ])
    .then((rows) => rows[0]!.r)

const correct = (
  userId: string,
  recordId: string,
  value: number,
  reason: string | null,
  opts: { op?: string; action?: string } = {},
) =>
  db
    .user(userId)
    .query<{ r: RecordResult }>('select public.correct_temperature($1, $2, $3, $4, $5) as r', [
      recordId,
      value,
      reason,
      opts.op ?? randomUUID(),
      opts.action ?? null,
    ])
    .then((rows) => rows[0]!.r)

const createIncident = (
  userId: string,
  id: string,
  opts: {
    rid?: string
    title?: string
    category?: string
    priority?: string
    equipment?: string
  } = {},
) =>
  db
    .user(userId)
    .query('select public.create_incident($1, $2, $3, $4, $5, $6, $7, $8)', [
      opts.rid ?? a.restaurantId,
      id,
      opts.title ?? 'Cámara 2 hace ruido',
      opts.category ?? 'breakdown',
      opts.priority ?? 'normal',
      null,
      null,
      opts.equipment ?? null,
    ])

const setStatus = (
  userId: string,
  id: string,
  status: string,
  note: string | null = null,
  ev = randomUUID(),
) =>
  db.user(userId).query('select public.set_incident_status($1, $2, $3, $4)', [id, ev, status, note])

const triage = (
  userId: string,
  id: string,
  assignee: string | null,
  priority: string,
  ev = randomUUID(),
) =>
  db
    .user(userId)
    .query('select public.triage_incident($1, $2, $3, $4)', [id, ev, assignee, priority])

beforeAll(async () => {
  db = await createTestDb()
  a = await db.createRestaurant('Restaurante A', 'fs-owner-a@test.local')
  b = await db.createRestaurant('Restaurante B', 'fs-owner-b@test.local')
  chefA = await db.addMember(a.restaurantId, 'fs-chef-a@test.local', 'head_chef')
  cookA = await db.addMember(a.restaurantId, 'fs-cook-a@test.local', 'cook')
  cook2A = await db.addMember(a.restaurantId, 'fs-cook2-a@test.local', 'cook')
  cookB = await db.addMember(b.restaurantId, 'fs-cook-b@test.local', 'cook')
  fridgeA = await equipment(chefA.userId, a.restaurantId, 'Cámara 1', 0, 4)
  fridgeB = await equipment(b.ownerId, b.restaurantId, 'Cámara B', 0, 5)
})

describe('equipment', () => {
  it('only leads configure equipment; members of other restaurants see nothing', async () => {
    await expectPgError(
      equipment(cookA.userId, a.restaurantId, 'Nevera', 0, 4),
      'row-level security',
    )
    await expectPgError(
      equipment(chefA.userId, b.restaurantId, 'Intrusa', 0, 4),
      'row-level security',
    )
    const seen = await db.user(cookB.userId).query('select id from public.haccp_equipment')
    expect(seen.map((r) => r.id)).toEqual([fridgeB])
    expect(
      await db.anon.query('select 1 from public.haccp_equipment').catch((e: Error) => e.message),
    ).toContain('permission denied')
  })

  it('requires at least one limit, min ≤ max, and normalises check times', async () => {
    await expectPgError(
      equipment(chefA.userId, a.restaurantId, 'Sin límites', null, null),
      'haccp_equipment_limits',
    )
    await expectPgError(
      equipment(chefA.userId, a.restaurantId, 'Al revés', 8, 2),
      'haccp_equipment_limits',
    )
    const row = await one<{ t: string[] }>(
      'select check_times::text[] as t from public.haccp_equipment where id = $1',
      [fridgeA],
    )
    expect(row.t).toEqual(['09:00:00', '17:00:00'])
    // A NULL entry would crash the client's slot computation: it is dropped.
    const [withNull] = await db.user(chefA.userId).query<{ t: string[] }>(
      `insert into public.haccp_equipment (restaurant_id, name, type, max_temp, check_times)
         values ($1, 'Con hueco', 'freezer', -18, array[null, '08:00']::time[])
         returning check_times::text[] as t`,
      [a.restaurantId],
    )
    expect(withNull!.t).toEqual(['08:00:00'])
  })

  it('audits limit changes', async () => {
    const id = await equipment(chefA.userId, a.restaurantId, 'Mesa fría', 0, 5)
    await db
      .user(chefA.userId)
      .query('update public.haccp_equipment set max_temp = 6 where id = $1', [id])
    const log = await db.admin<{ data: { old_max: string; new_max: string } }>(
      `select data from public.audit_logs where action = 'haccp.limits_changed' and entity_id = $1`,
      [id],
    )
    expect(log).toHaveLength(1)
    expect(Number(log[0]!.data.old_max)).toBe(5)
    expect(Number(log[0]!.data.new_max)).toBe(6)
  })
})

describe('temperature records', () => {
  it('any member records; in-range needs no action; records are read-only for clients', async () => {
    const r = await record(cookA.userId, fridgeA, 3.5)
    expect(r).toMatchObject({ in_range: true, replayed: false })
    const row = await one<{ recorded_by: string; min_temp: string; max_temp: string }>(
      'select recorded_by, min_temp::float8 as min_temp, max_temp::float8 as max_temp from public.temperature_records where id = $1',
      [r.id],
    )
    expect(row).toMatchObject({ recorded_by: cookA.userId, min_temp: 0, max_temp: 4 })
    await expectPgError(
      db
        .user(chefA.userId)
        .query('update public.temperature_records set value = 1 where id = $1', [r.id]),
      'permission denied',
    )
    await expectPgError(
      db.user(chefA.userId).query('delete from public.temperature_records where id = $1', [r.id]),
      'permission denied',
    )
    await expectPgError(
      db.user(cookA.userId).query(
        `insert into public.temperature_records (id, restaurant_id, equipment_id, value, in_range, measured_at, root_id, operation_id, request_hash)
           values (gen_random_uuid(), $1, $2, 2, true, now(), gen_random_uuid(), gen_random_uuid(), 'x')`,
        [a.restaurantId, fridgeA],
      ),
      'permission denied',
    )
  })

  it('out of range requires the corrective action taken, which waits for review', async () => {
    await expectPgError(record(cookA.userId, fridgeA, 7.5), 'action_required')
    await expectPgError(record(cookA.userId, fridgeA, -1, { action: 'x' }), 'action_required')
    const r = await record(cookA.userId, fridgeA, 7.5, {
      action: 'Puerta mal cerrada; productos a cámara 2',
    })
    expect(r.in_range).toBe(false)
    const ca = await one<{ status: string; record_id: string }>(
      'select status, record_id from public.corrective_actions where record_id = $1',
      [r.id],
    )
    expect(ca.status).toBe('pending_review')
  })

  it('validates values and rejects other restaurants', async () => {
    await expectPgError(record(cookA.userId, fridgeA, 3.25), 'invalid_value')
    await expectPgError(record(cookA.userId, fridgeA, 500), 'invalid_value')
    await expectPgError(record(cookB.userId, fridgeA, 3), 'not_found')
    await expectPgError(
      db.user(cookA.userId).query('select public.record_temperature($1, 3, null)', [fridgeA]),
      'operation_id_required',
    )
  })

  it('negative temperatures work (freezers)', async () => {
    const freezer = await equipment(chefA.userId, a.restaurantId, 'Congelador', null, -18)
    expect((await record(cookA.userId, freezer, -21.5)).in_range).toBe(true)
    await expectPgError(record(cookA.userId, freezer, -12), 'action_required')
  })

  it('is idempotent per operation id and detects conflicting reuse', async () => {
    const op = randomUUID()
    const first = await record(cookA.userId, fridgeA, 2, { op })
    const again = await record(cookA.userId, fridgeA, 2, { op })
    expect(again).toMatchObject({ id: first.id, replayed: true })
    await expectPgError(record(cookA.userId, fridgeA, 3, { op }), 'operation_conflict')
  })

  it('archived or inactive equipment takes no new readings', async () => {
    const id = await equipment(chefA.userId, a.restaurantId, 'Vieja', 0, 4)
    await db
      .user(chefA.userId)
      .query('update public.haccp_equipment set archived_at = now() where id = $1', [id])
    await expectPgError(record(cookA.userId, id, 2), 'equipment_inactive')
  })
})

describe('corrections keep history', () => {
  it('a correction is a new record; the original stays; only one correction per record', async () => {
    const r = await record(cookA.userId, fridgeA, 40, { action: 'Medido mal, repito' })
    await expectPgError(correct(cookA.userId, r.id, 4, null), 'reason_required')
    const c = await correct(cookA.userId, r.id, 4, 'Faltaba la coma')
    expect(c.in_range).toBe(true)
    const rows = await db.admin<{
      id: string
      value: number
      root_id: string
      corrects_id: string | null
    }>(
      'select id, value::float8 as value, root_id, corrects_id from public.temperature_records where root_id = $1 order by created_at',
      [r.id],
    )
    expect(rows.map((x) => [x.value, x.corrects_id])).toEqual([
      [40, null],
      [4, r.id],
    ])
    await expectPgError(correct(chefA.userId, r.id, 3, 'Otra vez'), 'already_corrected')
    // The last one in the chain can still be corrected (by a lead).
    expect((await correct(chefA.userId, c.id, 3.5, 'Revisado con el termómetro')).in_range).toBe(
      true,
    )
    const audit = await db.admin(
      `select 1 from public.audit_logs where action = 'haccp.record_corrected'`,
    )
    expect(audit.length).toBeGreaterThanOrEqual(2)
  })

  it('only the author or a lead can correct; never across restaurants', async () => {
    const r = await record(cookA.userId, fridgeA, 2)
    await expectPgError(correct(cook2A.userId, r.id, 3, 'No es mío'), 'forbidden')
    await expectPgError(correct(cookB.userId, r.id, 3, 'Ajeno'), 'not_found')
  })

  it('a correction out of range needs an action only if the measurement had none', async () => {
    const ok = await record(cookA.userId, fridgeA, 3)
    await expectPgError(correct(cookA.userId, ok.id, 9, 'Leí mal'), 'action_required')
    const c = await correct(cookA.userId, ok.id, 9, 'Leí mal', {
      action: 'Producto revisado y desechado',
    })
    expect(c.in_range).toBe(false)
    const actions = await db.admin('select 1 from public.corrective_actions where record_id = $1', [
      ok.id,
    ])
    expect(actions).toHaveLength(1)
    // Further correction of the same event does not ask again.
    expect((await correct(cookA.userId, c.id, 8.5, 'Ajuste')).in_range).toBe(false)
  })

  it('uses the limits in force at measurement time', async () => {
    const id = await equipment(chefA.userId, a.restaurantId, 'Nevera postres', 0, 4)
    const r = await record(cookA.userId, id, 3.5)
    await db
      .user(chefA.userId)
      .query('update public.haccp_equipment set max_temp = 3 where id = $1', [id])
    expect((await correct(cookA.userId, r.id, 3.8, 'Ajuste')).in_range).toBe(true)
  })
})

describe('corrective action review', () => {
  it('only leads review; reviewing twice is harmless', async () => {
    const r = await record(cookA.userId, fridgeA, 6, { action: 'Regulado el termostato' })
    const { id } = await one<{ id: string }>(
      'select id from public.corrective_actions where record_id = $1',
      [r.id],
    )
    await expectPgError(
      db.user(cookA.userId).query('select public.review_corrective_action($1, null)', [id]),
      'forbidden',
    )
    await expectPgError(
      db.user(cookB.userId).query('select public.review_corrective_action($1, null)', [id]),
      'not_found',
    )
    await db
      .user(chefA.userId)
      .query(`select public.review_corrective_action($1, 'Correcto')`, [id])
    await db.user(chefA.userId).query(`select public.review_corrective_action($1, 'Otra')`, [id])
    const row = await one<{ status: string; review_note: string; reviewed_by: string }>(
      'select status, review_note, reviewed_by from public.corrective_actions where id = $1',
      [id],
    )
    expect(row).toEqual({ status: 'reviewed', review_note: 'Correcto', reviewed_by: chefA.userId })
  })
})

describe('incidents', () => {
  it('any member reports; idempotent by id; conflicting reuse rejected; isolated per restaurant', async () => {
    const id = randomUUID()
    await createIncident(cookA.userId, id, { equipment: fridgeA })
    await createIncident(cookA.userId, id, { equipment: fridgeA })
    expect(await db.admin('select 1 from public.incidents where id = $1', [id])).toHaveLength(1)
    expect(
      await db.admin(
        `select 1 from public.incident_events where incident_id = $1 and kind = 'created'`,
        [id],
      ),
    ).toHaveLength(1)
    await expectPgError(
      createIncident(cookA.userId, id, { title: 'Otra cosa' }),
      'operation_conflict',
    )
    await expectPgError(
      createIncident(cook2A.userId, id, { equipment: fridgeA }),
      'operation_conflict',
    )
    await expectPgError(createIncident(cookB.userId, randomUUID()), 'forbidden')
    await expectPgError(
      createIncident(cookA.userId, randomUUID(), { equipment: fridgeB }),
      'invalid_equipment',
    )
    await expectPgError(
      createIncident(cookA.userId, randomUUID(), { category: 'chat' }),
      'invalid_category',
    )
    expect(
      await db.user(cookB.userId).query('select 1 from public.incidents where id = $1', [id]),
    ).toHaveLength(0)
    await expectPgError(
      db
        .user(cookA.userId)
        .query(`update public.incidents set status = 'closed' where id = $1`, [id]),
      'permission denied',
    )
  })

  it('workflow: leads triage; the assignee works and resolves; only leads close', async () => {
    const id = randomUUID()
    await createIncident(cookA.userId, id)
    // Not assigned: a cook cannot move it.
    await expectPgError(setStatus(cookA.userId, id, 'in_progress'), 'forbidden')
    await expectPgError(triage(cookA.userId, id, cookA.userId, 'high'), 'forbidden')
    await expectPgError(triage(chefA.userId, id, cookB.userId, 'high'), 'invalid_assignee')
    await triage(chefA.userId, id, cook2A.userId, 'urgent')
    await setStatus(cook2A.userId, id, 'in_progress')
    await expectPgError(setStatus(cook2A.userId, id, 'resolved'), 'resolution_required')
    await setStatus(cook2A.userId, id, 'resolved', 'Técnico vino y cambió el ventilador')
    await expectPgError(setStatus(cook2A.userId, id, 'closed'), 'forbidden')
    await expectPgError(setStatus(cook2A.userId, id, 'open'), 'forbidden')
    await setStatus(chefA.userId, id, 'closed')
    const inc = await one<{
      status: string
      resolution: string
      priority: string
      closed_at: string | null
    }>('select status, resolution, priority, closed_at from public.incidents where id = $1', [id])
    expect(inc).toMatchObject({
      status: 'closed',
      priority: 'urgent',
      resolution: 'Técnico vino y cambió el ventilador',
    })
    expect(inc.closed_at).not.toBeNull()
    const kinds = await db.admin<{ kind: string }>(
      'select kind from public.incident_events where incident_id = $1 order by created_at, kind',
      [id],
    )
    expect(kinds.map((k) => k.kind).toSorted()).toEqual([
      'assigned',
      'created',
      'priority',
      'status',
      'status',
      'status',
    ])
    await expectPgError(
      db
        .user(cookA.userId)
        .query('select public.comment_incident($1, $2, $3)', [id, randomUUID(), 'Hola']),
      'incident_closed',
    )
  })

  it('comments are idempotent per event id and members only', async () => {
    const id = randomUUID()
    await createIncident(cookA.userId, id)
    const ev = randomUUID()
    const comment = (userId: string, evId: string, body: string) =>
      db.user(userId).query('select public.comment_incident($1, $2, $3)', [id, evId, body])
    await comment(cook2A.userId, ev, 'Yo también lo he visto')
    await comment(cook2A.userId, ev, 'Yo también lo he visto')
    expect(
      await db.admin(
        `select 1 from public.incident_events where incident_id = $1 and kind = 'comment'`,
        [id],
      ),
    ).toHaveLength(1)
    await expectPgError(comment(cookA.userId, ev, 'Robo de id'), 'operation_conflict')
    await expectPgError(comment(cookB.userId, randomUUID(), 'Ajeno'), 'not_found')
    await expectPgError(comment(cookA.userId, randomUUID(), '   '), 'invalid_comment')
  })

  it('removing a member unassigns their unfinished incidents', async () => {
    const leaver = await db.addMember(a.restaurantId, 'fs-leaver@test.local', 'cook')
    const id = randomUUID()
    await createIncident(cookA.userId, id)
    await triage(chefA.userId, id, leaver.userId, 'normal')
    await db.user(a.ownerId).query('select public.remove_member($1)', [leaver.membershipId])
    const inc = await one<{ assigned_to: string | null }>(
      'select assigned_to from public.incidents where id = $1',
      [id],
    )
    expect(inc.assigned_to).toBeNull()
    // The timeline shows the automatic unassignment.
    const last = await one<{ kind: string; from_value: string; to_value: string | null }>(
      `select kind, from_value, to_value from public.incident_events
       where incident_id = $1 order by created_at desc, kind limit 1`,
      [id],
    )
    expect(last).toMatchObject({ kind: 'assigned', from_value: leaver.userId, to_value: null })
  })

  it('a retried operation is applied once; reusing its id with other content is rejected', async () => {
    const id = randomUUID()
    await createIncident(cookA.userId, id)
    // Triage retried with edited content (lost response, then the user changed the priority).
    const ev = randomUUID()
    await triage(chefA.userId, id, null, 'high', ev)
    await triage(chefA.userId, id, null, 'high', ev)
    await expectPgError(triage(chefA.userId, id, null, 'urgent', ev), 'operation_conflict')
    // Same for status changes with a different resolution, or a different kind of operation.
    const st = randomUUID()
    await setStatus(chefA.userId, id, 'resolved', 'Arreglado', st)
    await setStatus(chefA.userId, id, 'resolved', 'Arreglado', st)
    await expectPgError(
      setStatus(chefA.userId, id, 'resolved', 'Otra cosa', st),
      'operation_conflict',
    )
    await expectPgError(triage(chefA.userId, id, null, 'high', st), 'operation_conflict')
    const inc = await one<{ priority: string; resolution: string }>(
      'select priority, resolution from public.incidents where id = $1',
      [id],
    )
    expect(inc).toMatchObject({ priority: 'high', resolution: 'Arreglado' })
  })

  it('a no-op operation is remembered, so a late retry cannot undo later work', async () => {
    const id = randomUUID()
    await createIncident(cookA.userId, id)
    const noop = randomUUID()
    await setStatus(chefA.userId, id, 'open', null, noop) // already open: nothing changes
    await setStatus(chefA.userId, id, 'in_progress')
    await setStatus(chefA.userId, id, 'open', null, noop) // late retry
    const inc = await one<{ status: string }>('select status from public.incidents where id = $1', [
      id,
    ])
    expect(inc.status).toBe('in_progress')
    // Operation receipts are internal.
    await expectPgError(
      db.user(chefA.userId).query('select 1 from public.incident_operations'),
      'permission denied',
    )
  })
})
