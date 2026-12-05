import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { EXPORT_TABLES } from '../../src/features/data/exportFile'
import { createTestDb, expectPgError, type TestDb } from './helpers/db'

let db: TestDb
let a: { restaurantId: string; ownerId: string }
let b: { restaurantId: string; ownerId: string }
let chefA: { userId: string }
let cookA: { userId: string }

type Preview = {
  rows: { row: number; name: string; status: 'new' | 'exists' | 'invalid'; errors: string[] }[]
  new: number
  exists: number
  invalid: number
  new_categories: string[]
  new_locations: string[]
  imported: number | null
  preview: string
  replayed?: boolean
}

async function exportAs(userId: string, rid: string) {
  const [row] = await db
    .user(userId)
    .query<{ r: Record<string, unknown> }>(`select public.export_restaurant($1) as r`, [rid])
  return row!.r as {
    format: string
    version: number
    restaurant: { id: string; name: string }
    data: Record<string, Record<string, unknown>[]>
  }
}

async function importAs(
  userId: string,
  rid: string,
  kind: string,
  rows: unknown,
  opts: { op?: string; dry?: boolean; preview?: string | null } = {},
): Promise<Preview> {
  const dry = opts.dry ?? true
  // Like the app: an import confirms the fingerprint of the preview the cook just saw.
  const preview =
    dry || opts.preview !== undefined
      ? (opts.preview ?? null)
      : (await importAs(userId, rid, kind, rows)).preview
  const [row] = await db.user(userId).query<{
    r: Preview
  }>(`select public.import_catalog($1, $2, $3::jsonb, $4, $5, $6) as r`, [rid, kind, JSON.stringify(rows), opts.op ?? null, dry, preview])
  return row!.r
}

const count = async (sql: string, params: unknown[]) =>
  Number((await db.admin<{ n: number }>(sql, params))[0]!.n)

beforeAll(async () => {
  db = await createTestDb()
  a = await db.createRestaurant('Trattoria A', 'owner-a@test.dev')
  b = await db.createRestaurant('Bistro B', 'owner-b@test.dev')
  chefA = await db.addMember(a.restaurantId, 'chef-a@test.dev', 'head_chef')
  cookA = await db.addMember(a.restaurantId, 'cook-a@test.dev', 'cook')
  const kg = await db.admin<{ id: string }>(
    `select id from public.units where restaurant_id = $1 and code = 'kg'`,
    [a.restaurantId],
  )
  await db.admin(
    `insert into public.products (restaurant_id, name, base_unit_id) values ($1, 'Harina', $2)`,
    [a.restaurantId, kg[0]!.id],
  )
  const kgB = await db.admin<{ id: string }>(
    `select id from public.units where restaurant_id = $1 and code = 'kg'`,
    [b.restaurantId],
  )
  await db.admin(
    `insert into public.products (restaurant_id, name, base_unit_id) values ($1, 'Secreto B', $2)`,
    [b.restaurantId, kgB[0]!.id],
  )
  await db
    .user(a.ownerId)
    .query(`select public.create_invitation($1, 'cook', 1, 72, 'nota')`, [a.restaurantId])
  await db.admin(`insert into public.suppliers (restaurant_id, name) values ($1, 'Frutas Sol')`, [
    a.restaurantId,
  ])
})

describe('restaurant export', () => {
  it('an admin gets every operational table of their restaurant, versioned', async () => {
    const out = await exportAs(a.ownerId, a.restaurantId)
    expect(out.format).toBe('kitchflow.restaurant')
    expect(out.version).toBe(1)
    expect(out.restaurant.name).toBe('Trattoria A')
    // The app's file check expects exactly these sections.
    expect(Object.keys(out.data).toSorted()).toEqual([...EXPORT_TABLES].toSorted())
    expect(out.data.products!.map((p) => p.name)).toEqual(['Harina'])
    expect(out.data.units!.length).toBeGreaterThan(0)
    expect(out.data.members!.map((m) => m.role).toSorted()).toEqual(['admin', 'cook', 'head_chef'])
  })

  it('never includes another restaurant, secrets or e-mails', async () => {
    const text = JSON.stringify(await exportAs(a.ownerId, a.restaurantId))
    expect(text).not.toContain('Secreto B')
    expect(text).not.toContain(b.restaurantId)
    expect(text).not.toContain('code_hash')
    expect(text).not.toContain('@test.dev')
    expect(text).not.toContain('restaurant_invitations')
  })

  it('is admin only and refused for other restaurants', async () => {
    await expectPgError(exportAs(chefA.userId, a.restaurantId), 'forbidden')
    await expectPgError(exportAs(cookA.userId, a.restaurantId), 'forbidden')
    await expectPgError(exportAs(b.ownerId, a.restaurantId), 'forbidden')
    await expectPgError(
      db.anon.query(`select public.export_restaurant($1)`, [a.restaurantId]),
      'permission denied',
    )
  })

  it('is recorded in the audit log', async () => {
    expect(
      await count(
        `select count(*) n from public.audit_logs where restaurant_id = $1 and action = 'restaurant.exported'`,
        [a.restaurantId],
      ),
    ).toBeGreaterThan(0)
  })
})

