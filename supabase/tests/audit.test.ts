/**
 * Whole-database security and performance audit (phase 9b).
 *
 * Each module has its own behavioural tests (roles, cross-restaurant attacks). This file checks
 * the rules that must hold for EVERY table, function and policy, so a future migration that
 * forgets one fails here. Exceptions are listed explicitly with the reason; adding one is a
 * conscious, reviewed decision.
 */
import { beforeAll, describe, expect, it } from 'vitest'
import { createTestDb, type TestDb } from './helpers/db'

let db: TestDb
const list = async (sql: string) => (await db.admin<{ x: string }>(sql)).map((r) => r.x).toSorted()

/**
 * Columns signed-in users may write directly (everything else goes through RPCs). Reviewed list:
 * a new grant must be added here on purpose. Roles, statuses, quantities, ownership and history
 * are never here.
 */
const CLIENT_WRITABLE: Record<string, { insert?: string; update?: string }> = {
  checklist_template_items: {
    insert: 'description position required response_type restaurant_id template_id text unit_label',
    update: 'archived_at description position required response_type text unit_label',
  },
  checklist_templates: {
    insert:
      'active assigned_to description due_time frequency kind month_day name once_date restaurant_id weekdays zone_id',
    update:
      'active archived_at assigned_to description due_time frequency kind month_day name once_date weekdays zone_id',
  },
  haccp_equipment: {
    insert: 'active check_times id max_temp min_temp name restaurant_id type zone_id',
    update: 'active archived_at check_times max_temp min_temp name type zone_id',
  },
  prep_tasks: {
    insert:
      'assigned_to description name notes priority quantity_target restaurant_id shift task_date unit_id zone_id',
    update:
      'assigned_to description name notes priority quantity_target shift task_date unit_id zone_id',
  },
  prep_templates: {
    insert:
      'active assigned_to description name priority quantity restaurant_id shift unit_id weekdays zone_id',
    update:
      'active archived_at assigned_to description name priority quantity shift unit_id weekdays zone_id',
  },
  product_categories: {
    insert: 'name restaurant_id sort_order',
    update: 'archived_at name sort_order',
  },
  product_favorites: { insert: 'created_at product_id restaurant_id user_id' },
  products: {
    insert:
      'base_unit_id category_id default_location_id description min_stock name notes purchase_factor purchase_unit_id restaurant_id target_stock tracking_mode',
    update:
      'archived_at base_unit_id category_id default_location_id description min_stock name notes purchase_factor purchase_unit_id target_stock tracking_mode',
  },
  profiles: { update: 'display_name locale theme' },
  recipe_favorites: { insert: 'created_at recipe_id restaurant_id user_id' },
  restaurant_zones: {
    insert: 'name restaurant_id sort_order',
    update: 'archived_at name sort_order',
  },
  shift_templates: {
    insert:
      'break_minutes end_time end_time_2 name restaurant_id sort_order start_time start_time_2',
    update: 'archived_at break_minutes end_time end_time_2 name sort_order start_time start_time_2',
  },
  storage_locations: {
    insert: 'kind name restaurant_id sort_order',
    update: 'archived_at kind name sort_order',
  },
  supplier_products: {
    insert: 'product_id restaurant_id supplier_id supplier_ref',
    update: 'supplier_ref',
  },
  suppliers: {
    insert:
      'app_url contact_name delivery_days delivery_notes email min_order_note name notes phone restaurant_id website whatsapp',
    update:
      'app_url archived_at contact_name delivery_days delivery_notes email min_order_note name notes phone website whatsapp',
  },
  units: {
    insert: 'allows_decimals code dimension factor_to_si name restaurant_id sort_order symbol',
    update: 'allows_decimals archived_at name sort_order symbol',
  },
  waste_reasons: { insert: 'name restaurant_id sort_order', update: 'archived_at name sort_order' },
}

/**
 * Functions a signed-in user can call. Reviewed list: each one has behavioural tests for
 * anonymous, non-member, other-restaurant and insufficient-role callers in its module's tests.
 */
