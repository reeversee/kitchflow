-- Phase 6b — food safety: expiry dates / lots (FEFO) and allergens.
--
-- Principles (master spec §17, §21):
--   * The app never invents safe shelf lives: every date is entered by a person. Anyone may make a
--     date stricter (earlier); only admin/head chef may extend it or change its type, always with a
--     reason, and every change is kept in the lot's history and the audit log.
--   * "Caducidad" (use_by: unsafe after the date) and "consumo preferente" (best_before: quality)
--     are different and stored as such.
--   * History is never deleted automatically: finished lots stay as consumed/withdrawn.
--   * Allergens: the 14 EU groups (Regulation (EU) No 1169/2011, Annex II). A missing entry means
--     "pending verification", never "free". "Free" exists only as an explicit, verified answer
--     given by a lead, with who verified and when.
--   * All writes go through SECURITY DEFINER RPCs (clients only read).

-- ---------------------------------------------------------------------------
-- Lots
-- ---------------------------------------------------------------------------

create table public.product_lots (
  -- Chosen by the client so that a retried creation (lost response) cannot duplicate the lot.
  id uuid primary key,
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  -- An inventory product, or an in-house preparation (free name until recipes exist).
  kind text not null check (kind in ('product', 'preparation')),
  product_id uuid,
  item_name text check (char_length(btrim(item_name)) between 2 and 80),
  lot_code text check (char_length(btrim(lot_code)) between 1 and 60),
  supplier_id uuid,
  received_on date,
  produced_on date,
  opened_on date,
  expiry_date date not null,
  date_type text not null check (date_type in ('use_by', 'best_before')),
  quantity numeric(12, 3) check (quantity > 0 and quantity <= 999999),
  unit_id uuid,
  location_id uuid,
  notes text check (char_length(notes) <= 500),
  status text not null default 'active' check (status in ('active', 'consumed', 'withdrawn')),
  finished_at timestamptz,
  finished_by uuid references auth.users (id) on delete set null,
  withdrawal_reason text check (withdrawal_reason in ('expired', 'spoiled', 'recall', 'damaged', 'other')),
  request_hash text not null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint product_lots_tenant_key unique (restaurant_id, id),
  constraint product_lots_product_fk foreign key (restaurant_id, product_id)
    references public.products (restaurant_id, id),
  constraint product_lots_supplier_fk foreign key (restaurant_id, supplier_id)
    references public.suppliers (restaurant_id, id),
  constraint product_lots_unit_fk foreign key (restaurant_id, unit_id)
    references public.units (restaurant_id, id),
  constraint product_lots_location_fk foreign key (restaurant_id, location_id)
    references public.storage_locations (restaurant_id, id),
  constraint product_lots_subject check (
    (kind = 'product' and product_id is not null and item_name is null)
    or (kind = 'preparation' and product_id is null and item_name is not null)
  ),
  constraint product_lots_quantity_unit check (quantity is null or unit_id is not null),
  constraint product_lots_dates check (
    expiry_date >= coalesce(received_on, expiry_date)
    and expiry_date >= coalesce(produced_on, expiry_date)
    and coalesce(opened_on, expiry_date) >= coalesce(received_on, produced_on, opened_on, expiry_date)
  ),
  constraint product_lots_finished check ((status = 'active') = (finished_at is null)),
  constraint product_lots_withdrawal check ((status = 'withdrawn') = (withdrawal_reason is not null))
);
create index product_lots_active_idx on public.product_lots (restaurant_id, expiry_date)
  where status = 'active';
create index product_lots_restaurant_idx on public.product_lots (restaurant_id, created_at desc);
create index product_lots_product_idx on public.product_lots (product_id) where product_id is not null;

create trigger product_lots_touch before update on public.product_lots
  for each row execute function private.touch_updated_at();
create trigger product_lots_tenant_immutable before update on public.product_lots
  for each row execute function private.forbid_restaurant_change();

