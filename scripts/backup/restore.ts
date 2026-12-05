/**
 * Restores a KitchFlow database backup into an in-memory Postgres (PGlite) with every migration
 * applied, then checks it: row counts per table and no broken references. Used by
 * `npm run backup:check` (real backups) and by the automated restore test.
 *
 * Nothing is written anywhere: the database lives in memory and disappears when the process ends.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'

const root = fileURLToPath(new URL('../..', import.meta.url))
const MIGRATIONS = join(root, 'supabase', 'migrations')
const SHIM = join(root, 'supabase', 'tests', 'helpers', 'supabase-shim.sql')

export interface RestoreInput {
  /** pg_dump --data-only of the public and private schemas. */
  data: string
  /** pg_dump --data-only of auth.users / auth.identities (accounts). Optional. */
  auth?: string
  /** Tests only: look inside the restored database before it is discarded. */
  onRestored?: (pg: PGlite) => Promise<void>
}

/** manifest.json, written by the weekly job next to the encrypted files. */
export interface BackupManifest {
  format: number
  created_at: string
  /** Plain file name (data.sql…) → SHA-256 hex of its content. */
  sha256: Record<string, string>
  /** schema.table → rows in the dump (every dumped table, the empty ones too). */
  tables: Record<string, number>
  /** Migration versions applied to the database when it was dumped. */
  migrations: string[]
}

/** Migration versions this checkout knows (file name prefix, as Supabase records them). */
export function localMigrations(): string[] {
  return readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith('.sql'))
    .map((f) => f.split('_')[0]!)
    .toSorted()
}

export interface RestoreReport {
  /** schema.table → rows restored (public, private and the auth tables the dump brings). */
  counts: Record<string, number>
  /** Foreign keys with rows pointing at nothing (must be empty). */
  orphans: { constraint: string; table: string; rows: number }[]
  /** Accounts restored into auth.users. */
  accounts: number
}

/**
 * psql meta-commands (`\restrict`, `\connect`…) are not SQL: PGlite cannot run them. Only lines
 * outside string literals are meta-commands: a multi-line text value may well have a line that
 * starts with a backslash, and it must be restored untouched. Line endings are kept as they are.
 */
export function stripMetaCommands(sql: string): string {
  const out: string[] = []
  let quote: string | null = null
  for (const line of sql.split('\n')) {
    if (!quote && line.startsWith('\\')) continue
    out.push(line)
    for (let i = 0; i < line.length; i++) {
      const c = line[i]
      if (quote) {
        // A doubled quote ('') closes and reopens: same state, as SQL reads it.
        if (c === quote) quote = null
      } else if (c === "'" || c === '"') {
        quote = c
      } else if (c === '-' && line[i + 1] === '-') {
        break
      }
    }
  }
  return out.join('\n')
}

/**
 * The test shim's auth tables only have a few columns; real Supabase dumps have many more. Add
 * whatever the dump inserts (as text) so every account row can be loaded and counted.
 */
async function widenAuthTables(pg: PGlite, sql: string) {
  const re = /^INSERT INTO auth\.("?[\w]+"?) \(([^)]*)\) VALUES/gm
  const tables = new Map<string, Set<string>>()
  for (const m of sql.matchAll(re)) {
    const table = m[1]!.replaceAll('"', '')
    const cols = tables.get(table) ?? new Set<string>()
    for (const c of m[2]!.split(',')) cols.add(c.trim().replaceAll('"', ''))
    tables.set(table, cols)
  }
  // Always there in Supabase, even with no rows (then the dump has no INSERT to learn it from).
  tables.set('identities', (tables.get('identities') ?? new Set<string>()).add('user_id'))
  for (const [table, cols] of tables) {
    await pg.exec(`create table if not exists auth.${quote(table)} ()`)
    for (const col of cols)
      await pg.exec(`alter table auth.${quote(table)} add column if not exists ${quote(col)} text`)
  }
}

const quote = (id: string) => `"${id.replaceAll('"', '""')}"`

