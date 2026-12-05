import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { createTestDb, expectPgError, type TestDb } from './helpers/db'

let db: TestDb
let a: { restaurantId: string; ownerId: string }
let b: { restaurantId: string; ownerId: string }
let chefA: { userId: string }
let cookA: { userId: string }
let cookB: { userId: string }
let zoneA: string
let zoneB: string
let todayIso: number

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  return (await db.admin<T>(sql, params))[0]!
}

async function template(values: {
  name: string
  frequency?: string
  weekdays?: number[]
  kind?: string
  monthDay?: number
}) {
  const [row] = await db.user(chefA.userId).query<{ id: string }>(
    `insert into public.checklist_templates (restaurant_id, name, kind, zone_id, frequency, weekdays, month_day)
     values ($1, $2, $3, $4, $5, $6, $7) returning id`,
    [
      a.restaurantId,
      values.name,
      values.kind ?? 'opening',
      zoneA,
      values.frequency ?? 'daily',
      values.weekdays ?? [],
      values.monthDay ?? null,
    ],
  )
  return row!.id
}

async function item(
  templateId: string,
  text: string,
  responseType = 'check',
  position = 0,
  required = true,
) {
  await db.user(chefA.userId).query(
    `insert into public.checklist_template_items (restaurant_id, template_id, position, text, response_type, required)
     values ($1, $2, $3, $4, $5, $6)`,
    [a.restaurantId, templateId, position, text, responseType, required],
  )
}

const ensure = (userId: string, rid = a.restaurantId) =>
  db.user(userId).query('select public.ensure_today($1)', [rid])

async function runOf(templateId: string) {
  return db.admin<{ id: string; status: string; title: string }>(
    'select id, status, title from public.checklist_runs where template_id = $1',
    [templateId],
  )
}

async function runItems(runId: string) {
  return db.admin<{ id: string; text: string; response_type: string }>(
    'select id, text, response_type from public.checklist_run_items where run_id = $1 order by position',
    [runId],
  )
}

const setItem = (
  userId: string,
  itemId: string,
  done: boolean,
  opts: { num?: number; text?: string; result?: string; note?: string } = {},
) =>
  db
    .user(userId)
    .query<{ r: { remaining: number; status: string } }>(
      'select public.set_run_item($1, $2, $3, $4, $5, $6) as r',
      [itemId, done, opts.num ?? null, opts.text ?? null, opts.result ?? null, opts.note ?? null],
    )

async function dueOn(
  frequency: string,
  date: string,
  extra: { weekdays?: number[]; month_day?: number; once_date?: string } = {},
) {
  return (
    await one<{ d: boolean }>(
      `select private.checklist_due_on(row(null, null, 'n', null, 'custom', null, $1, $2::smallint[], $3::smallint, $4::date,
         null, null, true, null, null, now(), now())::public.checklist_templates, $5::date) as d`,
      [frequency, extra.weekdays ?? [], extra.month_day ?? null, extra.once_date ?? null, date],
    )
  ).d
}

beforeAll(async () => {
  db = await createTestDb()
  a = await db.createRestaurant('Restaurante A', 'ops-owner-a@test.local')
  b = await db.createRestaurant('Restaurante B', 'ops-owner-b@test.local')
  chefA = await db.addMember(a.restaurantId, 'ops-chef-a@test.local', 'head_chef')
  cookA = await db.addMember(a.restaurantId, 'ops-cook-a@test.local', 'cook')
  cookB = await db.addMember(b.restaurantId, 'ops-cook-b@test.local', 'cook')
  zoneA = (
    await one<{ id: string }>(
      'select id from public.restaurant_zones where restaurant_id = $1 order by sort_order limit 1',
      [a.restaurantId],
    )
  ).id
  zoneB = (
    await one<{ id: string }>(
      'select id from public.restaurant_zones where restaurant_id = $1 order by sort_order limit 1',
      [b.restaurantId],
    )
  ).id
  todayIso = (
    await one<{ d: number }>(
      `select extract(isodow from (now() at time zone 'Atlantic/Canary')::date)::int as d`,
    )
  ).d
})

