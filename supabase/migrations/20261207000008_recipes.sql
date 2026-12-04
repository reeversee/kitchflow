-- Phase 7b — recipe book (recetario y fichas técnicas).
--
-- A recipe is a name plus a chain of immutable versions. Saving an edit never changes what a
-- version said: it creates the next version (author, date), so the kitchen can always see what was
-- cooked under an earlier sheet. Ingredients are inventory products, other recipes (sub-recipes)
-- or free text ("sal", "agua"). Sub-recipe chains can never loop: every save checks the whole chain
-- under a per-restaurant lock, so two concurrent saves cannot close a cycle either.
--
-- Allergens are suggested by the app from the ingredients, but a version only declares allergens
-- once a lead reviews them (who, when, the suggestion they saw). Missing answers stay "pending":
-- the absence of information is never "free".

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.recipes (
  id uuid primary key,
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  category text check (char_length(btrim(category)) between 1 and 40),
  is_base boolean not null default false,
  current_version_id uuid,
  current_version integer not null default 0,
  archived_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint recipes_tenant_key unique (restaurant_id, id)
);
create unique index recipes_name_unique on public.recipes (restaurant_id, lower(btrim(name)))
  where archived_at is null;
create trigger recipes_touch before update on public.recipes
  for each row execute function private.touch_updated_at();
create trigger recipes_tenant_immutable before update on public.recipes
  for each row execute function private.forbid_restaurant_change();

create table public.recipe_versions (
  id uuid primary key,
  restaurant_id uuid not null,
  recipe_id uuid not null,
  version integer not null check (version >= 1),
  description text check (char_length(description) <= 2000),
  servings numeric(10, 3) not null check (servings > 0 and servings <= 100000),
  yield_quantity numeric(12, 3) check (yield_quantity > 0),
  yield_unit_id uuid,
  prep_minutes integer check (prep_minutes between 0 and 10080),
  cook_minutes integer check (cook_minutes between 0 and 10080),
  equipment text check (char_length(equipment) <= 1000),
  storage text check (char_length(storage) <= 1000),
  notes text check (char_length(notes) <= 2000),
  request_hash text not null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  -- Allergen review of this version (null = not reviewed: everything pending).
  allergens_reviewed_by uuid references auth.users (id) on delete set null,
  allergens_reviewed_at timestamptz,
  allergen_notes text check (char_length(allergen_notes) <= 500),
  allergen_basis jsonb,
  -- Optimistic concurrency + receipt of the last review (a delayed retry never re-applies it).
  allergen_review_count integer not null default 0,
  allergen_review_op uuid,
  allergen_review_hash text,
  constraint recipe_versions_tenant_key unique (restaurant_id, id),
  constraint recipe_versions_number unique (recipe_id, version),
  constraint recipe_versions_recipe_fk foreign key (restaurant_id, recipe_id)
    references public.recipes (restaurant_id, id) on delete cascade,
  constraint recipe_versions_yield_unit_fk foreign key (restaurant_id, yield_unit_id)
    references public.units (restaurant_id, id),
  constraint recipe_versions_yield check ((yield_quantity is null) = (yield_unit_id is null))
);

alter table public.recipes add constraint recipes_current_version_fk
  foreign key (restaurant_id, current_version_id)
  references public.recipe_versions (restaurant_id, id);

