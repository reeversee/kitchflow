import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { createTestDb, expectPgError, type TestDb } from './helpers/db'

let db: TestDb
let a: { restaurantId: string; ownerId: string }
let b: { restaurantId: string; ownerId: string }
let chefA: { userId: string }
let cookA: { userId: string }
let cookB: { userId: string }
let today: string
let kgA: string
let fridgeA: string
let fridgeB: string
let milkA: string // exact tracking
let flourA: string // quick tracking
let productB: string
let supplierB: string

const day = (offset: number) => {
  const d = new Date(`${today}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + offset)
  return d.toISOString().slice(0, 10)
}

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  return (await db.admin<T>(sql, params))[0]!
}

async function product(userId: string, rid: string, name: string, mode: 'quick' | 'exact') {
  const unit = await one<{ id: string }>(
    `select id from public.units where restaurant_id = $1 and code = 'kg'`,
    [rid],
  )
  const [row] = await db
    .user(userId)
    .query<{ id: string }>(
      `insert into public.products (restaurant_id, name, tracking_mode, base_unit_id) values ($1, $2, $3, $4) returning id`,
      [rid, name, mode, unit.id],
    )
  return row!.id
}

type LotInput = {
  rid?: string
  kind?: 'product' | 'preparation'
  product?: string | null
  name?: string | null
  expiry?: string | null
  type?: string
  code?: string | null
  supplier?: string | null
  received?: string | null
  produced?: string | null
  quantity?: number | null
  unit?: string | null
  location?: string | null
}

const createLot = (userId: string, id: string, v: LotInput = {}) =>
  db
    .user(userId)
    .query(
      'select public.create_lot($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)',
      [
        v.rid ?? a.restaurantId,
        id,
        v.kind ?? 'product',
        v.product === undefined ? milkA : v.product,
        v.name ?? null,
        v.expiry === undefined ? day(3) : v.expiry,
        v.type ?? 'use_by',
        v.code ?? 'L-001',
        v.supplier ?? null,
        v.received === undefined ? today : v.received,
        v.produced ?? null,
        v.quantity ?? null,
        v.unit ?? null,
        v.location ?? null,
        null,
      ],
    )

const openLot = (
  userId: string,
  id: string,
  opened: string,
  expiry: string | null,
  ev = randomUUID(),
) => db.user(userId).query('select public.open_lot($1, $2, $3, $4)', [id, ev, opened, expiry])

const changeExpiry = (
  userId: string,
  id: string,
  expiry: string,
  type: string,
  reason: string | null,
  ev = randomUUID(),
) =>
  db
    .user(userId)
    .query('select public.change_lot_expiry($1, $2, $3, $4, $5)', [id, ev, expiry, type, reason])

const finishLot = (
  userId: string,
  id: string,
  outcome: string,
  opts: { reason?: string; note?: string; waste?: number; location?: string; ev?: string } = {},
) =>
  db
    .user(userId)
    .query('select public.finish_lot($1, $2, $3, $4, $5, $6, $7)', [
      id,
      opts.ev ?? randomUUID(),
      outcome,
      opts.reason ?? null,
      opts.note ?? null,
      opts.waste ?? null,
      opts.location ?? null,
    ])

const lot = (id: string) =>
  one<{
    status: string
    expiry_date: string
    date_type: string
    opened_on: string | null
    withdrawal_reason: string | null
    quantity: string | null
    unit_id: string | null
  }>(
    `select status, expiry_date::text, date_type, opened_on::text, withdrawal_reason, quantity::text, unit_id
     from public.product_lots where id = $1`,
    [id],
  )

const events = (id: string) =>
  db.admin<{
    kind: string
    from_value: string | null
    to_value: string | null
    movement_id: string | null
  }>(
    'select kind, from_value, to_value, movement_id from public.lot_events where lot_id = $1 order by created_at, kind',
    [id],
  )

const ALL_PENDING = {}
const setAllergens = (
  userId: string,
  productId: string,
  statuses: Record<string, string>,
  expected: number | null,
  notes: string | null = null,
) =>
  db
    .user(userId)
    .query<{ v: number }>('select public.set_product_allergens($1, $2, $3, $4) as v', [
      productId,
      JSON.stringify(statuses),
      notes,
      expected,
    ])
    .then((r) => r[0]!.v)

beforeAll(async () => {
  db = await createTestDb()
  a = await db.createRestaurant('Restaurante A', 'la-owner-a@test.local')
  b = await db.createRestaurant('Restaurante B', 'la-owner-b@test.local')
  chefA = await db.addMember(a.restaurantId, 'la-chef-a@test.local', 'head_chef')
  cookA = await db.addMember(a.restaurantId, 'la-cook-a@test.local', 'cook')
  cookB = await db.addMember(b.restaurantId, 'la-cook-b@test.local', 'cook')
  today = (await one<{ d: string }>('select private.local_today($1)::text as d', [a.restaurantId]))
    .d
  kgA = (
    await one<{ id: string }>(
      `select id from public.units where restaurant_id = $1 and code = 'kg'`,
      [a.restaurantId],
    )
  ).id
  fridgeA = (
    await one<{ id: string }>(
      `select id from public.storage_locations where restaurant_id = $1 and kind = 'fridge'`,
      [a.restaurantId],
    )
  ).id
  fridgeB = (
    await one<{ id: string }>(
      `select id from public.storage_locations where restaurant_id = $1 and kind = 'fridge'`,
      [b.restaurantId],
    )
  ).id
  milkA = await product(chefA.userId, a.restaurantId, 'Leche fresca', 'exact')
  flourA = await product(chefA.userId, a.restaurantId, 'Harina', 'quick')
  productB = await product(b.ownerId, b.restaurantId, 'Producto B', 'quick')
  supplierB = (
    await one<{ id: string }>(
      `insert into public.suppliers (restaurant_id, name) values ($1, 'Proveedor B') returning id`,
      [b.restaurantId],
    )
  ).id
})

describe('lots', () => {
  it('any member registers a lot; idempotent by id; conflicting reuse rejected; isolated', async () => {
    const id = randomUUID()
    await createLot(cookA.userId, id, { quantity: 2, location: fridgeA })
    await createLot(cookA.userId, id, { quantity: 2, location: fridgeA })
    expect(await db.admin('select 1 from public.product_lots where id = $1', [id])).toHaveLength(1)
    expect((await events(id)).map((e) => e.kind)).toEqual(['created'])
    // Products are counted in their base unit.
    expect(await lot(id)).toMatchObject({ status: 'active', quantity: '2.000', unit_id: kgA })
    await expectPgError(createLot(cookA.userId, id, { expiry: day(9) }), 'operation_conflict')
    await expectPgError(
      createLot(chefA.userId, id, { quantity: 2, location: fridgeA }),
      'operation_conflict',
    )
    await expectPgError(createLot(cookB.userId, randomUUID()), 'forbidden')
    expect(
      await db.user(cookB.userId).query('select 1 from public.product_lots where id = $1', [id]),
    ).toHaveLength(0)
    expect(
      await db.user(cookA.userId).query('select 1 from public.lot_events where lot_id = $1', [id]),
    ).toHaveLength(1)
    // Other restaurants' catalog cannot be referenced.
    await expectPgError(
      createLot(cookA.userId, randomUUID(), { product: productB }),
      'invalid_product',
    )
    await expectPgError(
      createLot(cookA.userId, randomUUID(), { supplier: supplierB }),
      'invalid_supplier',
    )
    await expectPgError(
      createLot(cookA.userId, randomUUID(), { location: fridgeB }),
      'invalid_location',
    )
    // Clients never write directly.
    await expectPgError(
      db
        .user(chefA.userId)
        .query(`update public.product_lots set expiry_date = $2 where id = $1`, [id, day(30)]),
      'permission denied',
    )
    await expectPgError(
      db.user(chefA.userId).query('delete from public.lot_events where lot_id = $1', [id]),
      'permission denied',
    )
    expect(
      await db.anon.query('select 1 from public.product_lots').catch((e: Error) => e.message),
    ).toContain('permission denied')
  })

  it('validates dates, names and quantities; never invents dates', async () => {
    await expectPgError(createLot(cookA.userId, randomUUID(), { expiry: null }), 'expiry_required')
    await expectPgError(
      createLot(cookA.userId, randomUUID(), { type: 'eat_soon' }),
      'invalid_date_type',
    )
    await expectPgError(
      createLot(cookA.userId, randomUUID(), { received: day(1), expiry: day(5) }),
      'invalid_date',
    )
    await expectPgError(
      createLot(cookA.userId, randomUUID(), { received: today, expiry: day(-1) }),
      'expiry_before_start',
    )
    await expectPgError(
      createLot(cookA.userId, randomUUID(), { kind: 'preparation', product: null, name: ' ' }),
      'invalid_name',
    )
    await expectPgError(
      createLot(cookA.userId, randomUUID(), { quantity: 1.2345 }),
      'invalid_quantity',
    )
    await expectPgError(
      createLot(cookA.userId, randomUUID(), {
        kind: 'preparation',
        product: null,
        name: 'Fondo oscuro',
        quantity: 3,
      }),
      'invalid_unit',
    )
    // An in-house preparation with its production date and an already-past date is accepted
    // (it is a record of reality: the app shows it as expired).
    const prep = randomUUID()
    await createLot(cookA.userId, prep, {
      kind: 'preparation',
      product: null,
      name: 'Fondo oscuro',
      received: null,
      produced: day(-4),
      expiry: day(-1),
      quantity: 3,
      unit: kgA,
    })
    expect(await lot(prep)).toMatchObject({ status: 'active', expiry_date: day(-1) })
  })

  it('opening: anyone records it and may only make the date stricter; leads may extend', async () => {
    const id = randomUUID()
    await createLot(cookA.userId, id, { expiry: day(10) })
    await expectPgError(openLot(cookA.userId, id, day(1), null), 'invalid_date')
    await expectPgError(openLot(cookA.userId, id, today, day(12)), 'extend_forbidden')
    await expectPgError(openLot(cookA.userId, id, today, day(-1)), 'invalid_date')
    const ev = randomUUID()
    await openLot(cookA.userId, id, today, day(3), ev)
    await openLot(cookA.userId, id, today, day(3), ev) // retry
    await expectPgError(openLot(cookA.userId, id, today, day(2), ev), 'operation_conflict')
    await expectPgError(openLot(cookA.userId, id, today, null), 'already_opened')
    expect(await lot(id)).toMatchObject({ opened_on: today, expiry_date: day(3) })
    expect((await events(id)).map((e) => [e.kind, e.from_value, e.to_value])).toEqual([
      ['created', null, `${day(10)} use_by`],
      ['opened', day(10), day(3)],
    ])
    const lead = randomUUID()
    await createLot(cookA.userId, lead, { expiry: day(2) })
    await openLot(chefA.userId, lead, today, day(4))
    expect(await lot(lead)).toMatchObject({ expiry_date: day(4) })
    const audit = await db.admin(
      `select 1 from public.audit_logs where action = 'lots.expiry_changed' and entity_id = $1`,
      [lead],
    )
    expect(audit).toHaveLength(1)
  })

  it('date corrections: stricter by anyone, extending or changing the type only by leads', async () => {
    const id = randomUUID()
    await createLot(cookA.userId, id, { expiry: day(6) })
    await expectPgError(changeExpiry(cookA.userId, id, day(4), 'use_by', null), 'reason_required')
    await expectPgError(changeExpiry(cookA.userId, id, day(6), 'use_by', 'Nada'), 'no_change')
    await expectPgError(
      changeExpiry(cookA.userId, id, day(8), 'use_by', 'Etiqueta mal'),
      'extend_forbidden',
    )
    await expectPgError(
      changeExpiry(cookA.userId, id, day(6), 'best_before', 'Es preferente'),
      'extend_forbidden',
    )
    await expectPgError(
      changeExpiry(cookA.userId, id, day(-1), 'use_by', 'Antes de recibir'),
      'expiry_before_start',
    )
    await changeExpiry(cookA.userId, id, day(4), 'use_by', 'Envase dañado')
    await changeExpiry(chefA.userId, id, day(9), 'best_before', 'Según etiqueta del proveedor')
    expect(await lot(id)).toMatchObject({ expiry_date: day(9), date_type: 'best_before' })
    expect((await events(id)).filter((e) => e.kind === 'expiry_changed')).toHaveLength(2)
    await expectPgError(
      db
        .user(cookB.userId)
        .query('select public.change_lot_expiry($1, $2, $3, $4, $5)', [
          id,
          randomUUID(),
          day(1),
          'use_by',
          'Ajeno',
        ]),
      'not_found',
    )
  })

  it('finishing: used up or withdrawn with a reason; withdrawal can take the stock out atomically', async () => {
    // 5 kg of milk in the fridge.
    await db
      .user(cookA.userId)
      .query('select public.record_stock_movement($1, $2, $3, $4, $5)', [
        milkA,
        'in',
        5,
        fridgeA,
        randomUUID(),
      ])
    const id = randomUUID()
    await createLot(cookA.userId, id, {
      quantity: 2,
      location: fridgeA,
      received: day(-5),
      expiry: day(-1),
    })
    await expectPgError(finishLot(cookA.userId, id, 'withdrawn'), 'reason_required')
    await expectPgError(
      finishLot(cookA.userId, id, 'withdrawn', { reason: 'other' }),
      'note_required',
    )
    await expectPgError(
      finishLot(cookA.userId, id, 'consumed', { waste: 1, location: fridgeA }),
      'invalid_outcome',
    )
    // A failed stock movement rolls the whole withdrawal back.
    await expectPgError(
      finishLot(cookA.userId, id, 'withdrawn', { reason: 'expired', waste: 9, location: fridgeA }),
      'insufficient_stock',
    )
    expect(await lot(id)).toMatchObject({ status: 'active' })

    const ev = randomUUID()
    const withdraw = () =>
      finishLot(cookA.userId, id, 'withdrawn', {
        reason: 'expired',
        waste: 2,
        location: fridgeA,
        ev,
      })
    await withdraw()
    await withdraw() // retry: no second waste movement
    await expectPgError(
      finishLot(cookA.userId, id, 'withdrawn', { reason: 'spoiled', ev }),
      'operation_conflict',
    )
    expect(await lot(id)).toMatchObject({ status: 'withdrawn', withdrawal_reason: 'expired' })
    const balance = await one<{ q: string }>(
      'select quantity::text as q from public.inventory_balances where product_id = $1 and location_id = $2',
      [milkA, fridgeA],
    )
    expect(balance.q).toBe('3.000')
    const wastes = await db.admin(
      `select 1 from public.inventory_movements where product_id = $1 and movement_type = 'waste'`,
      [milkA],
    )
    expect(wastes).toHaveLength(1)
    expect((await events(id)).at(-1)).toMatchObject({ kind: 'withdrawn', to_value: 'expired' })
    expect((await events(id)).at(-1)!.movement_id).not.toBeNull()
    await expectPgError(finishLot(cookA.userId, id, 'consumed'), 'lot_finished')

    // Quick-mode products have no exact stock to take out.
    const flour = randomUUID()
    await createLot(cookA.userId, flour, { product: flourA })
    await expectPgError(
      finishLot(cookA.userId, flour, 'withdrawn', {
        reason: 'damaged',
        waste: 1,
        location: fridgeA,
      }),
      'wrong_tracking_mode',
    )
    await finishLot(cookA.userId, flour, 'consumed')
    expect(await lot(flour)).toMatchObject({ status: 'consumed', withdrawal_reason: null })
  })

  it('a lot quantity is never reinterpreted in another unit (2 kg must not become 2 g)', async () => {
    const gA = (
      await one<{ id: string }>(
        `select id from public.units where restaurant_id = $1 and code = 'g'`,
        [a.restaurantId],
      )
    ).id
    const cream = await product(chefA.userId, a.restaurantId, 'Nata', 'exact')
    const id = randomUUID()
    await createLot(cookA.userId, id, { product: cream, quantity: 2, location: fridgeA })
    expect(await lot(id)).toMatchObject({ quantity: '2.000', unit_id: kgA })
    // No stock history yet, but the lot's quantity is in kg: the base unit is locked.
    await expectPgError(
      db
        .user(chefA.userId)
        .query('update public.products set base_unit_id = $2 where id = $1', [cream, gA]),
      'unit_locked',
    )
    // Legacy data recorded in another unit: the withdrawal refuses to take it out as base units.
    await db.admin('update public.product_lots set unit_id = $2 where id = $1', [id, gA])
    await db
      .user(cookA.userId)
      .query('select public.record_stock_movement($1, $2, $3, $4, $5)', [
        cream,
        'in',
        5,
        fridgeA,
        randomUUID(),
      ])
    await expectPgError(
      finishLot(cookA.userId, id, 'withdrawn', { reason: 'spoiled', waste: 2, location: fridgeA }),
      'unit_mismatch',
    )
    expect(await lot(id)).toMatchObject({ status: 'active' })
    // Withdrawing without touching stock is still possible.
    await finishLot(cookA.userId, id, 'withdrawn', { reason: 'spoiled' })
  })

  it('only leads reopen a finished lot, with a reason; history is kept', async () => {
    const id = randomUUID()
    await createLot(cookA.userId, id)
    await finishLot(cookA.userId, id, 'consumed')
    const reopen = (userId: string, reason: string | null) =>
      db.user(userId).query('select public.reopen_lot($1, $2, $3)', [id, randomUUID(), reason])
    await expectPgError(reopen(cookA.userId, 'Error'), 'forbidden')
    await expectPgError(reopen(chefA.userId, null), 'reason_required')
    await reopen(chefA.userId, 'Marcado por error')
    expect(await lot(id)).toMatchObject({ status: 'active' })
    await expectPgError(reopen(chefA.userId, 'Otra vez'), 'lot_active')
    expect((await events(id)).map((e) => e.kind)).toEqual(['created', 'consumed', 'reopened'])
  })
})

describe('allergens', () => {
  it('only leads verify; missing answers stay pending; members of other restaurants see nothing', async () => {
    await expectPgError(
      setAllergens(cookA.userId, flourA, { gluten: 'contains' }, null),
      'forbidden',
    )
    await expectPgError(
      setAllergens(cookB.userId, flourA, { gluten: 'contains' }, null),
      'not_found',
    )
    await expectPgError(
      setAllergens(chefA.userId, flourA, { glutenish: 'contains' }, null),
      'invalid_allergen',
    )
    await expectPgError(
      setAllergens(chefA.userId, flourA, { gluten: 'maybe' }, null),
      'invalid_allergen_status',
    )

    const v1 = await setAllergens(
      chefA.userId,
      flourA,
      { gluten: 'contains', soybeans: 'may_contain', milk: 'free', eggs: 'pending' },
      null,
      'Línea compartida con soja',
    )
    expect(v1).toBe(1)
    const rows = await db
      .user(cookA.userId)
      .query<{ allergen: string; status: string }>(
        'select allergen, status from public.product_allergens where product_id = $1 order by allergen',
        [flourA],
      )
    // "eggs: pending" is not stored: absence = pending verification.
    expect(rows).toEqual([
      { allergen: 'gluten', status: 'contains' },
      { allergen: 'milk', status: 'free' },
      { allergen: 'soybeans', status: 'may_contain' },
    ])
    const profile = await one<{ verified_by: string; version: number }>(
      'select verified_by, version from public.product_allergen_profiles where product_id = $1',
      [flourA],
    )
    expect(profile).toMatchObject({ verified_by: chefA.userId, version: 1 })
    expect(
      await db
        .user(cookB.userId)
        .query('select 1 from public.product_allergens where product_id = $1', [flourA]),
    ).toHaveLength(0)
    await expectPgError(
      db.user(chefA.userId).query(
        `insert into public.product_allergens (restaurant_id, product_id, allergen, status)
                values ($1, $2, 'celery', 'free')`,
        [a.restaurantId, flourA],
      ),
      'permission denied',
    )
    const audit = await db.admin(
      `select 1 from public.audit_logs where action = 'allergens.verified' and entity_id = $1`,
      [flourA],
    )
    expect(audit).toHaveLength(1)
  })

  it('never overwrites a newer verification; a retry is harmless; re-verifying bumps the version', async () => {
    const id = await product(chefA.userId, a.restaurantId, 'Mostaza Dijon', 'quick')
    const answers = { mustard: 'contains', sulphites: 'contains' }
    expect(await setAllergens(chefA.userId, id, answers, null)).toBe(1)
    // Lost response → the same request is sent again: same version, nothing changes.
    expect(await setAllergens(chefA.userId, id, answers, null)).toBe(1)
    // Someone with an old screen (expects no verification) cannot overwrite it.
    await expectPgError(setAllergens(a.ownerId, id, ALL_PENDING, null), 'stale_version')
    // Re-verifying with the current version records the new verifier, even with the same answers.
    expect(await setAllergens(a.ownerId, id, answers, 1)).toBe(2)
    const profile = await one<{ verified_by: string }>(
      'select verified_by from public.product_allergen_profiles where product_id = $1',
      [id],
    )
    expect(profile.verified_by).toBe(a.ownerId)
    await expectPgError(setAllergens(chefA.userId, id, answers, 1), 'stale_version')
  })
})
