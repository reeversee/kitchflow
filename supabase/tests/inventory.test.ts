import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { createTestDb, expectPgError, type TestDb } from './helpers/db'

let db: TestDb
let a: { restaurantId: string; ownerId: string }
let b: { restaurantId: string; ownerId: string }
let chefA: { userId: string }
let cookA: { userId: string }
let cookB: { userId: string }

type Ids = { kg: string; unit: string; box: string; fridge: string; dry: string; dairy: string }
let idsA: Ids
let idsB: Ids

async function catalogIds(restaurantId: string): Promise<Ids> {
  const one = async (sql: string) => (await db.admin<{ id: string }>(sql, [restaurantId]))[0]!.id
  return {
    kg: await one(`select id from public.units where restaurant_id = $1 and code = 'kg'`),
    unit: await one(`select id from public.units where restaurant_id = $1 and code = 'unit'`),
    box: await one(`select id from public.units where restaurant_id = $1 and code = 'box'`),
    fridge: await one(
      `select id from public.storage_locations where restaurant_id = $1 and kind = 'fridge'`,
    ),
    dry: await one(
      `select id from public.storage_locations where restaurant_id = $1 and kind = 'dry_store'`,
    ),
    dairy: await one(
      `select id from public.product_categories where restaurant_id = $1 order by sort_order offset 4 limit 1`,
    ),
  }
}

async function createProduct(
  userId: string,
  restaurantId: string,
  ids: Ids,
  values: { name: string; mode?: 'quick' | 'exact'; min?: number | null },
) {
  const [row] = await db.user(userId).query<{ id: string }>(
    `insert into public.products (restaurant_id, name, category_id, tracking_mode, base_unit_id, min_stock, default_location_id)
     values ($1, $2, $3, $4, $5, $6, $7) returning id`,
    [
      restaurantId,
      values.name,
      ids.dairy,
      values.mode ?? 'quick',
      ids.kg,
      values.min ?? null,
      ids.fridge,
    ],
  )
  return row!.id
}

type StockResult = {
  status: string
  quantity: number
  stock_version: number
  replayed: boolean
  conflict?: boolean
}

function move(
  userId: string,
  productId: string,
  type: string,
  qty: number,
  locationId: string,
  opts: { op?: string; reason?: string; to?: string } = {},
) {
  return db
    .user(userId)
    .query<{ r: StockResult }>(
      'select public.record_stock_movement($1, $2, $3, $4, $5, $6, $7) as r',
      [
        productId,
        type,
        qty,
        locationId,
        opts.op ?? randomUUID(),
        opts.reason ?? null,
        opts.to ?? null,
      ],
    )
    .then((rows) => rows[0]!.r)
}

function quick(
  userId: string,
  productId: string,
  status: string,
  op = randomUUID(),
  expected: number | null = null,
) {
  return db
    .user(userId)
    .query<{ r: StockResult }>('select public.set_quick_status($1, $2, $3, $4) as r', [
      productId,
      status,
      op,
      expected,
    ])
    .then((rows) => rows[0]!.r)
}

beforeAll(async () => {
  db = await createTestDb()
  a = await db.createRestaurant('Restaurante A', 'inv-owner-a@test.local')
  b = await db.createRestaurant('Ristorante B', 'inv-owner-b@test.local')
  await db.admin(`update public.restaurants set default_locale = 'it' where id = $1`, [
    b.restaurantId,
  ])
  chefA = await db.addMember(a.restaurantId, 'inv-chef-a@test.local', 'head_chef')
  cookA = await db.addMember(a.restaurantId, 'inv-cook-a@test.local', 'cook')
  cookB = await db.addMember(b.restaurantId, 'inv-cook-b@test.local', 'cook')
  idsA = await catalogIds(a.restaurantId)
  idsB = await catalogIds(b.restaurantId)
})