create table public.recipe_ingredients (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null,
  version_id uuid not null,
  position integer not null check (position between 1 and 100),
  kind text not null check (kind in ('product', 'subrecipe', 'text')),
  product_id uuid,
  subrecipe_id uuid,
  name text check (char_length(btrim(name)) between 1 and 120),
  quantity numeric(12, 3) check (quantity > 0 and quantity <= 999999),
  unit_id uuid,
  note text check (char_length(note) <= 200),
  constraint recipe_ingredients_position unique (version_id, position),
  constraint recipe_ingredients_version_fk foreign key (restaurant_id, version_id)
    references public.recipe_versions (restaurant_id, id) on delete cascade,
  constraint recipe_ingredients_product_fk foreign key (restaurant_id, product_id)
    references public.products (restaurant_id, id),
  constraint recipe_ingredients_subrecipe_fk foreign key (restaurant_id, subrecipe_id)
    references public.recipes (restaurant_id, id),
  constraint recipe_ingredients_unit_fk foreign key (restaurant_id, unit_id)
    references public.units (restaurant_id, id),
  constraint recipe_ingredients_subject check (
    (kind = 'product' and product_id is not null and subrecipe_id is null and name is null)
    or (kind = 'subrecipe' and subrecipe_id is not null and product_id is null and name is null)
    or (kind = 'text' and name is not null and product_id is null and subrecipe_id is null)
  ),
  constraint recipe_ingredients_quantity_unit check (quantity is null or unit_id is not null)
);
create index recipe_ingredients_version_idx on public.recipe_ingredients (version_id, position);
create index recipe_ingredients_subrecipe_idx on public.recipe_ingredients (subrecipe_id)
  where subrecipe_id is not null;

create table public.recipe_steps (
  restaurant_id uuid not null,
  version_id uuid not null,
  position integer not null check (position between 1 and 60),
  body text not null check (char_length(btrim(body)) between 1 and 1000),
  minutes integer check (minutes between 0 and 10080),
  primary key (version_id, position),
  constraint recipe_steps_version_fk foreign key (restaurant_id, version_id)
    references public.recipe_versions (restaurant_id, id) on delete cascade
);

create table public.recipe_version_allergens (
  restaurant_id uuid not null,
  version_id uuid not null,
  allergen text not null check (allergen in (
    'gluten', 'crustaceans', 'eggs', 'fish', 'peanuts', 'soybeans', 'milk',
    'nuts', 'celery', 'mustard', 'sesame', 'sulphites', 'lupin', 'molluscs'
  )),
  status text not null check (status in ('contains', 'may_contain', 'free')),
  primary key (version_id, allergen),
  constraint recipe_version_allergens_version_fk foreign key (restaurant_id, version_id)
    references public.recipe_versions (restaurant_id, id) on delete cascade
);

-- Per-user favourites.
create table public.recipe_favorites (
  user_id uuid not null references auth.users (id) on delete cascade,
  restaurant_id uuid not null,
  recipe_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (user_id, recipe_id),
  constraint recipe_favorites_recipe_fk foreign key (restaurant_id, recipe_id)
    references public.recipes (restaurant_id, id) on delete cascade
);

-- ---------------------------------------------------------------------------
-- Row Level Security: members read; writes only through the RPCs (favourites: own rows)
-- ---------------------------------------------------------------------------

alter table public.recipes enable row level security;
alter table public.recipe_versions enable row level security;
alter table public.recipe_ingredients enable row level security;
alter table public.recipe_steps enable row level security;
alter table public.recipe_version_allergens enable row level security;
alter table public.recipe_favorites enable row level security;

revoke all on public.recipes, public.recipe_versions, public.recipe_ingredients,
  public.recipe_steps, public.recipe_version_allergens, public.recipe_favorites
  from anon, authenticated;
grant select on public.recipes, public.recipe_versions, public.recipe_ingredients,
  public.recipe_steps, public.recipe_version_allergens to authenticated;
grant select, insert, delete on public.recipe_favorites to authenticated;

create policy recipes_select on public.recipes for select to authenticated
  using ((select private.is_member(restaurant_id)));
create policy recipe_versions_select on public.recipe_versions for select to authenticated
  using ((select private.is_member(restaurant_id)));
create policy recipe_ingredients_select on public.recipe_ingredients for select to authenticated
  using ((select private.is_member(restaurant_id)));
create policy recipe_steps_select on public.recipe_steps for select to authenticated
  using ((select private.is_member(restaurant_id)));
create policy recipe_version_allergens_select on public.recipe_version_allergens for select
  to authenticated using ((select private.is_member(restaurant_id)));
