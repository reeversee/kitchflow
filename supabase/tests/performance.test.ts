/**
 * Performance with a year of a busy kitchen (phase 9b): 400 products, ~55,000 stock movements,
 * ~8,800 temperature readings, ~29,000 audit entries, ~2,900 waste records, 3,000 notifications.
 *
 * Timings on PGlite (WebAssembly, one thread) are not those of Supabase, so this checks what does
 * not depend on the machine: the screens' queries use indexes (no full scans of the big tables)
 * and the restaurant copy stays within a size a phone can handle.
 */
import { beforeAll, describe, expect, it } from 'vitest'
import { createTestDb, type TestDb } from './helpers/db'

let db: TestDb
let rid: string
let ownerId: string

/** Big tables that must never be read whole by a screen. */
const BIG = [
  'inventory_movements',
  'temperature_records',
  'audit_logs',
  'waste_records',
  'notifications',
]

beforeAll(async () => {
  db = await createTestDb()
  const a = await db.createRestaurant('Volumen', 'owner-vol@test.dev')
  rid = a.restaurantId
  ownerId = a.ownerId
  await db.admin(`set session_replication_role = replica`)
  await db.admin(
    `insert into public.products (restaurant_id, name, base_unit_id, category_id, tracking_mode, default_location_id, min_stock)
     select $1, 'Producto ' || lpad(g::text, 4, '0'),
       (select id from public.units where restaurant_id = $1 and code = 'kg'),
       (select id from public.product_categories where restaurant_id = $1 order by sort_order offset (g % 10) limit 1),
       case when g % 3 = 0 then 'quick' else 'exact' end,
       (select id from public.storage_locations where restaurant_id = $1 order by sort_order limit 1), 2
     from generate_series(1, 400) g`,
    [rid],
  )
  await db.admin(
    `insert into public.inventory_balances (restaurant_id, product_id, location_id, quantity)
     select restaurant_id, id, default_location_id, 10 from public.products where restaurant_id = $1`,
    [rid],
  )
  await db.admin(
    `with p as (select array_agg(id order by name) a, (array_agg(default_location_id))[1] loc from public.products where restaurant_id = $1)
     insert into public.inventory_movements (restaurant_id, product_id, movement_type, location_id, quantity,
       quantity_before, quantity_after, operation_id, created_by, created_at)
     select $1, p.a[1 + g % 400], 'out', p.loc, 1, 10, 9, gen_random_uuid(), $2,
       now() - (g * interval '1 year' / 54750)
     from p, generate_series(1, 54750) g`,
    [rid, ownerId],
  )
  await db.admin(
    `insert into public.haccp_equipment (restaurant_id, name, min_temp, max_temp)
     select $1, 'Cámara ' || g, 0, 5 from generate_series(1, 8) g`,
    [rid],
  )
  await db.admin(
    `with e as (select array_agg(id) a from public.haccp_equipment where restaurant_id = $1)
     insert into public.temperature_records (id, restaurant_id, equipment_id, value, min_temp, max_temp, in_range,
       measured_at, recorded_by, root_id, operation_id, request_hash)
     select s.u, $1, e.a[1 + s.g % 8], 3, 0, 5, true, now() - (s.g * interval '1 year' / 8760), $2, s.u,
       gen_random_uuid(), 'x'
     from e, (select gen_random_uuid() u, g from generate_series(1, 8760) g) s`,
    [rid, ownerId],
  )
  await db.admin(
    `insert into public.audit_logs (restaurant_id, actor_id, action, entity_type, created_at, data)
     select $1, $2, 'product.updated', 'product', now() - (g * interval '1 year' / 29200), '{}'
     from generate_series(1, 29200) g`,
    [rid, ownerId],
  )
  await db.admin(
    `with p as (select array_agg(id order by name) a from public.products where restaurant_id = $1)
     insert into public.waste_records (id, restaurant_id, kind, product_id, quantity, unit_id, reason_id,
       occurred_on, request_hash, created_by)
     select gen_random_uuid(), $1, 'product', p.a[1 + g % 400], 0.5,
       (select id from public.units where restaurant_id = $1 and code = 'kg'),
       (select id from public.waste_reasons where restaurant_id = $1 order by sort_order limit 1),
       (now() - (g * interval '1 year' / 2920))::date, 'x', $2
     from p, generate_series(1, 2920) g`,
    [rid, ownerId],
  )
  await db.admin(
    `insert into public.notifications (restaurant_id, user_id, kind, dedupe_key, link, created_at, updated_at, read_at)
     select $1, $2, 'stock_low', 'k' || g, '/inventory', now() - g * interval '1 hour', now() - g * interval '1 hour',
       case when g > 20 then now() end
     from generate_series(1, 3000) g`,
    [rid, ownerId],
  )
  await db.admin(`set session_replication_role = origin`)
  await db.admin(`analyze`)
}, 120_000)

