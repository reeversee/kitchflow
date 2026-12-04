import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { createTestDb, expectPgError, type TestDb } from './helpers/db'

let db: TestDb
let a: { restaurantId: string; ownerId: string }
let b: { restaurantId: string; ownerId: string }
let chefA: { userId: string }
let cookA: { userId: string }
let chefB: { userId: string }
let gA: string
let gB: string
let butterA: string
let archivedA: string
let productB: string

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

async function product(userId: string, rid: string, name: string) {
  const [row] = await db
    .user(userId)
    .query<{ id: string }>(
      `insert into public.products (restaurant_id, name, tracking_mode, base_unit_id) values ($1, $2, 'quick', $3) returning id`,
      [rid, name, await unitOf(rid, 'kg')],
    )
  return row!.id
}

type Sheet = Record<string, unknown>
const sheet = (extra: Sheet = {}): Sheet => ({
  name: `Receta ${randomUUID().slice(0, 8)}`,
  category: 'Salsas',
  is_base: true,
  servings: 10,
  ingredients: [{ kind: 'product', product_id: butterA, quantity: 250, unit_id: gA }],
  steps: [{ body: 'Clarificar la mantequilla', minutes: 10 }],
  ...extra,
})

const save = (
  userId: string,
  recipeId: string,
  body: Sheet,
  expected: number | null = null,
  versionId = randomUUID(),
  rid = a.restaurantId,
) =>
  db
    .user(userId)
    .query<{ v: number }>('select public.save_recipe($1, $2, $3, $4, $5) as v', [
      rid,
      recipeId,
      versionId,
      expected,
      JSON.stringify(body),
    ])
    .then((r) => r[0]!.v)

const sub = (id: string) => ({ kind: 'subrecipe', subrecipe_id: id, quantity: 1, unit_id: gA })

const currentVersionId = async (recipeId: string) =>
  (
    await one<{ id: string }>('select current_version_id as id from public.recipes where id = $1', [
      recipeId,
    ])
  ).id

const reviewCount = async (versionId: string) =>
  (
    await one<{ n: number }>(
      'select allergen_review_count as n from public.recipe_versions where id = $1',
      [versionId],
    )
  ).n

const review = async (
  userId: string,
  versionId: string,
  statuses: Record<string, string>,
  opts: { op?: string; expected?: number } = {},
) =>
  (
    await db
      .user(userId)
      .query<{ n: number }>('select public.review_recipe_allergens($1, $2, $3, $4, $5, $6) as n', [
        versionId,
        opts.op ?? randomUUID(),
        opts.expected ?? (await reviewCount(versionId)),
        JSON.stringify(statuses),
        null,
        JSON.stringify({ milk: 'contains' }),
      ])
  )[0]!.n

beforeAll(async () => {
  db = await createTestDb()
  a = await db.createRestaurant('Restaurante A', 'r-owner-a@test.local')
  b = await db.createRestaurant('Restaurante B', 'r-owner-b@test.local')
  chefA = await db.addMember(a.restaurantId, 'r-chef-a@test.local', 'head_chef')
  cookA = await db.addMember(a.restaurantId, 'r-cook-a@test.local', 'cook')
  chefB = await db.addMember(b.restaurantId, 'r-chef-b@test.local', 'head_chef')
  gA = await unitOf(a.restaurantId, 'g')
  gB = await unitOf(b.restaurantId, 'g')
  butterA = await product(chefA.userId, a.restaurantId, 'Mantequilla')
  archivedA = await product(chefA.userId, a.restaurantId, 'Producto viejo')
  await db.admin('update public.products set archived_at = now() where id = $1', [archivedA])
  productB = await product(chefB.userId, b.restaurantId, 'Producto B')
})