describe('zones and templates', () => {
  it('seeds default zones per restaurant', async () => {
    const zones = await db.admin(
      'select id from public.restaurant_zones where restaurant_id = $1',
      [a.restaurantId],
    )
    expect(zones).toHaveLength(5)
  })

  it('only leads define templates; references stay within the restaurant', async () => {
    await expectPgError(
      db
        .user(cookA.userId)
        .query(`insert into public.checklist_templates (restaurant_id, name) values ($1, 'X')`, [
          a.restaurantId,
        ]),
      'row-level security',
    )
    await expectPgError(
      db
        .user(chefA.userId)
        .query(
          `insert into public.checklist_templates (restaurant_id, name, zone_id) values ($1, 'X', $2)`,
          [a.restaurantId, zoneB],
        ),
      'checklist_templates_zone_fk',
    )
    await expectPgError(
      db
        .user(chefA.userId)
        .query(
          `insert into public.checklist_templates (restaurant_id, name, assigned_to) values ($1, 'X', $2)`,
          [a.restaurantId, cookB.userId],
        ),
      'invalid_assignee',
    )
    await expectPgError(
      db
        .user(chefA.userId)
        .query(
          `insert into public.checklist_templates (restaurant_id, name, frequency) values ($1, 'X', 'weekly')`,
          [a.restaurantId],
        ),
      'checklist_templates_schedule',
    )
  })

  it('computes due dates correctly (weekly days, monthly 31 on short months, once)', async () => {
    expect(await dueOn('weekly', '2026-12-07', { weekdays: [1, 4] })).toBe(true) // Monday
    expect(await dueOn('weekly', '2026-12-08', { weekdays: [1, 4] })).toBe(false)
    expect(await dueOn('monthly', '2027-02-28', { month_day: 31 })).toBe(true) // last day of February
    expect(await dueOn('monthly', '2027-02-27', { month_day: 31 })).toBe(false)
    expect(await dueOn('monthly', '2026-12-31', { month_day: 31 })).toBe(true)
    expect(await dueOn('once', '2026-12-24', { once_date: '2026-12-24' })).toBe(true)
  })
})

describe('daily runs', () => {
  it('generates today’s runs once, copying the items as a snapshot', async () => {
    const t = await template({ name: 'Apertura' })
    await item(t, 'Encender cámaras', 'check', 0)
    await item(t, 'Temperatura cámara 1', 'number', 1)
    const notToday = await template({
      name: 'Solo otro día',
      frequency: 'weekly',
      weekdays: [(todayIso % 7) + 1],
    })
    await ensure(cookA.userId)
    await ensure(cookA.userId) // idempotent
    await ensure(chefA.userId)
    expect(await runOf(t)).toHaveLength(1)
    expect(await runOf(notToday)).toHaveLength(0)

    const [run] = await runOf(t)
    // Editing the template afterwards never rewrites today's (or past) runs.
    await db
      .user(chefA.userId)
      .query(
        `update public.checklist_template_items set text = 'CAMBIADO' where template_id = $1`,
        [t],
      )
    await db
      .user(chefA.userId)
      .query(`update public.checklist_templates set name = 'Renombrada' where id = $1`, [t])
    const items = await runItems(run!.id)
    expect(items.map((i) => i.text)).toEqual(['Encender cámaras', 'Temperatura cámara 1'])
    expect((await runOf(t))[0]!.title).toBe('Apertura')
  })

  it('validates answers and completes / reopens the run automatically', async () => {
    const t = await template({ name: 'Cierre', kind: 'closing' })
    await item(t, 'Apagar fuegos', 'check', 0)
    await item(t, 'Temperatura cámara', 'number', 1)
    await item(t, 'Suelo limpio', 'pass_fail', 2)
    await item(t, 'Comentario', 'text', 3, false)
    await ensure(cookA.userId)
    const [run] = await runOf(t)
    const [check, num, pf] = await runItems(run!.id)

    await expectPgError(setItem(cookA.userId, num!.id, true), 'value_required')
    await expectPgError(setItem(cookA.userId, pf!.id, true), 'result_required')
    await expectPgError(
      setItem(cookA.userId, pf!.id, true, { result: 'fail' }),
      'issue_note_required',
    )

    await setItem(cookA.userId, check!.id, true)
    await setItem(cookA.userId, num!.id, true, { num: 3.5 })
    const [last] = await setItem(cookA.userId, pf!.id, true, {
      result: 'fail',
      note: 'Mancha de aceite',
    })
    expect(last!.r).toMatchObject({ remaining: 0, status: 'completed' }) // the optional item does not block

    const [reopened] = await setItem(cookA.userId, check!.id, false)
    expect(reopened!.r.status).toBe('open')
    const [row] = await db.admin<{ done_by: string | null; value_number: number }>(
      'select done_by, value_number::float8 as value_number from public.checklist_run_items where id = $1',
      [num!.id],
    )
    expect(row).toEqual({ done_by: cookA.userId, value_number: 3.5 })
  })

  it('cooks cannot alter past days; leads can correct them', async () => {
    const t = await template({ name: 'Ayer' })
    await item(t, 'Algo')
    await ensure(cookA.userId)
    const [run] = await runOf(t)
    await db.admin(`update public.checklist_runs set run_date = run_date - 1 where id = $1`, [
      run!.id,
    ])
    const [it1] = await runItems(run!.id)
    await expectPgError(setItem(cookA.userId, it1!.id, true), 'past_run_locked')
    await setItem(chefA.userId, it1!.id, true)
  })

  it('other restaurants cannot see or answer my checklists; runs are RPC-only', async () => {
    const t = await template({ name: 'Privada' })
    await item(t, 'Secreto')
    await ensure(cookA.userId)
    const [run] = await runOf(t)
    const [it1] = await runItems(run!.id)
    await expectPgError(setItem(cookB.userId, it1!.id, true), 'not_found')
    await expectPgError(ensure(cookB.userId, a.restaurantId), 'forbidden')
    expect(await db.user(cookB.userId).query('select id from public.checklist_runs')).toHaveLength(
      0,
    )
    await expectPgError(
      db
        .user(chefA.userId)
        .query(`update public.checklist_run_items set done = true where id = $1`, [it1!.id]),
      'permission denied',
    )
    await expectPgError(
      db.user(cookA.userId).query('select public.cancel_run($1)', [run!.id]),
      'forbidden',
    )
  })
})