const CLIENT_RPCS =
  `accept_invitation ack_schedule_notices add_requirement cancel_requirement cancel_run
  change_lot_expiry change_member_role close_order comment_incident copy_schedule_week
  correct_temperature create_incident create_invitation create_lot create_password_reset_code
  create_restaurant ensure_today export_restaurant finish_lot import_catalog list_members
  mark_notifications_read my_context open_lot place_order publish_schedule_week receive_order
  recipe_allergen_graph record_stock_movement record_temperature record_waste
  refresh_notifications remove_member reopen_lot report_overview review_corrective_action
  review_recipe_allergens revoke_invitation save_checklist_template save_recipe
  set_incident_status set_notification_preference set_prep_progress set_primary_supplier
  set_product_allergens set_quick_status set_recipe_archived set_run_item set_schedule_entry
  set_schedule_visibility triage_incident update_requirement update_restaurant upsert_my_profile
  void_waste`.split(/\s+/)

/** private.* helpers signed-in users must execute: RLS policies and CHECK constraints call them. */
const POLICY_HELPERS = [
  'private.has_role',
  'private.is_member',
  'private.is_platform_admin',
  'private.my_notification_kind',
  'private.shares_restaurant_with',
  'private.shift_minutes',
]

beforeAll(async () => {
  db = await createTestDb()
})