describe('recipes', () => {
  it('only leads save; versions are immutable and numbered; cooks and other restaurants read nothing they should not', async () => {
    const id = randomUUID()
    await expectPgError(save(cookA.userId, id, sheet()), 'forbidden')
    await expectPgError(save(chefB.userId, id, sheet()), 'forbidden')
    expect(await save(chefA.userId, id, sheet())).toBe(1)
    const v1 = await currentVersionId(id)
    expect(await save(chefA.userId, id, sheet({ servings: 20 }), 1)).toBe(2)

    const versions = await db
      .user(cookA.userId)
      .query<{ version: number; servings: string }>(
        'select version, servings::text as servings from public.recipe_versions where recipe_id = $1 order by version',
        [id],
      )
    expect(versions).toEqual([
      { version: 1, servings: '10.000' },
      { version: 2, servings: '20.000' },
    ])
    // Version 1 still has its own lines and steps.
    const lines = await db
      .user(cookA.userId)
      .query('select quantity from public.recipe_ingredients where version_id = $1', [v1])
    expect(lines).toHaveLength(1)

    for (const table of ['recipes', 'recipe_versions', 'recipe_ingredients', 'recipe_steps']) {
      const seen = await db
        .user(chefB.userId)
        .query(`select 1 from public.${table} where restaurant_id = $1`, [a.restaurantId])
      expect({ table, rows: seen.length }).toEqual({ table, rows: 0 })
    }
    // No direct writes, even for leads.
    await expectPgError(
      db.user(chefA.userId).query(`update public.recipes set name = 'X' where id = $1`, [id]),
      'permission denied',
    )
    await expectPgError(
      db.user(chefA.userId).query('delete from public.recipe_versions where id = $1', [v1]),
      'permission denied',
    )
    await expectPgError(
      db
        .user(chefA.userId)
        .query('update public.recipe_ingredients set quantity = 1 where version_id = $1', [v1]),
      'permission denied',
    )
  })

  it('retries are harmless; reused ids and stale editors never overwrite anything', async () => {
    const id = randomUUID()
    const ver = randomUUID()
    const body = sheet({ name: 'Bechamel' })
    expect(await save(chefA.userId, id, body, null, ver)).toBe(1)
    expect(await save(chefA.userId, id, body, null, ver)).toBe(1) // lost answer, same save
    await expectPgError(
      save(chefA.userId, id, sheet({ name: 'Bechamel', servings: 3 }), null, ver),
      'operation_conflict',
    )
    // Two editors started from version 1: the second one is told, not silently overwritten.
    expect(await save(chefA.userId, id, sheet({ name: 'Bechamel', servings: 12 }), 1)).toBe(2)
    await expectPgError(
      save(a.ownerId, id, sheet({ name: 'Bechamel', servings: 8 }), 1),
      'stale_version',
    )
    // A new recipe with an id that already exists elsewhere is never merged.
    await expectPgError(
      save(chefB.userId, id, sheet(), null, randomUUID(), b.restaurantId),
      'operation_conflict',
    )
    const count = await one<{ n: number }>(
      'select count(*)::int as n from public.recipe_versions where recipe_id = $1',
      [id],
    )
    expect(count.n).toBe(2)
  })

  it('validates the sheet and every reference', async () => {
    const bad = (body: Sheet, error: string) =>
      expectPgError(save(chefA.userId, randomUUID(), body), error)
    await bad(sheet({ name: 'x' }), 'invalid_name')
    await bad(sheet({ servings: 0 }), 'invalid_servings')
    await bad(sheet({ servings: '10' }), 'invalid_servings')
    await bad(sheet({ servings: 1.2345 }), 'invalid_quantity')
    await bad(sheet({ prep_minutes: -1 }), 'invalid_minutes')
    await bad(sheet({ yield_quantity: 2 }), 'invalid_unit')
    await bad(
      sheet({ ingredients: [{ kind: 'product', product_id: productB }] }),
      'invalid_product',
    )
    await bad(
      sheet({ ingredients: [{ kind: 'product', product_id: archivedA }] }),
      'invalid_product',
    )
    await bad(
      sheet({ ingredients: [{ kind: 'product', product_id: butterA, quantity: 1, unit_id: gB }] }),
      'invalid_unit',
    )
    await bad(
      sheet({ ingredients: [{ kind: 'product', product_id: butterA, quantity: 1 }] }),
      'invalid_unit',
    )
    await bad(sheet({ ingredients: [{ kind: 'text', name: '' }] }), 'invalid_ingredient')
    await bad(sheet({ ingredients: [{ kind: 'magic' }] }), 'invalid_ingredient')
    await bad(sheet({ steps: [{ body: '  ' }] }), 'invalid_step')
    await bad(sheet({ description: 'x'.repeat(2001) }), 'invalid_text')
    await bad(
      sheet({ ingredients: Array.from({ length: 101 }, () => ({ kind: 'text', name: 'sal' })) }),
      'invalid_recipe',
    )
    // Names are unique among active recipes (case and spaces ignored).
    await save(chefA.userId, randomUUID(), sheet({ name: 'Fondo oscuro' }))
    await bad(sheet({ name: '  fondo OSCURO ' }), 'duplicate_name')
    // Free-text ingredients without quantity ("sal al gusto") are fine.
    await save(
      chefA.userId,
      randomUUID(),
      sheet({ name: 'Ensalada', ingredients: [{ kind: 'text', name: 'Sal', note: 'al gusto' }] }),
    )
  })

  it('sub-recipes never form a loop, directly or through other recipes', async () => {
    const [x, y, z] = [randomUUID(), randomUUID(), randomUUID()]
    await save(chefA.userId, x, sheet({ name: 'X base', ingredients: [] }))
    await save(chefA.userId, y, sheet({ name: 'Y usa X', ingredients: [sub(x)] }))
    await save(chefA.userId, z, sheet({ name: 'Z usa Y', ingredients: [sub(y)] }))
    await expectPgError(
      save(chefA.userId, x, sheet({ name: 'X base', ingredients: [sub(x)] }), 1),
      'recipe_cycle',
    )
    await expectPgError(
      save(chefA.userId, x, sheet({ name: 'X base', ingredients: [sub(z)] }), 1),
      'recipe_cycle',
    )
    // The same sub-recipe twice, or a diamond (two paths to one base), is not a loop.
    const w = randomUUID()
    await save(
      chefA.userId,
      w,
      sheet({ name: 'W mezcla', ingredients: [sub(y), sub(z), sub(x), sub(x)] }),
    )
    // Another restaurant's recipe or an archived one is not a valid sub-recipe.
    const other = randomUUID()
    await save(
      chefB.userId,
      other,
      sheet({ name: 'De B', ingredients: [] }),
      null,
      randomUUID(),
      b.restaurantId,
    )
    await expectPgError(
      save(chefA.userId, randomUUID(), sheet({ name: 'Mezcla', ingredients: [sub(other)] })),
      'invalid_subrecipe',
    )
    await db.user(chefA.userId).query('select public.set_recipe_archived($1, true)', [w])
    await expectPgError(
      save(chefA.userId, randomUUID(), sheet({ name: 'Usa W', ingredients: [sub(w)] })),
      'invalid_subrecipe',
    )
  })

  it('allergens: only leads review the current version; pending is never stored as free', async () => {
    const id = randomUUID()
    await save(chefA.userId, id, sheet({ name: 'Mayonesa' }))
    const v1 = await currentVersionId(id)
    await expectPgError(review(cookA.userId, v1, { eggs: 'contains' }), 'forbidden')
    await expectPgError(review(chefB.userId, v1, { eggs: 'contains' }), 'not_found')
    await expectPgError(review(chefA.userId, v1, { eggs: 'yes' }), 'invalid_allergen_status')
    await expectPgError(review(chefA.userId, v1, { bacon: 'contains' }), 'invalid_allergen')
    await review(chefA.userId, v1, { eggs: 'contains', mustard: 'may_contain', milk: 'pending' })
    const rows = await db.admin<{ allergen: string; status: string }>(
      'select allergen, status from public.recipe_version_allergens where version_id = $1 order by allergen',
      [v1],
    )
    expect(rows).toEqual([
      { allergen: 'eggs', status: 'contains' },
      { allergen: 'mustard', status: 'may_contain' },
    ])
    const reviewed = await one<{ by: string; basis: unknown }>(
      'select allergens_reviewed_by as by, allergen_basis as basis from public.recipe_versions where id = $1',
      [v1],
    )
    expect(reviewed).toEqual({ by: chefA.userId, basis: { milk: 'contains' } })
    // A new version starts unreviewed; the old one can no longer be reviewed.
    await save(chefA.userId, id, sheet({ name: 'Mayonesa', servings: 4 }), 1)
    await expectPgError(review(chefA.userId, v1, { eggs: 'contains' }), 'stale_version')
    const v2 = await one<{ at: string | null }>(
      'select allergens_reviewed_at as at from public.recipe_versions where id = $1',
      [await currentVersionId(id)],
    )
    expect(v2.at).toBeNull()
    await expectPgError(
      db
        .user(chefA.userId)
        .query(
          `insert into public.recipe_version_allergens (restaurant_id, version_id, allergen, status) values ($1, $2, 'eggs', 'free')`,
          [a.restaurantId, v1],
        ),
      'permission denied',
    )
  })

  it('archiving: leads only; restoring refuses a duplicate active name; favourites are personal', async () => {
    const id = randomUUID()
    await save(chefA.userId, id, sheet({ name: 'Crema catalana' }))
    await expectPgError(
      db.user(cookA.userId).query('select public.set_recipe_archived($1, true)', [id]),
      'forbidden',
    )
    await db.user(chefA.userId).query('select public.set_recipe_archived($1, true)', [id])
    await expectPgError(
      save(chefA.userId, id, sheet({ name: 'Crema catalana' }), 1),
      'recipe_archived',
    )
    await save(chefA.userId, randomUUID(), sheet({ name: 'Crema catalana' }))
    await expectPgError(
      db.user(chefA.userId).query('select public.set_recipe_archived($1, false)', [id]),
      'duplicate_name',
    )

    await db
      .user(cookA.userId)
      .query(
        'insert into public.recipe_favorites (user_id, restaurant_id, recipe_id) values ($1, $2, $3)',
        [cookA.userId, a.restaurantId, id],
      )
    expect(
      await db
        .user(chefA.userId)
        .query('select 1 from public.recipe_favorites where recipe_id = $1', [id]),
    ).toHaveLength(0)
    await expectPgError(
      db
        .user(chefB.userId)
        .query(
          'insert into public.recipe_favorites (user_id, restaurant_id, recipe_id) values ($1, $2, $3)',
          [chefB.userId, a.restaurantId, id],
        ),
      'row-level security',
    )
  })
})