-- Immutable history of each lot. The id is the client's operation id (idempotent retries).
create table public.lot_events (
  id uuid primary key,
  restaurant_id uuid not null,
  lot_id uuid not null,
  kind text not null check (kind in ('created', 'opened', 'expiry_changed', 'consumed', 'withdrawn', 'reopened')),
  from_value text,
  to_value text,
  note text check (char_length(note) <= 500),
  -- Waste movement generated when a withdrawal also took the stock out of the inventory.
  movement_id uuid references public.inventory_movements (id),
  request_hash text not null,
  actor_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint lot_events_lot_fk foreign key (restaurant_id, lot_id)
    references public.product_lots (restaurant_id, id) on delete cascade
);
create index lot_events_lot_idx on public.lot_events (lot_id, created_at);

-- ---------------------------------------------------------------------------
-- Allergens
-- ---------------------------------------------------------------------------

-- One verification per product: who answered the 14 groups and when (replaced on each review).
create table public.product_allergen_profiles (
  product_id uuid primary key,
  restaurant_id uuid not null,
  verified_by uuid references auth.users (id) on delete set null,
  verified_at timestamptz not null default now(),
  notes text check (char_length(notes) <= 500),
  version integer not null default 1,
  constraint allergen_profiles_product_fk foreign key (restaurant_id, product_id)
    references public.products (restaurant_id, id) on delete cascade
);

-- Explicit answers only. A group without a row is "pending verification".
create table public.product_allergens (
  restaurant_id uuid not null,
  product_id uuid not null references public.product_allergen_profiles (product_id) on delete cascade,
  allergen text not null check (allergen in (
    'gluten', 'crustaceans', 'eggs', 'fish', 'peanuts', 'soybeans', 'milk',
    'nuts', 'celery', 'mustard', 'sesame', 'sulphites', 'lupin', 'molluscs'
  )),
  status text not null check (status in ('contains', 'may_contain', 'free')),
  primary key (product_id, allergen),
  constraint product_allergens_product_fk foreign key (restaurant_id, product_id)
    references public.products (restaurant_id, id) on delete cascade
);
create index product_allergens_restaurant_idx on public.product_allergens (restaurant_id, allergen);

-- ---------------------------------------------------------------------------
-- Row Level Security: members read; nobody writes directly.
-- ---------------------------------------------------------------------------

alter table public.product_lots enable row level security;
alter table public.lot_events enable row level security;
alter table public.product_allergen_profiles enable row level security;
alter table public.product_allergens enable row level security;

revoke all on public.product_lots, public.lot_events, public.product_allergen_profiles,
  public.product_allergens from anon, authenticated;
grant select on public.product_lots, public.lot_events, public.product_allergen_profiles,
  public.product_allergens to authenticated;

create policy product_lots_select on public.product_lots for select to authenticated
  using ((select private.is_member(restaurant_id)));
create policy lot_events_select on public.lot_events for select to authenticated
  using ((select private.is_member(restaurant_id)));
create policy allergen_profiles_select on public.product_allergen_profiles for select to authenticated
  using ((select private.is_member(restaurant_id)));
create policy product_allergens_select on public.product_allergens for select to authenticated
  using ((select private.is_member(restaurant_id)));

-- ---------------------------------------------------------------------------
-- Lot RPCs
-- ---------------------------------------------------------------------------