describe('mise en place', () => {
  it('recurring preparations appear once per day; cooks record progress', async () => {
    const [tpl] = await db.user(chefA.userId).query<{ id: string }>(
      `insert into public.prep_templates (restaurant_id, name, quantity, weekdays, zone_id)
       values ($1, 'Salsa carbonara', 2, '{1,2,3,4,5,6,7}', $2) returning id`,
      [a.restaurantId, zoneA],
    )
    await ensure(cookA.userId)
    await ensure(cookA.userId)
    const tasks = await db.admin<{ id: string }>(
      'select id from public.prep_tasks where template_id = $1',
      [tpl!.id],
    )
    expect(tasks).toHaveLength(1)
    const id = tasks[0]!.id

    await db.user(cookA.userId).query(`select public.set_prep_progress($1, 'in_progress', 1)`, [id])
    await expectPgError(
      db.user(cookA.userId).query(`select public.set_prep_progress($1, 'blocked')`, [id]),
      'block_reason_required',
    )
    await expectPgError(
      db.user(cookA.userId).query(`select public.set_prep_progress($1, 'cancelled')`, [id]),
      'forbidden',
    )
    await expectPgError(
      db.user(cookA.userId).query(`select public.set_prep_progress($1, 'done', 1.2345)`, [id]),
      'invalid_quantity',
    )
    await db.user(cookA.userId).query(`select public.set_prep_progress($1, 'done', 2)`, [id])
    const [row] = await db.admin<{ status: string; q: number; completed_by: string }>(
      'select status, quantity_done::float8 as q, completed_by from public.prep_tasks where id = $1',
      [id],
    )
    expect(row).toEqual({ status: 'done', q: 2, completed_by: cookA.userId })
  })

  it('cooks cannot create or rename preparations; leads can', async () => {
    await expectPgError(
      db
        .user(cookA.userId)
        .query(
          `insert into public.prep_tasks (restaurant_id, task_date, name) values ($1, current_date, 'X')`,
          [a.restaurantId],
        ),
      'row-level security',
    )
    const [t] = await db
      .user(chefA.userId)
      .query<{ id: string }>(
        `insert into public.prep_tasks (restaurant_id, task_date, name) values ($1, current_date, 'Cortar cebolla') returning id`,
        [a.restaurantId],
      )
    const renamed = await db
      .user(cookA.userId)
      .query(`update public.prep_tasks set name = 'Hack' where id = $1 returning id`, [t!.id])
    expect(renamed).toHaveLength(0)
    await expectPgError(
      db
        .user(cookA.userId)
        .query(`update public.prep_tasks set status = 'done' where id = $1`, [t!.id]),
      'permission denied',
    )
    await expectPgError(
      db.user(cookB.userId).query(`select public.set_prep_progress($1, 'done')`, [t!.id]),
      'not_found',
    )
  })
})

