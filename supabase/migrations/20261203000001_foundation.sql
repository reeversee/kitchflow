-- KitchFlow — Migration 0001: foundation (profiles, restaurants, memberships, invitations,
-- password-reset codes, rate limiting, audit log).
--
-- Security model (see docs/SECURITY.md, docs/PERMISSIONS.md):
--   * Every tenant table has RLS enabled and explicit policies. No policy = no access.
--   * Clients never write memberships/invitations directly: they call SECURITY DEFINER RPCs
--     that derive the caller from auth.uid() and re-check membership + role server-side.
--   * Helper functions live in schema `private`, which is NOT exposed through the Data API.
--   * Every SECURITY DEFINER function pins search_path = '' and fully qualifies names.
--   * Functions that record failed attempts return a status instead of raising, so the
--     failure row is committed (a raise would roll it back and defeat rate limiting).

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Enumerations (text + CHECK keeps migrations portable and easy to extend)
-- ---------------------------------------------------------------------------
-- roles:   admin | head_chef | cook
-- locales: es | it

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 80),
  locale text check (locale in ('es', 'it')),
  theme text not null default 'system' check (theme in ('system', 'light', 'dark')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.profiles is 'Minimal personal data: display name and UI preferences only (GDPR minimisation).';

-- Platform operators allowed to create restaurants. Managed only from the SQL editor.
create table public.platform_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.restaurants (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 80),
  timezone text not null default 'Atlantic/Canary',
  default_locale text not null default 'es' check (default_locale in ('es', 'it')),
  enabled_modules text[] not null default array[
    'inventory', 'purchasing', 'suppliers', 'mise_en_place', 'checklists', 'cleaning',
    'expiry', 'haccp', 'waste', 'recipes', 'allergens', 'incidents', 'schedules', 'reports'
  ],
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  constraint restaurants_modules_known check (
    enabled_modules <@ array[
      'inventory', 'purchasing', 'suppliers', 'mise_en_place', 'checklists', 'cleaning',
      'expiry', 'haccp', 'waste', 'recipes', 'allergens', 'incidents', 'schedules', 'reports'
    ]
  )
);

