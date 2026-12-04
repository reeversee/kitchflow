import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { createTestDb, expectPgError, type TestDb } from './helpers/db'

let db: TestDb
let a: { restaurantId: string; ownerId: string }
let b: { restaurantId: string; ownerId: string }
let chefA: { userId: string; membershipId: string }
let cookA: { userId: string; membershipId: string }
let chefB: { userId: string; membershipId: string }
let today: string
const ids: Record<string, string> = {}

const day = (offset: number) => {
  const d = new Date(`${today}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + offset)
  return d.toISOString().slice(0, 10)
}
/** An instant at local noon (Atlantic/Canary is UTC+0/+1: noon UTC is the same local day). */
const at = (offset: number) => `${day(offset)}T12:00:00Z`

type Section =
  | 'stock'
  | 'waste'
  | 'checklists'
  | 'prep'
  | 'orders'
  | 'haccp'
  | 'expiry'
  | 'incidents'
  | 'activity'
type Report = Record<Section, Record<string, unknown>> & { from: string; to: string }

const report = (
  userId: string,
  from: string,
  to: string,
  filters: { category?: string; zone?: string; supplier?: string } = {},
  rid = a.restaurantId,
) =>
  db
    .user(userId)
    .query<{ r: Report }>('select public.report_overview($1, $2, $3, $4, $5, $6) as r', [
      rid,
      from,
      to,
      filters.category ?? null,
      filters.zone ?? null,
      filters.supplier ?? null,
    ])
    .then((r) => r[0]!.r)

async function seed(rid: string, key: string) {
  const one = async (sql: string, params: unknown[]) =>
    (await db.admin<{ id: string }>(sql, params))[0]!.id
  const unit = await one(`select id from public.units where restaurant_id = $1 and code = 'kg'`, [
    rid,
  ])
  const reason = (code: string) =>
    one(`select id from public.waste_reasons where restaurant_id = $1 and code = $2`, [rid, code])
  const catMeat = await one(
    `insert into public.product_categories (restaurant_id, name) values ($1, $2) returning id`,
    [rid, `Carnes ${key}`],
  )
  const catVeg = await one(
    `insert into public.product_categories (restaurant_id, name) values ($1, $2) returning id`,
    [rid, `Verduras ${key}`],
  )
  const product = (name: string, cat: string, status: string, archived = false) =>
    one(
      `insert into public.products (restaurant_id, name, category_id, base_unit_id, quick_status, archived_at)
       values ($1, $2, $3, $4, $5, $6) returning id`,
      [rid, name, cat, unit, status, archived ? new Date().toISOString() : null],
    )
  const beef = await product('Ternera', catMeat, 'out')
  await product('Pollo', catMeat, 'low')
  const tomato = await product('Tomate', catVeg, 'ok')
  await product('Lechuga', catVeg, 'low')
  await product('Viejo', catMeat, 'out', true)

  const waste = (
    productId: string | null,
    reasonId: string,
    occurred: string,
    voided = false,
    item: string | null = null,
  ) =>
    db.admin(
      `insert into public.waste_records (id, restaurant_id, kind, product_id, item_name, quantity, unit_id,
         reason_id, occurred_on, request_hash, voided_at, voided_by, void_reason)
       values ($1, $2, $3, $4, $5, 1, $6, $7, $8, 'x', $9, $10, $11)`,
      [
        randomUUID(),
        rid,
        productId ? 'product' : 'preparation',
        productId,
        item,
        unit,
        reasonId,
        occurred,
        voided ? new Date().toISOString() : null,
        voided ? a.ownerId : null,
        voided ? 'error' : null,
      ],
    )
  const expired = await reason('expired')
  const spoiled = await reason('spoiled')
  await waste(beef, expired, day(0))
  await waste(beef, expired, day(-1))
  await waste(beef, spoiled, day(-2))
  await waste(tomato, spoiled, day(0))
  await waste(beef, expired, day(0), true)
  await waste(null, spoiled, day(0), false, 'Salsa brava')
  await waste(beef, expired, day(-40))

  const zone = await one(
    `insert into public.restaurant_zones (restaurant_id, name) values ($1, $2) returning id`,
    [rid, `Cocina ${key}`],
  )
  const template = (name: string, kind: string, zoneId: string | null) =>
    one(
      `insert into public.checklist_templates (restaurant_id, name, kind, zone_id) values ($1, $2, $3, $4) returning id`,
      [rid, name, kind, zoneId],
    )
  const opening = await template('Apertura', 'opening', null)
  const cleaning = await template('Limpieza', 'cleaning', zone)
  const run = (tpl: string, date: string, kind: string, zoneId: string | null, done: boolean) =>
    one(
      `insert into public.checklist_runs (restaurant_id, template_id, run_date, title, kind, zone_id, status, completed_at)
       values ($1, $2, $3, 'x', $4, $5, $6, $7) returning id`,
      [rid, tpl, date, kind, zoneId, done ? 'completed' : 'open', done ? at(0) : null],
    )
  const doneRun = await run(opening, day(-1), 'opening', null, true)
  await run(opening, day(-2), 'opening', null, false)
  await run(opening, day(0), 'opening', null, false)
  await run(cleaning, day(-1), 'cleaning', zone, false)
  await db.admin(
    `insert into public.checklist_run_items (restaurant_id, run_id, text, response_type, done, result, done_at)
     values ($1, $2, 'Cámara', 'pass_fail', true, 'fail', now())`,
    [rid, doneRun],
  )

  const prep = (date: string, status: string, zoneId: string | null = null) =>
    db.admin(
      `insert into public.prep_tasks (restaurant_id, task_date, name, status, completed_at, zone_id)
       values ($1, $2, 'Sofrito', $3, $4, $5)`,
      [rid, date, status, status === 'done' ? at(-1) : null, zoneId],
    )
  await prep(day(0), 'pending')
  await prep(day(-1), 'done', zone)
  await prep(day(-1), 'pending')
  await prep(day(-1), 'cancelled')

  const supplier = (name: string) =>
    one(`insert into public.suppliers (restaurant_id, name) values ($1, $2) returning id`, [
      rid,
      name,
    ])
  const s1 = await supplier(`Carnes Norte ${key}`)
  const s2 = await supplier(`Huerta ${key}`)
  const order = (sid: string, status: string, expected: string | null) =>
    db.admin(
      `insert into public.purchase_orders (restaurant_id, supplier_id, status, expected_date, operation_id, request_hash, placed_at)
       values ($1, $2, $3, $4, $5, 'x', $6)`,
      [rid, sid, status, expected, randomUUID(), at(0)],
    )
  await order(s1, 'placed', day(-1))
  await order(s2, 'received', null)
  await order(s2, 'cancelled', null)

  const equipment = (name: string, zoneId: string | null, checks: string[]) =>
    one(
      `insert into public.haccp_equipment (restaurant_id, name, zone_id, max_temp, check_times, created_at)
       values ($1, $2, $3, 4, $4::time[], $5) returning id`,
      [rid, name, zoneId, checks, at(-3)],
    )
  const fridge = await equipment('Cámara 1', zone, ['09:00'])
  const table = await equipment('Mesa fría', null, [])
  const reading = async (
    eq: string,
    when: string,
    value: number,
    corrects: string | null = null,
  ) => {
    const id = randomUUID()
    const root = corrects
      ? (
          await db.admin<{ root_id: string }>(
            'select root_id from public.temperature_records where id = $1',
            [corrects],
          )
        )[0]!.root_id
      : id
    await db.admin(
      `insert into public.temperature_records (id, restaurant_id, equipment_id, value, max_temp, in_range, measured_at,
         root_id, corrects_id, correction_reason, operation_id, request_hash)
       values ($1, $2, $3, $4, 4, $5, $6, $7, $8, $9, $10, 'x')`,
      [
        id,
        rid,
        eq,
        value,
        value <= 4,
        when,
        root,
        corrects,
        corrects ? 'mal leído' : null,
        randomUUID(),
      ],
    )
    return id
  }
  await reading(fridge, at(-1), 3)
  const wrong = await reading(fridge, at(0), 9)
  await reading(fridge, at(0), 3, wrong)
  const deviated = await reading(table, at(0), 8)
  await reading(table, at(0), 7)
  await db.admin(
    `insert into public.corrective_actions (restaurant_id, record_id, action) values ($1, $2, 'Producto movido')`,
    [rid, deviated],
  )

  const lot = (
    status: string,
    dateType: string,
    expiry: string,
    extra: { reason?: string; supplier?: string } = {},
  ) =>
    db.admin(
      `insert into public.product_lots (id, restaurant_id, kind, product_id, expiry_date, date_type, status,
         finished_at, withdrawal_reason, supplier_id, request_hash, created_at)
       values ($1, $2, 'product', $3, $4, $5, $6, $7, $8, $9, 'x', $10)`,
      [
        randomUUID(),
        rid,
        beef,
        expiry,
        dateType,
        status,
        status === 'active' ? null : at(0),
        extra.reason ?? null,
        extra.supplier ?? null,
        at(-5),
      ],
    )
  await lot('active', 'use_by', day(-1), { supplier: s1 })
  await lot('active', 'best_before', day(-3))
  await lot('active', 'use_by', day(1))
  await lot('withdrawn', 'use_by', day(-1), { reason: 'expired', supplier: s1 })
  await lot('consumed', 'use_by', day(3))

  const incident = (
    status: string,
    priority: string,
    created: string,
    resolved: string | null,
    eq: string | null,
    zoneId: string | null,
  ) =>
    db.admin(
      `insert into public.incidents (id, restaurant_id, title, category, priority, status, created_at, resolved_at,
         resolution, equipment_id, zone_id, request_hash)
       values ($1, $2, 'Avería', 'breakdown', $3, $4, $5, $6, $7, $8, $9, 'x')`,
      [randomUUID(), rid, priority, status, created, resolved, resolved ? 'ok' : null, eq, zoneId],
    )
  await incident('open', 'urgent', at(0), null, fridge, zone)
  await incident('resolved', 'normal', `${day(-2)}T10:00:00Z`, `${day(-2)}T16:00:00Z`, fridge, null)
  await incident('in_progress', 'normal', at(-30), null, null, null)
  Object.assign(ids, { [`zone${key}`]: zone, [`meat${key}`]: catMeat, [`s1${key}`]: s1 })
}

beforeAll(async () => {
  db = await createTestDb()
  a = await db.createRestaurant('Restaurante A', 'r-owner-a@test.local')
  b = await db.createRestaurant('Restaurante B', 'r-owner-b@test.local')
  chefA = await db.addMember(a.restaurantId, 'r-chef-a@test.local', 'head_chef')
  cookA = await db.addMember(a.restaurantId, 'r-cook-a@test.local', 'cook')
  chefB = await db.addMember(b.restaurantId, 'r-chef-b@test.local', 'head_chef')
  today = (
    await db.admin<{ d: string }>(
      `select ((now() at time zone 'Atlantic/Canary')::date)::text as d`,
    )
  )[0]!.d
  await seed(a.restaurantId, 'A')
  await seed(b.restaurantId, 'B')
})

describe('reports', () => {
  it('leads only, own restaurant, sane ranges', async () => {
    await expectPgError(report(cookA.userId, day(-6), day(0)), 'forbidden')
    await expectPgError(report(chefB.userId, day(-6), day(0)), 'forbidden')
    await expectPgError(report(chefA.userId, day(0), day(-1)), 'invalid_range')
    await expectPgError(report(chefA.userId, day(-400), day(0)), 'invalid_range')
    await expectPgError(
      db.anon.query('select public.report_overview($1, $2, $3)', [a.restaurantId, day(0), day(0)]),
      'permission denied',
    )
    const r = await report(a.ownerId, day(-6), day(0))
    expect(r).toMatchObject({
      from: day(-6),
      to: day(0),
      today: day(0),
      timezone: 'Atlantic/Canary',
    })
  })

  it('counts what was recorded in the week, never another restaurant’s data', async () => {
    const r = await report(chefA.userId, day(-6), day(0))
    // Stock now: archived products are left out.
    expect(r.stock).toMatchObject({ total: 4, unknown: 0 })
    expect((r.stock.out as { name: string }[]).map((p) => p.name)).toEqual(['Ternera'])
    expect((r.stock.low as { name: string }[]).map((p) => p.name)).toEqual(['Lechuga', 'Pollo'])
    // Waste: voided and out-of-period records do not count; preparations do.
    expect(r.waste).toMatchObject({ records: 5, voided: 1 })
    expect(r.waste.top_items).toEqual([
      { name: 'Ternera', count: 3 },
      { name: 'Salsa brava', count: 1 },
      { name: 'Tomate', count: 1 },
    ])
    expect(r.checklists).toEqual({
      total: 3,
      completed: 1,
      missed: 1,
      cleaning_total: 1,
      cleaning_completed: 0,
      cleaning_missed: 1,
      open_today: 1,
      failed_items: 1,
    })
    expect(r.prep).toEqual({
      total: 3,
      done: 1,
      in_progress: 0,
      blocked: 0,
      pending: 1,
      overdue: 1,
    })
    expect(r.orders).toMatchObject({ placed: 2, open: 1, received: 1, cancelled: 1, late: 1 })
    // Temperatures in force: the corrected reading is replaced by its correction.
    expect(r.haccp).toMatchObject({
      readings: 4,
      out_of_range: 2,
      without_action: 1,
      pending_review: 1,
    })
    expect(r.haccp.equipment).toEqual([
      { name: 'Mesa fría', readings: 2, out_of_range: 2, days_without: null },
      // Created 3 days ago, one reading yesterday: 2 finished days without any reading.
      { name: 'Cámara 1', readings: 2, out_of_range: 0, days_without: 2 },
    ])
    expect(r.expiry).toMatchObject({
      registered: 5,
      consumed: 1,
      withdrawn: 1,
      withdrawn_by_reason: [{ reason: 'expired', count: 1 }],
      expired_now: 1,
      best_before_past_now: 1,
      expiring_soon_now: 1,
    })
    expect(r.incidents).toMatchObject({
      created: 2,
      resolved: 1,
      open_now: 2,
      urgent_open_now: 1,
      median_hours_to_resolve: 6,
      by_category: [{ category: 'breakdown', count: 2 }],
      top_equipment: [{ name: 'Cámara 1', count: 2 }],
    })
    expect(r.activity).toMatchObject({
      checklists_completed: 1,
      prep_done: 1,
      orders_placed: 3,
      incidents_created: 2,
    })
  })

  it('filters by category, zone and supplier', async () => {
    const meat = await report(chefA.userId, day(-6), day(0), { category: ids.meatA })
    expect(meat.stock).toMatchObject({ total: 2 })
    expect(meat.waste).toMatchObject({ records: 3 })
    const zone = await report(chefA.userId, day(-6), day(0), { zone: ids.zoneA })
    expect(zone.checklists).toMatchObject({ total: 0, cleaning_total: 1 })
    expect(zone.prep).toMatchObject({ total: 1, done: 1 })
    expect(zone.haccp).toMatchObject({ readings: 2 })
    expect(zone.incidents).toMatchObject({ created: 1, open_now: 1 })
    const supplier = await report(chefA.userId, day(-6), day(0), { supplier: ids.s1A })
    expect(supplier.orders).toMatchObject({ placed: 1, late: 1 })
    expect(supplier.expiry).toMatchObject({ withdrawn: 1, expired_now: 1, best_before_past_now: 0 })
    // Another restaurant's ids simply match nothing.
    const foreign = await report(chefA.userId, day(-6), day(0), { category: ids.meatB })
    expect(foreign.stock).toMatchObject({ total: 0 })
  })

  it('day limits follow the restaurant’s clock (instants, not UTC dates)', async () => {
    const c = await db.createRestaurant('Restaurante C', 'r-owner-c@test.local')
    await db.admin(`update public.restaurants set timezone = 'America/New_York' where id = $1`, [
      c.restaurantId,
    ])
    const incident = (created: string, resolved: string | null) =>
      db.admin(
        `insert into public.incidents (id, restaurant_id, title, category, priority, status,
           created_at, resolved_at, resolution, request_hash)
         values ($1, $2, 'Avería', 'breakdown', 'normal', $3, $4, $5, $6, 'x')`,
        [
          randomUUID(),
          c.restaurantId,
          resolved ? 'resolved' : 'open',
          created,
          resolved,
          resolved ? 'ok' : null,
        ],
      )
    // New York is UTC−5 in March: 04:30Z on the 2nd is still 23:30 on the 1st there.
    await incident('2026-03-02T04:30:00Z', null)
    await incident('2026-03-02T05:30:00Z', null)
    await incident('2026-03-01T04:59:00Z', null) // 23:59 on Feb 28 there
    // Created long before, resolved in the period: counts as resolved, not created.
    await incident('2025-01-01T12:00:00Z', '2026-03-01T15:00:00Z')
    const r = await report(c.ownerId, '2026-03-01', '2026-03-01', {}, c.restaurantId)
    expect(r.incidents).toMatchObject({ created: 1, resolved: 1, open_now: 3 })
    expect(r.activity).toMatchObject({ incidents_created: 1 })
  })

  it('a single day: today', async () => {
    const r = await report(chefA.userId, day(0), day(0))
    expect(r.waste).toMatchObject({ records: 3 })
    expect(r.checklists).toMatchObject({ total: 1, open_today: 1, missed: 0 })
    // Today is not finished: it never counts as a day without readings.
    expect(r.haccp.equipment).toContainEqual({
      name: 'Cámara 1',
      readings: 1,
      out_of_range: 0,
      days_without: 0,
    })
  })
})