describe('defaults', () => {
  it('every new restaurant gets editable units, categories and locations', async () => {
    const [counts] = await db.admin<{ u: number; c: number; l: number }>(
      `select (select count(*)::int from public.units where restaurant_id = $1) as u,
              (select count(*)::int from public.product_categories where restaurant_id = $1) as c,
              (select count(*)::int from public.storage_locations where restaurant_id = $1) as l`,
      [a.restaurantId],
    )
    expect(counts).toEqual({ u: 12, c: 18, l: 6 })
    const [cat] = await db.admin<{ name: string }>(
      'select name from public.product_categories where restaurant_id = $1 order by sort_order limit 1',
      [a.restaurantId],
    )
    expect(cat!.name).toBe('Carnes')
  })
})

describe('catalog permissions', () => {
  it('head chef creates products; cook cannot', async () => {
    const id = await createProduct(chefA.userId, a.restaurantId, idsA, {
      name: 'Nata para cocinar',
    })
    expect(id).toBeTruthy()
    await expectPgError(
      createProduct(cookA.userId, a.restaurantId, idsA, { name: 'Intento cocinero' }),
      'row-level security',
    )
  })

  it('stamps the real author, ignoring client values', async () => {
    const id = await createProduct(chefA.userId, a.restaurantId, idsA, { name: 'Parmesano' })
    const [row] = await db.admin<{ created_by: string; updated_by: string }>(
      'select created_by, updated_by from public.products where id = $1',
      [id],
    )
    expect(row).toEqual({ created_by: chefA.userId, updated_by: chefA.userId })
  })

  it('cannot reference another restaurant’s unit, category or location', async () => {
    await expectPgError(
      db
        .user(a.ownerId)
        .query(
          `insert into public.products (restaurant_id, name, base_unit_id) values ($1, 'Cruzado', $2)`,
          [a.restaurantId, idsB.kg],
        ),
      'products_base_unit_fk',
    )
    const id = await createProduct(a.ownerId, a.restaurantId, idsA, { name: 'Tomate' })
    await expectPgError(
      db
        .user(a.ownerId)
        .query('update public.products set category_id = $2 where id = $1', [id, idsB.dairy]),
      'products_category_fk',
    )
    await expectPgError(
      db
        .user(a.ownerId)
        .query('update public.products set default_location_id = $2 where id = $1', [
          id,
          idsB.fridge,
        ]),
      'products_default_location_fk',
    )
  })

  it('cannot create rows in a restaurant one does not manage', async () => {
    await expectPgError(
      db
        .user(a.ownerId)
        .query(`insert into public.product_categories (restaurant_id, name) values ($1, 'X')`, [
          b.restaurantId,
        ]),
      'row-level security',
    )
  })

  it('stock columns and tenant are not writable directly', async () => {
    const id = await createProduct(a.ownerId, a.restaurantId, idsA, { name: 'Cebolla' })
    await expectPgError(
      db
        .user(a.ownerId)
        .query(`update public.products set quick_status = 'ok' where id = $1`, [id]),
      'permission denied',
    )
    await expectPgError(
      db
        .user(a.ownerId)
        .query(`update public.products set restaurant_id = $2 where id = $1`, [id, b.restaurantId]),
      'permission denied',
    )
    await expectPgError(
      db
        .user(a.ownerId)
        .query(
          `insert into public.inventory_balances (restaurant_id, product_id, location_id, quantity) values ($1, $2, $3, 100)`,
          [a.restaurantId, id, idsA.fridge],
        ),
      'permission denied',
    )
    await expectPgError(
      db.user(a.ownerId).query(`delete from public.inventory_movements`),
      'permission denied',
    )
  })

  it('product names are unique per restaurant (case-insensitive) but not across restaurants', async () => {
    await createProduct(a.ownerId, a.restaurantId, idsA, { name: 'Harina' })
    await expectPgError(
      createProduct(chefA.userId, a.restaurantId, idsA, { name: 'HARINA' }),
      'products_name_unique',
    )
    await expect(
      createProduct(b.ownerId, b.restaurantId, idsB, { name: 'Harina' }),
    ).resolves.toBeTruthy()
  })

  it('members of another restaurant see nothing', async () => {
    const products = await db
      .user(cookB.userId)
      .query('select id from public.products where restaurant_id = $1', [a.restaurantId])
    expect(products).toHaveLength(0)
    const stock = await db
      .user(cookB.userId)
      .query('select * from public.product_stock where restaurant_id = $1', [a.restaurantId])
    expect(stock).toHaveLength(0)
  })
})