create policy recipe_favorites_select on public.recipe_favorites for select to authenticated
  using (user_id = (select auth.uid()) and (select private.is_member(restaurant_id)));
create policy recipe_favorites_insert on public.recipe_favorites for insert to authenticated
  with check (user_id = (select auth.uid()) and (select private.is_member(restaurant_id)));
create policy recipe_favorites_delete on public.recipe_favorites for delete to authenticated
  using (user_id = (select auth.uid()) and (select private.is_member(restaurant_id)));

-- ---------------------------------------------------------------------------
-- Read views of the current versions (security_invoker: the caller's RLS applies)
-- ---------------------------------------------------------------------------

-- One row per recipe with its current version's headline data (the recipe list).
create view public.recipe_summaries with (security_invoker = true) as
select r.id, r.restaurant_id, r.name, r.category, r.is_base, r.archived_at, r.current_version,
       r.current_version_id, v.servings, v.prep_minutes, v.cook_minutes,
       v.created_at as version_created_at, v.created_by as version_created_by,
       v.allergens_reviewed_at, v.allergen_basis
from public.recipes r
left join public.recipe_versions v on v.id = r.current_version_id;

revoke all on public.recipe_summaries from anon, authenticated;
grant select on public.recipe_summaries to authenticated;

-- What allergens are derived from: every recipe's CURRENT version with its lines, review and the
-- suggestion the reviewer saw. One statement = one snapshot, so a recipe's lines are never paired
-- with another version's review. security invoker: the caller's RLS applies.
create or replace function public.recipe_allergen_graph(p_restaurant_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'recipe_id', r.id,
      'version_id', v.id,
      'reviewed', v.allergens_reviewed_at is not null,
      'basis', v.allergen_basis,
      'lines', coalesce((
        select jsonb_agg(jsonb_build_object(
          'kind', i.kind, 'product_id', i.product_id, 'subrecipe_id', i.subrecipe_id)
          order by i.position)
        from public.recipe_ingredients i where i.version_id = v.id), '[]'::jsonb),
      'declared', coalesce((
        select jsonb_object_agg(a.allergen, a.status)
        from public.recipe_version_allergens a where a.version_id = v.id), '{}'::jsonb)
    ) order by r.id), '[]'::jsonb)
  from public.recipes r
  join public.recipe_versions v on v.id = r.current_version_id
  where r.restaurant_id = p_restaurant_id;
$$;

-- ---------------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------------

-- Trimmed text or null; raises invalid_text when longer than p_max.
create or replace function private.clean_text(p_value text, p_max integer)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := nullif(btrim(p_value), '');
begin
  if char_length(coalesce(v, '')) > p_max then
    raise exception 'invalid_text' using errcode = '22023';
  end if;
  return v;
end;
$$;

-- Optional non-negative whole number of minutes from JSON (null when absent).
create or replace function private.json_minutes(p_value jsonb)
returns integer
language plpgsql
immutable
set search_path = ''
as $$
declare
  v numeric;