describe('access control', () => {
  it('every table has row level security, also in the private schema', async () => {
    expect(
      await list(`select n.nspname || '.' || c.relname x from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        where c.relkind in ('r', 'p') and n.nspname in ('public', 'private') and not c.relrowsecurity`),
    ).toEqual([])
  })

  it('public tables without policies are only the server-only ones', async () => {
    expect(
      await list(`select c.relname x from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where c.relkind = 'r' and n.nspname = 'public'
          and not exists (select 1 from pg_policy p where p.polrelid = c.oid)`),
    ).toEqual([
      // Written only by SECURITY DEFINER functions; never readable by clients.
      'incident_operations',
      'invitation_redemptions',
      'password_reset_codes',
    ])
  })

  it('every policy applies to signed-in users only', async () => {
    expect(
      await list(`select c.relname || '.' || p.polname x from pg_policy p
        join pg_class c on c.oid = p.polrelid
        where p.polroles <> array['authenticated'::regrole::oid]`),
    ).toEqual([])
  })

  it('anonymous visitors get nothing: no tables, no functions, no private schema', async () => {
    expect(
      await list(`select n.nspname || '.' || c.relname || ':' || p.priv x
        from pg_class c join pg_namespace n on n.oid = c.relnamespace,
          unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) p(priv)
        where n.nspname in ('public', 'private') and c.relkind in ('r', 'v', 'm', 'p')
          and has_table_privilege('anon', c.oid, p.priv)`),
    ).toEqual([])
    expect(
      await list(`select n.nspname || '.' || p.proname x from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        where n.nspname in ('public', 'private') and has_function_privilege('anon', p.oid, 'EXECUTE')`),
    ).toEqual([])
    expect(
      await list(`select nspname x from pg_namespace
        where nspname = 'private' and has_schema_privilege('anon', oid, 'USAGE')`),
    ).toEqual([])
    // Column-level grants too (a grant on one column does not show as a table privilege).
    expect(
      await list(`select c.relname || '.' || a.attname || ':' || p.priv x
        from pg_attribute a join pg_class c on c.oid = a.attrelid
        join pg_namespace n on n.oid = c.relnamespace,
          unnest(array['SELECT', 'INSERT', 'UPDATE', 'REFERENCES']) p(priv)
        where n.nspname in ('public', 'private') and c.relkind in ('r', 'v', 'm', 'p')
          and a.attnum > 0 and not a.attisdropped
          and has_column_privilege('anon', a.attrelid, a.attnum, p.priv)`),
    ).toEqual([])
  })

  it('no client role can read or move a sequence', async () => {
    expect(
      await list(`select c.relname || ':' || r.rol || ':' || p.priv x
        from pg_class c join pg_namespace n on n.oid = c.relnamespace,
          unnest(array['anon', 'authenticated']) r(rol), unnest(array['SELECT', 'USAGE', 'UPDATE']) p(priv)
        where c.relkind = 'S' and n.nspname in ('public', 'private')
          and has_sequence_privilege(r.rol, c.oid, p.priv)`),
    ).toEqual([])
  })

  it('signed-in users write directly only the reviewed columns', async () => {
    const rows = await db.admin<{ t: string; c: string; p: string }>(
      `select c.relname t, a.attname c, lower(p.priv) p
        from pg_attribute a join pg_class c on c.oid = a.attrelid
        join pg_namespace n on n.oid = c.relnamespace, unnest(array['INSERT', 'UPDATE']) p(priv)
        where n.nspname = 'public' and c.relkind in ('r', 'p') and a.attnum > 0 and not a.attisdropped
          and has_column_privilege('authenticated', a.attrelid, a.attnum, p.priv)`,
    )
    const actual: Record<string, { insert?: string; update?: string }> = {}
    for (const r of rows) {
      const e = (actual[r.t] ??= {})
      const k = r.p as 'insert' | 'update'
      e[k] = [...(e[k]?.split(' ') ?? []), r.c].toSorted().join(' ')
    }
    expect(actual).toEqual(CLIENT_WRITABLE)
  })

  it('signed-in users cannot touch private tables', async () => {
    expect(
      await list(`select c.relname || ':' || p.priv x
        from pg_class c join pg_namespace n on n.oid = c.relnamespace,
          unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) p(priv)
        where n.nspname = 'private' and c.relkind in ('r', 'v', 'm', 'p')
          and has_table_privilege('authenticated', c.oid, p.priv)`),
    ).toEqual([])
  })

  it('whole-row writes are granted only on personal lists and supplier links', async () => {
    expect(
      await list(`select c.relname || ':' || p.priv x
        from pg_class c join pg_namespace n on n.oid = c.relnamespace,
          unnest(array['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p(priv)
        where n.nspname = 'public' and c.relkind in ('r', 'v', 'p')
          and has_table_privilege('authenticated', c.oid, p.priv)`),
    ).toEqual([
      'product_favorites:DELETE',
      'product_favorites:INSERT',
      'recipe_favorites:DELETE',
      'recipe_favorites:INSERT',
      'supplier_products:DELETE',
    ])
  })

  it('clients can never move a row to another restaurant or rewrite who/when', async () => {
    expect(
      await list(`select a.attrelid::regclass || '.' || a.attname x
        from pg_attribute a join pg_class c on c.oid = a.attrelid
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
          and a.attname in ('id', 'restaurant_id', 'created_by', 'created_at', 'user_id')
          and has_column_privilege('authenticated', a.attrelid, a.attname, 'UPDATE')`),
    ).toEqual([])
  })

  it('a client-written reference to restaurant data always includes the restaurant', async () => {
    // Composite foreign keys (restaurant_id, x_id) → (restaurant_id, id): a row can only point
    // inside its restaurant. The source restaurant_id must pair with the target's restaurant_id.
    expect(
      await list(`select c.conrelid::regclass || '.' || c.conname x
        from pg_constraint c join pg_class t on t.oid = c.conrelid
        join pg_namespace n on n.oid = t.relnamespace
        where c.contype = 'f' and n.nspname = 'public'
          and exists (select 1 from pg_attribute a where a.attrelid = c.confrelid
            and a.attname = 'restaurant_id' and not a.attisdropped)
          and not exists (select 1 from unnest(c.conkey, c.confkey) k(src, dst)
            join pg_attribute sa on sa.attrelid = c.conrelid and sa.attnum = k.src
            join pg_attribute da on da.attrelid = c.confrelid and da.attnum = k.dst
            where sa.attname = 'restaurant_id' and da.attname = 'restaurant_id')
          and exists (select 1 from pg_attribute a where a.attrelid = c.conrelid and a.attnum = any (c.conkey)
            and (has_column_privilege('authenticated', c.conrelid, a.attname, 'INSERT')
              or has_column_privilege('authenticated', c.conrelid, a.attname, 'UPDATE')))`),
    ).toEqual([])
  })

  it('client-written references to people are the reviewed ones, each guarded', async () => {
    expect(
      await list(`select c.conrelid::regclass || '.' || a.attname x
        from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
        where c.contype = 'f' and c.confrelid = 'auth.users'::regclass
          and (has_column_privilege('authenticated', c.conrelid, a.attname, 'INSERT')
            or has_column_privilege('authenticated', c.conrelid, a.attname, 'UPDATE'))`),
    ).toEqual([
      // Triggers *_assignee: the person must be an active member of the same restaurant.
      'checklist_templates.assigned_to',
      'prep_tasks.assigned_to',
      'prep_templates.assigned_to',
      // Policies: user_id = auth.uid() and membership.
      'product_favorites.user_id',
      'recipe_favorites.user_id',
    ])
    const guards = await list(`select tgrelid::regclass || ':' || tgname x from pg_trigger
      where tgname in ('checklist_templates_assignee', 'prep_templates_assignee', 'prep_tasks_assignee')`)
    expect(guards).toHaveLength(3)
  })
})