describe('quick stock', () => {
  it('any member records status with history; replaying the same operation is a no-op', async () => {
    const id = await createProduct(chefA.userId, a.restaurantId, idsA, { name: 'Huevos' })
    const op = randomUUID()
    const first = await quick(cookA.userId, id, 'low', op)
    expect(first).toMatchObject({ status: 'low', stock_version: 1, replayed: false })
    const replay = await quick(cookA.userId, id, 'low', op)
    expect(replay).toMatchObject({ status: 'low', stock_version: 1, replayed: true })
    const [hist] = await db.admin<{ n: number }>(
      `select count(*)::int as n from public.inventory_movements where product_id = $1`,
      [id],
    )
    expect(hist!.n).toBe(1)
  })

  it('optional version check reports conflicts instead of overwriting', async () => {
    const id = await createProduct(chefA.userId, a.restaurantId, idsA, { name: 'Champiñones' })
    await quick(cookA.userId, id, 'ok')
    const stale = await quick(chefA.userId, id, 'out', randomUUID(), 0)
    expect(stale).toMatchObject({ conflict: true, status: 'ok', stock_version: 1 })
  })

  it('cannot touch another restaurant’s product (same error as non-existent)', async () => {
    const id = await createProduct(a.ownerId, a.restaurantId, idsA, { name: 'Solomillo' })
    await expectPgError(quick(cookB.userId, id, 'out'), 'not_found')
    await expectPgError(quick(cookB.userId, randomUUID(), 'out'), 'not_found')
  })

  it('rejects exact-mode products and archived products', async () => {
    const exact = await createProduct(a.ownerId, a.restaurantId, idsA, {
      name: 'Aceite',
      mode: 'exact',
    })
    await expectPgError(quick(cookA.userId, exact, 'ok'), 'wrong_tracking_mode')
    const old = await createProduct(a.ownerId, a.restaurantId, idsA, { name: 'Viejo' })
    await db
      .user(a.ownerId)
      .query('update public.products set archived_at = now() where id = $1', [old])
    await expectPgError(quick(cookA.userId, old, 'ok'), 'product_archived')
  })
})

