import { gunzipSync, gzipSync } from 'node:zlib'
import { pgDump } from '@electric-sql/pglite-tools/pg_dump'
import { Decrypter, Encrypter, generateX25519Identity, identityToRecipient } from 'age-encryption'
import { beforeAll, describe, expect, it } from 'vitest'
import {
  localMigrations,
  restoreBackup,
  verifyBackup,
  type BackupManifest,
} from '../../scripts/backup/restore.ts'
import { createTestDb, type TestDb } from './helpers/db'

let db: TestDb
let data: string
let auth: string
let source: Record<string, number>
let manifest: BackupManifest
/** A multi-line note with a line starting with a backslash, like a psql meta-command. */
const NOTE = 'first\n\\lost line?\nlast'

/** Row counts of every table, the same way the restore check counts them. */
async function counts(): Promise<Record<string, number>> {
  const tables = await db.admin<{ name: string }>(
    `select table_schema || '.' || table_name as name from information_schema.tables
     where table_type = 'BASE TABLE' and (table_schema in ('public', 'private')
       or (table_schema = 'auth' and table_name in ('users', 'identities'))) order by 1`,
  )
  const out: Record<string, number> = {}
  for (const { name } of tables) {
    const [schema, table] = name.split('.')
    out[name] = (
      await db.admin<{ n: number }>(`select count(*)::int n from "${schema}"."${table}"`)
    )[0]!.n
  }
  return out
}

/** The weekly job: pg_dump → gzip → age (to the owner's public key). The check reverses it. */
async function roundTrip(sql: string) {
  const identity = await generateX25519Identity()
  const enc = new Encrypter()
  enc.addRecipient(await identityToRecipient(identity))
  const sealed = await enc.encrypt(gzipSync(new TextEncoder().encode(sql)))
  const dec = new Decrypter()
  dec.addIdentity(identity)
  return new TextDecoder().decode(gunzipSync(await dec.decrypt(sealed, 'uint8array')))
}

beforeAll(async () => {
  db = await createTestDb()
  const a = await db.createRestaurant('Trattoria A', 'owner@test.dev')
  const cook = await db.addMember(a.restaurantId, 'cook@test.dev', 'cook')
  const [kg] = await db.admin<{ id: string }>(
    `select id from public.units where restaurant_id = $1 and code = 'kg'`,
    [a.restaurantId],
  )
  const [p] = await db.user(a.ownerId).query<{ id: string }>(
    `insert into public.products (restaurant_id, name, tracking_mode, base_unit_id)
     values ($1, 'Harina', 'exact', $2) returning id`,
    [a.restaurantId, kg!.id],
  )
  await db.admin(`update public.products set notes = $2 where id = $1`, [p!.id, NOTE])
  // Supabase keeps one sign-in identity per account, pointing at it.
  await db.admin(
    `create table auth.identities (id uuid primary key default gen_random_uuid(),
       user_id uuid not null references auth.users (id), provider text not null,
       identity_data jsonb not null default '{}')`,
  )
  await db.admin(
    `insert into auth.identities (user_id, provider, identity_data)
     select id, 'email', jsonb_build_object('sub', id) from auth.users`,
  )
  const [loc] = await db.admin<{ id: string }>(
    `select id from public.storage_locations where restaurant_id = $1 limit 1`,
    [a.restaurantId],
  )
  await db
    .user(cook.userId)
    .query(`select public.record_stock_movement($1, 'in', 5, $2, $3)`, [
      p!.id,
      loc!.id,
      crypto.randomUUID(),
    ])
  await db.createRestaurant('Bistro B', 'owner-b@test.dev')
  source = await counts()

  const dump = async (args: string[]) =>
    (await pgDump({ pg: db.pg, args: ['--data-only', '--column-inserts', ...args] })).text()
  data = await dump(['--schema=public', '--schema=private'])
  auth = await dump(['--table=auth.users', '--table=auth.identities'])
  // What the weekly job records: every dumped table with its rows, and the migrations applied.
  manifest = {
    format: 2,
    created_at: new Date().toISOString(),
    sha256: {},
    tables: source,
    migrations: localMigrations(),
  }
})