async function plan(sql: string, params: unknown[]): Promise<string[]> {
  const rows = await db
    .user(ownerId)
    .query<{ 'QUERY PLAN': unknown }>(`explain (format json) ${sql}`, params)
  const text = JSON.stringify(rows[0]!['QUERY PLAN'])
  return [...text.matchAll(/"Node Type":"Seq Scan"[^}]*?"Relation Name":"(\w+)"/g)].map(
    (m) => m[1]!,
  )
}

describe('a year of data', () => {
  it('the screens read the big tables through indexes', async () => {
    const [p] = await db.admin<{ id: string }>(
      `select id from public.products where restaurant_id = $1 order by name offset 7 limit 1`,
      [rid],
    )
    const [e] = await db.admin<{ id: string }>(
      `select id from public.haccp_equipment where restaurant_id = $1 limit 1`,
      [rid],
    )
    const screens: [string, string, unknown[]][] = [
      [
        'product history',
        `select * from public.inventory_movements where product_id = $1 order by created_at desc limit 30`,
        [p!.id],
      ],
      ['stock', `select * from public.product_stock where restaurant_id = $1`, [rid]],
      [
        'temperatures today',
        `select * from public.temperature_records where restaurant_id = $1 and measured_at >= now() - interval '2 days' order by measured_at desc, created_at desc limit 1000`,
        [rid],
      ],
      [
        'equipment history',
        `select * from public.temperature_records where equipment_id = $1 order by measured_at desc, created_at desc limit 200`,
        [e!.id],
      ],
      [
        'activity',
        `select * from public.audit_logs where restaurant_id = $1 order by created_at desc limit 50`,
        [rid],
      ],
      [
        'waste this month',
        `select * from public.waste_records where restaurant_id = $1 and occurred_on >= current_date - 30`,
        [rid],
      ],
      [
        'notifications',
        `select * from public.notifications where restaurant_id = $1 order by updated_at desc limit 100`,
        [rid],
      ],
      [
        'unread',
        `select count(*) from public.notifications where restaurant_id = $1 and read_at is null`,
        [rid],
      ],
      [
        'movements this month',
        `select * from public.inventory_movements where restaurant_id = $1 and created_at >= now() - interval '30 days'`,
        [rid],
      ],
    ]
    for (const [name, sql, params] of screens) {
      const full = (await plan(sql, params)).filter((t) => BIG.includes(t))
      expect({ name, full }).toEqual({ name, full: [] })
    }
  })

  it('a copy with the last 3 months stays small; the history choice works', async () => {
    const size = async (from: string | null) =>
      (
        await db.user(ownerId).query<{ n: number; m: number }>(
          `select length(e::text) n, jsonb_array_length(e -> 'data' -> 'inventory_movements') m
           from public.export_restaurant($1, $2::date) e`,
          [rid, from],
        )
      )[0]!
    const all = await size(null)
    const recent = await size(
      (await db.admin<{ d: string }>(`select (current_date - 90)::text d`))[0]!.d,
    )
    expect(all.m).toBe(54_750)
    expect(recent.m).toBeGreaterThan(13_000)
    expect(recent.m).toBeLessThan(14_000)
    // Measured 2026-12-05: a year ≈ 40 MB, 3 months ≈ 10 MB of JSON.
    expect(recent.n).toBeLessThan(15_000_000)
    expect(recent.n).toBeLessThan(all.n * 0.3)
  })
})