describe('exact stock', () => {
  it('derives status from quantity and min stock — never inconsistent', async () => {
    const id = await createProduct(chefA.userId, a.restaurantId, idsA, {
      name: 'Pechuga de pollo',
      mode: 'exact',
      min: 2,
    })
    const [initial] = await db
      .user(cookA.userId)
      .query<{ status: string }>('select status from public.product_stock where product_id = $1', [
        id,
      ])
    expect(initial!.status).toBe('unknown')
    expect(await move(cookA.userId, id, 'count', 5, idsA.fridge)).toMatchObject({
      status: 'ok',
      quantity: 5,
    })
    expect(await move(cookA.userId, id, 'out', 3, idsA.fridge)).toMatchObject({
      status: 'low',
      quantity: 2,
    })
    expect(await move(cookA.userId, id, 'waste', 2, idsA.fridge)).toMatchObject({
      status: 'out',
      quantity: 0,
    })
    expect(await move(cookA.userId, id, 'in', 1.5, idsA.fridge)).toMatchObject({
      status: 'low',
      quantity: 1.5,
    })
  })

  it('never goes negative and leaves no trace when refused', async () => {
    const id = await createProduct(a.ownerId, a.restaurantId, idsA, {
      name: 'Mantequilla',
      mode: 'exact',
    })
    await move(cookA.userId, id, 'count', 1, idsA.fridge)
    await expectPgError(move(cookA.userId, id, 'out', 2, idsA.fridge), 'insufficient_stock')
    const [hist] = await db.admin<{ n: number }>(
      'select count(*)::int as n from public.inventory_movements where product_id = $1',
      [id],
    )
    expect(hist!.n).toBe(1)
  })

  it('is idempotent per operation id (retries never double-apply)', async () => {
    const id = await createProduct(a.ownerId, a.restaurantId, idsA, {
      name: 'Leche',
      mode: 'exact',
    })
    const op = randomUUID()
    await move(cookA.userId, id, 'in', 6, idsA.fridge, { op })
    const replay = await move(cookA.userId, id, 'in', 6, idsA.fridge, { op })
    expect(replay).toMatchObject({ quantity: 6, replayed: true })
  })

  it('applies concurrent-style deltas on the current value (no lost updates)', async () => {
    const id = await createProduct(a.ownerId, a.restaurantId, idsA, { name: 'Nata', mode: 'exact' })
    await move(cookA.userId, id, 'count', 10, idsA.fridge)
    // Two cooks working from the same stale screen value (10) each take 3.
    await move(cookA.userId, id, 'out', 3, idsA.fridge)
    const last = await move(chefA.userId, id, 'out', 3, idsA.fridge)
    expect(last.quantity).toBe(4)
  })

  it('transfers between locations and sums totals across locations', async () => {
    const id = await createProduct(a.ownerId, a.restaurantId, idsA, {
      name: 'Arroz',
      mode: 'exact',
      min: 1,
    })
    await move(cookA.userId, id, 'count', 8, idsA.dry)
    const res = await move(cookA.userId, id, 'transfer', 3, idsA.dry, { to: idsA.fridge })
    expect(res.quantity).toBe(8)
    const balances = await db
      .user(cookA.userId)
      .query<{ location_id: string; quantity: number }>(
        'select location_id, quantity::float8 as quantity from public.inventory_balances where product_id = $1 order by quantity',
        [id],
      )
    expect(balances).toEqual([
      { location_id: idsA.fridge, quantity: 3 },
      { location_id: idsA.dry, quantity: 5 },
    ])
    await expectPgError(
      move(cookA.userId, id, 'transfer', 1, idsA.dry, { to: idsA.dry }),
      'invalid_location',
    )
  })

  it('rejects another restaurant’s location and adjustments without reason', async () => {
    const id = await createProduct(a.ownerId, a.restaurantId, idsA, { name: 'Sal', mode: 'exact' })
    await expectPgError(move(cookA.userId, id, 'count', 1, idsB.fridge), 'invalid_location')
    await expectPgError(move(cookA.userId, id, 'adjustment', 1, idsA.dry), 'reason_required')
    expect(
      await move(cookA.userId, id, 'adjustment', 1, idsA.dry, { reason: 'Error de recuento' }),
    ).toMatchObject({
      quantity: 1,
    })
  })

  it('records before/after, type, author and reason', async () => {
    const id = await createProduct(a.ownerId, a.restaurantId, idsA, {
      name: 'Azúcar',
      mode: 'exact',
    })
    await move(cookA.userId, id, 'count', 4, idsA.dry)
    await move(cookA.userId, id, 'waste', 1, idsA.dry, { reason: 'Roto' })
    const [m] = await db.user(cookA.userId).query<Record<string, unknown>>(
      `select movement_type, quantity_before::float8 as quantity_before, quantity_after::float8 as quantity_after, quantity::float8 as quantity, reason, created_by
       from public.inventory_movements where product_id = $1 order by created_at desc, movement_type desc limit 1`,
      [id],
    )
    expect(m).toMatchObject({
      movement_type: 'waste',
      quantity_before: 4,
      quantity_after: 3,
      quantity: 1,
      reason: 'Roto',
      created_by: cookA.userId,
    })
  })
})

describe('favourites', () => {
  it('are private per user and limited to own restaurants', async () => {
    const id = await createProduct(a.ownerId, a.restaurantId, idsA, { name: 'Albahaca' })
    await db
      .user(cookA.userId)
      .query(
        'insert into public.product_favorites (user_id, restaurant_id, product_id) values ($1, $2, $3)',
        [cookA.userId, a.restaurantId, id],
      )
    const chefView = await db.user(chefA.userId).query('select * from public.product_favorites')
    expect(chefView).toHaveLength(0)
    await expectPgError(
      db
        .user(cookB.userId)
        .query(
          'insert into public.product_favorites (user_id, restaurant_id, product_id) values ($1, $2, $3)',
          [cookB.userId, a.restaurantId, id],
        ),
      'row-level security',
    )
  })
})

