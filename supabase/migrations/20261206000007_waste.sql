-- Phase 7a — waste control (mermas).
--
-- A waste record says what was thrown away, how much (in a real unit), why, where and who
-- recorded it. When the product is tracked exactly, the same transaction takes the quantity out of
-- stock through record_stock_movement (never twice: the record id is the client's operation id).
-- Records are never edited or deleted: a mistaken one is voided with a reason (and its stock can
-- be put back), so statistics always reflect what really happened.
-- Reasons are configurable per restaurant; the eight defaults carry a code so lot withdrawals can
-- be filed under the right one.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.waste_reasons (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  code text check (code in (
    'expired', 'spoiled', 'prep_error', 'overproduction', 'damaged', 'returned', 'breakage', 'other'
  )),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  sort_order integer not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  constraint waste_reasons_tenant_key unique (restaurant_id, id),
  constraint waste_reasons_code_unique unique (restaurant_id, code)
);
create unique index waste_reasons_name_unique on public.waste_reasons (restaurant_id, lower(name))
  where archived_at is null;
create trigger waste_reasons_tenant_immutable before update on public.waste_reasons
  for each row execute function private.forbid_restaurant_change();

create table public.waste_records (
  id uuid primary key,
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  kind text not null check (kind in ('product', 'preparation')),
  product_id uuid,
  item_name text check (char_length(item_name) <= 80),
  lot_id uuid,
  quantity numeric(12, 3) not null check (quantity > 0 and quantity <= 999999),
  unit_id uuid not null,
  reason_id uuid not null,
  location_id uuid,
  occurred_on date not null,
  notes text check (char_length(notes) <= 500),
  movement_id uuid references public.inventory_movements (id),
  source text not null default 'manual' check (source in ('manual', 'lot_withdrawal')),
  voided_at timestamptz,
  voided_by uuid references auth.users (id) on delete set null,
  void_reason text check (char_length(void_reason) <= 300),
  restore_movement_id uuid references public.inventory_movements (id),
  request_hash text not null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint waste_records_tenant_key unique (restaurant_id, id),
  constraint waste_records_product_fk foreign key (restaurant_id, product_id)
    references public.products (restaurant_id, id) on delete cascade,
  constraint waste_records_unit_fk foreign key (restaurant_id, unit_id)
    references public.units (restaurant_id, id),
  constraint waste_records_reason_fk foreign key (restaurant_id, reason_id)
    references public.waste_reasons (restaurant_id, id),
  constraint waste_records_location_fk foreign key (restaurant_id, location_id)
    references public.storage_locations (restaurant_id, id),
  constraint waste_records_lot_fk foreign key (restaurant_id, lot_id)
    references public.product_lots (restaurant_id, id),
  constraint waste_records_subject check (
    (kind = 'product' and product_id is not null and item_name is null)
    or (kind = 'preparation' and product_id is null and char_length(btrim(item_name)) >= 2)
  ),
  constraint waste_records_stock_only_products check (movement_id is null or kind = 'product'),
  constraint waste_records_void check (
    (voided_at is null and voided_by is null and void_reason is null and restore_movement_id is null)
    or (voided_at is not null and char_length(btrim(void_reason)) >= 3)
  )
);
create index waste_records_restaurant_idx on public.waste_records (restaurant_id, occurred_on desc);
create index waste_records_product_idx on public.waste_records (product_id);
create trigger waste_records_tenant_immutable before update on public.waste_records
  for each row execute function private.forbid_restaurant_change();

-- ---------------------------------------------------------------------------
-- Default reasons (names in the restaurant's language; leads rename, add or archive them)
-- ---------------------------------------------------------------------------

create or replace function private.seed_waste_reasons(p_restaurant_id uuid, p_locale text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  it boolean := p_locale = 'it';
begin
  insert into public.waste_reasons (restaurant_id, code, name, sort_order) values
    (p_restaurant_id, 'expired', case when it then 'Scaduto' else 'Caducidad' end, 10),
    (p_restaurant_id, 'spoiled', case when it then 'Deterioramento' else 'Deterioro' end, 20),
    (p_restaurant_id, 'prep_error', case when it then 'Errore di preparazione' else 'Error de preparación' end, 30),
    (p_restaurant_id, 'overproduction', case when it then 'Sovrapproduzione' else 'Sobreproducción' end, 40),
    (p_restaurant_id, 'damaged', case when it then 'Prodotto danneggiato' else 'Producto dañado' end, 50),
    (p_restaurant_id, 'returned', case when it then 'Reso' else 'Devolución' end, 60),
    (p_restaurant_id, 'breakage', case when it then 'Rottura' else 'Rotura' end, 70),
    (p_restaurant_id, 'other', case when it then 'Altro' else 'Otros' end, 80)
  on conflict (restaurant_id, code) do nothing;
end;
$$;

select private.seed_waste_reasons(id, default_locale) from public.restaurants;

create or replace function private.seed_new_restaurant_waste()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.seed_waste_reasons(new.id, new.default_locale);
  return new;
end;
$$;
create trigger restaurants_seed_waste after insert on public.restaurants
  for each row execute function private.seed_new_restaurant_waste();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.waste_reasons enable row level security;
alter table public.waste_records enable row level security;

revoke all on public.waste_reasons, public.waste_records from anon, authenticated;
grant select on public.waste_reasons, public.waste_records to authenticated;
-- Leads manage the reason list (custom reasons never get a code). No DELETE: archive instead.
grant insert (restaurant_id, name, sort_order) on public.waste_reasons to authenticated;
grant update (name, sort_order, archived_at) on public.waste_reasons to authenticated;

create policy waste_reasons_select on public.waste_reasons for select to authenticated
  using ((select private.is_member(restaurant_id)));
create policy waste_reasons_insert on public.waste_reasons for insert to authenticated
  with check ((select private.has_role(restaurant_id, array['admin', 'head_chef'])) and code is null);
create policy waste_reasons_update on public.waste_reasons for update to authenticated
  using ((select private.has_role(restaurant_id, array['admin', 'head_chef'])))
  with check ((select private.has_role(restaurant_id, array['admin', 'head_chef'])));

-- Records: every member reads; writes only through the RPCs below.
create policy waste_records_select on public.waste_records for select to authenticated
  using ((select private.is_member(restaurant_id)));

-- ---------------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------------

-- Any member records waste. p_id is generated by the client: a retry of the same record returns
-- it unchanged (no second stock movement); the same id with other content is operation_conflict.
-- Products are recorded in their base unit (the stock unit); preparations in any active unit.
-- p_take_from_stock (exact-tracked products only) takes the quantity out of p_location_id.
create or replace function public.record_waste(
  p_restaurant_id uuid,
  p_id uuid,
  p_kind text,
  p_product_id uuid,
  p_item_name text,
  p_quantity numeric,
  p_unit_id uuid,
  p_reason_id uuid,
  p_location_id uuid,
  p_occurred_on date,
  p_notes text,
  p_lot_id uuid,
  p_take_from_stock boolean
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  prod public.products;
  reason public.waste_reasons;
  lot public.product_lots;
  prior public.waste_records;
  v_today date;
  v_hash text;
  v_unit uuid;
  v_notes text := nullif(btrim(p_notes), '');
  v_movement uuid;
  v_op uuid;
begin
  if not private.is_member(p_restaurant_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_id is null then
    raise exception 'id_required' using errcode = '22023';
  end if;

  v_hash := encode(sha256(convert_to(jsonb_build_object(
    'kind', p_kind, 'product', p_product_id, 'name', nullif(btrim(p_item_name), ''),
    'quantity', p_quantity, 'unit', p_unit_id, 'reason', p_reason_id, 'location', p_location_id,
    'on', p_occurred_on, 'notes', v_notes, 'lot', p_lot_id,
    'stock', coalesce(p_take_from_stock, false))::text, 'UTF8')), 'hex');
  select * into prior from public.waste_records where id = p_id;
  if prior.id is not null then
    if prior.restaurant_id = p_restaurant_id and prior.request_hash = v_hash
       and prior.created_by is not distinct from auth.uid() then
      return prior.id;
    end if;
    raise exception 'operation_conflict' using errcode = '22023';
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
    -- The stock unit: quantities of different products stay comparable with their history.
    if p_unit_id is distinct from prod.base_unit_id then
      raise exception 'invalid_unit' using errcode = '22023';
    end if;
  else
    if p_product_id is not null or char_length(coalesce(btrim(p_item_name), '')) not between 2 and 80 then
      raise exception 'invalid_name' using errcode = '22023';
    end if;
    if not exists (select 1 from public.units
                   where id = p_unit_id and restaurant_id = p_restaurant_id and archived_at is null) then
      raise exception 'invalid_unit' using errcode = '22023';
    end if;
  end if;
  v_unit := p_unit_id;

  if p_quantity is null or p_quantity <= 0 or p_quantity > 999999 or p_quantity <> round(p_quantity, 3) then
    raise exception 'invalid_quantity' using errcode = '22023';
  end if;

  select * into reason from public.waste_reasons
    where id = p_reason_id and restaurant_id = p_restaurant_id and archived_at is null;
  if reason.id is null then
    raise exception 'invalid_reason' using errcode = '22023';
  end if;
  if reason.code = 'other' and v_notes is null then
    raise exception 'note_required' using errcode = '22023';
  end if;
  if char_length(coalesce(v_notes, '')) > 500 then
    raise exception 'invalid_text' using errcode = '22023';
  end if;

  -- Recent days only: waste is recorded when it happens, not reconstructed months later.
  v_today := private.local_today(p_restaurant_id);
  if p_occurred_on is null or p_occurred_on > v_today or p_occurred_on < v_today - 30 then
    raise exception 'invalid_date' using errcode = '22023';
  end if;

  if p_location_id is not null and not exists (
    select 1 from public.storage_locations
    where id = p_location_id and restaurant_id = p_restaurant_id and archived_at is null
  ) then
    raise exception 'invalid_location' using errcode = '22023';
  end if;

  if p_lot_id is not null then
    select * into lot from public.product_lots
      where id = p_lot_id and restaurant_id = p_restaurant_id;
    if lot.id is null or lot.kind <> p_kind
       or (p_kind = 'product' and lot.product_id is distinct from p_product_id) then
      raise exception 'invalid_lot' using errcode = '22023';
    end if;
  end if;

  if coalesce(p_take_from_stock, false) then
    if p_kind <> 'product' then
      raise exception 'wrong_tracking_mode' using errcode = '22023';
    end if;
    if p_location_id is null then
      raise exception 'invalid_location' using errcode = '22023';
    end if;
    -- Same validation, locking and history as any other stock movement; a failure (quick
    -- tracking, not enough stock) rolls the whole record back.
    v_op := gen_random_uuid();
    perform public.record_stock_movement(
      p_product_id, 'waste', p_quantity, p_location_id, v_op, left(reason.name, 300));
    select id into v_movement from public.inventory_movements
      where restaurant_id = p_restaurant_id and operation_id = v_op;
  end if;

  insert into public.waste_records
    (id, restaurant_id, kind, product_id, item_name, lot_id, quantity, unit_id, reason_id,
     location_id, occurred_on, notes, movement_id, request_hash, created_by)
  values
    (p_id, p_restaurant_id, p_kind, case when p_kind = 'product' then p_product_id end,
     case when p_kind = 'preparation' then btrim(p_item_name) end, p_lot_id, p_quantity, v_unit,
     reason.id, p_location_id, p_occurred_on, v_notes, v_movement, v_hash, auth.uid());
  return p_id;
end;
$$;

-- A mistaken record is voided, never deleted: leads at any time, the author on the same day.
-- p_restore_stock puts back what the record took out of stock (a visible "in" movement).
-- Re-sending the same void is harmless.
create or replace function public.void_waste(p_id uuid, p_reason text, p_restore_stock boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  w public.waste_records;
  mv public.inventory_movements;
  v_reason text := btrim(p_reason);
  v_op uuid;
  v_restore uuid;
begin
  select * into w from public.waste_records where id = p_id for update;
  if w.id is null or not private.is_member(w.restaurant_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  -- coalesce: a deleted author (created_by NULL) must never make the check NULL (= not rejected).
  if not coalesce(
    private.has_role(w.restaurant_id, array['admin', 'head_chef'])
    or (w.created_by = auth.uid() and w.source = 'manual'
        and (select (w.created_at at time zone r.timezone)::date
             from public.restaurants r where r.id = w.restaurant_id)
            = private.local_today(w.restaurant_id)),
    false
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if char_length(coalesce(v_reason, '')) not between 3 and 300 then
    raise exception 'reason_required' using errcode = '22023';
  end if;
  if w.voided_at is not null then
    if w.voided_by is not distinct from auth.uid() and w.void_reason = v_reason
       and (w.restore_movement_id is not null) = coalesce(p_restore_stock, false) then
      return;
    end if;
    raise exception 'already_voided' using errcode = '22023';
  end if;

  if coalesce(p_restore_stock, false) then
    select * into mv from public.inventory_movements where id = w.movement_id;
    if mv.id is null then
      raise exception 'nothing_to_restore' using errcode = '22023';
    end if;
    v_op := gen_random_uuid();
    perform public.record_stock_movement(
      mv.product_id, 'in', mv.quantity, mv.location_id, v_op, left('↺ ' || v_reason, 300));
    select id into v_restore from public.inventory_movements
      where restaurant_id = w.restaurant_id and operation_id = v_op;
  end if;

  update public.waste_records set
    voided_at = now(), voided_by = auth.uid(), void_reason = v_reason, restore_movement_id = v_restore
  where id = w.id;
  perform private.audit(w.restaurant_id, 'waste.voided', 'waste_record', w.id,
    jsonb_build_object('reason', v_reason, 'stock_restored', v_restore is not null));
end;
$$;

-- A lot withdrawn with its stock taken out (finish_lot) is also waste: file it in the register
-- under the matching default reason, so statistics include it. Same transaction as the withdrawal.
create or replace function private.waste_from_lot_withdrawal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  lot public.product_lots;
  mv public.inventory_movements;
  v_reason uuid;
begin
  if new.kind <> 'withdrawn' or new.movement_id is null then
    return new;
  end if;
  select * into lot from public.product_lots where id = new.lot_id;
  select * into mv from public.inventory_movements where id = new.movement_id;
  select id into v_reason from public.waste_reasons
    where restaurant_id = new.restaurant_id
      and code = case new.to_value
        when 'expired' then 'expired' when 'spoiled' then 'spoiled' when 'damaged' then 'damaged'
        else 'other' end;
  if v_reason is null then
    -- Defaults are seeded for every restaurant; never lose the withdrawal because of this.
    perform private.seed_waste_reasons(new.restaurant_id,
      (select default_locale from public.restaurants where id = new.restaurant_id));
    select id into v_reason from public.waste_reasons
      where restaurant_id = new.restaurant_id and code = 'other';
  end if;
  insert into public.waste_records
    (id, restaurant_id, kind, product_id, lot_id, quantity, unit_id, reason_id, location_id,
     occurred_on, notes, movement_id, source, request_hash, created_by)
  values
    (gen_random_uuid(), new.restaurant_id, 'product', lot.product_id, lot.id, mv.quantity,
     (select base_unit_id from public.products where id = lot.product_id), v_reason,
     mv.location_id, private.local_today(new.restaurant_id),
     left(concat_ws(' · ', nullif(lot.lot_code, ''), case when new.to_value = 'recall' then (
       select case when r.default_locale = 'it' then 'Richiamo sanitario' else 'Alerta sanitaria' end
       from public.restaurants r where r.id = new.restaurant_id) end, new.note), 500),
     mv.id, 'lot_withdrawal', 'lot_event:' || new.id::text, new.actor_id);
  return new;
end;
$$;
create trigger lot_events_waste after insert on public.lot_events
  for each row execute function private.waste_from_lot_withdrawal();

-- ---------------------------------------------------------------------------
-- Function privileges
-- ---------------------------------------------------------------------------

revoke execute on function
  private.seed_waste_reasons(uuid, text),
  private.seed_new_restaurant_waste(),
  private.waste_from_lot_withdrawal()
  from public, anon, authenticated;

revoke execute on function
  public.record_waste(uuid, uuid, text, uuid, text, numeric, uuid, uuid, uuid, date, text, uuid, boolean),
  public.void_waste(uuid, text, boolean)
  from public, anon;
grant execute on function
  public.record_waste(uuid, uuid, text, uuid, text, numeric, uuid, uuid, uuid, date, text, uuid, boolean),
  public.void_waste(uuid, text, boolean)
  to authenticated;