describe('allergen review concurrency', () => {
  it('a late retry of an older review never overwrites a newer correction', async () => {
    const id = randomUUID()
    await save(chefA.userId, id, sheet({ name: 'Natillas' }))
    const v = await currentVersionId(id)
    const opA = randomUUID()
    // A says "free", B corrects to "contains", then A's request arrives again.
    expect(await review(chefA.userId, v, { milk: 'free' }, { op: opA, expected: 0 })).toBe(1)
    expect(await review(a.ownerId, v, { milk: 'contains' }, { expected: 1 })).toBe(2)
    await expectPgError(
      review(chefA.userId, v, { milk: 'free' }, { op: opA, expected: 0 }),
      'stale_version',
    )
    // Two people editing the same review: the second one to save is told, not silently applied.
    await expectPgError(review(chefA.userId, v, { milk: 'free' }, { expected: 1 }), 'stale_version')
    const milk = await one<{ status: string }>(
      `select status from public.recipe_version_allergens where version_id = $1 and allergen = 'milk'`,
      [v],
    )
    expect(milk.status).toBe('contains')
    // The latest review retried is a replay; the same id with other answers is a conflict.
    const op = randomUUID()
    expect(
      await review(chefA.userId, v, { milk: 'contains', eggs: 'free' }, { op, expected: 2 }),
    ).toBe(3)
    expect(
      await review(chefA.userId, v, { milk: 'contains', eggs: 'free' }, { op, expected: 2 }),
    ).toBe(3)
    await expectPgError(
      review(chefA.userId, v, { milk: 'free' }, { op, expected: 2 }),
      'operation_conflict',
    )
    expect(await reviewCount(v)).toBe(3)
  })
})

