import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { createTestDb, expectPgError, type TestDb } from './helpers/db'

let db: TestDb
let a: { restaurantId: string; ownerId: string }
let b: { restaurantId: string; ownerId: string }
let chef: { userId: string; membershipId: string }
let cook: { userId: string; membershipId: string }
let chefB: { userId: string; membershipId: string }
let today: string
let fridge: string

const day = (offset: number) => {
  const d = new Date(`${today}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + offset)
  return d.toISOString().slice(0, 10)
}

interface Notice {
  id: string
  kind: string
  dedupe_key: string
  data: Record<string, unknown>
  link: string
  occurrences: number
  read_at: string | null
}

const mine = (userId: string, rid = a.restaurantId) =>
  db
    .user(userId)
    .query<Notice>(
      'select id, kind, dedupe_key, data, link, occurrences, read_at from public.notifications where restaurant_id = $1 order by kind, dedupe_key',
      [rid],
    )

/** Writes as the owner, but with `userId` as the acting person (what an RPC would do). */
const actAs = async (userId: string, sql: string, params: unknown[]) =>
  db.pg.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [
      JSON.stringify({ sub: userId, role: 'authenticated' }),
    ])
    await tx.query(sql, params)
  })

const reading = (userId: string, value: number) =>
  actAs(
    userId,
    `insert into public.temperature_records (id, restaurant_id, equipment_id, value, max_temp, in_range,
       measured_at, recorded_by, root_id, operation_id, request_hash)
     values ($1, $2, $3, $4, 4, $5, now(), $6, $1, $7, 'x')`,
    [randomUUID(), a.restaurantId, fridge, value, value <= 4, userId, randomUUID()],
  )

const kinds = async (userId: string) => new Set((await mine(userId)).map((n) => n.kind))

/** Today's situation notices, by kind. */
const byKind = (rows: Notice[]) =>
  Object.fromEntries(
    rows.filter((n) => n.dedupe_key === `${n.kind}:${today}`).map((n) => [n.kind, n]),
  )

const refresh = async (userId: string, rid = a.restaurantId) => {
  // Skip the once-a-minute throttle: each call in these tests is a new check.
  await db.admin('delete from private.notification_refreshes')
  await db.user(userId).query('select public.refresh_notifications($1)', [rid])
}

beforeAll(async () => {
  db = await createTestDb()
  a = await db.createRestaurant('Restaurante A', 'n-owner-a@test.local')
  b = await db.createRestaurant('Restaurante B', 'n-owner-b@test.local')
  chef = await db.addMember(a.restaurantId, 'n-chef@test.local', 'head_chef')
  cook = await db.addMember(a.restaurantId, 'n-cook@test.local', 'cook')
  chefB = await db.addMember(b.restaurantId, 'n-chef-b@test.local', 'head_chef')
  today = (
    await db.admin<{ d: string }>(
      `select ((now() at time zone 'Atlantic/Canary')::date)::text as d`,
    )
  )[0]!.d
  fridge = (
    await db.admin<{ id: string }>(
      `insert into public.haccp_equipment (restaurant_id, name, max_temp) values ($1, 'Cámara 1', 4) returning id`,
      [a.restaurantId],
    )
  )[0]!.id
})

describe('notifications', () => {
  it('are private: own rows only, read-only tables, no anonymous access', async () => {
    await reading(cook.userId, 9)
    expect(await mine(chef.userId)).toHaveLength(1)
    expect(await mine(cook.userId)).toHaveLength(0)
    expect(await mine(chefB.userId)).toHaveLength(0)
    expect(await mine(chefB.userId, b.restaurantId)).toHaveLength(0)
    await expectPgError(
      db
        .user(cook.userId)
        .query(
          `insert into public.notifications (restaurant_id, user_id, kind, dedupe_key, link) values ($1, $2, 'incident', 'x', '/')`,
          [a.restaurantId, cook.userId],
        ),
      'permission denied',
    )
    await expectPgError(
      db.user(chef.userId).query('update public.notifications set read_at = now()'),
      'permission denied',
    )
    await expectPgError(db.anon.query('select * from public.notifications'), 'permission denied')
    await expectPgError(
      db.anon.query('select public.refresh_notifications($1)', [a.restaurantId]),
      'permission denied',
    )
    await expectPgError(
      db.user(chefB.userId).query('select public.refresh_notifications($1)', [a.restaurantId]),
      'forbidden',
    )
    await expectPgError(
      db
        .user(chefB.userId)
        .query('select public.mark_notifications_read($1, null)', [a.restaurantId]),
      'forbidden',
    )
    // Links never leave the app.
    for (const link of ['https://example.com', '//example.com', 'javascript:alert(1)'])
      await expectPgError(
        db.admin(
          `insert into public.notifications (restaurant_id, user_id, kind, dedupe_key, link) values ($1, $2, 'incident', $3, $4)`,
          [a.restaurantId, chef.userId, randomUUID(), link],
        ),
        'violates check constraint',
      )
  })

  it('a reading out of range reaches the leads once per equipment and day, again if it repeats', async () => {
    const [first] = await mine(chef.userId)
    expect(first).toMatchObject({
      kind: 'temperature',
      dedupe_key: `temperature:${fridge}:${today}`,
      link: `/haccp/equipment/${fridge}`,
      occurrences: 1,
      read_at: null,
    })
    expect(first!.data).toMatchObject({ equipment: 'Cámara 1', value: 9, max: 4 })
    expect(await mine(a.ownerId)).toHaveLength(1)
    await db
      .user(chef.userId)
      .query('select public.mark_notifications_read($1, $2)', [a.restaurantId, [first!.id]])
    await reading(cook.userId, 3) // in range: nothing
    expect((await mine(chef.userId))[0]).toMatchObject({ occurrences: 1 })
    expect((await mine(chef.userId))[0]!.read_at).not.toBeNull()
    await reading(cook.userId, 10)
    expect((await mine(chef.userId))[0]).toMatchObject({ occurrences: 2, read_at: null })
    // The lead who records it is not told about their own reading.
    await reading(chef.userId, 11)
    expect((await mine(chef.userId))[0]).toMatchObject({ occurrences: 2 })
    expect((await mine(a.ownerId))[0]).toMatchObject({ occurrences: 3 })
  })

  it('incidents: new → leads, assigned → assignee, resolved → reporter; never your own action', async () => {
    const id = randomUUID()
    await actAs(
      cook.userId,
      `insert into public.incidents (id, restaurant_id, title, category, priority, status, created_by, request_hash)
       values ($1, $2, 'Fuga de agua', 'breakdown', 'urgent', 'open', $3, 'x')`,
      [id, a.restaurantId, cook.userId],
    )
    const created = (await mine(chef.userId)).find((n) => n.dedupe_key === `incident:${id}`)
    expect(created).toMatchObject({ kind: 'incident', link: `/incidents/${id}` })
    expect(created!.data).toMatchObject({
      event: 'created',
      title: 'Fuga de agua',
      priority: 'urgent',
    })
    expect((await mine(cook.userId)).filter((n) => n.kind === 'incident')).toEqual([])

    await actAs(chef.userId, 'update public.incidents set assigned_to = $2 where id = $1', [
      id,
      cook.userId,
    ])
    expect((await mine(cook.userId)).map((n) => n.dedupe_key)).toContain(`incident_assigned:${id}`)
    await actAs(chef.userId, 'update public.incidents set assigned_to = $2 where id = $1', [
      id,
      chef.userId,
    ])
    expect((await mine(chef.userId)).map((n) => n.dedupe_key)).not.toContain(
      `incident_assigned:${id}`,
    )

    await actAs(
      chef.userId,
      `update public.incidents set status = 'resolved', resolved_at = now(), resolution = 'Arreglado' where id = $1`,
      [id],
    )
    const resolved = (await mine(cook.userId)).find(
      (n) => n.dedupe_key === `incident_resolved:${id}`,
    )
    expect(resolved!.data).toMatchObject({ event: 'resolved' })
  })

  it('a prep task assigned by someone else, but not the daily ones from a template', async () => {
    const id = randomUUID()
    await actAs(
      chef.userId,
      `insert into public.prep_tasks (id, restaurant_id, task_date, name, assigned_to) values ($1, $2, $3, 'Fondo oscuro', $4)`,
      [id, a.restaurantId, today, cook.userId],
    )
    const tpl = (
      await db.admin<{ id: string }>(
        `insert into public.prep_templates (restaurant_id, name, weekdays, assigned_to) values ($1, 'Sofrito', '{1,2,3,4,5,6,7}', $2) returning id`,
        [a.restaurantId, cook.userId],
      )
    )[0]!.id
    await actAs(
      chef.userId,
      `insert into public.prep_tasks (restaurant_id, template_id, task_date, name, assigned_to) values ($1, $2, $3, 'Sofrito', $4)`,
      [a.restaurantId, tpl, today, cook.userId],
    )
    const assigned = (await mine(cook.userId)).filter((n) => n.kind === 'task_assigned')
    expect(assigned).toHaveLength(1)
    expect(assigned[0]).toMatchObject({ dedupe_key: `prep_assigned:${id}`, link: '/mise-en-place' })
    expect(assigned[0]!.data).toMatchObject({ name: 'Fondo oscuro', date: today })
  })

  it('schedule notices become notifications, and "seen" on the schedule reads them', async () => {
    await actAs(
      chef.userId,
      `insert into public.schedule_notices (restaurant_id, user_id, week_start, kind, created_by) values ($1, $2, $3, 'published', $4)`,
      [a.restaurantId, cook.userId, day(-7), chef.userId],
    )
    const schedule = (await mine(cook.userId)).find((n) => n.kind === 'schedule')
    expect(schedule).toMatchObject({ link: '/schedules', read_at: null })
    await db.user(cook.userId).query('select public.ack_schedule_notices($1)', [a.restaurantId])
    expect((await mine(cook.userId)).find((n) => n.kind === 'schedule')!.read_at).not.toBeNull()
  })

  it('situations: one per kind and day for the right roles, kept current and withdrawn when over', async () => {
    const rid = a.restaurantId
    const unit = (
      await db.admin<{ id: string }>(
        `select id from public.units where restaurant_id = $1 and code = 'kg'`,
        [rid],
      )
    )[0]!.id
    const product = async (name: string, status: string) =>
      (
        await db.admin<{ id: string }>(
          `insert into public.products (restaurant_id, name, base_unit_id, quick_status) values ($1, $2, $3, $4) returning id`,
          [rid, name, unit, status],
        )
      )[0]!.id
    const beef = await product('Ternera', 'out')
    await product('Pollo', 'low')
    const lot = (expiry: string, type: string) =>
      db.admin(
        `insert into public.product_lots (id, restaurant_id, kind, product_id, expiry_date, date_type, status, request_hash)
         values ($1, $2, 'product', $3, $4, $5, 'active', 'x')`,
        [randomUUID(), rid, beef, expiry, type],
      )
    await lot(day(-1), 'use_by')
    await lot(day(-1), 'best_before') // past best-before is not "expired"
    await lot(day(1), 'use_by')
    const supplier = (
      await db.admin<{ id: string }>(
        `insert into public.suppliers (restaurant_id, name) values ($1, 'Carnes Norte') returning id`,
        [rid],
      )
    )[0]!.id
    await db.admin(
      `insert into public.purchase_orders (restaurant_id, supplier_id, status, expected_date, operation_id, request_hash, placed_at)
       values ($1, $2, 'placed', $3, $4, 'x', now())`,
      [rid, supplier, day(-1), randomUUID()],
    )
    const tpl = (
      await db.admin<{ id: string }>(
        `insert into public.checklist_templates (restaurant_id, name, kind) values ($1, 'Apertura', 'opening') returning id`,
        [rid],
      )
    )[0]!.id
    const run = (title: string, date: string) =>
      db.admin(
        `insert into public.checklist_runs (restaurant_id, template_id, run_date, title, kind, status) values ($1, $2, $3, $4, 'opening', 'open')`,
        [rid, tpl, date, title],
      )
    await run('Apertura', day(-1))
    await run('Muy antigua', day(-20))

    await refresh(chef.userId)
    const chefs = byKind(await mine(chef.userId))
    expect(chefs.stock_out).toMatchObject({ link: '/inventory?status=out' })
    expect(chefs.stock_out!.data).toEqual({ count: 1, names: ['Ternera'] })
    expect(chefs.stock_low!.data).toEqual({ count: 1, names: ['Pollo'] })
    expect(chefs.order_late!.data).toEqual({ count: 1, names: ['Carnes Norte'] })
    expect(chefs.expired!.data).toEqual({ count: 1, names: ['Ternera'] })
    expect(chefs.expiry_soon!.data).toEqual({ count: 1, names: ['Ternera'] })
    // Only the last 7 days; the template-generated prep of today is not overdue.
    expect(chefs.task_overdue!.data).toEqual({ count: 1, names: ['Apertura'] })
    expect(chefs.prep_pending).toBeUndefined()

    // A cook gets food-safety and their own prep, never stock or purchasing.
    await refresh(cook.userId)
    expect(Object.keys(byKind(await mine(cook.userId))).toSorted()).toEqual([
      'expired',
      'expiry_soon',
      'prep_pending',
    ])
    expect(byKind(await mine(cook.userId)).prep_pending!.data).toEqual({
      count: 2,
      names: ['Fondo oscuro', 'Sofrito'],
    })

    // Throttled: a second check within the minute does nothing.
    await refresh(chef.userId)
    await product('Atún', 'out')
    await db.user(chef.userId).query('select public.refresh_notifications($1)', [rid])
    expect(byKind(await mine(chef.userId)).stock_out!.data).toMatchObject({ count: 1 })
    await refresh(chef.userId)
    expect(byKind(await mine(chef.userId)).stock_out!.data).toEqual({
      count: 2,
      names: ['Atún', 'Ternera'],
    })

    // Read ones stay as they were; unread ones disappear when the situation is over.
    await db
      .user(chef.userId)
      .query('select public.mark_notifications_read($1, $2)', [
        rid,
        [byKind(await mine(chef.userId)).stock_low!.id],
      ])
    await db.admin(`update public.products set quick_status = 'ok' where restaurant_id = $1`, [rid])
    await refresh(chef.userId)
    const after = byKind(await mine(chef.userId))
    expect(after.stock_out).toBeUndefined()
    expect(after.stock_low!.read_at).not.toBeNull()
  })

  it('preferences and modules decide what arrives; cooks cannot ask for lead-only kinds', async () => {
    const rid = a.restaurantId
    await expectPgError(
      db
        .user(cook.userId)
        .query('select public.set_notification_preference($1, $2, false)', [rid, 'stock_out']),
      'invalid_kind',
    )
    await expectPgError(
      db
        .user(cook.userId)
        .query('select public.set_notification_preference($1, $2, false)', [rid, 'nonsense']),
      'invalid_kind',
    )
    await db
      .user(cook.userId)
      .query('select public.set_notification_preference($1, $2, false)', [rid, 'expiry_soon'])
    expect((await mine(cook.userId)).filter((n) => n.kind === 'expiry_soon' && !n.read_at)).toEqual(
      [],
    )
    await refresh(cook.userId)
    expect((await mine(cook.userId)).filter((n) => n.kind === 'expiry_soon' && !n.read_at)).toEqual(
      [],
    )
    expect(
      await db.user(cook.userId).query('select kind, enabled from public.notification_preferences'),
    ).toEqual([{ kind: 'expiry_soon', enabled: false }])
    expect(
      await db.user(chef.userId).query('select kind from public.notification_preferences'),
    ).toEqual([])

    // Module switched off: no new temperature notifications.
    await db.admin(
      `update public.restaurants set enabled_modules = array_remove(enabled_modules, 'haccp') where id = $1`,
      [rid],
    )
    await db.user(chef.userId).query('select public.mark_notifications_read($1, null)', [rid])
    await reading(cook.userId, 12)
    expect((await mine(chef.userId)).filter((n) => !n.read_at)).toEqual([])
  })

  it('what you can no longer receive is no longer shown (role or module changed)', async () => {
    const rid = a.restaurantId
    await db.admin(
      `update public.restaurants set enabled_modules = array_append(enabled_modules, 'haccp') where id = $1`,
      [rid],
    )
    expect(await kinds(chef.userId)).toContain('temperature')
    await db.admin(
      `update public.restaurants set enabled_modules = array_remove(enabled_modules, 'haccp') where id = $1`,
      [rid],
    )
    expect(await kinds(chef.userId)).not.toContain('temperature')
    await db.admin(
      `update public.restaurants set enabled_modules = array_append(enabled_modules, 'haccp') where id = $1`,
      [rid],
    )
    expect(await kinds(chef.userId)).toContain('order_late')
    await db.admin(`update public.restaurant_memberships set role = 'cook' where id = $1`, [
      chef.membershipId,
    ])
    const demoted = await kinds(chef.userId)
    for (const k of ['stock_low', 'order_late', 'task_overdue', 'temperature'])
      expect(demoted).not.toContain(k)
    expect(demoted).toContain('incident')
    await db.admin(`update public.restaurant_memberships set role = 'head_chef' where id = $1`, [
      chef.membershipId,
    ])
  })

  it('a change made without a known person (SQL editor) still notifies the reporter', async () => {
    const id = randomUUID()
    await db.admin(
      `insert into public.incidents (id, restaurant_id, title, category, priority, status, created_by, request_hash)
       values ($1, $2, 'Puerta rota', 'breakdown', 'normal', 'open', $3, 'x')`,
      [id, a.restaurantId, cook.userId],
    )
    await db.admin(
      `update public.incidents set status = 'resolved', resolved_at = now(), resolution = 'ok' where id = $1`,
      [id],
    )
    expect((await mine(cook.userId)).map((n) => n.dedupe_key)).toContain(`incident_resolved:${id}`)
  })

  it('mark all as read only touches your own', async () => {
    const before = (await mine(a.ownerId)).filter((n) => !n.read_at).length
    expect(before).toBeGreaterThan(0)
    const [row] = await db
      .user(cook.userId)
      .query<{ n: number }>('select public.mark_notifications_read($1, null) as n', [
        a.restaurantId,
      ])
    expect(row!.n).toBeGreaterThanOrEqual(0)
    expect((await mine(a.ownerId)).filter((x) => !x.read_at)).toHaveLength(before)
  })
})
