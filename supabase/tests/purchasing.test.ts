import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { createTestDb, expectPgError, type TestDb } from './helpers/db'

let db: TestDb
let a: { restaurantId: string; ownerId: string }
let b: { restaurantId: string; ownerId: string }
let chefA: { userId: string }
let cookA: { userId: string }
let chefB: { userId: string }
let ids: { kg: string; box: string; fridge: string; dry: string }
let supplierA: string
let supplierB: string

type Req = {
  id: string
  status: string
  source: string
  quantity: number | null
  unit_id: string | null
  supplier_id: string | null
  priority: string
  cancel_reason: string | null
}

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  return (await db.admin<T>(sql, params))[0]!
}

async function product(
  name: string,
  opts: { exact?: boolean; min?: number; target?: number; box?: number } = {},
) {
  const [row] = await db.user(a.ownerId).query<{ id: string }>(
    `insert into public.products (restaurant_id, name, tracking_mode, base_unit_id, min_stock, target_stock,
       default_location_id, purchase_unit_id, purchase_factor)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
    [
      a.restaurantId,
      name,
      opts.exact ? 'exact' : 'quick',
      ids.kg,
      opts.min ?? null,
      opts.target ?? null,
      ids.fridge,
      opts.box ? ids.box : null,
      opts.box ?? null,
    ],
  )
  return row!.id
}

const quick = (userId: string, productId: string, status: string) =>
  db
    .user(userId)
    .query('select public.set_quick_status($1, $2, $3)', [productId, status, randomUUID()])

const move = (userId: string, productId: string, type: string, qty: number, loc = ids.fridge) =>
  db
    .user(userId)
    .query('select public.record_stock_movement($1, $2, $3, $4, $5)', [
      productId,
      type,
      qty,
      loc,
      randomUUID(),
    ])

async function openReq(productId: string): Promise<Req | undefined> {
  return (
    await db.admin<Req>(
      `select id, status, source, quantity::float8 as quantity, unit_id, supplier_id, priority, cancel_reason
       from public.purchase_requirements where product_id = $1 and status in ('pending', 'reviewed')`,
      [productId],
    )
  )[0]
}

async function review(
  userId: string,
  reqId: string,
  quantity: number | null,
  unitId: string | null,
  supplierId: string | null,
) {
  await db
    .user(userId)
    .query(`select public.update_requirement($1, $2, $3, $4, 'normal', null)`, [
      reqId,
      quantity,
      unitId,
      supplierId,
    ])
}

async function place(
  userId: string,
  reqIds: string[],
  supplierId: string | null,
  op = randomUUID(),
  restaurantId = a.restaurantId,
) {
  const [row] = await db
    .user(userId)
    .query<{ id: string }>('select public.place_order($1, $2, $3, $4) as id', [
      restaurantId,
      supplierId,
      reqIds,
      op,
    ])
  return row!.id
}

async function itemsOf(orderId: string) {
  return db.admin<{ id: string; product_id: string }>(
    'select id, product_id from public.purchase_order_items where order_id = $1',
    [orderId],
  )
}

beforeAll(async () => {
  db = await createTestDb()
  a = await db.createRestaurant('Restaurante A', 'pur-owner-a@test.local')
  b = await db.createRestaurant('Restaurante B', 'pur-owner-b@test.local')
  chefA = await db.addMember(a.restaurantId, 'pur-chef-a@test.local', 'head_chef')
  cookA = await db.addMember(a.restaurantId, 'pur-cook-a@test.local', 'cook')
  chefB = await db.addMember(b.restaurantId, 'pur-chef-b@test.local', 'head_chef')
  ids = {
    kg: (
      await one<{ id: string }>(
        `select id from public.units where restaurant_id = $1 and code = 'kg'`,
        [a.restaurantId],
      )
    ).id,
    box: (
      await one<{ id: string }>(
        `select id from public.units where restaurant_id = $1 and code = 'box'`,
        [a.restaurantId],
      )
    ).id,
    fridge: (
      await one<{ id: string }>(
        `select id from public.storage_locations where restaurant_id = $1 and kind = 'fridge'`,
        [a.restaurantId],
      )
    ).id,
    dry: (
      await one<{ id: string }>(
        `select id from public.storage_locations where restaurant_id = $1 and kind = 'dry_store'`,
        [a.restaurantId],
      )
    ).id,
  }
  supplierA = (
    await db
      .user(chefA.userId)
      .query<{ id: string }>(
        `insert into public.suppliers (restaurant_id, name, whatsapp, delivery_days) values ($1, 'Distribuciones Norte', '+34 600 000 000', '{1,4}') returning id`,
        [a.restaurantId],
      )
  )[0]!.id
  supplierB = (
    await db
      .user(chefB.userId)
      .query<{ id: string }>(
        `insert into public.suppliers (restaurant_id, name) values ($1, 'Fornitore B') returning id`,
        [b.restaurantId],
      )
  )[0]!.id
})

describe('suppliers', () => {
  it('cooks can read but not create or edit suppliers', async () => {
    const seen = await db.user(cookA.userId).query('select id from public.suppliers')
    expect(seen).toHaveLength(1)
    await expectPgError(
      db
        .user(cookA.userId)
        .query(`insert into public.suppliers (restaurant_id, name) values ($1, 'X')`, [
          a.restaurantId,
        ]),
      'row-level security',
    )
    const updated = await db
      .user(cookA.userId)
      .query(`update public.suppliers set name = 'Hack' where id = $1 returning id`, [supplierA])
    expect(updated).toHaveLength(0)
  })

  it('rejects malformed contact data', async () => {
    await expectPgError(
      db
        .user(chefA.userId)
        .query(
          `insert into public.suppliers (restaurant_id, name, website) values ($1, 'Y', 'javascript:alert(1)')`,
          [a.restaurantId],
        ),
      'suppliers_website_check',
    )
    await expectPgError(
      db
        .user(chefA.userId)
        .query(
          `insert into public.suppliers (restaurant_id, name, delivery_days) values ($1, 'Z', '{0,8}')`,
          [a.restaurantId],
        ),
      'suppliers_delivery_days_check',
    )
  })

  it('tenants are isolated (read, link and primary supplier)', async () => {
    expect(
      await db
        .user(chefB.userId)
        .query('select id from public.suppliers where id = $1', [supplierA]),
    ).toHaveLength(0)
    const p = await product('Aislado')
    await expectPgError(
      db.user(a.ownerId).query('select public.set_primary_supplier($1, $2)', [p, supplierB]),
      'supplier_products_supplier_fk',
    )
    await expectPgError(
      db.user(chefB.userId).query('select public.set_primary_supplier($1, $2)', [p, supplierB]),
      'not_found',
    )
    await expectPgError(
      db.user(cookA.userId).query('select public.set_primary_supplier($1, $2)', [p, supplierA]),
      'forbidden',
    )
  })

  it('keeps exactly one primary supplier per product', async () => {
    const p = await product('Pimentón')
    const second = (
      await db
        .user(chefA.userId)
        .query<{ id: string }>(
          `insert into public.suppliers (restaurant_id, name) values ($1, 'Mercado Central') returning id`,
          [a.restaurantId],
        )
    )[0]!.id
    await db.user(chefA.userId).query('select public.set_primary_supplier($1, $2)', [p, supplierA])
    await db.user(chefA.userId).query('select public.set_primary_supplier($1, $2)', [p, second])
    const rows = await db.admin<{ supplier_id: string; is_primary: boolean }>(
      'select supplier_id, is_primary from public.supplier_products where product_id = $1 order by is_primary desc',
      [p],
    )
    expect(rows).toEqual([
      { supplier_id: second, is_primary: true },
      { supplier_id: supplierA, is_primary: false },
    ])
  })
})

describe('automatic needs follow the stock', () => {
  it('quick product: low creates one need for the primary supplier; ok withdraws it; no duplicates', async () => {
    const p = await product('Nata')
    await db.user(chefA.userId).query('select public.set_primary_supplier($1, $2)', [p, supplierA])
    await quick(cookA.userId, p, 'low')
    await quick(cookA.userId, p, 'out')
    await quick(cookA.userId, p, 'low')
    const reqs = await db.admin(
      'select id from public.purchase_requirements where product_id = $1',
      [p],
    )
    expect(reqs).toHaveLength(1)
    expect(await openReq(p)).toMatchObject({
      source: 'auto',
      status: 'pending',
      supplier_id: supplierA,
      quantity: null,
    })

    await quick(cookA.userId, p, 'ok')
    expect(await openReq(p)).toBeUndefined()
    const [cancelled] = await db.admin<{ cancel_reason: string }>(
      'select cancel_reason from public.purchase_requirements where product_id = $1',
      [p],
    )
    expect(cancelled!.cancel_reason).toBe('stock_ok')
  })

  it('exact product: suggests whole purchase units to reach the target', async () => {
    const p = await product('Pechuga de pollo', { exact: true, min: 3, target: 10, box: 6 })
    await move(cookA.userId, p, 'count', 2)
    // Missing 8 kg, boxes of 6 kg → 2 boxes (never less than needed).
    expect(await openReq(p)).toMatchObject({ quantity: 2, unit_id: ids.box, source: 'auto' })
  })

  it('a reviewed need is never withdrawn automatically', async () => {
    const p = await product('Ajo')
    await quick(cookA.userId, p, 'out')
    const req = (await openReq(p))!
    await review(chefA.userId, req.id, 3, ids.kg, null)
    await quick(cookA.userId, p, 'ok')
    expect(await openReq(p)).toMatchObject({ id: req.id, status: 'reviewed' })
  })

  it('archiving a product withdraws its open need', async () => {
    const p = await product('Descatalogado')
    await quick(cookA.userId, p, 'out')
    await db
      .user(a.ownerId)
      .query('update public.products set archived_at = now() where id = $1', [p])
    expect(await openReq(p)).toBeUndefined()
  })
})

describe('manual needs', () => {
  it('a cook proposes a product; a second proposal merges instead of duplicating', async () => {
    const p = await product('Harina')
    const [first] = await db
      .user(cookA.userId)
      .query<{ r: { ok: boolean; existing: boolean; id: string } }>(
        `select public.add_requirement($1) as r`,
        [p],
      )
    expect(first!.r).toMatchObject({ ok: true, existing: false })
    const [second] = await db
      .user(chefA.userId)
      .query<{ r: { existing: boolean; id: string } }>(
        `select public.add_requirement($1, null, null, 'Para el sábado', 'urgent') as r`,
        [p],
      )
    expect(second!.r).toMatchObject({ existing: true, id: first!.r.id })
    expect(await openReq(p)).toMatchObject({ priority: 'urgent', source: 'manual' })
  })

  it('only leads review; cooks may withdraw only their own pending proposal', async () => {
    const p = await product('Levadura')
    const [r] = await db
      .user(cookA.userId)
      .query<{ r: { id: string } }>(`select public.add_requirement($1) as r`, [p])
    await expectPgError(review(cookA.userId, r!.r.id, 1, ids.kg, null), 'forbidden')
    await db.user(cookA.userId).query('select public.cancel_requirement($1)', [r!.r.id])
    expect(await openReq(p)).toBeUndefined()

    const p2 = await product('Sal gorda')
    const [r2] = await db
      .user(chefA.userId)
      .query<{ r: { id: string } }>(`select public.add_requirement($1) as r`, [p2])
    await expectPgError(
      db.user(cookA.userId).query('select public.cancel_requirement($1)', [r2!.r.id]),
      'forbidden',
    )
  })

  it('members of another restaurant cannot add or see needs', async () => {
    const p = await product('Secreto')
    await expectPgError(
      db.user(chefB.userId).query('select public.add_requirement($1)', [p]),
      'not_found',
    )
    await quick(cookA.userId, p, 'out')
    expect(
      await db.user(chefB.userId).query('select id from public.purchase_requirements'),
    ).toHaveLength(0)
  })
})

describe('orders and receipts', () => {
  it('placing requires quantities, a lead, and the matching supplier; it is idempotent', async () => {
    const p = await product('Tomate')
    await db.user(chefA.userId).query('select public.set_primary_supplier($1, $2)', [p, supplierA])
    await quick(cookA.userId, p, 'out')
    const req = (await openReq(p))!
    await expectPgError(place(chefA.userId, [req.id], supplierA), 'quantity_required')
    await review(chefA.userId, req.id, 2, ids.box, supplierA)
    await expectPgError(place(cookA.userId, [req.id], supplierA), 'forbidden')
    await expectPgError(place(chefA.userId, [req.id], null), 'supplier_mismatch')
    await expectPgError(
      place(chefB.userId, [req.id], supplierB, randomUUID(), b.restaurantId),
      'requirement_not_open',
    )

    const op = randomUUID()
    const orderId = await place(chefA.userId, [req.id], supplierA, op)
    expect(await place(chefA.userId, [req.id], supplierA, op)).toBe(orderId) // retry
    const [r] = await db.admin<{ status: string; order_id: string }>(
      'select status, order_id from public.purchase_requirements where id = $1',
      [req.id],
    )
    expect(r).toEqual({ status: 'ordered', order_id: orderId })
  })

  it('goods already ordered block new automatic needs and duplicate proposals', async () => {
    const p = await product('Lechuga')
    await quick(cookA.userId, p, 'out')
    const req = (await openReq(p))!
    await review(chefA.userId, req.id, 3, ids.kg, null)
    await place(chefA.userId, [req.id], null)
    await quick(cookA.userId, p, 'ok')
    await quick(cookA.userId, p, 'out')
    expect(await openReq(p)).toBeUndefined()
    const [r] = await db
      .user(cookA.userId)
      .query<{ r: { ok: boolean; error: string } }>('select public.add_requirement($1) as r', [p])
    expect(r!.r).toEqual({ ok: false, error: 'already_ordered' })
  })

  it('exact product: outstanding order quantity counts towards the target', async () => {
    const p = await product('Solomillo', { exact: true, min: 2, target: 6 })
    await move(cookA.userId, p, 'count', 1)
    const req = (await openReq(p))!
    expect(req.quantity).toBe(5)
    await review(chefA.userId, req.id, 5, ids.kg, null)
    await place(chefA.userId, [req.id], null)
    await move(cookA.userId, p, 'out', 1) // stock 0, but 5 kg on their way → still short by 1
    expect(await openReq(p)).toMatchObject({ quantity: 1, source: 'auto' })
  })

  it('receiving updates stock atomically, supports partial deliveries and retries', async () => {
    const p = await product('Pollo entero', { exact: true, min: 3, target: 10, box: 6 })
    await move(cookA.userId, p, 'count', 2)
    const req = (await openReq(p))!
    await review(chefA.userId, req.id, 2, ids.box, null)
    const orderId = await place(chefA.userId, [req.id], null)
    const [item] = await itemsOf(orderId)

    await expectPgError(
      db
        .user(cookA.userId)
        .query('select public.receive_order($1, $2, $3)', [
          orderId,
          JSON.stringify([{ order_item_id: item!.id, quantity: 1 }]),
          randomUUID(),
        ]),
      'forbidden',
    )
    const op = randomUUID()
    const lines = JSON.stringify([{ order_item_id: item!.id, quantity: 1, location_id: ids.dry }])
    const [first] = await db
      .user(chefA.userId)
      .query<{ r: { status: string } }>('select public.receive_order($1, $2, $3) as r', [
        orderId,
        lines,
        op,
      ])
    expect(first!.r.status).toBe('partially_received')
    const [replay] = await db
      .user(chefA.userId)
      .query<{ r: { replayed: boolean } }>('select public.receive_order($1, $2, $3) as r', [
        orderId,
        lines,
        op,
      ])
    expect(replay!.r.replayed).toBe(true)

    // 1 box = 6 kg, stored in the base unit at the chosen location.
    const [stock] = await db.admin<{ q: number }>(
      'select quantity::float8 as q from public.product_stock where product_id = $1',
      [p],
    )
    expect(stock!.q).toBe(8)
    const [mv] = await db.admin<{ movement_type: string; quantity: number }>(
      `select movement_type, quantity::float8 as quantity from public.inventory_movements
       where product_id = $1 and movement_type = 'receipt'`,
      [p],
    )
    expect(mv).toEqual({ movement_type: 'receipt', quantity: 6 })

    await db
      .user(chefA.userId)
      .query('select public.receive_order($1, $2, $3)', [orderId, lines, randomUUID()])
    const [ord] = await db.admin<{ status: string }>(
      'select status from public.purchase_orders where id = $1',
      [orderId],
    )
    expect(ord!.status).toBe('received')
    const [r] = await db.admin<{ status: string }>(
      'select status from public.purchase_requirements where id = $1',
      [req.id],
    )
    expect(r!.status).toBe('done')
    await expectPgError(
      db
        .user(chefA.userId)
        .query('select public.receive_order($1, $2, $3)', [orderId, lines, randomUUID()]),
      'order_closed',
    )
  })

  it('receiving a quick product marks it sufficient', async () => {
    const p = await product('Perejil fresco')
    await quick(cookA.userId, p, 'out')
    const req = (await openReq(p))!
    await review(chefA.userId, req.id, 1, ids.box, null)
    const orderId = await place(chefA.userId, [req.id], null)
    const [item] = await itemsOf(orderId)
    await db
      .user(chefA.userId)
      .query('select public.receive_order($1, $2, $3)', [
        orderId,
        JSON.stringify([{ order_item_id: item!.id, quantity: 1 }]),
        randomUUID(),
      ])
    const [s] = await db.admin<{ status: string }>(
      'select status from public.product_stock where product_id = $1',
      [p],
    )
    expect(s!.status).toBe('ok')
  })

  it('cancelling an unreceived order puts its needs back for review', async () => {
    const p = await product('Champiñón')
    await quick(cookA.userId, p, 'out')
    const req = (await openReq(p))!
    await review(chefA.userId, req.id, 2, ids.kg, null)
    const orderId = await place(chefA.userId, [req.id], null)
    const [res] = await db
      .user(chefA.userId)
      .query<{ s: string }>('select public.close_order($1) as s', [orderId])
    expect(res!.s).toBe('cancelled')
    expect(await openReq(p)).toMatchObject({ id: req.id, status: 'reviewed' })
  })

  it('another restaurant cannot receive or close my orders', async () => {
    const p = await product('Albahaca fresca')
    await quick(cookA.userId, p, 'out')
    const req = (await openReq(p))!
    await review(chefA.userId, req.id, 1, ids.kg, null)
    const orderId = await place(chefA.userId, [req.id], null)
    await expectPgError(
      db.user(chefB.userId).query('select public.close_order($1)', [orderId]),
      'not_found',
    )
    await expectPgError(
      db
        .user(chefB.userId)
        .query('select public.receive_order($1, $2, $3)', [orderId, '[]', randomUUID()]),
      'not_found',
    )
    expect(await db.user(chefB.userId).query('select id from public.purchase_orders')).toHaveLength(
      0,
    )
  })

  it('direct writes to purchasing tables are impossible', async () => {
    await expectPgError(
      db.user(a.ownerId).query(`update public.purchase_requirements set status = 'done'`),
      'permission denied',
    )
    await expectPgError(
      db
        .user(a.ownerId)
        .query(
          `insert into public.purchase_orders (restaurant_id, operation_id) values ($1, gen_random_uuid())`,
          [a.restaurantId],
        ),
      'permission denied',
    )
  })
})

// Regression tests for the independent Codex review of phase 4.
describe('review hardening', () => {
  it('a cook cannot cancel an automatic need (NULL requester is not "mine")', async () => {
    const p = await product('Rúcula')
    await quick(cookA.userId, p, 'out')
    const req = (await openReq(p))!
    await expectPgError(
      db.user(cookA.userId).query('select public.cancel_requirement($1)', [req.id]),
      'forbidden',
    )
    expect(await openReq(p)).toBeDefined()
  })

  it('never receives more than what is outstanding', async () => {
    const p = await product('Pollo troceado', { exact: true, min: 3, target: 10, box: 6 })
    await move(cookA.userId, p, 'count', 2)
    const req = (await openReq(p))!
    await review(chefA.userId, req.id, 2, ids.box, null)
    const orderId = await place(chefA.userId, [req.id], null)
    const [item] = await itemsOf(orderId)
    await expectPgError(
      db
        .user(chefA.userId)
        .query('select public.receive_order($1, $2, $3)', [
          orderId,
          JSON.stringify([{ order_item_id: item!.id, quantity: 3 }]),
          randomUUID(),
        ]),
      'over_receipt',
    )
  })

  it('later edits to the purchase format do not reinterpret goods already ordered', async () => {
    const p = await product('Muslos', { exact: true, min: 3, target: 10, box: 6 })
    await move(cookA.userId, p, 'count', 2)
    const req = (await openReq(p))!
    await review(chefA.userId, req.id, 2, ids.box, null)
    const orderId = await place(chefA.userId, [req.id], null)
    await db
      .user(a.ownerId)
      .query('update public.products set purchase_factor = 12 where id = $1', [p])
    const [item] = await itemsOf(orderId)
    await db
      .user(chefA.userId)
      .query('select public.receive_order($1, $2, $3)', [
        orderId,
        JSON.stringify([{ order_item_id: item!.id, quantity: 2 }]),
        randomUUID(),
      ])
    const [s] = await db.admin<{ q: number }>(
      'select quantity::float8 as q from public.product_stock where product_id = $1',
      [p],
    )
    expect(s!.q).toBe(14) // 2 + 2 boxes × 6 kg (as ordered), not × 12
  })

  it('an archived product cannot be marked as received without stock', async () => {
    const p = await product('Retirado', { exact: true, min: 1, target: 2 })
    await move(cookA.userId, p, 'count', 0)
    const req = (await openReq(p))!
    await review(chefA.userId, req.id, 2, ids.kg, null)
    const orderId = await place(chefA.userId, [req.id], null)
    await db
      .user(a.ownerId)
      .query('update public.products set archived_at = now() where id = $1', [p])
    const [item] = await itemsOf(orderId)
    await expectPgError(
      db
        .user(chefA.userId)
        .query('select public.receive_order($1, $2, $3)', [
          orderId,
          JSON.stringify([{ order_item_id: item!.id, quantity: 2 }]),
          randomUUID(),
        ]),
      'product_archived',
    )
  })

  it('reusing an operation id with different data is refused for receipts and orders', async () => {
    const p = await product('Pimiento', { exact: true, min: 2, target: 4 })
    await move(cookA.userId, p, 'count', 1)
    const req = (await openReq(p))!
    await review(chefA.userId, req.id, 3, ids.kg, null)
    const op = randomUUID()
    const orderId = await place(chefA.userId, [req.id], null, op)
    await expectPgError(
      db
        .user(chefA.userId)
        .query(`select public.place_order($1, null, $2, $3, null, 'otra nota')`, [
          a.restaurantId,
          [req.id],
          op,
        ]),
      'operation_conflict',
    )
    const [item] = await itemsOf(orderId)
    const rop = randomUUID()
    await db
      .user(chefA.userId)
      .query('select public.receive_order($1, $2, $3)', [
        orderId,
        JSON.stringify([{ order_item_id: item!.id, quantity: 0.5 }]),
        rop,
      ])
    await expectPgError(
      db
        .user(chefA.userId)
        .query('select public.receive_order($1, $2, $3)', [
          orderId,
          JSON.stringify([{ order_item_id: item!.id, quantity: 1 }]),
          rop,
        ]),
      'operation_conflict',
    )
  })

  it('a need annotated by a person is not withdrawn automatically', async () => {
    const p = await product('Cebollino')
    await quick(cookA.userId, p, 'low')
    await db
      .user(cookA.userId)
      .query(`select public.add_requirement($1, null, null, 'Para el evento', 'urgent')`, [p])
    await quick(cookA.userId, p, 'ok')
    expect(await openReq(p)).toMatchObject({ priority: 'urgent', status: 'pending' })
  })
})