describe('removed members', () => {
  it('lose access to their recipe favourites too', async () => {
    const leaver = await db.addMember(a.restaurantId, 'r-leaver-a@test.local', 'cook')
    const id = randomUUID()
    await save(chefA.userId, id, sheet())
    await db
      .user(leaver.userId)
      .query(
        'insert into public.recipe_favorites (user_id, restaurant_id, recipe_id) values ($1, $2, $3)',
        [leaver.userId, a.restaurantId, id],
      )
    await db.user(a.ownerId).query('select public.remove_member($1)', [leaver.membershipId])
    expect(
      await db.user(leaver.userId).query('select 1 from public.recipe_favorites'),
    ).toHaveLength(0)
    expect(await db.user(leaver.userId).query('select 1 from public.recipes')).toHaveLength(0)
  })
})

describe('recipe read views', () => {
  it('show only the current version and respect the reader restaurant', async () => {
    const id = randomUUID()
    const name = `Vista ${randomUUID().slice(0, 6)}`
    await save(chefA.userId, id, sheet({ name }))
    await save(chefA.userId, id, sheet({ name, servings: 6, ingredients: [] }), 1)
    const summary = await db
      .user(cookA.userId)
      .query<{ current_version: number; servings: string }>(
        'select current_version, servings::text as servings from public.recipe_summaries where id = $1',
        [id],
      )
    expect(summary).toEqual([{ current_version: 2, servings: '6.000' }])
    const graph = async (userId: string) =>
      (
        await db.user(userId).query<{
          g: {
            recipe_id: string
            version_id: string
            lines: unknown[]
            reviewed: boolean
            declared: object
          }[]
        }>('select public.recipe_allergen_graph($1) as g', [a.restaurantId])
      )[0]!.g
    const mine = (await graph(cookA.userId)).find((g) => g.recipe_id === id)!
    // Version 2 has no ingredients; version 1's are history.
    expect(mine).toMatchObject({
      version_id: await currentVersionId(id),
      lines: [],
      reviewed: false,
      declared: {},
    })
    // Lines come in order, with the review of that same version.
    const withLines = randomUUID()
    await save(
      chefA.userId,
      withLines,
      sheet({ ingredients: [sub(id), { kind: 'text', name: 'Sal' }] }),
    )
    await review(chefA.userId, await currentVersionId(withLines), { gluten: 'free' })
    expect((await graph(cookA.userId)).find((g) => g.recipe_id === withLines)).toMatchObject({
      reviewed: true,
      declared: { gluten: 'free' },
      lines: [
        { kind: 'subrecipe', subrecipe_id: id, product_id: null },
        { kind: 'text', subrecipe_id: null, product_id: null },
      ],
    })
    // Another restaurant sees nothing.
    expect(await graph(chefB.userId)).toEqual([])
    const seen = await db
      .user(chefB.userId)
      .query('select 1 from public.recipe_summaries where restaurant_id = $1', [a.restaurantId])
    expect(seen).toHaveLength(0)
  })
})