describe('functions', () => {
  it('every function pins its search_path; SECURITY DEFINER ones to an empty one', async () => {
    expect(
      await list(`select n.nspname || '.' || p.proname x from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        where n.nspname in ('public', 'private') and p.prokind = 'f'
          and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c
            where c like 'search_path=%' and (not p.prosecdef or c = 'search_path=""'))`),
    ).toEqual([])
  })

  it('signed-in users can call only the reviewed functions', async () => {
    expect(
      await list(`select case n.nspname when 'public' then '' else n.nspname || '.' end || p.proname x
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname in ('public', 'private') and p.prokind = 'f'
          and has_function_privilege('authenticated', p.oid, 'EXECUTE')`),
    ).toEqual([...CLIENT_RPCS, ...POLICY_HELPERS].toSorted())
  })

  it('functions in CHECK constraints are executable by every role that writes those rows', async () => {
    expect(
      await list(`select distinct d.refobjid::regprocedure || ':' || r.rol x from pg_depend d,
          unnest(array['authenticated', 'service_role']) r(rol)
        where d.classid = 'pg_constraint'::regclass and d.refclassid = 'pg_proc'::regclass
          and not has_function_privilege(r.rol, d.refobjid, 'EXECUTE')`),
    ).toEqual([])
  })

  // Lexical smoke test only (it cannot prove the check is used correctly); the guarantee is the
  // reviewed list above plus each RPC's behavioural tests.
  it('every SECURITY DEFINER function a client can call mentions the caller', async () => {
    expect(
      await list(`select p.proname x from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.prosecdef
          and has_function_privilege('authenticated', p.oid, 'EXECUTE')
          and p.prosrc !~ 'auth\\.uid\\(\\)'
          and p.prosrc !~ 'private\\.(require_role|require_member|is_member|has_role|is_platform_admin)'`),
    ).toEqual([])
  })

  it('service functions are only for the Edge Functions (service_role)', async () => {
    expect(
      await list(`select p.proname x from pg_proc p
        where p.proname like 'svc\\_%' and has_function_privilege('authenticated', p.oid, 'EXECUTE')`),
    ).toEqual([])
  })

  it('no dynamic SQL anywhere (no injection surface)', async () => {
    // Conservative: the word EXECUTE anywhere in a function body is flagged for review.
    expect(
      await list(`select n.nspname || '.' || p.proname x from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        where n.nspname in ('public', 'private') and p.prosrc ~* '\\mexecute\\M'`),
    ).toEqual([])
  })

  it('views run with the permissions of the caller (RLS applies)', async () => {
    expect(
      await list(`select c.relname x from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where c.relkind in ('v', 'm') and n.nspname in ('public', 'private')
          and not coalesce('security_invoker=true' = any (c.reloptions), false)`),
    ).toEqual([])
  })
})

describe('performance hygiene', () => {
  it('policies evaluate auth.uid() once per query, not per row', async () => {
    expect(
      await list(`select c.relname || '.' || p.polname x from pg_policy p
        join pg_class c on c.oid = p.polrelid,
          lateral (select coalesce(pg_get_expr(p.polqual, p.polrelid), '') ||
            coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') e) s
        where regexp_replace(s.e, '\\( SELECT auth\\.uid\\(\\) AS uid\\)', '', 'g') ~ 'auth\\.uid\\(\\)'`),
    ).toEqual([])
  })

  it('no two indexes do the same job', async () => {
    expect(
      await list(`select indrelid::regclass || ':' || string_agg(indexrelid::regclass::text, ',') x
        from pg_index i join pg_class c on c.oid = i.indrelid
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname in ('public', 'private')
        group by indrelid, indkey::text, coalesce(pg_get_expr(indexprs, indrelid), ''),
          coalesce(pg_get_expr(indpred, indrelid), '')
        having count(*) > 1`),
    ).toEqual([])
  })

  it('nothing is published to Realtime (no global subscriptions)', async () => {
    expect(await list(`select tablename x from pg_publication_tables`)).toEqual([])
  })
})
