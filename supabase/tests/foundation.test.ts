import { beforeAll, describe, expect, it } from 'vitest'
import { createTestDb, expectPgError, type TestDb } from './helpers/db'

/**
 * Security tests for migration 0001. They run the real migration SQL on PGlite with
 * Supabase-equivalent roles, and assert behaviour as each role would see it via the API.
 */

let db: TestDb
let a: { restaurantId: string; ownerId: string }
let b: { restaurantId: string; ownerId: string }
let chefA: { userId: string; membershipId: string }
let cookA: { userId: string; membershipId: string }
let cookB: { userId: string; membershipId: string }

beforeAll(async () => {
  db = await createTestDb()
  a = await db.createRestaurant('Restaurante A', 'owner-a@test.local')
  b = await db.createRestaurant('Restaurante B', 'owner-b@test.local')
  chefA = await db.addMember(a.restaurantId, 'chef-a@test.local', 'head_chef')
  cookA = await db.addMember(a.restaurantId, 'cook-a@test.local', 'cook')
  cookB = await db.addMember(b.restaurantId, 'cook-b@test.local', 'cook')
})

async function invite(
  ownerId: string,
  restaurantId: string,
  role = 'cook',
  maxUses = 1,
  hours = 72,
) {
  const [row] = await db
    .user(ownerId)
    .query<{ r: { code: string; id: string } }>(
      'select public.create_invitation($1, $2, $3, $4) as r',
      [restaurantId, role, maxUses, hours],
    )
  return row!.r
}

describe('anonymous access', () => {
  it('sees no tables at all', async () => {
    for (const table of [
      'restaurants',
      'restaurant_memberships',
      'profiles',
      'restaurant_invitations',
      'audit_logs',
    ]) {
      await expectPgError(db.anon.query(`select * from public.${table}`), 'permission denied')
    }
  })

  it('cannot call any RPC', async () => {
    await expectPgError(db.anon.query(`select public.my_context()`), 'permission denied')
    await expectPgError(db.anon.query(`select public.accept_invitation('X')`), 'permission denied')
    await expectPgError(
      db.anon.query(`select public.svc_preview_invitation('X', 'k')`),
      'permission denied',
    )
  })
})

describe('tenant isolation', () => {
  it('a member only sees their own restaurant', async () => {
    const rows = await db
      .user(cookA.userId)
      .query<{ id: string }>('select id from public.restaurants')
    expect(rows.map((r) => r.id)).toEqual([a.restaurantId])
  })

  it('a member cannot read another restaurant’s memberships or profiles', async () => {
    const memberships = await db
      .user(cookA.userId)
      .query('select * from public.restaurant_memberships where restaurant_id = $1', [
        b.restaurantId,
      ])
    expect(memberships).toHaveLength(0)
    const profiles = await db
      .user(cookA.userId)
      .query('select * from public.profiles where id = $1', [cookB.userId])
    expect(profiles).toHaveLength(0)
  })

  it('colleagues can read each other’s display names', async () => {
    const rows = await db
      .user(cookA.userId)
      .query<{ display_name: string }>('select display_name from public.profiles where id = $1', [
        chefA.userId,
      ])
    expect(rows[0]?.display_name).toBe('chef-a')
  })

  it('an admin cannot manage another restaurant by passing its id', async () => {
    await expectPgError(
      db.user(a.ownerId).query(`select public.create_invitation($1, 'admin')`, [b.restaurantId]),
      'forbidden',
    )
    await expectPgError(
      db.user(a.ownerId).query(`select * from public.list_members($1)`, [b.restaurantId]),
      'forbidden',
    )
    await expectPgError(
      db.user(a.ownerId).query(`select public.remove_member($1)`, [cookB.membershipId]),
      'forbidden',
    )
    await expectPgError(
      db
        .user(a.ownerId)
        .query(
          `select public.update_restaurant($1, 'Hacked', 'Europe/Rome', 'it', array['inventory'])`,
          [b.restaurantId],
        ),
      'forbidden',
    )
  })

  it('my_context lists only my memberships', async () => {
    const [row] = await db
      .user(cookA.userId)
      .query<{ c: { memberships: { restaurant_id: string; role: string }[] } }>(
        'select public.my_context() as c',
      )
    expect(row!.c.memberships).toEqual([
      expect.objectContaining({ restaurant_id: a.restaurantId, role: 'cook' }),
    ])
  })
})