begin
  if p_value is null or jsonb_typeof(p_value) = 'null' then
    return null;
  end if;
  if jsonb_typeof(p_value) <> 'number' then
    raise exception 'invalid_minutes' using errcode = '22023';
  end if;
  v := (p_value #>> '{}')::numeric;
  if v < 0 or v > 10080 or v <> trunc(v) then
    raise exception 'invalid_minutes' using errcode = '22023';
  end if;
  return v::integer;
end;
$$;

-- Optional positive quantity with at most 3 decimals from JSON.
create or replace function private.json_quantity(p_value jsonb, p_max numeric)
returns numeric
language plpgsql
immutable
set search_path = ''
as $$
declare
  v numeric;
begin
  if p_value is null or jsonb_typeof(p_value) = 'null' then
    return null;
  end if;
  if jsonb_typeof(p_value) <> 'number' then
    raise exception 'invalid_quantity' using errcode = '22023';
  end if;
  v := (p_value #>> '{}')::numeric;
  if v <= 0 or v > p_max or v <> round(v, 3) then
    raise exception 'invalid_quantity' using errcode = '22023';
  end if;
  return v;
end;
$$;

-- Leads save a recipe: creates it (first version) or adds the next version. The whole sheet is
-- sent at once (p_recipe) and stored atomically. p_version_id is generated by the client: a retry of
-- the same save returns the same version; the id reused for other content is operation_conflict.
-- p_expected_version is the version the editor started from (null for a new recipe): if someone
-- saved meanwhile, stale_version (nobody's edit is silently overwritten).
create or replace function public.save_recipe(
  p_restaurant_id uuid,
  p_recipe_id uuid,
  p_version_id uuid,
  p_expected_version integer,
  p_recipe jsonb
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.recipes;
  prior public.recipe_versions;
  v_hash text;
  v_name text;
  v_category text;
  v_servings numeric;
  v_yield numeric;
  v_yield_unit uuid;
  v_version integer;
  v_item jsonb;
  v_kind text;
  v_product uuid;
  v_sub uuid;
  v_qty numeric;
  v_unit uuid;
  v_pos integer := 0;
  v_subs uuid[] := '{}';
begin
  perform private.require_role(p_restaurant_id, array['admin', 'head_chef']);
  if p_recipe_id is null or p_version_id is null then
    raise exception 'id_required' using errcode = '22023';
  end if;
  if p_recipe is null or jsonb_typeof(p_recipe) <> 'object' then
    raise exception 'invalid_recipe' using errcode = '22023';
  end if;

  -- One recipe save at a time per restaurant: the cycle check below sees every committed chain,
  -- and an identical retry running concurrently finds the first one's receipt (replay).
  perform pg_advisory_xact_lock(hashtextextended('recipes:' || p_restaurant_id::text, 0));

  v_hash := encode(sha256(convert_to(jsonb_build_object(
    'recipe', p_recipe_id, 'expected', p_expected_version, 'body', p_recipe)::text, 'UTF8')), 'hex');
  select * into prior from public.recipe_versions where id = p_version_id;
  if prior.id is not null then
    if prior.restaurant_id = p_restaurant_id and prior.recipe_id = p_recipe_id
       and prior.request_hash = v_hash and prior.created_by is not distinct from auth.uid() then
      return prior.version;
    end if;
    raise exception 'operation_conflict' using errcode = '22023';
  end if;

  select * into r from public.recipes where id = p_recipe_id for update;
  if r.id is not null and r.restaurant_id <> p_restaurant_id then
    raise exception 'operation_conflict' using errcode = '22023';
  end if;
  if r.id is null and p_expected_version is not null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if r.id is not null and p_expected_version is distinct from r.current_version then
    raise exception 'stale_version' using errcode = '40001';
  end if;
  if r.archived_at is not null then
    raise exception 'recipe_archived' using errcode = '22023';
  end if;

  v_name := btrim(p_recipe ->> 'name');
  if char_length(coalesce(v_name, '')) not between 2 and 120 then
    raise exception 'invalid_name' using errcode = '22023';
  end if;
  if exists (select 1 from public.recipes
             where restaurant_id = p_restaurant_id and archived_at is null and id <> p_recipe_id
               and lower(btrim(name)) = lower(v_name)) then
    raise exception 'duplicate_name' using errcode = '23505';
  end if;
  v_category := private.clean_text(p_recipe ->> 'category', 40);
  if jsonb_typeof(coalesce(p_recipe -> 'is_base', 'false'::jsonb)) <> 'boolean' then
    raise exception 'invalid_recipe' using errcode = '22023';
  end if;

  if jsonb_typeof(p_recipe -> 'servings') is distinct from 'number'
     or (p_recipe ->> 'servings')::numeric <= 0 then
    raise exception 'invalid_servings' using errcode = '22023';
  end if;
  v_servings := private.json_quantity(p_recipe -> 'servings', 100000);
  if v_servings is null then
    raise exception 'invalid_servings' using errcode = '22023';
  end if;
  v_yield := private.json_quantity(p_recipe -> 'yield_quantity', 999999);
  v_yield_unit := nullif(p_recipe ->> 'yield_unit_id', '')::uuid;
  if (v_yield is null) <> (v_yield_unit is null) or (v_yield_unit is not null and not exists (
      select 1 from public.units where id = v_yield_unit and restaurant_id = p_restaurant_id)) then
    raise exception 'invalid_unit' using errcode = '22023';
  end if;

  if jsonb_typeof(coalesce(p_recipe -> 'ingredients', '[]'::jsonb)) <> 'array'
     or jsonb_typeof(coalesce(p_recipe -> 'steps', '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p_recipe -> 'ingredients', '[]'::jsonb)) > 100
     or jsonb_array_length(coalesce(p_recipe -> 'steps', '[]'::jsonb)) > 60 then
    raise exception 'invalid_recipe' using errcode = '22023';
  end if;

  -- Recipe row first (new recipes), then the version, its lines and steps.
  if r.id is null then
    insert into public.recipes (id, restaurant_id, name, category, is_base, created_by)
    values (p_recipe_id, p_restaurant_id, v_name, v_category,
            coalesce((p_recipe ->> 'is_base')::boolean, false), auth.uid())
    returning * into r;
  end if;
  v_version := r.current_version + 1;

  insert into public.recipe_versions
    (id, restaurant_id, recipe_id, version, description, servings, yield_quantity, yield_unit_id,
     prep_minutes, cook_minutes, equipment, storage, notes, request_hash, created_by)
  values
    (p_version_id, p_restaurant_id, r.id, v_version,
     private.clean_text(p_recipe ->> 'description', 2000), v_servings, v_yield, v_yield_unit,
     private.json_minutes(p_recipe -> 'prep_minutes'), private.json_minutes(p_recipe -> 'cook_minutes'),
     private.clean_text(p_recipe ->> 'equipment', 1000), private.clean_text(p_recipe ->> 'storage', 1000),
     private.clean_text(p_recipe ->> 'notes', 2000), v_hash, auth.uid());

  for v_item in select value from jsonb_array_elements(coalesce(p_recipe -> 'ingredients', '[]'::jsonb)) loop
    v_pos := v_pos + 1;
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'invalid_ingredient' using errcode = '22023';
    end if;
    v_kind := v_item ->> 'kind';
    v_product := null;
    v_sub := null;
    if v_kind = 'product' then
      v_product := nullif(v_item ->> 'product_id', '')::uuid;
      if not exists (select 1 from public.products
                     where id = v_product and restaurant_id = p_restaurant_id and archived_at is null) then
        raise exception 'invalid_product' using errcode = '22023';
      end if;
    elsif v_kind = 'subrecipe' then
      v_sub := nullif(v_item ->> 'subrecipe_id', '')::uuid;
      if v_sub = r.id then
        raise exception 'recipe_cycle' using errcode = '22023';
      end if;
      if not exists (select 1 from public.recipes
                     where id = v_sub and restaurant_id = p_restaurant_id and archived_at is null
                       and current_version_id is not null) then
        raise exception 'invalid_subrecipe' using errcode = '22023';
      end if;
      v_subs := v_subs || v_sub;
    elsif v_kind = 'text' then
      if char_length(coalesce(btrim(v_item ->> 'name'), '')) not between 1 and 120 then
        raise exception 'invalid_ingredient' using errcode = '22023';
      end if;
    else
      raise exception 'invalid_ingredient' using errcode = '22023';
    end if;
    v_qty := private.json_quantity(v_item -> 'quantity', 999999);
    v_unit := nullif(v_item ->> 'unit_id', '')::uuid;
    if (v_qty is not null and v_unit is null) or (v_unit is not null and not exists (
        select 1 from public.units where id = v_unit and restaurant_id = p_restaurant_id)) then
      raise exception 'invalid_unit' using errcode = '22023';
    end if;
    insert into public.recipe_ingredients
      (restaurant_id, version_id, position, kind, product_id, subrecipe_id, name, quantity, unit_id, note)
    values
      (p_restaurant_id, p_version_id, v_pos, v_kind, v_product, v_sub,
       case when v_kind = 'text' then btrim(v_item ->> 'name') end, v_qty,
       case when v_qty is not null or v_kind <> 'text' then v_unit end,
       private.clean_text(v_item ->> 'note', 200));
  end loop;

  -- No loops: no sub-recipe may lead back to this recipe through the current versions.
  if cardinality(v_subs) > 0 and exists (
    with recursive reach(id) as (
      select unnest(v_subs)
      union
      select i.subrecipe_id
      from reach
      join public.recipes rr on rr.id = reach.id
      join public.recipe_ingredients i on i.version_id = rr.current_version_id
      where i.subrecipe_id is not null
    )
    select 1 from reach where id = r.id
  ) then
    raise exception 'recipe_cycle' using errcode = '22023';
  end if;

  v_pos := 0;
  for v_item in select value from jsonb_array_elements(coalesce(p_recipe -> 'steps', '[]'::jsonb)) loop
    v_pos := v_pos + 1;
    if jsonb_typeof(v_item) <> 'object'
       or char_length(coalesce(btrim(v_item ->> 'body'), '')) not between 1 and 1000 then
      raise exception 'invalid_step' using errcode = '22023';
    end if;
    insert into public.recipe_steps (restaurant_id, version_id, position, body, minutes)
    values (p_restaurant_id, p_version_id, v_pos, btrim(v_item ->> 'body'),
            private.json_minutes(v_item -> 'minutes'));
  end loop;

  update public.recipes set
    name = v_name,
    category = v_category,
    is_base = coalesce((p_recipe ->> 'is_base')::boolean, false),
    current_version_id = p_version_id,
    current_version = v_version
  where id = r.id;
  perform private.audit(p_restaurant_id, 'recipes.saved', 'recipe', r.id,
    jsonb_build_object('version', v_version));
  return v_version;
end;
$$;

-- A lead reviews the allergens of the CURRENT version (an older one is history). p_basis is the
-- suggestion the reviewer saw (computed from the ingredients), kept to warn when it changes.
-- Groups left out or "pending" stay pending. Re-reviewing replaces the review (new date).
create or replace function public.review_recipe_allergens(
  p_version_id uuid,
  p_operation_id uuid,
  p_expected_review integer,
  p_statuses jsonb,
  p_notes text,
  p_basis jsonb
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.recipe_versions;
  v_current uuid;
  v_clean jsonb := '{}'::jsonb;
  v_key text;
  v_value text;
  v_hash text;
begin
  select * into v from public.recipe_versions where id = p_version_id for update;
  if v.id is null or not private.is_member(v.restaurant_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform private.require_role(v.restaurant_id, array['admin', 'head_chef']);
  if p_operation_id is null then
    raise exception 'id_required' using errcode = '22023';
  end if;
  v_hash := encode(sha256(convert_to(jsonb_build_object(
    'expected', p_expected_review, 'statuses', p_statuses, 'notes', p_notes,
    'basis', p_basis)::text, 'UTF8')), 'hex');
  -- The last review, retried: already applied.
  if v.allergen_review_op = p_operation_id then
    if v.allergen_review_hash = v_hash and v.allergens_reviewed_by is not distinct from auth.uid() then
      return v.allergen_review_count;
    end if;
    raise exception 'operation_conflict' using errcode = '22023';
  end if;
  -- Someone reviewed since this form was opened (or an old request arrives late): never overwrite.
  if p_expected_review is distinct from v.allergen_review_count then
    raise exception 'stale_version' using errcode = '40001';
  end if;
  select current_version_id into v_current from public.recipes where id = v.recipe_id;
  if v_current is distinct from v.id then
    raise exception 'stale_version' using errcode = '40001';
  end if;
  if p_statuses is null or jsonb_typeof(p_statuses) <> 'object'
     or (p_basis is not null and jsonb_typeof(p_basis) <> 'object')
     or octet_length(coalesce(p_basis::text, '')) > 2000 then
    raise exception 'invalid_allergens' using errcode = '22023';
  end if;
  for v_key, v_value in select key, value from jsonb_each_text(p_statuses) loop
    if v_key not in ('gluten', 'crustaceans', 'eggs', 'fish', 'peanuts', 'soybeans', 'milk',
                     'nuts', 'celery', 'mustard', 'sesame', 'sulphites', 'lupin', 'molluscs') then
      raise exception 'invalid_allergen' using errcode = '22023';
    end if;
    if v_value is null or v_value not in ('contains', 'may_contain', 'free', 'pending') then
      raise exception 'invalid_allergen_status' using errcode = '22023';
    end if;
    if v_value <> 'pending' then
      v_clean := v_clean || jsonb_build_object(v_key, v_value);
    end if;
  end loop;

  delete from public.recipe_version_allergens where version_id = v.id;
  insert into public.recipe_version_allergens (restaurant_id, version_id, allergen, status)
  select v.restaurant_id, v.id, key, value from jsonb_each_text(v_clean);
  update public.recipe_versions set
    allergens_reviewed_by = auth.uid(),
    allergens_reviewed_at = now(),
    allergen_notes = private.clean_text(p_notes, 500),
    allergen_basis = p_basis,
    allergen_review_count = v.allergen_review_count + 1,
    allergen_review_op = p_operation_id,
    allergen_review_hash = v_hash
  where id = v.id;
  perform private.audit(v.restaurant_id, 'recipes.allergens_reviewed', 'recipe', v.recipe_id,
    jsonb_build_object('version', v.version, 'statuses', v_clean));
  return v.allergen_review_count + 1;
end;
$$;

-- Leads archive (hide) or restore a recipe. History and other recipes' references are kept.
create or replace function public.set_recipe_archived(p_recipe_id uuid, p_archived boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.recipes;
begin
  select * into r from public.recipes where id = p_recipe_id for update;
  if r.id is null or not private.is_member(r.restaurant_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform private.require_role(r.restaurant_id, array['admin', 'head_chef']);
  if coalesce(p_archived, false) = (r.archived_at is not null) then
    return;
  end if;
  if not coalesce(p_archived, false) and exists (
    select 1 from public.recipes
    where restaurant_id = r.restaurant_id and archived_at is null and id <> r.id
      and lower(btrim(name)) = lower(btrim(r.name))) then
    raise exception 'duplicate_name' using errcode = '23505';
  end if;
  update public.recipes
    set archived_at = case when p_archived then now() end
  where id = r.id;
  perform private.audit(r.restaurant_id,
    case when p_archived then 'recipes.archived' else 'recipes.restored' end, 'recipe', r.id, '{}'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------
-- Function privileges
-- ---------------------------------------------------------------------------

revoke execute on function
  private.clean_text(text, integer),
  private.json_minutes(jsonb),
  private.json_quantity(jsonb, numeric)
  from public, anon, authenticated;

revoke execute on function public.recipe_allergen_graph(uuid) from public, anon;
grant execute on function public.recipe_allergen_graph(uuid) to authenticated;

revoke execute on function
  public.save_recipe(uuid, uuid, uuid, integer, jsonb),
  public.review_recipe_allergens(uuid, uuid, integer, jsonb, text, jsonb),
  public.set_recipe_archived(uuid, boolean)
  from public, anon;
grant execute on function
  public.save_recipe(uuid, uuid, uuid, integer, jsonb),
  public.review_recipe_allergens(uuid, uuid, integer, jsonb, text, jsonb),
  public.set_recipe_archived(uuid, boolean)
  to authenticated;