export async function restoreBackup(input: RestoreInput): Promise<RestoreReport> {
  const pg = new PGlite()
  try {
    await pg.exec(readFileSync(SHIM, 'utf8'))
    const files = readdirSync(MIGRATIONS)
      .filter((f) => f.endsWith('.sql'))
      .toSorted()
    for (const file of files) await pg.exec(readFileSync(join(MIGRATIONS, file), 'utf8'))

    const auth = input.auth ? stripMetaCommands(input.auth) : ''
    const data = stripMetaCommands(input.data)
    if (auth) await widenAuthTables(pg, auth)

    // Load as the restore of a real database does: triggers and foreign-key checks off while the
    // rows go in (the order inside a dump does not follow references), verified afterwards.
    await pg.exec('set session_replication_role = replica')
    if (auth) await pg.exec(auth)
    await pg.exec(data)
    await pg.exec('set session_replication_role = origin')
    // pg_dump sets an empty search_path; restore the default for the checks below.
    await pg.exec('set search_path = "$user", public')

    const tables = await pg.query<{ name: string }>(
      `select table_schema || '.' || table_name as name from information_schema.tables
       where table_type = 'BASE TABLE' and (table_schema in ('public', 'private')
         or (table_schema = 'auth' and table_name in ('users', 'identities'))) order by 1`,
    )
    const counts: Record<string, number> = {}
    for (const { name } of tables.rows) {
      const [schema, table] = name.split('.') as [string, string]
      const r = await pg.query<{ n: number }>(
        `select count(*)::int as n from ${quote(schema)}.${quote(table)}`,
      )
      counts[name] = r.rows[0]!.n
    }

    const fks = await pg.query<{
      conname: string
      tbl: string
      ref: string
      cols: string[]
      refcols: string[]
    }>(
      `select c.conname,
         quote_ident(n.nspname) || '.' || quote_ident(t.relname) as tbl,
         quote_ident(rn.nspname) || '.' || quote_ident(rt.relname) as ref,
         (select array_agg(a.attname::text order by k.ord) from unnest(c.conkey) with ordinality k(attnum, ord)
            join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum) as cols,
         (select array_agg(a.attname::text order by k.ord) from unnest(c.confkey) with ordinality k(attnum, ord)
            join pg_attribute a on a.attrelid = c.confrelid and a.attnum = k.attnum) as refcols
       from pg_constraint c
       join pg_class t on t.oid = c.conrelid join pg_namespace n on n.oid = t.relnamespace
       join pg_class rt on rt.oid = c.confrelid join pg_namespace rn on rn.oid = rt.relnamespace
       where c.contype = 'f' and n.nspname in ('public', 'private')`,
    )
    const orphans: RestoreReport['orphans'] = []
    for (const fk of fks.rows) {
      // MATCH SIMPLE: a row with any NULL in the key references nothing and is valid.
      const notNull = fk.cols.map((c) => `t.${quote(c)} is not null`).join(' and ')
      const joinOn = fk.cols
        .map((c, i) => `r.${quote(fk.refcols[i]!)} = t.${quote(c)}`)
        .join(' and ')
      const r = await pg.query<{ n: number }>(
        `select count(*)::int as n from ${fk.tbl} t
         where ${notNull} and not exists (select 1 from ${fk.ref} r where ${joinOn})`,
      )
      const n = r.rows[0]!.n
      if (n > 0) orphans.push({ constraint: fk.conname, table: fk.tbl, rows: n })
    }

    // Sign-in identities belong to an account (the real auth schema has that foreign key; the
    // restored copy of the table is plain text, so check it here).
    if ('auth.identities' in counts) {
      const r = await pg.query<{ n: number }>(
        `select count(*)::int as n from auth.identities i where i.user_id is not null
         and not exists (select 1 from auth.users u where u.id::text = i.user_id::text)`,
      )
      const n = r.rows[0]!.n
      if (n > 0)
        orphans.push({ constraint: 'identities_user_id_fkey', table: 'auth.identities', rows: n })
    }

    const accounts = counts['auth.users'] ?? 0
    await input.onRestored?.(pg)
    return { counts, orphans, accounts }
  } finally {
    await pg.close()
  }
}

export interface Verdict {
  /** Reasons the backup does not count as restorable (empty = good). */
  problems: string[]
  /** Worth knowing, not a failure. */
  warnings: string[]
}

/**
 * Compares what was restored with what the weekly job says it dumped. Counts and references alone
 * cannot tell a complete backup from one that lost a whole table; the manifest can. Messages are
 * in Spanish: the owner reads them.
 */
export function verifyBackup(
  report: RestoreReport,
  manifest: BackupManifest,
  local: string[] = localMigrations(),
): Verdict {
  const problems: string[] = []
  const warnings: string[] = []

  const newer = manifest.migrations.filter((v) => !local.includes(v))
  const older = local.filter((v) => !manifest.migrations.includes(v))
  if (!manifest.migrations.length) {
    warnings.push('La copia no indica qué migraciones tenía la base de datos.')
  } else if (newer.length) {
    problems.push(
      `La copia es de una versión más nueva de KitchFlow (${newer.length} migraciones que este ordenador no tiene). Actualiza la carpeta (git pull) y vuelve a comprobar.`,
    )
  } else if (older.length) {
    warnings.push(
      `La copia es anterior a ${older.length} migraciones de este ordenador: se ha restaurado sobre la versión actual.`,
    )
  }
  const sameVersion = manifest.migrations.length > 0 && !newer.length && !older.length

  if ((report.counts['public.restaurants'] ?? 0) === 0)
    problems.push('La copia no contiene ningún restaurante.')
  if (report.accounts === 0) problems.push('La copia no contiene cuentas de usuario.')

  for (const [table, rows] of Object.entries(manifest.tables)) {
    const restored = report.counts[table]
    if (restored === undefined) {
      problems.push(`${table}: está en la copia pero no en este KitchFlow.`)
    } else if (restored !== rows) {
      problems.push(`${table}: la copia tiene ${rows} filas y se han restaurado ${restored}.`)
    }
  }
  for (const table of Object.keys(report.counts)) {
    if (table in manifest.tables) continue
    const message = `${table}: no está en la copia.`
    // A table added by a newer migration cannot be in an older backup.
    if (sameVersion || table.startsWith('auth.')) problems.push(message)
    else warnings.push(message)
  }
  for (const o of report.orphans)
    problems.push(`${o.table} (${o.constraint}): ${o.rows} filas apuntan a datos que no existen.`)
  return { problems, warnings }
}