function saveTemplate(
  restaurantId: string,
  userId: string,
  id: string,
  fields: Record<string, unknown>,
  items: Record<string, unknown>[],
): ReturnType<ReturnType<typeof db.user>['query']> {
  return db
    .user(userId)
    .query('select public.save_checklist_template($1, $2, $3, $4)', [
      restaurantId,
      id,
      JSON.stringify(fields),
      JSON.stringify(items),
    ])
}

// Regression tests for the independent Codex review of phase 5.
describe('review hardening', () => {
  it('saves a template and its steps atomically and idempotently (client-generated ids)', async () => {
    const id = randomUUID()
    const s1 = randomUUID()
    const fields = { name: 'Cambio de turno', kind: 'shift_change', frequency: 'daily' }
    await saveTemplate(a.restaurantId, chefA.userId, id, fields, [
      { id: s1, text: 'Pasar novedades', response_type: 'check', required: true },
    ])
    // Retry of the same request (lost response) does not duplicate anything.
    await saveTemplate(a.restaurantId, chefA.userId, id, fields, [
      { id: s1, text: 'Pasar novedades', response_type: 'check', required: true },
    ])
    const [count] = await db.admin<{ t: number; i: number }>(
      `select (select count(*)::int from public.checklist_templates where id = $1) as t,
              (select count(*)::int from public.checklist_template_items where template_id = $1 and archived_at is null) as i`,
      [id],
    )
    expect(count).toEqual({ t: 1, i: 1 })
    await expectPgError(
      saveTemplate(a.restaurantId, cookA.userId, randomUUID(), fields, [
        { id: randomUUID(), text: 'x' },
      ]),
      'forbidden',
    )
    await expectPgError(
      saveTemplate(a.restaurantId, chefA.userId, randomUUID(), fields, [
        { id: randomUUID(), text: 'x', required: false },
      ]),
      'need_required_item',
    )
    await expectPgError(
      saveTemplate(a.restaurantId, chefA.userId, randomUUID(), fields, [
        { id: s1, text: 'robado' },
      ]),
      'not_found',
    )
  })

  it('repairs a run that was created without steps', async () => {
    const t = await template({ name: 'Sin pasos aún' })
    await ensure(cookA.userId)
    const [run] = await runOf(t)
    expect(await runItems(run!.id)).toHaveLength(0)
    await saveTemplate(
      a.restaurantId,
      chefA.userId,
      t,
      { name: 'Sin pasos aún', kind: 'opening', frequency: 'daily' },
      [{ id: randomUUID(), text: 'Paso añadido', required: true }],
    )
    await ensure(cookA.userId)
    expect((await runItems(run!.id)).map((i) => i.text)).toEqual(['Paso añadido'])
  })

  it('removing an assigned employee never breaks daily generation', async () => {
    const leaver = await db.addMember(a.restaurantId, 'ops-leaver@test.local', 'cook')
    await db
      .user(chefA.userId)
      .query(
        `insert into public.prep_templates (restaurant_id, name, weekdays, assigned_to) values ($1, 'Caldo', '{1,2,3,4,5,6,7}', $2)`,
        [a.restaurantId, leaver.userId],
      )
    await db.user(a.ownerId).query('select public.remove_member($1)', [leaver.membershipId])
    await ensure(cookA.userId)
    const [task] = await db.admin<{ assigned_to: string | null }>(
      `select assigned_to from public.prep_tasks where name = 'Caldo'`,
    )
    expect(task!.assigned_to).toBeNull()
  })
})