create table public.restaurant_memberships (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('admin', 'head_chef', 'cook')),
  status text not null default 'active' check (status in ('active', 'removed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  removed_at timestamptz,
  removed_by uuid references auth.users (id) on delete set null,
  constraint memberships_unique unique (restaurant_id, user_id),
  constraint memberships_removed_consistent check ((status = 'removed') = (removed_at is not null))
);
create index memberships_user_idx on public.restaurant_memberships (user_id) where status = 'active';

create table public.restaurant_invitations (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  role text not null check (role in ('admin', 'head_chef', 'cook')),
  -- Only the SHA-256 of the normalised code is stored; the code is shown once at creation.
  code_hash text not null unique check (code_hash ~ '^[0-9a-f]{64}$'),
  code_hint text not null check (char_length(code_hint) = 2),
  note text check (char_length(note) <= 120),
  max_uses integer not null default 1 check (max_uses between 1 and 50),
  use_count integer not null default 0 check (use_count >= 0),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  revoked_by uuid references auth.users (id) on delete set null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint invitations_uses_within_max check (use_count <= max_uses)
);
create index invitations_restaurant_idx on public.restaurant_invitations (restaurant_id, created_at desc);

create table public.invitation_redemptions (
  id uuid primary key default gen_random_uuid(),
  invitation_id uuid not null references public.restaurant_invitations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  redeemed_at timestamptz not null default now(),
  constraint redemptions_once_per_user unique (invitation_id, user_id)
);

create table public.password_reset_codes (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  code_hash text not null check (code_hash ~ '^[0-9a-f]{64}$'),
  failed_attempts integer not null default 0 check (failed_attempts between 0 and 10),
  expires_at timestamptz not null,
  used_at timestamptz,
  invalidated_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index reset_codes_user_idx on public.password_reset_codes (user_id, created_at desc);
-- At most one live code per person, even under concurrent issuance.
create unique index reset_codes_one_live_per_user on public.password_reset_codes (user_id)
  where used_at is null and invalidated_at is null;

create table private.rate_limit_events (
  id bigint generated always as identity primary key,
  kind text not null,
  subject text not null,
  created_at timestamptz not null default now()
);
create index rate_limit_lookup_idx on private.rate_limit_events (kind, subject, created_at desc);

create table public.audit_logs (
  id bigint generated always as identity primary key,
  restaurant_id uuid references public.restaurants (id) on delete cascade,
  actor_id uuid references auth.users (id) on delete set null,
  action text not null,
  entity_type text,
  entity_id uuid,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_restaurant_idx on public.audit_logs (restaurant_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Generic helpers
-- ---------------------------------------------------------------------------

create or replace function private.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger profiles_touch before update on public.profiles
  for each row execute function private.touch_updated_at();
create trigger restaurants_touch before update on public.restaurants
  for each row execute function private.touch_updated_at();
create trigger memberships_touch before update on public.restaurant_memberships
  for each row execute function private.touch_updated_at();

-- Normalises a human-typed code: uppercase, strip separators/spaces.
create or replace function private.normalize_code(p_code text)
returns text
language sql
immutable
set search_path = ''
as $$
  select upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
$$;

create or replace function private.hash_code(p_code text)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(sha256(convert_to(private.normalize_code(p_code), 'UTF8')), 'hex');
$$;

-- Cryptographically random code from an unambiguous 32-char alphabet (no I, O, 0, 1).
-- gen_random_uuid() draws from pg_strong_random(); we only use its fully random bytes.
create or replace function private.random_code(p_length integer)
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  random_positions constant int[] := array[0, 1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14, 15];
  buf bytea;
  result text := '';
  i int;
begin
  if p_length < 6 or p_length > 26 then
    raise exception 'invalid code length';
  end if;
  buf := uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid());
  for i in 0 .. p_length - 1 loop
    result := result || substr(
      alphabet,
      (get_byte(buf, random_positions[(i % 13) + 1] + 16 * (i / 13)) & 31) + 1,
      1
    );
  end loop;
  return result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Authorisation helpers (SECURITY DEFINER so policies can consult memberships
-- without recursive RLS evaluation). All derive the caller from auth.uid().
-- ---------------------------------------------------------------------------

create or replace function private.is_member(p_restaurant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.restaurant_memberships m
    join public.restaurants r on r.id = m.restaurant_id
    where m.restaurant_id = p_restaurant_id
      and m.user_id = auth.uid()
      and m.status = 'active'
      and r.archived_at is null
  );
$$;

create or replace function private.has_role(p_restaurant_id uuid, p_roles text[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.restaurant_memberships m
    join public.restaurants r on r.id = m.restaurant_id
    where m.restaurant_id = p_restaurant_id
      and m.user_id = auth.uid()
      and m.status = 'active'
      and m.role = any (p_roles)
      and r.archived_at is null
  );
$$;

create or replace function private.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.platform_admins where user_id = auth.uid());
$$;

create or replace function private.shares_restaurant_with(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.restaurant_memberships mine
    join public.restaurant_memberships theirs
      on theirs.restaurant_id = mine.restaurant_id
    where mine.user_id = auth.uid()
      and mine.status = 'active'
      and theirs.user_id = p_user_id
  );
$$;

create or replace function private.require_role(p_restaurant_id uuid, p_roles text[])
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if not private.has_role(p_restaurant_id, p_roles) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
end;
$$;

create or replace function private.audit(
  p_restaurant_id uuid,
  p_action text,
  p_entity_type text,
  p_entity_id uuid,
  p_data jsonb default '{}'::jsonb
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.audit_logs (restaurant_id, actor_id, action, entity_type, entity_id, data)
  values (p_restaurant_id, auth.uid(), p_action, p_entity_type, p_entity_id, coalesce(p_data, '{}'::jsonb));
$$;

-- Returns true when the subject is still under the limit. Old events are pruned lazily.
create or replace function private.rate_limit_ok(
  p_kind text,
  p_subject text,
  p_max integer,
  p_window interval
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  recent integer;
begin
  -- Serialise check + attempt + record per (kind, subject) until the transaction ends, so
  -- parallel requests cannot all observe "under the limit" (lock released at commit/rollback).
  perform pg_advisory_xact_lock(hashtextextended(p_kind || ':' || p_subject, 0));
  delete from private.rate_limit_events where created_at < now() - interval '1 day';
  select count(*) into recent
  from private.rate_limit_events
  where kind = p_kind and subject = p_subject and created_at > now() - p_window;
  return recent < p_max;
end;
$$;

create or replace function private.rate_limit_hit(p_kind text, p_subject text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into private.rate_limit_events (kind, subject) values (p_kind, p_subject);
$$;

-- Validates an invitation row for redemption. Returns null when valid, else a reason code.
create or replace function private.invitation_problem(p_inv public.restaurant_invitations)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when p_inv.id is null then 'invalid'
    when p_inv.revoked_at is not null then 'revoked'
    when p_inv.expires_at <= now() then 'expired'
    when p_inv.use_count >= p_inv.max_uses then 'exhausted'
    when exists (select 1 from public.restaurants r where r.id = p_inv.restaurant_id and r.archived_at is not null) then 'invalid'
    else null
  end;
$$;

-- Atomically consumes one use of an invitation for a user and creates/reactivates membership.
-- Caller must already hold the invitation row lock (SELECT ... FOR UPDATE).
create or replace function private.redeem_invitation(p_inv public.restaurant_invitations, p_user_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  existing public.restaurant_memberships;
begin
  select * into existing
  from public.restaurant_memberships
  where restaurant_id = p_inv.restaurant_id and user_id = p_user_id
  for update;

  if existing.id is not null and existing.status = 'active' then
    return 'already_member';
  end if;

  if exists (select 1 from public.invitation_redemptions where invitation_id = p_inv.id and user_id = p_user_id) then
    return 'already_used';
  end if;

  update public.restaurant_invitations set use_count = use_count + 1 where id = p_inv.id;
  insert into public.invitation_redemptions (invitation_id, user_id) values (p_inv.id, p_user_id);

  if existing.id is not null then
    -- A previously removed employee re-joins: reactivate with the invitation's role.
    update public.restaurant_memberships
      set status = 'active', role = p_inv.role, removed_at = null, removed_by = null
      where id = existing.id;
  else
    insert into public.restaurant_memberships (restaurant_id, user_id, role)
    values (p_inv.restaurant_id, p_user_id, p_inv.role);
  end if;

  insert into public.audit_logs (restaurant_id, actor_id, action, entity_type, entity_id, data)
  values (p_inv.restaurant_id, p_user_id, 'invitation.redeemed', 'invitation', p_inv.id,
          jsonb_build_object('role', p_inv.role));
  return null;
end;
$$;

-- A password is GLOBAL to the account, but reset authority is granted per restaurant. To prevent
-- an admin/head chef of restaurant A from taking over an account that also has access to B (or a
-- platform operator), tenant-issued resets are allowed only for accounts that exist solely in this
-- restaurant. Checked when a code is issued AND again when it is consumed (roles may have changed).
-- Returns null when authorised, else a reason code.
create or replace function private.reset_authority_problem(
  p_restaurant_id uuid,
  p_issuer_id uuid,
  p_target_user_id uuid
)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  target_role text;
  issuer_role text;
begin
  if p_issuer_id is null or p_target_user_id is null then
    return 'forbidden';
  end if;
  if p_issuer_id = p_target_user_id then
    return 'cannot_reset_self';
  end if;

  -- Role authority first, so an unauthorised issuer learns nothing about the target's other access.
  select m.role into target_role
  from public.restaurant_memberships m
  join public.restaurants r on r.id = m.restaurant_id
  where m.restaurant_id = p_restaurant_id and m.user_id = p_target_user_id
    and m.status = 'active' and r.archived_at is null;
  if target_role is null then
    return 'not_found';
  end if;

  select role into issuer_role
  from public.restaurant_memberships
  where restaurant_id = p_restaurant_id and user_id = p_issuer_id and status = 'active';
  if not (issuer_role = 'admin' or (issuer_role = 'head_chef' and target_role = 'cook')) then
    return 'forbidden';
  end if;

  if exists (select 1 from public.platform_admins where user_id = p_target_user_id) then
    return 'reset_requires_operator';
  end if;
  if exists (
    select 1 from public.restaurant_memberships
    where user_id = p_target_user_id and status = 'active' and restaurant_id <> p_restaurant_id
  ) then
    return 'reset_requires_operator';
  end if;
  return null;
end;
$$;

-- Invalidates live reset codes affected by a membership change (issued by or for that user here).
create or replace function private.invalidate_reset_codes_for(p_restaurant_id uuid, p_user_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.password_reset_codes
    set invalidated_at = now()
    where restaurant_id = p_restaurant_id
      and (user_id = p_user_id or created_by = p_user_id)
      and used_at is null and invalidated_at is null;
$$;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.platform_admins enable row level security;
alter table public.restaurants enable row level security;
alter table public.restaurant_memberships enable row level security;
alter table public.restaurant_invitations enable row level security;
alter table public.invitation_redemptions enable row level security;
alter table public.password_reset_codes enable row level security;
alter table public.audit_logs enable row level security;
alter table private.rate_limit_events enable row level security;

-- Start from zero privileges for API roles, then grant the minimum.
revoke all on public.profiles, public.platform_admins, public.restaurants,
  public.restaurant_memberships, public.restaurant_invitations, public.invitation_redemptions,
  public.password_reset_codes, public.audit_logs
  from anon, authenticated;
revoke all on private.rate_limit_events from anon, authenticated;

-- profiles: read own and colleagues'; update own preferences only (column-level grant).
grant select on public.profiles to authenticated;
grant update (display_name, locale, theme) on public.profiles to authenticated;
create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select private.shares_restaurant_with(id)));
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- platform_admins: a user may only see whether they themselves are one.
grant select on public.platform_admins to authenticated;
create policy platform_admins_self on public.platform_admins for select to authenticated
  using (user_id = (select auth.uid()));

-- restaurants: members read; admins update configuration columns. Insert/delete via RPC only.
grant select on public.restaurants to authenticated;
create policy restaurants_select on public.restaurants for select to authenticated
  using ((select private.is_member(id)));

-- memberships: members read their restaurant's roster. All writes via RPC.
grant select on public.restaurant_memberships to authenticated;
create policy memberships_select on public.restaurant_memberships for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_member(restaurant_id)));

-- invitations: admins read (never the code, only its hash which is useless to them).
grant select (id, restaurant_id, role, code_hint, note, max_uses, use_count, expires_at,
  revoked_at, revoked_by, created_by, created_at) on public.restaurant_invitations to authenticated;
create policy invitations_select_admin on public.restaurant_invitations for select to authenticated
  using ((select private.has_role(restaurant_id, array['admin'])));

-- audit log: admins read.
grant select on public.audit_logs to authenticated;
create policy audit_select_admin on public.audit_logs for select to authenticated
  using ((select private.has_role(restaurant_id, array['admin'])));

-- invitation_redemptions, password_reset_codes, rate_limit_events: no client access at all.

-- ---------------------------------------------------------------------------
-- RPCs for signed-in users
-- ---------------------------------------------------------------------------

create or replace function public.my_context()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'user_id', auth.uid(),
    'profile', (
      select to_jsonb(p) - 'created_at' - 'updated_at'
      from public.profiles p where p.id = auth.uid()
    ),
    'is_platform_admin', private.is_platform_admin(),
    'memberships', coalesce((
      select jsonb_agg(jsonb_build_object(
        'membership_id', m.id,
        'restaurant_id', r.id,
        'restaurant_name', r.name,
        'role', m.role,
        'timezone', r.timezone,
        'default_locale', r.default_locale,
        'enabled_modules', to_jsonb(r.enabled_modules)
      ) order by r.name)
      from public.restaurant_memberships m
      join public.restaurants r on r.id = m.restaurant_id
      where m.user_id = auth.uid() and m.status = 'active' and r.archived_at is null
    ), '[]'::jsonb)
  )
  where auth.uid() is not null;
$$;

create or replace function public.upsert_my_profile(
  p_display_name text,
  p_locale text default null,
  p_theme text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  insert into public.profiles (id, display_name, locale, theme)
  values (auth.uid(), btrim(p_display_name), p_locale, coalesce(p_theme, 'system'))
  on conflict (id) do update
    set display_name = excluded.display_name,
        locale = coalesce(p_locale, public.profiles.locale),
        theme = coalesce(p_theme, public.profiles.theme);
end;
$$;

create or replace function public.create_restaurant(
  p_name text,
  p_timezone text default 'Atlantic/Canary',
  p_default_locale text default 'es'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  -- Restaurant creation is deliberately closed: only platform admins (set via SQL) may create.
  if not private.is_platform_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = p_timezone) then
    raise exception 'invalid_timezone' using errcode = '22023';
  end if;
  if (select count(*) from public.restaurants where created_by = auth.uid() and created_at > now() - interval '1 day') >= 5 then
    raise exception 'rate_limited' using errcode = '54000';
  end if;

  insert into public.restaurants (name, timezone, default_locale, created_by)
  values (btrim(p_name), p_timezone, p_default_locale, auth.uid())
  returning id into new_id;

  insert into public.restaurant_memberships (restaurant_id, user_id, role)
  values (new_id, auth.uid(), 'admin');

  perform private.audit(new_id, 'restaurant.created', 'restaurant', new_id, jsonb_build_object('name', p_name));
  return new_id;
end;
$$;

create or replace function public.update_restaurant(
  p_restaurant_id uuid,
  p_name text,
  p_timezone text,
  p_default_locale text,
  p_enabled_modules text[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_role(p_restaurant_id, array['admin']);
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = p_timezone) then
    raise exception 'invalid_timezone' using errcode = '22023';
  end if;
  update public.restaurants
    set name = btrim(p_name),
        timezone = p_timezone,
        default_locale = p_default_locale,
        enabled_modules = p_enabled_modules
    where id = p_restaurant_id;
  perform private.audit(p_restaurant_id, 'restaurant.updated', 'restaurant', p_restaurant_id,
    jsonb_build_object('name', p_name, 'timezone', p_timezone, 'default_locale', p_default_locale,
                       'enabled_modules', to_jsonb(p_enabled_modules)));
end;
$$;

create or replace function public.create_invitation(
  p_restaurant_id uuid,
  p_role text,
  p_max_uses integer default 1,
  p_expires_in_hours integer default 72,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  code text;
  inv public.restaurant_invitations;
begin
  perform private.require_role(p_restaurant_id, array['admin']);
  if p_role not in ('admin', 'head_chef', 'cook') then
    raise exception 'invalid_role' using errcode = '22023';
  end if;
  if p_expires_in_hours not between 1 and 720 then
    raise exception 'invalid_expiry' using errcode = '22023';
  end if;
  if (select count(*) from public.restaurant_invitations
      where restaurant_id = p_restaurant_id and created_at > now() - interval '1 hour') >= 30 then
    raise exception 'rate_limited' using errcode = '54000';
  end if;

  code := private.random_code(10);
  insert into public.restaurant_invitations
    (restaurant_id, role, code_hash, code_hint, note, max_uses, expires_at, created_by)
  values
    (p_restaurant_id, p_role, private.hash_code(code), right(code, 2), nullif(btrim(p_note), ''),
     p_max_uses, now() + make_interval(hours => p_expires_in_hours), auth.uid())
  returning * into inv;

  perform private.audit(p_restaurant_id, 'invitation.created', 'invitation', inv.id,
    jsonb_build_object('role', p_role, 'max_uses', p_max_uses, 'expires_at', inv.expires_at));

  -- The plain code leaves the database exactly once, formatted for humans.
  return jsonb_build_object(
    'id', inv.id,
    'code', substr(code, 1, 5) || '-' || substr(code, 6, 5),
    'expires_at', inv.expires_at,
    'role', inv.role,
    'max_uses', inv.max_uses
  );
end;
$$;

create or replace function public.revoke_invitation(p_invitation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  rid uuid;
begin
  select restaurant_id into rid from public.restaurant_invitations where id = p_invitation_id;
  if rid is null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform private.require_role(rid, array['admin']);
  update public.restaurant_invitations
    set revoked_at = now(), revoked_by = auth.uid()
    where id = p_invitation_id and revoked_at is null;
  perform private.audit(rid, 'invitation.revoked', 'invitation', p_invitation_id);
end;
$$;

-- Existing account joins another restaurant with a code. Returns {ok, restaurant_id | error}.
create or replace function public.accept_invitation(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  inv public.restaurant_invitations;
  problem text;
  subject text := coalesce(auth.uid()::text, '');
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if not private.rate_limit_ok('invite_fail_user', subject, 10, interval '1 hour') then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;

  select * into inv from public.restaurant_invitations
    where code_hash = private.hash_code(p_code)
    for update;
  problem := private.invitation_problem(inv);
  if problem is not null then
    perform private.rate_limit_hit('invite_fail_user', subject);
    return jsonb_build_object('ok', false, 'error', problem);
  end if;

  problem := private.redeem_invitation(inv, auth.uid());
  if problem is not null then
    return jsonb_build_object('ok', false, 'error', problem, 'restaurant_id', inv.restaurant_id);
  end if;
  return jsonb_build_object('ok', true, 'restaurant_id', inv.restaurant_id);
end;
$$;

create or replace function public.list_members(p_restaurant_id uuid)
returns table (
  membership_id uuid,
  user_id uuid,
  display_name text,
  email text,
  role text,
  status text,
  created_at timestamptz,
  removed_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_role(p_restaurant_id, array['admin', 'head_chef']);
  return query
    select m.id, m.user_id, coalesce(p.display_name, '—'),
           -- Only admins see e-mail addresses (needed to identify accounts for resets).
           case when private.has_role(p_restaurant_id, array['admin']) then u.email::text else null end,
           m.role, m.status, m.created_at, m.removed_at
    from public.restaurant_memberships m
    left join public.profiles p on p.id = m.user_id
    left join auth.users u on u.id = m.user_id
    where m.restaurant_id = p_restaurant_id
    order by m.status, p.display_name;
end;
$$;

create or replace function public.change_member_role(p_membership_id uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.restaurant_memberships;
begin
  select * into target from public.restaurant_memberships where id = p_membership_id for update;
  if target.id is null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform private.require_role(target.restaurant_id, array['admin']);
  if p_role not in ('admin', 'head_chef', 'cook') then
    raise exception 'invalid_role' using errcode = '22023';
  end if;
  if target.user_id = auth.uid() then
    raise exception 'cannot_change_own_role' using errcode = '42501';
  end if;
  if target.status <> 'active' then
    raise exception 'membership_inactive' using errcode = '22023';
  end if;
  update public.restaurant_memberships set role = p_role where id = p_membership_id;
  -- Reset authority depends on roles: drop codes issued by or for this person here.
  perform private.invalidate_reset_codes_for(target.restaurant_id, target.user_id);
  perform private.audit(target.restaurant_id, 'member.role_changed', 'membership', p_membership_id,
    jsonb_build_object('from', target.role, 'to', p_role));
end;
$$;

create or replace function public.remove_member(p_membership_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.restaurant_memberships;
begin
  select * into target from public.restaurant_memberships where id = p_membership_id for update;
  if target.id is null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform private.require_role(target.restaurant_id, array['admin']);
  if target.user_id = auth.uid() then
    raise exception 'cannot_remove_self' using errcode = '42501';
  end if;
  -- Operational history stays intact: the membership is deactivated, never deleted.
  update public.restaurant_memberships
    set status = 'removed', removed_at = now(), removed_by = auth.uid()
    where id = p_membership_id and status = 'active';
  -- Pending reset codes issued by or for that person here die with the membership.
  perform private.invalidate_reset_codes_for(target.restaurant_id, target.user_id);
  perform private.audit(target.restaurant_id, 'member.removed', 'membership', p_membership_id,
    jsonb_build_object('role', target.role));
end;
$$;

-- Admins may issue reset codes for anyone; head chefs only for cooks. Never for oneself, and only
-- for accounts that exist solely in this restaurant (see private.reset_authority_problem).
create or replace function public.create_password_reset_code(p_membership_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.restaurant_memberships;
  problem text;
  code text;
  expires timestamptz := now() + interval '30 minutes';
begin
  select * into target from public.restaurant_memberships where id = p_membership_id;
  if target.id is null or target.status <> 'active' then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform private.require_role(target.restaurant_id, array['admin', 'head_chef']);
  problem := private.reset_authority_problem(target.restaurant_id, auth.uid(), target.user_id);
  if problem is not null then
    raise exception '%', problem using errcode = '42501';
  end if;

  -- Serialise issuance per person so two concurrent requests cannot both leave a live code.
  perform pg_advisory_xact_lock(hashtextextended('reset:' || target.user_id::text, 0));

  -- Only one live code per person: older ones are invalidated.
  update public.password_reset_codes
    set invalidated_at = now()
    where user_id = target.user_id and used_at is null and invalidated_at is null;

  code := private.random_code(8);
  insert into public.password_reset_codes (restaurant_id, user_id, code_hash, expires_at, created_by)
  values (target.restaurant_id, target.user_id, private.hash_code(code), expires, auth.uid());

  perform private.audit(target.restaurant_id, 'member.password_reset_code_issued', 'membership', p_membership_id);
  return jsonb_build_object('code', substr(code, 1, 4) || '-' || substr(code, 5, 4), 'expires_at', expires);
end;
$$;

-- ---------------------------------------------------------------------------
-- Service-only RPCs (called by Edge Functions with the service_role key)
-- ---------------------------------------------------------------------------

create or replace function public.svc_preview_invitation(p_code text, p_client_key text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  inv public.restaurant_invitations;
  problem text;
  rname text;
begin
  if not private.rate_limit_ok('invite_fail_client', p_client_key, 20, interval '15 minutes') then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;
  select * into inv from public.restaurant_invitations where code_hash = private.hash_code(p_code);
  problem := private.invitation_problem(inv);
  if problem is not null then
    perform private.rate_limit_hit('invite_fail_client', p_client_key);
    return jsonb_build_object('ok', false, 'error', problem);
  end if;
  select name into rname from public.restaurants where id = inv.restaurant_id;
  return jsonb_build_object('ok', true, 'restaurant_name', rname, 'role', inv.role,
    'expires_at', inv.expires_at);
end;
$$;

create or replace function public.svc_redeem_invitation_for_user(
  p_code text,
  p_user_id uuid,
  p_display_name text,
  p_locale text,
  p_client_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  inv public.restaurant_invitations;
  problem text;
begin
  if not private.rate_limit_ok('invite_fail_client', p_client_key, 20, interval '15 minutes') then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;
  select * into inv from public.restaurant_invitations
    where code_hash = private.hash_code(p_code)
    for update;
  problem := private.invitation_problem(inv);
  if problem is not null then
    perform private.rate_limit_hit('invite_fail_client', p_client_key);
    return jsonb_build_object('ok', false, 'error', problem);
  end if;

  insert into public.profiles (id, display_name, locale)
  values (p_user_id, btrim(p_display_name), p_locale)
  on conflict (id) do nothing;

  problem := private.redeem_invitation(inv, p_user_id);
  if problem is not null then
    return jsonb_build_object('ok', false, 'error', problem);
  end if;
  return jsonb_build_object('ok', true, 'restaurant_id', inv.restaurant_id);
end;
$$;

-- Validates an e-mail + reset code pair and marks the code used. Returns the user id on success.
create or replace function public.svc_consume_password_reset(p_email text, p_code text, p_client_key text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid;
  rc public.password_reset_codes;
begin
  if not private.rate_limit_ok('reset_fail_client', p_client_key, 10, interval '15 minutes') then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;

  select id into uid from auth.users where lower(email) = lower(btrim(p_email));
  if uid is not null then
    select * into rc from public.password_reset_codes
      where user_id = uid and used_at is null and invalidated_at is null and expires_at > now()
      order by created_at desc
      limit 1
      for update;
  end if;

  if rc.id is null then
    perform private.rate_limit_hit('reset_fail_client', p_client_key);
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;

  if rc.code_hash <> private.hash_code(p_code) then
    perform private.rate_limit_hit('reset_fail_client', p_client_key);
    -- Five wrong guesses burn the code; the employee must ask for a new one.
    update public.password_reset_codes
      set failed_attempts = failed_attempts + 1,
          invalidated_at = case when failed_attempts + 1 >= 5 then now() else null end
      where id = rc.id;
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;

  -- Authority is re-checked NOW: the issuer may have been demoted/removed, or the target may have
  -- gained access elsewhere, since the code was issued. A stale code is burnt, never honoured.
  if private.reset_authority_problem(rc.restaurant_id, rc.created_by, uid) is not null then
    update public.password_reset_codes set invalidated_at = now() where id = rc.id;
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;

  -- Reserved, not completed: the Edge Function reports the Auth outcome via svc_finish_password_reset.
  update public.password_reset_codes set used_at = now() where id = rc.id;
  return jsonb_build_object('ok', true, 'user_id', uid, 'code_id', rc.id);
end;
$$;

-- Records the outcome of the Auth password update. On failure the code is released (if still
-- within its validity) so the employee can retry instead of needing a new code.
create or replace function public.svc_finish_password_reset(p_code_id uuid, p_success boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  rc public.password_reset_codes;
begin
  select * into rc from public.password_reset_codes where id = p_code_id for update;
  if rc.id is null or rc.used_at is null then
    return;
  end if;
  if p_success then
    insert into public.audit_logs (restaurant_id, actor_id, action, entity_type, entity_id)
    values (rc.restaurant_id, rc.user_id, 'member.password_reset_completed', 'user', rc.user_id);
  else
    update public.password_reset_codes
      set used_at = null
      where id = rc.id and invalidated_at is null and expires_at > now();
    insert into public.audit_logs (restaurant_id, actor_id, action, entity_type, entity_id)
    values (rc.restaurant_id, rc.user_id, 'member.password_reset_failed', 'user', rc.user_id);
  end if;
end;
$$;

-- Meters every sign-up attempt per client (limits e-mail existence probing with a valid code).
create or replace function public.svc_signup_attempt_ok(p_client_key text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.rate_limit_ok('signup_client', p_client_key, 10, interval '1 hour') then
    return false;
  end if;
  perform private.rate_limit_hit('signup_client', p_client_key);
  return true;
end;
$$;

-- ---------------------------------------------------------------------------
-- Function privileges: nothing is executable unless granted here.
-- ---------------------------------------------------------------------------

revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function
  private.is_member(uuid),
  private.has_role(uuid, text[]),
  private.is_platform_admin(),
  private.shares_restaurant_with(uuid)
  to authenticated;

revoke execute on function
  public.my_context(),
  public.upsert_my_profile(text, text, text),
  public.create_restaurant(text, text, text),
  public.update_restaurant(uuid, text, text, text, text[]),
  public.create_invitation(uuid, text, integer, integer, text),
  public.revoke_invitation(uuid),
  public.accept_invitation(text),
  public.list_members(uuid),
  public.change_member_role(uuid, text),
  public.remove_member(uuid),
  public.create_password_reset_code(uuid),
  public.svc_preview_invitation(text, text),
  public.svc_redeem_invitation_for_user(text, uuid, text, text, text),
  public.svc_consume_password_reset(text, text, text),
  public.svc_finish_password_reset(uuid, boolean),
  public.svc_signup_attempt_ok(text)
  from public, anon;

grant execute on function
  public.my_context(),
  public.upsert_my_profile(text, text, text),
  public.create_restaurant(text, text, text),
  public.update_restaurant(uuid, text, text, text, text[]),
  public.create_invitation(uuid, text, integer, integer, text),
  public.revoke_invitation(uuid),
  public.accept_invitation(text),
  public.list_members(uuid),
  public.change_member_role(uuid, text),
  public.remove_member(uuid),
  public.create_password_reset_code(uuid)
  to authenticated;

revoke execute on function
  public.svc_preview_invitation(text, text),
  public.svc_redeem_invitation_for_user(text, uuid, text, text, text),
  public.svc_consume_password_reset(text, text, text),
  public.svc_finish_password_reset(uuid, boolean),
  public.svc_signup_attempt_ok(text)
  from authenticated;
grant execute on function
  public.svc_preview_invitation(text, text),
  public.svc_redeem_invitation_for_user(text, uuid, text, text, text),
  public.svc_consume_password_reset(text, text, text),
  public.svc_finish_password_reset(uuid, boolean),
  public.svc_signup_attempt_ok(text)
  to service_role;