describe('backup restore (pg_dump → age → restore)', () => {
  it('restores every row of every table, with accounts and no broken references', async () => {
    const report = await restoreBackup({ data: await roundTrip(data), auth: await roundTrip(auth) })
    expect(report.counts).toEqual(source)
    expect(report.counts['public.restaurants']).toBe(2)
    expect(report.counts['public.inventory_movements']).toBe(1)
    expect(report.counts['auth.identities']).toBe(2) // restaurant B's owner came later
    expect(report.accounts).toBe(3)
    expect(report.orphans).toEqual([])
    expect(verifyBackup(report, manifest)).toEqual({ problems: [], warnings: [] })
  })

  it('keeps text values intact, also lines that look like psql commands', async () => {
    let notes: string | null = null
    await restoreBackup({
      data,
      auth,
      onRestored: async (pg) => {
        const r = await pg.query<{ notes: string }>(
          `select notes from public.products where name = 'Harina'`,
        )
        notes = r.rows[0]!.notes
      },
    })
    expect(notes).toBe(NOTE)
  })

  it('a backup that lost a whole table does not pass, even with no broken references', async () => {
    const withoutAudit = data
      .split('\n')
      .filter((line) => !line.startsWith('INSERT INTO public.audit_logs '))
      .join('\n')
    const report = await restoreBackup({ data: withoutAudit, auth })
    expect(report.orphans).toEqual([])
    const verdict = verifyBackup(report, manifest)
    expect(verdict.problems).toEqual([
      expect.stringMatching(
        /^public\.audit_logs: la copia tiene \d+ filas y se han restaurado 0\.$/,
      ),
    ])
  })

  it('a table missing from the manifest, or a newer backup, does not pass', async () => {
    const report = await restoreBackup({ data, auth })
    const { 'public.waste_records': _, ...tables } = manifest.tables
    expect(verifyBackup(report, { ...manifest, tables }).problems).toEqual([
      'public.waste_records: no está en la copia.',
    ])
    const newer = { ...manifest, migrations: [...manifest.migrations, '29991231000000'] }
    expect(verifyBackup(report, newer).problems).toEqual([
      expect.stringContaining('versión más nueva'),
    ])
    // An older backup restores over the current migrations: only a warning.
    const older = { ...manifest, migrations: manifest.migrations.slice(0, -1) }
    expect(verifyBackup(report, older)).toEqual({
      problems: [],
      warnings: [expect.stringContaining('anterior a 1 migraciones')],
    })
  })

  it('accounts with no sign-in identities restore and verify', async () => {
    const usersOnly = await (
      await pgDump({ pg: db.pg, args: ['--data-only', '--column-inserts', '--table=auth.users'] })
    ).text()
    const report = await restoreBackup({ data, auth: usersOnly })
    expect(report.counts['auth.identities']).toBe(0)
    const tables = { ...manifest.tables, 'auth.identities': 0 }
    expect(verifyBackup(report, { ...manifest, tables })).toEqual({ problems: [], warnings: [] })
  })

  it('an identity whose account is missing is reported', async () => {
    const lostAccount = auth
      .split('\n')
      .filter(
        (line) => !(line.startsWith('INSERT INTO auth.users ') && line.includes('cook@test.dev')),
      )
      .join('\n')
    const report = await restoreBackup({ data, auth: lostAccount })
    expect(report.orphans.map((o) => o.table)).toContain('auth.identities')
    expect(verifyBackup(report, manifest).problems.length).toBeGreaterThan(0)
  })

  it('a backup missing rows is reported as broken, not as restored', async () => {
    const withoutRestaurants = data
      .split('\n')
      .filter((line) => !line.startsWith('INSERT INTO public.restaurants '))
      .join('\n')
    const report = await restoreBackup({ data: withoutRestaurants, auth })
    expect(report.counts['public.restaurants']).toBe(0)
    expect(report.orphans.length).toBeGreaterThan(0)
  })

  it('a backup without the accounts file leaves memberships pointing at nobody', async () => {
    const report = await restoreBackup({ data })
    expect(report.orphans.some((o) => o.table === 'public.restaurant_memberships')).toBe(true)
  })
})
