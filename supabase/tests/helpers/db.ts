import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'

const here = fileURLToPath(new URL('.', import.meta.url))
const migrationsDir = join(here, '..', '..', 'migrations')

export type Role = 'admin' | 'head_chef' | 'cook'

/** Boots an in-memory Postgres with the Supabase shim and every migration applied in order. */
export async function createTestDb(): Promise<TestDb> {
  const pg = new PGlite()
  await pg.exec(readFileSync(join(here, 'supabase-shim.sql'), 'utf8'))
  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .toSorted()
  for (const file of files) {
    try {
      await pg.exec(readFileSync(join(migrationsDir, file), 'utf8'))
    } catch (error) {
      throw new Error(`Migration ${file} failed: ${(error as Error).message}`, { cause: error })
    }
  }
  return new TestDb(pg)
}

export class TestDb {
  readonly pg: PGlite
  constructor(pg: PGlite) {
    this.pg = pg
  }

  /** Runs as the superuser/owner (like the SQL editor or a migration). */
  async admin<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
    const res = await this.pg.query<T>(sql, params)
    return res.rows
  }

  async createUser(email: string): Promise<string> {
    const rows = await this.admin<{ id: string }>(
      'insert into auth.users (email) values ($1) returning id',
      [email],
    )
    return rows[0]!.id
  }

  /**
   * Runs one statement as an API role with the given JWT subject, in its own transaction
   * (committed on success, rolled back on error) — like a single PostgREST request.
   */
  async as<T = Record<string, unknown>>(
    who: { role: 'anon' | 'authenticated' | 'service_role'; userId?: string },
    sql: string,
    params: unknown[] = [],
  ): Promise<T[]> {
    return this.pg.transaction(async (tx) => {
      await tx.query(`select set_config('request.jwt.claims', $1, true)`, [
        JSON.stringify({ sub: who.userId ?? '', role: who.role }),
      ])
      await tx.query(`set local role ${who.role}`)
      const res = await tx.query<T>(sql, params)
      return res.rows
    })
  }

  user(userId: string) {
    return {
      query: <T = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
        this.as<T>({ role: 'authenticated', userId }, sql, params),
    }
  }

  get anon() {
    return {
      query: <T = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
        this.as<T>({ role: 'anon' }, sql, params),
    }
  }

  get service() {
    return {
      query: <T = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
        this.as<T>({ role: 'service_role' }, sql, params),
    }
  }

  /** Creates a restaurant owned by a fresh platform admin and returns ids. */
  async createRestaurant(name: string, ownerEmail: string) {
    const ownerId = await this.createUser(ownerEmail)
    await this.admin('insert into public.platform_admins (user_id) values ($1)', [ownerId])
    const [row] = await this.user(ownerId).query<{ id: string }>(
      `select public.create_restaurant($1) as id`,
      [name],
    )
    return { restaurantId: row!.id, ownerId }
  }

  /** Adds a member directly (test setup shortcut, bypassing invitations). */
  async addMember(restaurantId: string, email: string, role: Role) {
    const userId = await this.createUser(email)
    await this.admin('insert into public.profiles (id, display_name) values ($1, $2)', [
      userId,
      email.split('@')[0],
    ])
    const [m] = await this.admin<{ id: string }>(
      `insert into public.restaurant_memberships (restaurant_id, user_id, role)
       values ($1, $2, $3) returning id`,
      [restaurantId, userId, role],
    )
    return { userId, membershipId: m!.id }
  }
}

/** Asserts that a promise rejects with a Postgres error whose message contains `fragment`. */
export async function expectPgError(promise: Promise<unknown>, fragment: string) {
  try {
    await promise
  } catch (error) {
    const message = (error as Error).message
    if (!message.includes(fragment)) {
      throw new Error(`Expected error containing "${fragment}" but got "${message}"`, {
        cause: error,
      })
    }
    return
  }
  throw new Error(`Expected error containing "${fragment}" but the statement succeeded`)
}