create or replace function private.lot_hash(p_payload jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(sha256(convert_to(p_payload::text, 'UTF8')), 'hex');
$$;

create or replace function public.create_lot(
  p_restaurant_id uuid,
  p_lot_id uuid,
  p_kind text,
  p_product_id uuid,
  p_item_name text,
  p_expiry_date date,
  p_date_type text,
  p_lot_code text default null,
  p_supplier_id uuid default null,
  p_received_on date default null,
  p_produced_on date default null,
  p_quantity numeric default null,
  p_unit_id uuid default null,
  p_location_id uuid default null,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  prod public.products;
  prior public.product_lots;
  v_unit uuid;
  v_today date;
  v_hash text;
begin
  if not private.is_member(p_restaurant_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_lot_id is null then
    raise exception 'lot_id_required' using errcode = '22023';
  end if;
  if p_kind is null or p_kind not in ('product', 'preparation') then
    raise exception 'invalid_kind' using errcode = '22023';
  end if;
  if p_kind = 'product' then
    select * into prod from public.products
      where id = p_product_id and restaurant_id = p_restaurant_id and archived_at is null;
    if prod.id is null then
      raise exception 'invalid_product' using errcode = '22023';
    end if;
  elsif char_length(coalesce(btrim(p_item_name), '')) not between 2 and 80 then
    raise exception 'invalid_name' using errcode = '22023';
  end if;
  if p_expiry_date is null then
    raise exception 'expiry_required' using errcode = '22023';
  end if;
  if p_date_type is null or p_date_type not in ('use_by', 'best_before') then
    raise exception 'invalid_date_type' using errcode = '22023';
  end if;
  if char_length(coalesce(p_lot_code, '')) > 60 or char_length(coalesce(p_notes, '')) > 500 then
    raise exception 'invalid_text' using errcode = '22023';
  end if;

  v_today := private.local_today(p_restaurant_id);
  if p_received_on > v_today or p_produced_on > v_today then
    raise exception 'invalid_date' using errcode = '22023';
  end if;
  if p_expiry_date < coalesce(p_received_on, p_expiry_date)
     or p_expiry_date < coalesce(p_produced_on, p_expiry_date) then
    raise exception 'expiry_before_start' using errcode = '22023';
  end if;

  if p_supplier_id is not null and not exists (
    select 1 from public.suppliers where id = p_supplier_id and restaurant_id = p_restaurant_id
  ) then
    raise exception 'invalid_supplier' using errcode = '22023';
  end if;
  if p_location_id is not null and not exists (
    select 1 from public.storage_locations
    where id = p_location_id and restaurant_id = p_restaurant_id and archived_at is null
  ) then
    raise exception 'invalid_location' using errcode = '22023';
  end if;

  if p_quantity is not null then
    if p_quantity <= 0 or p_quantity > 999999 or p_quantity <> round(p_quantity, 3) then
      raise exception 'invalid_quantity' using errcode = '22023';
    end if;
    -- Products are counted in their base unit (comparable with the inventory).
    v_unit := case when p_kind = 'product' then prod.base_unit_id else p_unit_id end;
    if not exists (
      select 1 from public.units
      where id = v_unit and restaurant_id = p_restaurant_id and archived_at is null
    ) then
      raise exception 'invalid_unit' using errcode = '22023';
    end if;
  end if;

  v_hash := private.lot_hash(jsonb_build_object(
    'restaurant', p_restaurant_id, 'kind', p_kind, 'product', p_product_id,
    'name', case when p_kind = 'preparation' then btrim(p_item_name) end,
    'expiry', p_expiry_date, 'type', p_date_type, 'code', nullif(btrim(p_lot_code), ''),
    'supplier', p_supplier_id, 'received', p_received_on, 'produced', p_produced_on,
    'quantity', p_quantity, 'unit', v_unit, 'location', p_location_id,
    'notes', nullif(btrim(p_notes), '')
  ));

  select * into prior from public.product_lots where id = p_lot_id;
  if prior.id is not null then
    if prior.restaurant_id <> p_restaurant_id or prior.created_by is distinct from auth.uid()
       or prior.request_hash <> v_hash then
      raise exception 'operation_conflict' using errcode = '22023';
    end if;
    return prior.id;
  end if;

  insert into public.product_lots
    (id, restaurant_id, kind, product_id, item_name, lot_code, supplier_id, received_on, produced_on,
     expiry_date, date_type, quantity, unit_id, location_id, notes, request_hash, created_by)
  values
    (p_lot_id, p_restaurant_id, p_kind, case when p_kind = 'product' then p_product_id end,
     case when p_kind = 'preparation' then btrim(p_item_name) end, nullif(btrim(p_lot_code), ''),
     p_supplier_id, p_received_on, p_produced_on, p_expiry_date, p_date_type, p_quantity, v_unit,
     p_location_id, nullif(btrim(p_notes), ''), v_hash, auth.uid());
  insert into public.lot_events (id, restaurant_id, lot_id, kind, to_value, request_hash, actor_id)
  values (gen_random_uuid(), p_restaurant_id, p_lot_id, 'created',
          p_expiry_date::text || ' ' || p_date_type, v_hash, auth.uid());
  return p_lot_id;
end;
$$;

-- Locks a lot of one of the caller's restaurants (same error whether missing or foreign).
create or replace function private.lock_lot(p_lot_id uuid, p_event_id uuid)
returns public.product_lots
language plpgsql
security definer
set search_path = ''
as $$
declare
  lot public.product_lots;
begin
  select * into lot from public.product_lots where id = p_lot_id for update;
  if lot.id is null or not private.is_member(lot.restaurant_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if p_event_id is null then
    raise exception 'event_id_required' using errcode = '22023';
  end if;
  return lot;
end;
$$;

-- True when this exact operation (same id, lot, actor, kind and content) was already applied;
-- operation_conflict when the id was used for anything else. Every successful lot operation
-- writes exactly one event carrying its operation id, so a late retry is never re-applied.
create or replace function private.lot_replayed(p_lot_id uuid, p_event_id uuid, p_kind text, p_hash text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  ev public.lot_events;
begin
  select * into ev from public.lot_events where id = p_event_id;
  if ev.id is null then
    return false;
  end if;
  if ev.lot_id <> p_lot_id or ev.actor_id is distinct from auth.uid() or ev.kind <> p_kind
     or ev.request_hash <> p_hash then
    raise exception 'operation_conflict' using errcode = '22023';
  end if;
  return true;
end;
$$;

-- Opening a container: records the date and, optionally, the (stricter) date that now applies.
-- Only a lead may set a later date than the current one.
create or replace function public.open_lot(
  p_lot_id uuid,
  p_event_id uuid,
  p_opened_on date,
  p_new_expiry date default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  l public.product_lots;
  v_hash text;
  v_expiry date;
begin
  l := private.lock_lot(p_lot_id, p_event_id);
  v_hash := private.lot_hash(jsonb_build_object('opened', p_opened_on, 'expiry', p_new_expiry));
  if private.lot_replayed(l.id, p_event_id, 'opened', v_hash) then
    return;
  end if;
  if l.status <> 'active' then
    raise exception 'lot_finished' using errcode = '22023';
  end if;
  if l.opened_on is not null then
    raise exception 'already_opened' using errcode = '22023';
  end if;
  if p_opened_on is null or p_opened_on > private.local_today(l.restaurant_id)
     or p_opened_on < coalesce(l.received_on, l.produced_on, p_opened_on) then
    raise exception 'invalid_date' using errcode = '22023';
  end if;
  v_expiry := coalesce(p_new_expiry, l.expiry_date);
  if v_expiry < p_opened_on then
    raise exception 'invalid_date' using errcode = '22023';
  end if;
  if v_expiry > l.expiry_date
     and not private.has_role(l.restaurant_id, array['admin', 'head_chef']) then
    raise exception 'extend_forbidden' using errcode = '42501';
  end if;

  update public.product_lots set opened_on = p_opened_on, expiry_date = v_expiry where id = l.id;
  insert into public.lot_events
    (id, restaurant_id, lot_id, kind, from_value, to_value, request_hash, actor_id)
  values
    (p_event_id, l.restaurant_id, l.id, 'opened', l.expiry_date::text, v_expiry::text,
     v_hash, auth.uid());
  if v_expiry <> l.expiry_date then
    perform private.audit(l.restaurant_id, 'lots.expiry_changed', 'product_lot', l.id,
      jsonb_build_object('from', l.expiry_date, 'to', v_expiry, 'on_open', true));
  end if;
end;
$$;

-- Correcting a date. Anyone may make it stricter (earlier, same type); extending it or changing
-- the type of date needs a lead. Always with a reason; always kept in the history.
create or replace function public.change_lot_expiry(
  p_lot_id uuid,
  p_event_id uuid,
  p_expiry_date date,
  p_date_type text,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  l public.product_lots;
  v_hash text;
begin
  l := private.lock_lot(p_lot_id, p_event_id);
  v_hash := private.lot_hash(
    jsonb_build_object('expiry', p_expiry_date, 'type', p_date_type, 'reason', btrim(p_reason)));
  if private.lot_replayed(l.id, p_event_id, 'expiry_changed', v_hash) then
    return;
  end if;
  if l.status <> 'active' then
    raise exception 'lot_finished' using errcode = '22023';
  end if;
  if p_expiry_date is null then
    raise exception 'expiry_required' using errcode = '22023';
  end if;
  if p_date_type is null or p_date_type not in ('use_by', 'best_before') then
    raise exception 'invalid_date_type' using errcode = '22023';
  end if;
  if char_length(coalesce(btrim(p_reason), '')) not between 3 and 300 then
    raise exception 'reason_required' using errcode = '22023';
  end if;
  if p_expiry_date = l.expiry_date and p_date_type = l.date_type then
    raise exception 'no_change' using errcode = '22023';
  end if;
  if p_expiry_date < coalesce(l.opened_on, l.received_on, l.produced_on, p_expiry_date)
     or p_expiry_date < coalesce(l.received_on, p_expiry_date)
     or p_expiry_date < coalesce(l.produced_on, p_expiry_date) then
    raise exception 'expiry_before_start' using errcode = '22023';
  end if;
  if (p_expiry_date > l.expiry_date or p_date_type <> l.date_type)
     and not private.has_role(l.restaurant_id, array['admin', 'head_chef']) then
    raise exception 'extend_forbidden' using errcode = '42501';
  end if;

  update public.product_lots set expiry_date = p_expiry_date, date_type = p_date_type
    where id = l.id;
  insert into public.lot_events
    (id, restaurant_id, lot_id, kind, from_value, to_value, note, request_hash, actor_id)
  values
    (p_event_id, l.restaurant_id, l.id, 'expiry_changed',
     l.expiry_date::text || ' ' || l.date_type, p_expiry_date::text || ' ' || p_date_type,
     btrim(p_reason), v_hash, auth.uid());
  perform private.audit(l.restaurant_id, 'lots.expiry_changed', 'product_lot', l.id,
    jsonb_build_object('from', l.expiry_date, 'from_type', l.date_type,
                       'to', p_expiry_date, 'to_type', p_date_type, 'reason', btrim(p_reason)));
end;
$$;

-- Finishing a lot: used up, or withdrawn (with the reason). A withdrawal of an inventory product
-- in exact mode can also take the quantity out of stock as waste, atomically.
create or replace function public.finish_lot(
  p_lot_id uuid,
  p_event_id uuid,
  p_outcome text,
  p_reason text default null,
  p_note text default null,
  p_waste_quantity numeric default null,
  p_waste_location_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  l public.product_lots;
  v_hash text;
  v_movement uuid;
  v_op uuid;
begin
  if p_outcome is null or p_outcome not in ('consumed', 'withdrawn') then
    raise exception 'invalid_outcome' using errcode = '22023';
  end if;
  l := private.lock_lot(p_lot_id, p_event_id);
  v_hash := private.lot_hash(jsonb_build_object('reason', p_reason, 'note', nullif(btrim(p_note), ''),
    'waste', p_waste_quantity, 'location', p_waste_location_id));
  if private.lot_replayed(l.id, p_event_id, p_outcome, v_hash) then
    return;
  end if;
  if l.status <> 'active' then
    raise exception 'lot_finished' using errcode = '22023';
  end if;
  if char_length(coalesce(p_note, '')) > 500 then
    raise exception 'invalid_text' using errcode = '22023';
  end if;
  if p_outcome = 'withdrawn' then
    if p_reason is null or p_reason not in ('expired', 'spoiled', 'recall', 'damaged', 'other') then
      raise exception 'reason_required' using errcode = '22023';
    end if;
    if p_reason = 'other' and coalesce(btrim(p_note), '') = '' then
      raise exception 'note_required' using errcode = '22023';
    end if;
  elsif p_reason is not null or p_waste_quantity is not null then
    raise exception 'invalid_outcome' using errcode = '22023';
  end if;

  if p_waste_quantity is not null then
    if l.kind <> 'product' then
      raise exception 'wrong_tracking_mode' using errcode = '22023';
    end if;
    -- The waste is taken out in the product's base unit; a lot quantity recorded in another unit
    -- (base unit changed since) must not be reinterpreted (2 kg → 2 g).
    if l.quantity is not null and l.unit_id is distinct from
        (select p.base_unit_id from public.products p where p.id = l.product_id) then
      raise exception 'unit_mismatch' using errcode = '22023';
    end if;
    -- Same validation, locking and history as any other stock movement. A fresh operation id is
    -- used for the movement: idempotency is already guaranteed by the lot event.
    v_op := gen_random_uuid();
    perform public.record_stock_movement(
      l.product_id, 'waste', p_waste_quantity, p_waste_location_id, v_op,
      left('lot ' || coalesce(l.lot_code, '') || ' · ' || p_reason, 300));
    select id into v_movement from public.inventory_movements
      where restaurant_id = l.restaurant_id and operation_id = v_op;
  end if;

  update public.product_lots set
    status = p_outcome,
    finished_at = now(),
    finished_by = auth.uid(),
    withdrawal_reason = case when p_outcome = 'withdrawn' then p_reason end
  where id = l.id;
  insert into public.lot_events
    (id, restaurant_id, lot_id, kind, to_value, note, movement_id, request_hash, actor_id)
  values
    (p_event_id, l.restaurant_id, l.id, p_outcome, p_reason, nullif(btrim(p_note), ''),
     v_movement, v_hash, auth.uid());
end;
$$;

-- Leads undo a mistaken "used up"/"withdrawn". Stock already taken out is not put back
-- automatically (that is a separate, visible inventory movement).
create or replace function public.reopen_lot(p_lot_id uuid, p_event_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  l public.product_lots;
  v_hash text;
begin
  l := private.lock_lot(p_lot_id, p_event_id);
  v_hash := private.lot_hash(jsonb_build_object('reason', btrim(p_reason)));
  if private.lot_replayed(l.id, p_event_id, 'reopened', v_hash) then
    return;
  end if;
  perform private.require_role(l.restaurant_id, array['admin', 'head_chef']);
  if l.status = 'active' then
    raise exception 'lot_active' using errcode = '22023';
  end if;
  if char_length(coalesce(btrim(p_reason), '')) not between 3 and 300 then
    raise exception 'reason_required' using errcode = '22023';
  end if;
  update public.product_lots set
    status = 'active', finished_at = null, finished_by = null, withdrawal_reason = null
  where id = l.id;
  insert into public.lot_events
    (id, restaurant_id, lot_id, kind, from_value, note, request_hash, actor_id)
  values
    (p_event_id, l.restaurant_id, l.id, 'reopened', l.status, btrim(p_reason),
     v_hash, auth.uid());
end;
$$;

-- ---------------------------------------------------------------------------
-- Allergen RPC
-- ---------------------------------------------------------------------------

-- A lead answers the 14 groups for a product (replaces the previous verification). Groups left
-- out, or sent as "pending", stay pending. p_expected_version protects against silently
-- overwriting a verification someone else saved meanwhile (null = none expected yet).
-- Returns the new version. Re-sending the same save (a retry) changes nothing; saving again with
-- the current version re-verifies (new date and verifier) even if the answers are unchanged.
create or replace function public.set_product_allergens(
  p_product_id uuid,
  p_statuses jsonb,
  p_notes text,
  p_expected_version integer
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  prod public.products;
  prof public.product_allergen_profiles;
  v_clean jsonb;
  v_current jsonb;
  v_key text;
  v_value text;
  v_version integer;
begin
  prod := private.lock_product_for_stock(p_product_id);
  perform private.require_role(prod.restaurant_id, array['admin', 'head_chef']);
  if p_statuses is null or jsonb_typeof(p_statuses) <> 'object' then
    raise exception 'invalid_allergens' using errcode = '22023';
  end if;
  if char_length(coalesce(p_notes, '')) > 500 then
    raise exception 'invalid_text' using errcode = '22023';
  end if;

  v_clean := '{}'::jsonb;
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

  select * into prof from public.product_allergen_profiles where product_id = prod.id for update;
  if p_expected_version is distinct from prof.version then
    -- A retry of the save that produced the current version (lost response) is not an error.
    select coalesce(jsonb_object_agg(allergen, status), '{}'::jsonb) into v_current
      from public.product_allergens where product_id = prod.id;
    if prof.product_id is not null and p_expected_version is not distinct from nullif(prof.version - 1, 0)
       and v_current = v_clean and prof.notes is not distinct from nullif(btrim(p_notes), '')
       and prof.verified_by is not distinct from auth.uid() then
      return prof.version;
    end if;
    raise exception 'stale_version' using errcode = '40001';
  end if;

  v_version := coalesce(prof.version, 0) + 1;
  insert into public.product_allergen_profiles (product_id, restaurant_id, verified_by, verified_at, notes, version)
  values (prod.id, prod.restaurant_id, auth.uid(), now(), nullif(btrim(p_notes), ''), v_version)
  on conflict (product_id) do update set
    verified_by = excluded.verified_by,
    verified_at = excluded.verified_at,
    notes = excluded.notes,
    version = excluded.version;
  delete from public.product_allergens where product_id = prod.id;
  insert into public.product_allergens (restaurant_id, product_id, allergen, status)
  select prod.restaurant_id, prod.id, key, value from jsonb_each_text(v_clean);

  perform private.audit(prod.restaurant_id, 'allergens.verified', 'product', prod.id,
    jsonb_build_object('statuses', v_clean, 'version', v_version));
  return v_version;
end;
$$;

-- Lot quantities are stored in the product's base unit too: lock it once a lot has a quantity
-- (same reason as stock history in 0002).
create or replace function private.lock_base_unit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.base_unit_id is distinct from old.base_unit_id and (
    exists (select 1 from public.inventory_movements where product_id = old.id)
    or exists (select 1 from public.inventory_balances where product_id = old.id)
    or exists (select 1 from public.product_lots where product_id = old.id and quantity is not null)
  ) then
    raise exception 'unit_locked' using errcode = '22023';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Function privileges
-- ---------------------------------------------------------------------------

revoke execute on function
  private.lot_hash(jsonb),
  private.lock_lot(uuid, uuid),
  private.lot_replayed(uuid, uuid, text, text)
  from public, anon, authenticated;

revoke execute on function
  public.create_lot(uuid, uuid, text, uuid, text, date, text, text, uuid, date, date, numeric, uuid, uuid, text),
  public.open_lot(uuid, uuid, date, date),
  public.change_lot_expiry(uuid, uuid, date, text, text),
  public.finish_lot(uuid, uuid, text, text, text, numeric, uuid),
  public.reopen_lot(uuid, uuid, text),
  public.set_product_allergens(uuid, jsonb, text, integer)
  from public, anon;
grant execute on function
  public.create_lot(uuid, uuid, text, uuid, text, date, text, text, uuid, date, date, numeric, uuid, uuid, text),
  public.open_lot(uuid, uuid, date, date),
  public.change_lot_expiry(uuid, uuid, date, text, text),
  public.finish_lot(uuid, uuid, text, text, text, numeric, uuid),
  public.reopen_lot(uuid, uuid, text),
  public.set_product_allergens(uuid, jsonb, text, integer)
  to authenticated;