describe('direct writes are blocked', () => {
  it('nobody can insert memberships directly', async () => {
    await expectPgError(
      db
        .user(cookA.userId)
        .query(
          `insert into public.restaurant_memberships (restaurant_id, user_id, role) values ($1, $2, 'admin')`,
          [b.restaurantId, cookA.userId],
        ),
      'permission denied',
    )
  })

  it('a cook cannot promote themselves via UPDATE', async () => {
    await expectPgError(
      db
        .user(cookA.userId)
        .query(`update public.restaurant_memberships set role = 'admin' where id = $1`, [
          cookA.membershipId,
        ]),
      'permission denied',
    )
  })

  it('nobody can update restaurants directly (RPC only)', async () => {
    await expectPgError(
      db
        .user(a.ownerId)
        .query(`update public.restaurants set name = 'X' where id = $1`, [a.restaurantId]),
      'permission denied',
    )
  })

  it('a user cannot make themselves platform admin', async () => {
    await expectPgError(
      db
        .user(cookA.userId)
        .query('insert into public.platform_admins (user_id) values ($1)', [cookA.userId]),
      'permission denied',
    )
  })

  it('a user can only edit their own profile', async () => {
    await db
      .user(cookA.userId)
      .query(`update public.profiles set display_name = 'Cocinero A' where id = $1`, [cookA.userId])
    const updated = await db
      .user(cookA.userId)
      .query(`update public.profiles set display_name = 'Pwned' where id = $1 returning id`, [
        chefA.userId,
      ])
    expect(updated).toHaveLength(0)
    const [row] = await db.admin<{ display_name: string }>(
      'select display_name from public.profiles where id = $1',
      [chefA.userId],
    )
    expect(row!.display_name).toBe('chef-a')
  })
})

describe('roles and privilege escalation', () => {
  it('only platform admins can create restaurants', async () => {
    await expectPgError(
      db.user(cookA.userId).query(`select public.create_restaurant('Mine')`),
      'forbidden',
    )
  })

  it('cooks and head chefs cannot create invitations', async () => {
    await expectPgError(
      db.user(cookA.userId).query(`select public.create_invitation($1, 'admin')`, [a.restaurantId]),
      'forbidden',
    )
    await expectPgError(
      db.user(chefA.userId).query(`select public.create_invitation($1, 'admin')`, [a.restaurantId]),
      'forbidden',
    )
  })

  it('head chef cannot change roles', async () => {
    await expectPgError(
      db
        .user(chefA.userId)
        .query(`select public.change_member_role($1, 'admin')`, [chefA.membershipId]),
      'forbidden',
    )
  })

  it('admin cannot change their own role or remove themselves', async () => {
    const [own] = await db.admin<{ id: string }>(
      'select id from public.restaurant_memberships where user_id = $1',
      [a.ownerId],
    )
    await expectPgError(
      db.user(a.ownerId).query(`select public.change_member_role($1, 'cook')`, [own!.id]),
      'cannot_change_own_role',
    )
    await expectPgError(
      db.user(a.ownerId).query(`select public.remove_member($1)`, [own!.id]),
      'cannot_remove_self',
    )
  })

  it('head chef sees members without e-mails; admin sees e-mails', async () => {
    const chefView = await db
      .user(chefA.userId)
      .query<{ email: string | null }>('select email from public.list_members($1)', [
        a.restaurantId,
      ])
    expect(chefView.every((r) => r.email === null)).toBe(true)
    const adminView = await db
      .user(a.ownerId)
      .query<{ email: string | null }>('select email from public.list_members($1)', [
        a.restaurantId,
      ])
    expect(adminView.some((r) => r.email === 'cook-a@test.local')).toBe(true)
  })

  it('cooks cannot list members or read the audit log', async () => {
    await expectPgError(
      db.user(cookA.userId).query('select * from public.list_members($1)', [a.restaurantId]),
      'forbidden',
    )
    const audit = await db.user(cookA.userId).query('select * from public.audit_logs')
    expect(audit).toHaveLength(0)
  })
})