// Regression tests for the independent Codex review of the inventory migration.
describe('review hardening', () => {
  it('locks the base unit once stock history exists (no silent 10 kg → 10 g)', async () => {
    const id = await createProduct(a.ownerId, a.restaurantId, idsA, {
      name: 'Ternera',
      mode: 'exact',
    })
    // No history yet: changing the unit is allowed.
    await db
      .user(a.ownerId)
      .query('update public.products set base_unit_id = $2 where id = $1', [id, idsA.unit])
    await db
      .user(a.ownerId)
      .query('update public.products set base_unit_id = $2 where id = $1', [id, idsA.kg])
    await move(cookA.userId, id, 'count', 10, idsA.fridge)
    await expectPgError(
      db
        .user(a.ownerId)
        .query('update public.products set base_unit_id = $2 where id = $1', [id, idsA.unit]),
      'unit_locked',
    )
    // Other edits still work.
    await db.user(a.ownerId).query(`update public.products set notes = 'ok' where id = $1`, [id])
  })

  it('refuses more than 3 decimals instead of rounding (transfers cannot create stock)', async () => {
    const id = await createProduct(a.ownerId, a.restaurantId, idsA, {
      name: 'Azafrán',
      mode: 'exact',
    })
    await move(cookA.userId, id, 'count', 1, idsA.dry)
    await expectPgError(
      move(cookA.userId, id, 'transfer', 0.0005, idsA.dry, { to: idsA.fridge }),
      'invalid_quantity',
    )
    const [total] = await db.admin<{ q: number }>(
      'select sum(quantity)::float8 as q from public.inventory_balances where product_id = $1',
      [id],
    )
    expect(total!.q).toBe(1)
  })

  it('reusing an operation id with different data is refused, never reported as saved', async () => {
    const id = await createProduct(a.ownerId, a.restaurantId, idsA, {
      name: 'Pimienta',
      mode: 'exact',
    })
    const op = randomUUID()
    await move(cookA.userId, id, 'in', 2, idsA.dry, { op })
    await expectPgError(move(cookA.userId, id, 'in', 7, idsA.dry, { op }), 'operation_conflict')
    await expectPgError(move(cookA.userId, id, 'out', 2, idsA.dry, { op }), 'operation_conflict')
    expect(await move(cookA.userId, id, 'in', 2, idsA.dry, { op })).toMatchObject({
      replayed: true,
      quantity: 2,
    })

    const quickId = await createProduct(a.ownerId, a.restaurantId, idsA, { name: 'Perejil' })
    const qop = randomUUID()
    await quick(cookA.userId, quickId, 'low', qop)
    await expectPgError(quick(cookA.userId, quickId, 'out', qop), 'operation_conflict')
    // The same id cannot be replayed against another product either.
    await expectPgError(quick(cookA.userId, id, 'low', qop), 'wrong_tracking_mode')
    const other = await createProduct(a.ownerId, a.restaurantId, idsA, { name: 'Romero' })
    await expectPgError(quick(cookA.userId, other, 'low', qop), 'operation_conflict')
  })

  it('a zero-row update (no permission) is detectable by the client', async () => {
    const id = await createProduct(a.ownerId, a.restaurantId, idsA, { name: 'Laurel' })
    // RLS filters the row out: no error, zero rows. The client must treat this as "not saved".
    const rows = await db
      .user(cookA.userId)
      .query(`update public.products set notes = 'x' where id = $1 returning id`, [id])
    expect(rows).toHaveLength(0)
    const cross = await db
      .user(b.ownerId)
      .query(`update public.products set notes = 'x' where id = $1 returning id`, [id])
    expect(cross).toHaveLength(0)
  })
})
