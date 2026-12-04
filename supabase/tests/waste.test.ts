import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { createTestDb, expectPgError, type TestDb } from './helpers/db'

let db: TestDb
let a: { restaurantId: string; ownerId: string }
let b: { restaurantId: string; ownerId: string }
let chefA: { userId: string }
let cookA: { userId: string }
let cook2A: { userId: string }
let cookB: { userId: string }
let today: string
let kgA: string
let gA: string
let fridgeA: string
let fridgeB: string
let milkA: string // exact tracking
let flourA: string // quick tracking
let productB: string
let reasonsA: Record<string, string>
let reasonB: string

const day = (offset: number) => {
  const d = new Date(`${today}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + offset)
  return d.toISOString().slice(0, 10)
}

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  return (await db.admin<T>(sql, params))[0]!
}

const unitOf = async (rid: string, code: string) =>
  (
    await one<{ id: string }>(
      `select id from public.units where restaurant_id = $1 and code = $2`,
      [rid, code],
    )
  ).id

async function product(userId: string, rid: string, name: string, mode: 'quick' | 'exact') {
  const [row] = await db
    .user(userId)
    .query<{ id: string }>(
      `insert into public.products (restaurant_id, name, tracking_mode, base_unit_id) values ($1, $2, $3, $4) returning id`,
      [rid, name, mode, await unitOf(rid, 'kg')],
    )
  return row!.id
}

type WasteInput = {
  rid?: string
  kind?: 'product' | 'preparation'
  product?: string | null
  name?: string | null
  quantity?: number
  unit?: string | null
  reason?: string
  location?: string | null
  on?: string
  notes?: string | null
  lot?: string | null
  stock?: boolean
}

const recordWaste = (userId: string, id: string, v: WasteInput = {}) =>
  db
    .user(userId)
    .query('select public.record_waste($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)', [
      v.rid ?? a.restaurantId,
      id,
      v.kind ?? 'product',
      v.product === undefined ? milkA : v.product,
      v.name ?? null,
      v.quantity ?? 1,
      v.unit === undefined ? kgA : v.unit,
      v.reason ?? reasonsA.spoiled,
      v.location === undefined ? fridgeA : v.location,
      v.on ?? today,
      v.notes ?? null,
      v.lot ?? null,
      v.stock ?? false,
    ])

const voidWaste = (userId: string, id: string, reason: string | null, restore = false) =>
  db.user(userId).query('select public.void_waste($1, $2, $3)', [id, reason, restore])

const balance = async (productId: string) =>
  (
    await one<{ q: string }>(
      'select quantity::text as q from public.inventory_balances where product_id = $1 and location_id = $2',
      [productId, fridgeA],
    )
  ).q

const record = (id: string) =>
  one<{
    quantity: string
    movement_id: string | null
    voided_at: string | null
    restore_movement_id: string | null
    source: string
    reason_id: string
    notes: string | null
    lot_id: string | null
  }>('select * , quantity::text as quantity from public.waste_records where id = $1', [id])

const stockIn = (qty: number) =>
  db
    .user(cookA.userId)
    .query('select public.record_stock_movement($1, $2, $3, $4, $5)', [
      milkA,
      'in',
      qty,
      fridgeA,
      randomUUID(),
    ])

beforeAll(async () => {
  db = await createTestDb()
  a = await db.createRestaurant('Restaurante A', 'w-owner-a@test.local')
  b = await db.createRestaurant('Restaurante B', 'w-owner-b@test.local')
  chefA = await db.addMember(a.restaurantId, 'w-chef-a@test.local', 'head_chef')
  cookA = await db.addMember(a.restaurantId, 'w-cook-a@test.local', 'cook')
  cook2A = await db.addMember(a.restaurantId, 'w-cook2-a@test.local', 'cook')
  cookB = await db.addMember(b.restaurantId, 'w-cook-b@test.local', 'cook')
  today = (await one<{ d: string }>('select private.local_today($1)::text as d', [a.restaurantId]))
    .d
  kgA = await unitOf(a.restaurantId, 'kg')
  gA = await unitOf(a.restaurantId, 'g')
  const fridge = async (rid: string) =>
    (
      await one<{ id: string }>(
        `select id from public.storage_locations where restaurant_id = $1 and kind = 'fridge'`,
        [rid],
      )
    ).id
  fridgeA = await fridge(a.restaurantId)
  fridgeB = await fridge(b.restaurantId)
  milkA = await product(chefA.userId, a.restaurantId, 'Leche fresca', 'exact')
  flourA = await product(chefA.userId, a.restaurantId, 'Harina', 'quick')
  productB = await product(b.ownerId, b.restaurantId, 'Producto B', 'quick')
  reasonsA = Object.fromEntries(
    (
      await db.admin<{ code: string; id: string }>(
        'select code, id from public.waste_reasons where restaurant_id = $1',
        [a.restaurantId],
      )
    ).map((r) => [r.code, r.id]),
  )
  reasonB = (
    await one<{ id: string }>(
      `select id from public.waste_reasons where restaurant_id = $1 and code = 'spoiled'`,
      [b.restaurantId],
    )
  ).id
})

describe('waste reasons', () => {
  it('every restaurant gets the eight defaults; leads add custom ones; cooks only read', async () => {
    expect(Object.keys(reasonsA).toSorted()).toEqual(
      [
        'breakage',
        'damaged',
        'expired',
        'other',
        'overproduction',
        'prep_error',
        'returned',
        'spoiled',
      ].toSorted(),
    )
    const visible = await db
      .user(cookB.userId)
      .query('select 1 from public.waste_reasons where restaurant_id = $1', [a.restaurantId])
    expect(visible).toHaveLength(0)

    await expectPgError(
      db
        .user(cookA.userId)
        .query(`insert into public.waste_reasons (restaurant_id, name) values ($1, 'Caída')`, [
          a.restaurantId,
        ]),
      'row-level security',
    )
    const renamed = await db
      .user(cookA.userId)
      .query(`update public.waste_reasons set name = 'X' where id = $1 returning id`, [
        reasonsA.spoiled,
      ])
    expect(renamed).toHaveLength(0)
    await db
      .user(chefA.userId)
      .query(
        `insert into public.waste_reasons (restaurant_id, name, sort_order) values ($1, 'Caída al suelo', 90)`,
        [a.restaurantId],
      )
    // Codes are reserved for the defaults (lot withdrawals are filed by code).
    await expectPgError(
      db
        .user(chefA.userId)
        .query(
          `insert into public.waste_reasons (restaurant_id, name, code) values ($1, 'Y', 'expired')`,
          [a.restaurantId],
        ),
      'permission denied',
    )
    await expectPgError(
      db
        .user(chefA.userId)
        .query(`update public.waste_reasons set code = 'other' where id = $1`, [reasonsA.spoiled]),
      'permission denied',
    )
  })
})

describe('waste records', () => {
  it('any member records waste; exact products leave stock once, atomically; retries are harmless', async () => {
    await stockIn(5)
    const id = randomUUID()
    const save = () => recordWaste(cookA.userId, id, { quantity: 2, stock: true })
    await save()
    await save() // retry after a lost answer: no second movement
    expect(await balance(milkA)).toBe('3.000')
    const movements = await db.admin(
      `select reason from public.inventory_movements where product_id = $1 and movement_type = 'waste'`,
      [milkA],
    )
    expect(movements).toHaveLength(1)
    expect((await record(id)).movement_id).not.toBeNull()
    // The same id with other content is not "saved".
    await expectPgError(
      recordWaste(cookA.userId, id, { quantity: 1, stock: true }),
      'operation_conflict',
    )
    await expectPgError(
      recordWaste(cook2A.userId, id, { quantity: 2, stock: true }),
      'operation_conflict',
    )

    // Not enough stock: nothing is recorded.
    const big = randomUUID()
    await expectPgError(
      recordWaste(cookA.userId, big, { quantity: 50, stock: true }),
      'insufficient_stock',
    )
    expect(await db.admin('select 1 from public.waste_records where id = $1', [big])).toHaveLength(
      0,
    )

    // Quick-tracked products are recorded without touching stock.
    await expectPgError(
      recordWaste(cookA.userId, randomUUID(), { product: flourA, stock: true }),
      'wrong_tracking_mode',
    )
    const flour = randomUUID()
    await recordWaste(cookA.userId, flour, { product: flourA, quantity: 0.5 })
    expect(await record(flour)).toMatchObject({ quantity: '0.500', movement_id: null })

    // Preparations: any unit of the restaurant, never stock.
    const prep = randomUUID()
    await recordWaste(cookA.userId, prep, {
      kind: 'preparation',
      product: null,
      name: 'Salsa holandesa',
      quantity: 300,
      unit: gA,
      reason: reasonsA.overproduction,
    })
    await expectPgError(
      recordWaste(cookA.userId, randomUUID(), {
        kind: 'preparation',
        product: null,
        name: 'Salsa',
        unit: gA,
        stock: true,
      }),
      'wrong_tracking_mode',
    )

    // Direct writes are impossible: only the RPC records.
    await expectPgError(
      db
        .user(cookA.userId)
        .query(
          `insert into public.waste_records (id, restaurant_id, kind, product_id, quantity, unit_id, reason_id, occurred_on, request_hash) values ($1, $2, 'product', $3, 1, $4, $5, $6, 'x')`,
          [randomUUID(), a.restaurantId, milkA, kgA, reasonsA.spoiled, today],
        ),
      'permission denied',
    )
    await expectPgError(
      db.user(cookA.userId).query('delete from public.waste_records where id = $1', [flour]),
      'permission denied',
    )
  })

  it('validates units, reasons, dates and references; nothing crosses restaurants', async () => {
    const bad = (v: WasteInput, error: string, user = cookA.userId) =>
      expectPgError(recordWaste(user, randomUUID(), v), error)
    await bad({ unit: gA }, 'invalid_unit') // products use their stock unit
    await bad({ quantity: 0 }, 'invalid_quantity')
    await bad({ quantity: 1.2345 }, 'invalid_quantity')
    await bad({ reason: reasonsA.other }, 'note_required')
    await bad({ on: day(1) }, 'invalid_date')
    await bad({ on: day(-31) }, 'invalid_date')
    await bad({ kind: 'preparation', product: null, name: 'x', unit: gA }, 'invalid_name')
    // Another restaurant's product, reason, location, lot or membership.
    await bad({ product: productB }, 'invalid_product')
    await bad({ reason: reasonB }, 'invalid_reason')
    await bad({ location: fridgeB }, 'invalid_location')
    await bad({ rid: a.restaurantId }, 'forbidden', cookB.userId)
    const lotB = randomUUID()
    await db
      .user(cookB.userId)
      .query(
        'select public.create_lot($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)',
        [
          b.restaurantId,
          lotB,
          'product',
          productB,
          null,
          day(3),
          'use_by',
          null,
          null,
          today,
          null,
          null,
          null,
          null,
          null,
        ],
      )
    await bad({ lot: lotB }, 'invalid_lot')
    // A lot of another product of the same restaurant.
    const lotFlour = randomUUID()
    await db
      .user(cookA.userId)
      .query(
        'select public.create_lot($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)',
        [
          a.restaurantId,
          lotFlour,
          'product',
          flourA,
          null,
          day(3),
          'use_by',
          null,
          null,
          today,
          null,
          null,
          null,
          null,
          null,
        ],
      )
    await bad({ lot: lotFlour }, 'invalid_lot')
    const withLot = randomUUID()
    await recordWaste(cookA.userId, withLot, { product: flourA, lot: lotFlour, on: day(-2) })
    expect((await record(withLot)).lot_id).toBe(lotFlour)
    // Archived reasons are not offered any more.
    await db.admin('update public.waste_reasons set archived_at = now() where id = $1', [
      reasonsA.returned,
    ])
    await bad({ reason: reasonsA.returned }, 'invalid_reason')

    const seenByB = await db
      .user(cookB.userId)
      .query('select 1 from public.waste_records where restaurant_id = $1', [a.restaurantId])
    expect(seenByB).toHaveLength(0)
  })

  it('voiding: the author the same day or a lead, with a reason; stock can be put back', async () => {
    await stockIn(4)
    const before = Number(await balance(milkA))
    const id = randomUUID()
    await recordWaste(cookA.userId, id, { quantity: 1.5, stock: true })
    expect(Number(await balance(milkA))).toBe(before - 1.5)

    await expectPgError(voidWaste(cook2A.userId, id, 'No es mío'), 'forbidden')
    await expectPgError(voidWaste(cookB.userId, id, 'Otro restaurante'), 'not_found')
    await expectPgError(voidWaste(cookA.userId, id, 'x'), 'reason_required')
    await voidWaste(cookA.userId, id, 'Me equivoqué de producto', true)
    await voidWaste(cookA.userId, id, 'Me equivoqué de producto', true) // retry: harmless
    expect(Number(await balance(milkA))).toBe(before)
    const r = await record(id)
    expect(r.voided_at).not.toBeNull()
    expect(r.restore_movement_id).not.toBeNull()
    await expectPgError(voidWaste(chefA.userId, id, 'Otra vez', false), 'already_voided')
    const audit = await db.admin(
      `select 1 from public.audit_logs where action = 'waste.voided' and entity_id = $1`,
      [id],
    )
    expect(audit).toHaveLength(1)

    // Without a stock movement there is nothing to put back; leads may void anyone's record.
    const quick = randomUUID()
    await recordWaste(cook2A.userId, quick, { product: flourA })
    await expectPgError(voidWaste(chefA.userId, quick, 'Duplicado', true), 'nothing_to_restore')
    await voidWaste(chefA.userId, quick, 'Duplicado', false)

    // Records of previous days: only leads.
    const old = randomUUID()
    await recordWaste(cookA.userId, old, { product: flourA, on: day(-1) })
    await db.admin(
      `update public.waste_records set created_at = now() - interval '2 days' where id = $1`,
      [old],
    )
    await expectPgError(voidWaste(cookA.userId, old, 'Error de ayer'), 'forbidden')
    await voidWaste(chefA.userId, old, 'Error de ayer')
  })

  it('a lot withdrawn with its stock taken out is filed in the waste register', async () => {
    await stockIn(2)
    const lot = randomUUID()
    await db
      .user(cookA.userId)
      .query(
        'select public.create_lot($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)',
        [
          a.restaurantId,
          lot,
          'product',
          milkA,
          null,
          day(-1),
          'use_by',
          'L-77',
          null,
          day(-4),
          null,
          1,
          null,
          fridgeA,
          null,
        ],
      )
    const ev = randomUUID()
    const withdraw = () =>
      db
        .user(cookA.userId)
        .query('select public.finish_lot($1, $2, $3, $4, $5, $6, $7)', [
          lot,
          ev,
          'withdrawn',
          'expired',
          null,
          1,
          fridgeA,
        ])
    await withdraw()
    await withdraw() // retry: still one record
    const rows = await db.admin<{
      reason_id: string
      quantity: string
      source: string
      notes: string
    }>(
      'select reason_id, quantity::text as quantity, source, notes from public.waste_records where lot_id = $1',
      [lot],
    )
    expect(rows).toEqual([
      { reason_id: reasonsA.expired, quantity: '1.000', source: 'lot_withdrawal', notes: 'L-77' },
    ])
    // Withdrawn without touching stock: not waste in the register.
    const lot2 = randomUUID()
    await db
      .user(cookA.userId)
      .query(
        'select public.create_lot($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)',
        [
          a.restaurantId,
          lot2,
          'product',
          flourA,
          null,
          day(2),
          'use_by',
          null,
          null,
          today,
          null,
          null,
          null,
          null,
          null,
        ],
      )
    await db
      .user(cookA.userId)
      .query('select public.finish_lot($1, $2, $3, $4, $5, $6, $7)', [
        lot2,
        randomUUID(),
        'withdrawn',
        'recall',
        null,
        null,
        null,
      ])
    expect(
      await db.admin('select 1 from public.waste_records where lot_id = $1', [lot2]),
    ).toHaveLength(0)
    // Withdrawal records are voided by leads only.
    const [w] = await db.admin<{ id: string }>(
      'select id from public.waste_records where lot_id = $1',
      [lot],
    )
    await expectPgError(voidWaste(cookA.userId, w!.id, 'No era merma'), 'forbidden')
  })
})

describe('waste voiding edge cases', () => {
  it('a record whose author was deleted (created_by NULL) can only be voided by leads', async () => {
    const id = randomUUID()
    await recordWaste(cookA.userId, id, { product: flourA })
    await db.admin('update public.waste_records set created_by = null where id = $1', [id])
    await expectPgError(voidWaste(cook2A.userId, id, 'No es mía'), 'forbidden')
    await voidWaste(chefA.userId, id, 'Autor dado de baja')
  })
})