describe('invitations', () => {
  it('never stores the plain code and returns it once', async () => {
    const inv = await invite(a.ownerId, a.restaurantId)
    expect(inv.code).toMatch(/^[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/)
    const [row] = await db.admin<{ code_hash: string }>(
      'select code_hash from public.restaurant_invitations where id = $1',
      [inv.id],
    )
    expect(row!.code_hash).not.toContain(inv.code.replace('-', ''))
    // Admin API read cannot select the hash column.
    await expectPgError(
      db.user(a.ownerId).query('select code_hash from public.restaurant_invitations'),
      'permission denied',
    )
  })

  it('a new employee redeems a code once and gets the invited role', async () => {
    const inv = await invite(a.ownerId, a.restaurantId, 'head_chef')
    const userId = await db.createUser('new-chef@test.local')
    const [res] = await db.service.query<{ r: { ok: boolean; restaurant_id: string } }>(
      `select public.svc_redeem_invitation_for_user($1, $2, 'Nuevo Jefe', 'it', 'client-1') as r`,
      [inv.code.toLowerCase(), userId], // codes are case/format-insensitive
    )
    expect(res!.r).toEqual({ ok: true, restaurant_id: a.restaurantId })
    const [m] = await db.admin<{ role: string }>(
      'select role from public.restaurant_memberships where user_id = $1',
      [userId],
    )
    expect(m!.role).toBe('head_chef')

    // Second use of a single-use code fails.
    const other = await db.createUser('other@test.local')
    const [again] = await db.service.query<{ r: { ok: boolean; error: string } }>(
      `select public.svc_redeem_invitation_for_user($1, $2, 'Otro', 'es', 'client-1') as r`,
      [inv.code, other],
    )
    expect(again!.r).toEqual({ ok: false, error: 'exhausted' })
  })

  it('rejects expired and revoked codes', async () => {
    const expired = await invite(a.ownerId, a.restaurantId)
    await db.admin(
      `update public.restaurant_invitations set expires_at = now() - interval '1 minute' where id = $1`,
      [expired.id],
    )
    const [r1] = await db
      .user(cookB.userId)
      .query<{ r: { error: string } }>('select public.accept_invitation($1) as r', [expired.code])
    expect(r1!.r.error).toBe('expired')

    const revoked = await invite(a.ownerId, a.restaurantId)
    await db.user(a.ownerId).query('select public.revoke_invitation($1)', [revoked.id])
    const [r2] = await db
      .user(cookB.userId)
      .query<{ r: { error: string } }>('select public.accept_invitation($1) as r', [revoked.code])
    expect(r2!.r.error).toBe('revoked')
  })

  it('an existing user joins a second restaurant, keeping isolation per membership', async () => {
    const inv = await invite(b.ownerId, b.restaurantId, 'cook')
    const [r] = await db
      .user(cookA.userId)
      .query<{ r: { ok: boolean } }>('select public.accept_invitation($1) as r', [inv.code])
    expect(r!.r.ok).toBe(true)
    const rows = await db
      .user(cookA.userId)
      .query<{ id: string }>('select id from public.restaurants order by name')
    expect(rows.map((x) => x.id)).toEqual([a.restaurantId, b.restaurantId])
    // Joining as cook in B grants nothing in A beyond cook.
    await expectPgError(
      db.user(cookA.userId).query(`select public.create_invitation($1, 'admin')`, [a.restaurantId]),
      'forbidden',
    )
  })

  it('multi-use codes stop at max_uses, even under repeated attempts', async () => {
    const inv = await invite(a.ownerId, a.restaurantId, 'cook', 2)
    const results: boolean[] = []
    for (let i = 0; i < 4; i++) {
      const uid = await db.createUser(`multi-${i}@test.local`)
      const [r] = await db.service.query<{ r: { ok: boolean } }>(
        `select public.svc_redeem_invitation_for_user($1, $2, 'M', 'es', 'client-multi') as r`,
        [inv.code, uid],
      )
      results.push(r!.r.ok)
    }
    expect(results).toEqual([true, true, false, false])
    const [row] = await db.admin<{ use_count: number }>(
      'select use_count from public.restaurant_invitations where id = $1',
      [inv.id],
    )
    expect(row!.use_count).toBe(2)
  })

  it('a member cannot reuse a code to change their role', async () => {
    const inv = await invite(a.ownerId, a.restaurantId, 'admin', 5)
    const [r] = await db
      .user(cookA.userId)
      .query<{ r: { ok: boolean; error: string } }>('select public.accept_invitation($1) as r', [
        inv.code,
      ])
    expect(r!.r).toMatchObject({ ok: false, error: 'already_member' })
    const [m] = await db.admin<{ role: string }>(
      'select role from public.restaurant_memberships where id = $1',
      [cookA.membershipId],
    )
    expect(m!.role).toBe('cook')
  })

  it('rate-limits brute force per client and per user', async () => {
    for (let i = 0; i < 20; i++) {
      await db.service.query(
        `select public.svc_preview_invitation('AAAAA-AAAA${i % 10}', 'attacker')`,
      )
    }
    const [blocked] = await db.service.query<{ r: { error: string } }>(
      `select public.svc_preview_invitation('ZZZZZ-ZZZZZ', 'attacker') as r`,
    )
    expect(blocked!.r.error).toBe('rate_limited')

    const attacker = await db.createUser('attacker@test.local')
    for (let i = 0; i < 10; i++) {
      await db.user(attacker).query(`select public.accept_invitation('BBBBB-BBBB${i}')`)
    }
    const valid = await invite(a.ownerId, a.restaurantId)
    const [r] = await db
      .user(attacker)
      .query<{ r: { error: string } }>('select public.accept_invitation($1) as r', [valid.code])
    expect(r!.r.error).toBe('rate_limited')
  })
})

describe('removed members', () => {
  it('lose access immediately but history is kept', async () => {
    const leaver = await db.addMember(a.restaurantId, 'leaver@test.local', 'cook')
    await db.user(a.ownerId).query('select public.remove_member($1)', [leaver.membershipId])
    const visible = await db.user(leaver.userId).query('select id from public.restaurants')
    expect(visible).toHaveLength(0)
    const [m] = await db.admin<{ status: string }>(
      'select status from public.restaurant_memberships where id = $1',
      [leaver.membershipId],
    )
    expect(m!.status).toBe('removed')
    // Colleagues can still resolve their name in historical records.
    const names = await db
      .user(cookA.userId)
      .query('select display_name from public.profiles where id = $1', [leaver.userId])
    expect(names).toHaveLength(1)
  })
})

type Issued = { r: { code: string; expires_at: string } }
type Consumed = { r: { ok: boolean; error?: string; user_id?: string; code_id?: string } }

function issue(issuerId: string, membershipId: string) {
  return db
    .user(issuerId)
    .query<Issued>('select public.create_password_reset_code($1) as r', [membershipId])
}

function consume(email: string, code: string, client: string) {
  return db.service.query<Consumed>('select public.svc_consume_password_reset($1, $2, $3) as r', [
    email,
    code,
    client,
  ])
}

describe('password reset codes', () => {
  it('head chef can issue for cooks only; nobody for themselves', async () => {
    const cook = await db.addMember(a.restaurantId, 'reset-cook-1@test.local', 'cook')
    const [ok] = await issue(chefA.userId, cook.membershipId)
    expect(ok!.r.code).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/)

    const [ownerMembership] = await db.admin<{ id: string }>(
      'select id from public.restaurant_memberships where user_id = $1 and restaurant_id = $2',
      [a.ownerId, a.restaurantId],
    )
    await expectPgError(issue(chefA.userId, ownerMembership!.id), 'forbidden')
    await expectPgError(issue(chefA.userId, chefA.membershipId), 'cannot_reset_self')
    await expectPgError(issue(cook.userId, chefA.membershipId), 'forbidden')
  })

  it('consumes a valid code once, two-phase, and burns it after 5 wrong guesses', async () => {
    const cook = await db.addMember(a.restaurantId, 'reset-cook-2@test.local', 'cook')
    const [issued] = await issue(a.ownerId, cook.membershipId)
    const code = issued!.r.code

    const [wrong] = await consume('reset-cook-2@test.local', 'AAAA-AAAA', 'reset-client-1')
    expect(wrong!.r.ok).toBe(false)

    const [good] = await consume('RESET-COOK-2@test.local', code, 'reset-client-1')
    expect(good!.r).toMatchObject({ ok: true, user_id: cook.userId })

    // Reserved: cannot be used again while the Auth update is in flight.
    const [reuse] = await consume('reset-cook-2@test.local', code, 'reset-client-1')
    expect(reuse!.r.ok).toBe(false)

    // Auth update failed → released for a retry; success → audited and final.
    await db.service.query('select public.svc_finish_password_reset($1, false)', [good!.r.code_id])
    const [retry] = await consume('reset-cook-2@test.local', code, 'reset-client-2')
    expect(retry!.r.ok).toBe(true)
    await db.service.query('select public.svc_finish_password_reset($1, true)', [retry!.r.code_id])
    const [after] = await consume('reset-cook-2@test.local', code, 'reset-client-3')
    expect(after!.r.ok).toBe(false)
    const audit = await db.admin(
      `select 1 from public.audit_logs where action = 'member.password_reset_completed' and entity_id = $1`,
      [cook.userId],
    )
    expect(audit).toHaveLength(1)

    // New code, five wrong guesses from different clients → burnt even with the right code.
    const [issued2] = await issue(a.ownerId, cook.membershipId)
    for (let i = 0; i < 5; i++) await consume('reset-cook-2@test.local', 'BBBB-BBBB', `spread-${i}`)
    const [burnt] = await consume('reset-cook-2@test.local', issued2!.r.code, 'fresh-client')
    expect(burnt!.r.ok).toBe(false)
  })

  // Codex review finding #1: password is global, authority is per restaurant.
  it('refuses resets for accounts that also belong to another restaurant', async () => {
    // cookA joined restaurant B earlier in this file.
    await expectPgError(issue(chefA.userId, cookA.membershipId), 'reset_requires_operator')
    await expectPgError(issue(a.ownerId, cookA.membershipId), 'reset_requires_operator')
  })

  it('refuses resets for platform operators', async () => {
    const op = await db.addMember(a.restaurantId, 'operator@test.local', 'cook')
    await db.admin('insert into public.platform_admins (user_id) values ($1)', [op.userId])
    await expectPgError(issue(a.ownerId, op.membershipId), 'reset_requires_operator')
  })

  // Codex review finding #2: authority is re-validated at consumption time.
  it('a code dies when the target later gains access elsewhere', async () => {
    const cook = await db.addMember(a.restaurantId, 'reset-cook-3@test.local', 'cook')
    const [issued] = await issue(chefA.userId, cook.membershipId)
    const inv = await invite(b.ownerId, b.restaurantId, 'admin')
    await db.user(cook.userId).query('select public.accept_invitation($1)', [inv.code])
    const [r] = await consume('reset-cook-3@test.local', issued!.r.code, 'c-3')
    expect(r!.r.ok).toBe(false)
  })

  it('a code dies when the target is promoted or the issuer is demoted/removed', async () => {
    const promoted = await db.addMember(a.restaurantId, 'reset-cook-4@test.local', 'cook')
    const [c1] = await issue(chefA.userId, promoted.membershipId)
    await db
      .user(a.ownerId)
      .query(`select public.change_member_role($1, 'admin')`, [promoted.membershipId])
    expect((await consume('reset-cook-4@test.local', c1!.r.code, 'c-4'))[0]!.r.ok).toBe(false)

    const chef2 = await db.addMember(a.restaurantId, 'chef-2@test.local', 'head_chef')
    const cook5 = await db.addMember(a.restaurantId, 'reset-cook-5@test.local', 'cook')
    const [c2] = await issue(chef2.userId, cook5.membershipId)
    await db.user(a.ownerId).query('select public.remove_member($1)', [chef2.membershipId])
    expect((await consume('reset-cook-5@test.local', c2!.r.code, 'c-5'))[0]!.r.ok).toBe(false)

    // Even if invalidation were bypassed, consumption re-checks the issuer's current role.
    const chef3 = await db.addMember(a.restaurantId, 'chef-3@test.local', 'head_chef')
    const cook6 = await db.addMember(a.restaurantId, 'reset-cook-6@test.local', 'cook')
    const [c3] = await issue(chef3.userId, cook6.membershipId)
    await db.admin(`update public.restaurant_memberships set role = 'cook' where id = $1`, [
      chef3.membershipId,
    ])
    expect((await consume('reset-cook-6@test.local', c3!.r.code, 'c-6'))[0]!.r.ok).toBe(false)
  })

  // Codex review finding #3: one live code per person, enforced by a unique index.
  it('never keeps two live codes for the same person', async () => {
    const cook = await db.addMember(a.restaurantId, 'reset-cook-7@test.local', 'cook')
    await issue(a.ownerId, cook.membershipId)
    await issue(chefA.userId, cook.membershipId)
    const [row] = await db.admin<{ n: number }>(
      `select count(*)::int as n from public.password_reset_codes
       where user_id = $1 and used_at is null and invalidated_at is null`,
      [cook.userId],
    )
    expect(row!.n).toBe(1)
    await expectPgError(
      db.admin(
        `insert into public.password_reset_codes (restaurant_id, user_id, code_hash, expires_at)
         values ($1, $2, repeat('a', 64), now() + interval '1 hour')`,
        [a.restaurantId, cook.userId],
      ),
      'reset_codes_one_live_per_user',
    )
  })

  it('meters sign-up attempts per client', async () => {
    const results: boolean[] = []
    for (let i = 0; i < 11; i++) {
      const [r] = await db.service.query<{ ok: boolean }>(
        `select public.svc_signup_attempt_ok('probe') as ok`,
      )
      results.push(r!.ok)
    }
    expect(results.filter(Boolean)).toHaveLength(10)
    expect(results.at(-1)).toBe(false)
  })

  it('authenticated users cannot call service RPCs', async () => {
    for (const fn of [
      `public.svc_consume_password_reset('a', 'b', 'c')`,
      `public.svc_finish_password_reset(gen_random_uuid(), true)`,
      `public.svc_signup_attempt_ok('x')`,
    ]) {
      await expectPgError(db.user(cookA.userId).query(`select ${fn}`), 'permission denied')
    }
  })
})