describe('catalog import', () => {
  const rows = [
    {
      name: 'Tomate pera',
      unit: 'kg',
      category: 'Setas silvestres',
      location: 'Cámara 2',
      min_stock: '2',
      target_stock: '5',
      supplier: 'frutas sol',
    },
    { name: ' harina ', unit: 'KG' },
    { name: 'Aceite', unit: 'l', tracking: 'exact', min_stock: '1.5' },
  ]

  it('previews exactly what would be imported without writing anything', async () => {
    const before = await count(`select count(*) n from public.products where restaurant_id = $1`, [
      a.restaurantId,
    ])
    const p = await importAs(chefA.userId, a.restaurantId, 'products', rows)
    expect(p.rows.map((r) => r.status)).toEqual(['new', 'exists', 'new'])
    expect([p.new, p.exists, p.invalid]).toEqual([2, 1, 0])
    expect(p.new_categories).toEqual(['Setas silvestres'])
    expect(p.new_locations).toEqual(['Cámara 2'])
    expect(p.imported).toBeNull()
    expect(
      await count(`select count(*) n from public.products where restaurant_id = $1`, [
        a.restaurantId,
      ]),
    ).toBe(before)
  })

  it('explains each invalid row', async () => {
    const p = await importAs(chefA.userId, a.restaurantId, 'products', [
      { name: '', unit: 'kg' },
      { name: 'Sal', unit: 'cucharada' },
      { name: 'Sal', unit: 'kg' },
      { name: 'Azúcar', unit: 'kg', min_stock: '5', target_stock: '2', tracking: 'fast' },
      { name: 'Pimienta', unit: 'kg', min_stock: '1,5', supplier: 'Nadie' },
    ])
    expect(p.rows.map((r) => r.errors)).toEqual([
      ['name_invalid'],
      ['unknown_unit'],
      ['duplicate_in_file'],
      ['tracking_invalid', 'target_below_min'],
      ['min_invalid', 'unknown_supplier'],
    ])
    expect(p.invalid).toBe(5)
  })

  it('is all or nothing: one invalid row imports nothing', async () => {
    await expectPgError(
      importAs(
        chefA.userId,
        a.restaurantId,
        'products',
        [
          { name: 'Vale', unit: 'kg' },
          { name: 'Mal', unit: '??' },
        ],
        {
          op: randomUUID(),
          dry: false,
        },
      ),
      'invalid_rows',
    )
    expect(
      await count(
        `select count(*) n from public.products where restaurant_id = $1 and name = 'Vale'`,
        [a.restaurantId],
      ),
    ).toBe(0)
  })

  it('imports new rows, creates categories/locations, links the supplier and skips existing', async () => {
    const op = randomUUID()
    const done = await importAs(chefA.userId, a.restaurantId, 'products', rows, { op, dry: false })
    expect(done.imported).toBe(2)
    const [tomato] = await db.admin<{
      category: string
      location: string
      min_stock: string
      created_by: string
      supplier: string
    }>(
      `select c.name category, l.name location, p.min_stock::text, p.created_by, s.name supplier
       from public.products p
       join public.product_categories c on c.id = p.category_id
       join public.storage_locations l on l.id = p.default_location_id
       join public.supplier_products sp on sp.product_id = p.id and sp.is_primary
       join public.suppliers s on s.id = sp.supplier_id
       where p.restaurant_id = $1 and p.name = 'Tomate pera'`,
      [a.restaurantId],
    )
    expect(tomato).toEqual({
      category: 'Setas silvestres',
      location: 'Cámara 2',
      min_stock: '2.000',
      created_by: chefA.userId,
      supplier: 'Frutas Sol',
    })
    expect(
      await count(
        `select count(*) n from public.products where restaurant_id = $1 and lower(name) = 'harina'`,
        [a.restaurantId],
      ),
    ).toBe(1)

    // A retry of the same operation (lost response) changes nothing.
    const again = await importAs(chefA.userId, a.restaurantId, 'products', rows, { op, dry: false })
    expect(again.replayed).toBe(true)
    expect(
      await count(
        `select count(*) n from public.products where restaurant_id = $1 and name = 'Aceite'`,
        [a.restaurantId],
      ),
    ).toBe(1)
    // The same id with other content is refused, never reported as imported.
    await expectPgError(
      importAs(chefA.userId, a.restaurantId, 'products', [{ name: 'Otro', unit: 'kg' }], {
        op,
        dry: false,
      }),
      'operation_conflict',
    )
    expect(
      await count(
        `select count(*) n from public.audit_logs where restaurant_id = $1 and action = 'catalog.imported'`,
        [a.restaurantId],
      ),
    ).toBe(1)
  })

  it('imports suppliers with delivery days and validates contact formats', async () => {
    const p = await importAs(chefA.userId, a.restaurantId, 'suppliers', [
      {
        name: 'Pescados Norte',
        phone: '+34 600 000 000',
        delivery_days: [1, 4, 4],
        email: 'ventas@norte.es',
      },
      {
        name: 'Malo',
        phone: 'llamar',
        email: 'no-es-correo',
        website: 'norte.es',
        delivery_days: [8],
      },
      { name: 'frutas sol' },
    ])
    expect(p.rows.map((r) => r.status)).toEqual(['new', 'invalid', 'exists'])
    expect(p.rows[1]!.errors).toEqual([
      'phone_invalid',
      'email_invalid',
      'website_invalid',
      'days_invalid',
    ])
    const ok = await importAs(
      chefA.userId,
      a.restaurantId,
      'suppliers',
      [{ name: 'Pescados Norte', phone: '+34 600 000 000', delivery_days: [4, 1, 4] }],
      { op: randomUUID(), dry: false },
    )
    expect(ok.imported).toBe(1)
    const [s] = await db.admin<{ days: number[] }>(
      `select delivery_days days from public.suppliers where restaurant_id = $1 and name = 'Pescados Norte'`,
      [a.restaurantId],
    )
    expect(s!.days).toEqual([1, 4])
  })

  it('cooks and other restaurants cannot import; payloads are bounded', async () => {
    await expectPgError(importAs(cookA.userId, a.restaurantId, 'products', rows), 'forbidden')
    await expectPgError(importAs(b.ownerId, a.restaurantId, 'products', rows), 'forbidden')
    await expectPgError(importAs(chefA.userId, a.restaurantId, 'recipes', rows), 'invalid_kind')
    await expectPgError(
      importAs(chefA.userId, a.restaurantId, 'products', { name: 'x' }),
      'invalid_payload',
    )
    await expectPgError(importAs(chefA.userId, a.restaurantId, 'products', []), 'no_rows')
    await expectPgError(
      importAs(
        chefA.userId,
        a.restaurantId,
        'products',
        Array.from({ length: 501 }, (_, i) => ({ name: `P${i}`, unit: 'kg' })),
      ),
      'too_many_rows',
    )
    await expectPgError(
      importAs(chefA.userId, a.restaurantId, 'products', rows, { dry: false }),
      'operation_required',
    )
  })

  it('refuses an import whose previewed decisions changed meanwhile', async () => {
    const pair = [
      { name: 'Harina', unit: 'kg' },
      { name: 'Lima', unit: 'kg' },
    ]
    const seen = await importAs(chefA.userId, a.restaurantId, 'products', pair)
    expect(seen.rows.map((r) => r.status)).toEqual(['exists', 'new'])
    await expectPgError(
      importAs(chefA.userId, a.restaurantId, 'products', pair, {
        op: randomUUID(),
        dry: false,
        preview: null,
      }),
      'preview_required',
    )
    // Someone archives Harina before the cook confirms: the import would now create two products.
    await db.admin(
      `update public.products set archived_at = now() where restaurant_id = $1 and name = 'Harina'`,
      [a.restaurantId],
    )
    try {
      await expectPgError(
        importAs(chefA.userId, a.restaurantId, 'products', pair, {
          op: randomUUID(),
          dry: false,
          preview: seen.preview,
        }),
        'preview_stale',
      )
      expect(
        await count(
          `select count(*) n from public.products where restaurant_id = $1 and name = 'Lima'`,
          [a.restaurantId],
        ),
      ).toBe(0)
    } finally {
      await db.admin(
        `update public.products set archived_at = null where restaurant_id = $1 and name = 'Harina'`,
        [a.restaurantId],
      )
    }
  })

  it('a category renamed and replaced after the preview needs a new preview', async () => {
    const [old] = await db.admin<{ id: string }>(
      `insert into public.product_categories (restaurant_id, name) values ($1, 'Encurtidos caseros') returning id`,
      [a.restaurantId],
    )
    const row = [{ name: 'Atún en aceite', unit: 'kg', category: 'Encurtidos caseros' }]
    const seen = await importAs(chefA.userId, a.restaurantId, 'products', row)
    expect(seen.new_categories).toEqual([])
    await db.admin(
      `update public.product_categories set name = 'Encurtidos (antigua)' where id = $1`,
      [old!.id],
    )
    await db.admin(
      `insert into public.product_categories (restaurant_id, name) values ($1, 'Encurtidos caseros')`,
      [a.restaurantId],
    )
    await expectPgError(
      importAs(chefA.userId, a.restaurantId, 'products', row, {
        op: randomUUID(),
        dry: false,
        preview: seen.preview,
      }),
      'preview_stale',
    )
    // Previewed again, it imports into the current category.
    const done = await importAs(chefA.userId, a.restaurantId, 'products', row, {
      op: randomUUID(),
      dry: false,
    })
    expect(done.imported).toBe(1)
  })

  it('an import into restaurant B cannot reuse restaurant A units or suppliers', async () => {
    const p = await importAs(b.ownerId, b.restaurantId, 'products', [
      { name: 'Tomate', unit: 'kg', supplier: 'Frutas Sol' },
    ])
    expect(p.rows[0]!.errors).toEqual(['unknown_supplier'])
  })
})
