-- KitchFlow — Migration 0002: inventory (phase 3).
--
-- Design (docs/DATABASE.md):
--   * Catalog tables (units, categories, locations, products) are written directly through RLS by
--     admins/head chefs. Composite foreign keys (restaurant_id, id) make it impossible for a row
--     of one restaurant to reference a row of another, whatever the client sends.
--   * Stock is NEVER written directly. Only RPCs change it, inside one transaction, locking the
--     affected rows and appending an immutable movement. Every call carries a client-generated
--     operation_id: retrying the same operation (flaky network, offline queue) never applies twice.
--   * Exact-mode status is DERIVED from quantities (view), so status and quantity cannot disagree.
--     Quick-mode status is an observation (sufficient / low / out / unknown) recorded with history.

-- ---------------------------------------------------------------------------
-- Catalog
-- ---------------------------------------------------------------------------

create table public.units (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  -- System units carry a code (translated in the UI); custom units only a name.
  code text check (code in ('kg', 'g', 'l', 'ml', 'unit', 'box', 'bag', 'bottle', 'pack', 'tray', 'can', 'jar')),
  name text not null check (char_length(btrim(name)) between 1 and 30),
  symbol text not null check (char_length(btrim(symbol)) between 1 and 12),
  -- Physical dimension. mass/volume convert through factor_to_si (g / ml); count-like never convert.
  dimension text not null check (dimension in ('mass', 'volume', 'count')),
  factor_to_si numeric(14, 6) check (factor_to_si > 0),
  allows_decimals boolean not null default true,
  sort_order integer not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  constraint units_tenant_key unique (restaurant_id, id),
  constraint units_code_unique unique (restaurant_id, code),
  constraint units_factor_matches_dimension check (
    (dimension = 'count') or factor_to_si is not null
  )
);

create table public.product_categories (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  sort_order integer not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  constraint categories_tenant_key unique (restaurant_id, id)
);
create unique index categories_name_unique on public.product_categories (restaurant_id, lower(name))
  where archived_at is null;

create table public.storage_locations (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  kind text not null default 'other'
    check (kind in ('cold_room', 'freezer', 'fridge', 'dry_store', 'prep', 'service', 'other')),
  sort_order integer not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  constraint locations_tenant_key unique (restaurant_id, id)
);
create unique index locations_name_unique on public.storage_locations (restaurant_id, lower(name))
  where archived_at is null;

create table public.products (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  description text check (char_length(description) <= 500),
  category_id uuid,
  tracking_mode text not null default 'quick' check (tracking_mode in ('quick', 'exact')),
  base_unit_id uuid not null,
  min_stock numeric(12, 3) check (min_stock >= 0),
  target_stock numeric(12, 3) check (target_stock >= 0),
  default_location_id uuid,
  purchase_unit_id uuid,
  -- How many base units one purchase unit contains (e.g. 1 box = 6 kg → 6).
  purchase_factor numeric(12, 3) check (purchase_factor > 0),
  notes text check (char_length(notes) <= 1000),
  -- Stock state (written only by RPCs; not granted to clients for UPDATE).
  quick_status text not null default 'unknown' check (quick_status in ('ok', 'low', 'out', 'unknown')),
  stock_version integer not null default 0,
  last_reviewed_at timestamptz,
  last_reviewed_by uuid references auth.users (id) on delete set null,
  archived_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  updated_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint products_tenant_key unique (restaurant_id, id),
  constraint products_category_fk foreign key (restaurant_id, category_id)
    references public.product_categories (restaurant_id, id),
  constraint products_base_unit_fk foreign key (restaurant_id, base_unit_id)
    references public.units (restaurant_id, id),
  constraint products_purchase_unit_fk foreign key (restaurant_id, purchase_unit_id)
    references public.units (restaurant_id, id),
  constraint products_default_location_fk foreign key (restaurant_id, default_location_id)
    references public.storage_locations (restaurant_id, id),
  constraint products_purchase_pair check ((purchase_unit_id is null) = (purchase_factor is null)),
  constraint products_target_above_min check (
    target_stock is null or min_stock is null or target_stock >= min_stock
  )
);
create unique index products_name_unique on public.products (restaurant_id, lower(name))
  where archived_at is null;
create index products_restaurant_idx on public.products (restaurant_id) where archived_at is null;

-- Exact-mode quantities per location. Rows are created on first movement.
create table public.inventory_balances (
  restaurant_id uuid not null,
  product_id uuid not null,
  location_id uuid not null,
  quantity numeric(12, 3) not null default 0 check (quantity >= 0),
  updated_at timestamptz not null default now(),
  primary key (product_id, location_id),
  constraint balances_product_fk foreign key (restaurant_id, product_id)
    references public.products (restaurant_id, id) on delete cascade,
  constraint balances_location_fk foreign key (restaurant_id, location_id)
    references public.storage_locations (restaurant_id, id)
);
create index balances_restaurant_idx on public.inventory_balances (restaurant_id);

-- Immutable audit trail of every stock change.
create table public.inventory_movements (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null,
  product_id uuid not null,
  movement_type text not null check (movement_type in (
    'quick_status', 'count', 'in', 'out', 'waste', 'adjustment', 'transfer', 'receipt'
  )),
  location_id uuid,
  to_location_id uuid,
  quantity numeric(12, 3) check (quantity >= 0),
  quantity_before numeric(12, 3),
  quantity_after numeric(12, 3),
  status_before text,
  status_after text,
  reason text check (char_length(reason) <= 300),
  operation_id uuid not null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint movements_product_fk foreign key (restaurant_id, product_id)
    references public.products (restaurant_id, id) on delete cascade,
  constraint movements_location_fk foreign key (restaurant_id, location_id)
    references public.storage_locations (restaurant_id, id),
  constraint movements_to_location_fk foreign key (restaurant_id, to_location_id)
    references public.storage_locations (restaurant_id, id),
  -- Idempotency: one operation id identifies exactly one movement per restaurant.
  constraint movements_operation_unique unique (restaurant_id, operation_id)
);
create index movements_product_idx on public.inventory_movements (product_id, created_at desc);
create index movements_restaurant_idx on public.inventory_movements (restaurant_id, created_at desc);

-- Per-user favourites (quick access in the list).
create table public.product_favorites (
  user_id uuid not null references auth.users (id) on delete cascade,
  restaurant_id uuid not null,
  product_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (user_id, product_id),
  constraint favorites_product_fk foreign key (restaurant_id, product_id)
    references public.products (restaurant_id, id) on delete cascade
);

create trigger products_touch before update on public.products
  for each row execute function private.touch_updated_at();

-- restaurant_id is immutable on catalog rows (a row can never be moved to another tenant).
create or replace function private.forbid_restaurant_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.restaurant_id is distinct from old.restaurant_id then
    raise exception 'restaurant_immutable' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger units_tenant_immutable before update on public.units
  for each row execute function private.forbid_restaurant_change();
create trigger categories_tenant_immutable before update on public.product_categories
  for each row execute function private.forbid_restaurant_change();
create trigger locations_tenant_immutable before update on public.storage_locations
  for each row execute function private.forbid_restaurant_change();
create trigger products_tenant_immutable before update on public.products
  for each row execute function private.forbid_restaurant_change();

-- Quantities, thresholds and history are stored in the base unit. Changing it after stock was
-- recorded would silently reinterpret them (10 kg → 10 g), so it is locked once history exists.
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
  ) then
    raise exception 'unit_locked' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger products_lock_base_unit before update of base_unit_id on public.products
  for each row execute function private.lock_base_unit();

-- ---------------------------------------------------------------------------
-- Derived stock view (security_invoker: the caller's RLS applies)
-- ---------------------------------------------------------------------------

create view public.product_stock
with (security_invoker = true)
as
select
  p.id as product_id,
  p.restaurant_id,
  p.tracking_mode,
  coalesce(b.total, 0)::numeric(12, 3) as quantity,
  case
    when p.tracking_mode = 'quick' then p.quick_status
    when b.total is null and p.last_reviewed_at is null then 'unknown'
    when coalesce(b.total, 0) <= 0 then 'out'
    when p.min_stock is not null and coalesce(b.total, 0) <= p.min_stock then 'low'
    else 'ok'
  end as status,
  p.stock_version,
  p.last_reviewed_at,
  p.last_reviewed_by
from public.products p
left join (
  select product_id, sum(quantity) as total
  from public.inventory_balances
  group by product_id
) b on b.product_id = p.id;

-- ---------------------------------------------------------------------------
-- Defaults seeded for every restaurant (in its language; all editable)
-- ---------------------------------------------------------------------------

create or replace function private.seed_inventory_defaults(p_restaurant_id uuid, p_locale text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  it boolean := p_locale = 'it';
begin
  if exists (select 1 from public.units where restaurant_id = p_restaurant_id) then
    return; -- idempotent
  end if;

  insert into public.units (restaurant_id, code, name, symbol, dimension, factor_to_si, allows_decimals, sort_order) values
    (p_restaurant_id, 'kg', case when it then 'Chilogrammo' else 'Kilogramo' end, 'kg', 'mass', 1000, true, 10),
    (p_restaurant_id, 'g', case when it then 'Grammo' else 'Gramo' end, 'g', 'mass', 1, true, 20),
    (p_restaurant_id, 'l', case when it then 'Litro' else 'Litro' end, 'l', 'volume', 1000, true, 30),
    (p_restaurant_id, 'ml', case when it then 'Millilitro' else 'Mililitro' end, 'ml', 'volume', 1, true, 40),
    (p_restaurant_id, 'unit', case when it then 'Unità' else 'Unidad' end, case when it then 'pz' else 'ud' end, 'count', null, false, 50),
    (p_restaurant_id, 'box', case when it then 'Cassa' else 'Caja' end, case when it then 'cassa' else 'caja' end, 'count', null, true, 60),
    (p_restaurant_id, 'bag', case when it then 'Busta' else 'Bolsa' end, case when it then 'busta' else 'bolsa' end, 'count', null, true, 70),
    (p_restaurant_id, 'bottle', case when it then 'Bottiglia' else 'Botella' end, case when it then 'bott.' else 'bot.' end, 'count', null, true, 80),
    (p_restaurant_id, 'pack', case when it then 'Confezione' else 'Paquete' end, case when it then 'conf.' else 'paq.' end, 'count', null, true, 90),
    (p_restaurant_id, 'tray', case when it then 'Vaschetta' else 'Bandeja' end, case when it then 'vasch.' else 'band.' end, 'count', null, true, 100),
    (p_restaurant_id, 'can', case when it then 'Lattina' else 'Lata' end, case when it then 'latt.' else 'lata' end, 'count', null, true, 110),
    (p_restaurant_id, 'jar', case when it then 'Barattolo' else 'Bote' end, case when it then 'bar.' else 'bote' end, 'count', null, true, 120);

  insert into public.product_categories (restaurant_id, name, sort_order)
  select p_restaurant_id, n, ord * 10
  from unnest(
    case when it then array[
      'Carni', 'Pesce e frutti di mare', 'Verdure', 'Frutta', 'Latticini', 'Uova', 'Pasta', 'Riso',
      'Farine', 'Spezie', 'Conserve', 'Surgelati', 'Salse', 'Preparazioni', 'Oli', 'Prodotti secchi',
      'Prodotti per la pulizia', 'Altro']
    else array[
      'Carnes', 'Pescados y mariscos', 'Verduras', 'Frutas', 'Lácteos', 'Huevos', 'Pastas', 'Arroces',
      'Harinas', 'Especias', 'Conservas', 'Congelados', 'Salsas', 'Elaboraciones', 'Aceites',
      'Productos secos', 'Productos de limpieza', 'Otros']
    end
  ) with ordinality as t(n, ord);

  insert into public.storage_locations (restaurant_id, name, kind, sort_order) values
    (p_restaurant_id, case when it then 'Cella frigorifera' else 'Cámara frigorífica' end, 'cold_room', 10),
    (p_restaurant_id, case when it then 'Congelatore' else 'Congelador' end, 'freezer', 20),
    (p_restaurant_id, case when it then 'Frigorifero' else 'Nevera' end, 'fridge', 30),
    (p_restaurant_id, case when it then 'Magazzino secco' else 'Almacén seco' end, 'dry_store', 40),
    (p_restaurant_id, case when it then 'Zona preparazione' else 'Zona de preparación' end, 'prep', 50),
    (p_restaurant_id, case when it then 'Zona servizio' else 'Zona de servicio' end, 'service', 60);
end;
$$;

-- Seed existing restaurants, then hook into restaurant creation.
select private.seed_inventory_defaults(id, default_locale) from public.restaurants;

create or replace function private.seed_new_restaurant()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.seed_inventory_defaults(new.id, new.default_locale);
  return new;
end;
$$;
create trigger restaurants_seed_defaults after insert on public.restaurants
  for each row execute function private.seed_new_restaurant();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.units enable row level security;
alter table public.product_categories enable row level security;
alter table public.storage_locations enable row level security;
alter table public.products enable row level security;
alter table public.inventory_balances enable row level security;
alter table public.inventory_movements enable row level security;
alter table public.product_favorites enable row level security;

revoke all on public.units, public.product_categories, public.storage_locations, public.products,
  public.inventory_balances, public.inventory_movements, public.product_favorites,
  public.product_stock
  from anon, authenticated;

-- Catalog: every member reads; admins and head chefs write. No DELETE (archive instead).
grant select on public.units, public.product_categories, public.storage_locations to authenticated;
grant insert (restaurant_id, code, name, symbol, dimension, factor_to_si, allows_decimals, sort_order)
  on public.units to authenticated;
grant update (name, symbol, allows_decimals, sort_order, archived_at) on public.units to authenticated;
grant insert (restaurant_id, name, sort_order) on public.product_categories to authenticated;
grant update (name, sort_order, archived_at) on public.product_categories to authenticated;
grant insert (restaurant_id, name, kind, sort_order) on public.storage_locations to authenticated;
grant update (name, kind, sort_order, archived_at) on public.storage_locations to authenticated;

create policy units_select on public.units for select to authenticated
  using ((select private.is_member(restaurant_id)));
create policy units_insert on public.units for insert to authenticated
  with check ((select private.has_role(restaurant_id, array['admin', 'head_chef'])) and code is null);
create policy units_update on public.units for update to authenticated
  using ((select private.has_role(restaurant_id, array['admin', 'head_chef'])))
  with check ((select private.has_role(restaurant_id, array['admin', 'head_chef'])));

create policy categories_select on public.product_categories for select to authenticated
  using ((select private.is_member(restaurant_id)));
create policy categories_insert on public.product_categories for insert to authenticated
  with check ((select private.has_role(restaurant_id, array['admin', 'head_chef'])));
create policy categories_update on public.product_categories for update to authenticated
  using ((select private.has_role(restaurant_id, array['admin', 'head_chef'])))
  with check ((select private.has_role(restaurant_id, array['admin', 'head_chef'])));

create policy locations_select on public.storage_locations for select to authenticated
  using ((select private.is_member(restaurant_id)));
create policy locations_insert on public.storage_locations for insert to authenticated
  with check ((select private.has_role(restaurant_id, array['admin', 'head_chef'])));
create policy locations_update on public.storage_locations for update to authenticated
  using ((select private.has_role(restaurant_id, array['admin', 'head_chef'])))
  with check ((select private.has_role(restaurant_id, array['admin', 'head_chef'])));

-- Products: definition columns only; stock columns change exclusively through RPCs.
grant select on public.products to authenticated;
grant insert (restaurant_id, name, description, category_id, tracking_mode, base_unit_id, min_stock,
  target_stock, default_location_id, purchase_unit_id, purchase_factor, notes)
  on public.products to authenticated;
grant update (name, description, category_id, tracking_mode, base_unit_id, min_stock, target_stock,
  default_location_id, purchase_unit_id, purchase_factor, notes, archived_at)
  on public.products to authenticated;

create policy products_select on public.products for select to authenticated
  using ((select private.is_member(restaurant_id)));
create policy products_insert on public.products for insert to authenticated
  with check ((select private.has_role(restaurant_id, array['admin', 'head_chef'])));
create policy products_update on public.products for update to authenticated
  using ((select private.has_role(restaurant_id, array['admin', 'head_chef'])))
  with check ((select private.has_role(restaurant_id, array['admin', 'head_chef'])));

-- Stamp who created/edited a product (never trusted from the client).
create or replace function private.stamp_product_actor()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
  end if;
  new.updated_by := auth.uid();
  return new;
end;
$$;
create trigger products_stamp_actor before insert or update on public.products
  for each row execute function private.stamp_product_actor();

-- Stock: read-only for members.
grant select on public.inventory_balances, public.inventory_movements, public.product_stock to authenticated;
create policy balances_select on public.inventory_balances for select to authenticated
  using ((select private.is_member(restaurant_id)));
create policy movements_select on public.inventory_movements for select to authenticated
  using ((select private.is_member(restaurant_id)));

-- Favourites: each user manages their own, only for products of restaurants they belong to.
grant select, insert, delete on public.product_favorites to authenticated;
create policy favorites_select on public.product_favorites for select to authenticated
  using (user_id = (select auth.uid()));
create policy favorites_insert on public.product_favorites for insert to authenticated
  with check (user_id = (select auth.uid()) and (select private.is_member(restaurant_id)));
create policy favorites_delete on public.product_favorites for delete to authenticated
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Stock RPCs
-- ---------------------------------------------------------------------------

-- Locks a product the caller may operate on and returns it. Every member can record stock.
create or replace function private.lock_product_for_stock(p_product_id uuid)
returns public.products
language plpgsql
security definer
set search_path = ''
as $$
declare
  prod public.products;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  select * into prod from public.products where id = p_product_id for update;
  if prod.id is null or not private.is_member(prod.restaurant_id) then
    -- Same error whether it does not exist or belongs to another restaurant (no IDOR oracle).
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if prod.archived_at is not null then
    raise exception 'product_archived' using errcode = '22023';
  end if;
  return prod;
end;
$$;

create or replace function private.stock_result(p_product_id uuid, p_replayed boolean)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'product_id', s.product_id,
    'status', s.status,
    'quantity', s.quantity,
    'stock_version', s.stock_version,
    'replayed', p_replayed
  )
  from public.product_stock s where s.product_id = p_product_id;
$$;

-- Quick mode: record an observation (ok / low / out / unknown).
-- p_expected_version is optional: pass it to get a 'conflict' instead of overwriting a newer change.
create or replace function public.set_quick_status(
  p_product_id uuid,
  p_status text,
  p_operation_id uuid,
  p_expected_version integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  prod public.products;
  prior public.inventory_movements;
begin
  if p_status not in ('ok', 'low', 'out', 'unknown') then
    raise exception 'invalid_status' using errcode = '22023';
  end if;
  if p_operation_id is null then
    raise exception 'operation_id_required' using errcode = '22023';
  end if;
  prod := private.lock_product_for_stock(p_product_id);
  if prod.tracking_mode <> 'quick' then
    raise exception 'wrong_tracking_mode' using errcode = '22023';
  end if;
  select * into prior from public.inventory_movements
    where restaurant_id = prod.restaurant_id and operation_id = p_operation_id;
  if prior.id is not null then
    -- A retry must be the SAME operation; reusing an id for different data is refused, never
    -- silently reported as saved.
    if prior.product_id <> prod.id or prior.movement_type <> 'quick_status'
       or prior.status_after is distinct from p_status then
      raise exception 'operation_conflict' using errcode = '22023';
    end if;
    return private.stock_result(prod.id, true);
  end if;
  if p_expected_version is not null and p_expected_version <> prod.stock_version then
    return private.stock_result(prod.id, false) || jsonb_build_object('conflict', true);
  end if;

  update public.products
    set quick_status = p_status,
        stock_version = stock_version + 1,
        last_reviewed_at = now(),
        last_reviewed_by = auth.uid()
    where id = prod.id;
  insert into public.inventory_movements
    (restaurant_id, product_id, movement_type, status_before, status_after, operation_id, created_by)
  values
    (prod.restaurant_id, prod.id, 'quick_status', prod.quick_status, p_status, p_operation_id, auth.uid());
  return private.stock_result(prod.id, false);
end;
$$;

-- Exact mode: count (absolute), in / receipt (+), out / waste (−), adjustment (absolute, reason
-- required) and transfer (between locations). Applied atomically under row locks.
create or replace function public.record_stock_movement(
  p_product_id uuid,
  p_type text,
  p_quantity numeric,
  p_location_id uuid,
  p_operation_id uuid,
  p_reason text default null,
  p_to_location_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  prod public.products;
  loc_ok boolean;
  prior public.inventory_movements;
  before_qty numeric(12, 3);
  after_qty numeric(12, 3);
  dest_before numeric(12, 3);
  status_before text;
begin
  if p_type not in ('count', 'in', 'out', 'waste', 'adjustment', 'transfer', 'receipt') then
    raise exception 'invalid_type' using errcode = '22023';
  end if;
  if p_operation_id is null then
    raise exception 'operation_id_required' using errcode = '22023';
  end if;
  -- More than 3 decimals would be rounded separately on each side of a transfer (creating or
  -- destroying stock), so it is refused instead of rounded.
  if p_quantity is null or p_quantity < 0 or p_quantity > 999999
     or p_quantity <> round(p_quantity, 3) then
    raise exception 'invalid_quantity' using errcode = '22023';
  end if;
  if p_type in ('in', 'out', 'waste', 'transfer', 'receipt') and p_quantity = 0 then
    raise exception 'invalid_quantity' using errcode = '22023';
  end if;
  if p_type = 'adjustment' and coalesce(btrim(p_reason), '') = '' then
    raise exception 'reason_required' using errcode = '22023';
  end if;

  prod := private.lock_product_for_stock(p_product_id);
  if prod.tracking_mode <> 'exact' then
    raise exception 'wrong_tracking_mode' using errcode = '22023';
  end if;

  select * into prior from public.inventory_movements
    where restaurant_id = prod.restaurant_id and operation_id = p_operation_id;
  if prior.id is not null then
    if prior.product_id <> prod.id or prior.movement_type <> p_type
       or prior.quantity is distinct from p_quantity
       or prior.location_id is distinct from p_location_id
       or prior.to_location_id is distinct from p_to_location_id then
      raise exception 'operation_conflict' using errcode = '22023';
    end if;
    return private.stock_result(prod.id, true);
  end if;

  -- Locations must belong to the product's restaurant and be active.
  select exists (
    select 1 from public.storage_locations
    where id = p_location_id and restaurant_id = prod.restaurant_id and archived_at is null
  ) into loc_ok;
  if not loc_ok then
    raise exception 'invalid_location' using errcode = '22023';
  end if;
  if p_type = 'transfer' then
    if p_to_location_id is null or p_to_location_id = p_location_id or not exists (
      select 1 from public.storage_locations
      where id = p_to_location_id and restaurant_id = prod.restaurant_id and archived_at is null
    ) then
      raise exception 'invalid_location' using errcode = '22023';
    end if;
  end if;

  select status into status_before from public.product_stock where product_id = prod.id;

  insert into public.inventory_balances (restaurant_id, product_id, location_id, quantity)
  values (prod.restaurant_id, prod.id, p_location_id, 0)
  on conflict (product_id, location_id) do nothing;
  select quantity into before_qty from public.inventory_balances
    where product_id = prod.id and location_id = p_location_id
    for update;

  after_qty := case
    when p_type in ('count', 'adjustment') then p_quantity
    when p_type in ('in', 'receipt') then before_qty + p_quantity
    else before_qty - p_quantity
  end;
  if after_qty < 0 then
    -- Never invent stock: the user is told to count instead.
    raise exception 'insufficient_stock' using errcode = '22023';
  end if;

  update public.inventory_balances
    set quantity = after_qty, updated_at = now()
    where product_id = prod.id and location_id = p_location_id;

  if p_type = 'transfer' then
    insert into public.inventory_balances (restaurant_id, product_id, location_id, quantity)
    values (prod.restaurant_id, prod.id, p_to_location_id, 0)
    on conflict (product_id, location_id) do nothing;
    select quantity into dest_before from public.inventory_balances
      where product_id = prod.id and location_id = p_to_location_id
      for update;
    update public.inventory_balances
      set quantity = dest_before + p_quantity, updated_at = now()
      where product_id = prod.id and location_id = p_to_location_id;
  end if;

  update public.products
    set stock_version = stock_version + 1,
        last_reviewed_at = case when p_type in ('count', 'adjustment') then now() else last_reviewed_at end,
        last_reviewed_by = case when p_type in ('count', 'adjustment') then auth.uid() else last_reviewed_by end
    where id = prod.id;

  insert into public.inventory_movements
    (restaurant_id, product_id, movement_type, location_id, to_location_id, quantity,
     quantity_before, quantity_after, status_before, status_after, reason, operation_id, created_by)
  values
    (prod.restaurant_id, prod.id, p_type, p_location_id, p_to_location_id, p_quantity,
     before_qty, after_qty, status_before,
     (select status from public.product_stock where product_id = prod.id),
     nullif(btrim(p_reason), ''), p_operation_id, auth.uid());

  return private.stock_result(prod.id, false);
end;
$$;

-- Switching a product between quick and exact mode is a definition change by leads; quantities
-- are kept (history is immutable). Nothing else to do: status derivation follows tracking_mode.

-- ---------------------------------------------------------------------------
-- Function privileges
-- ---------------------------------------------------------------------------

revoke execute on function
  private.forbid_restaurant_change(),
  private.lock_base_unit(),
  private.seed_inventory_defaults(uuid, text),
  private.seed_new_restaurant(),
  private.stamp_product_actor(),
  private.lock_product_for_stock(uuid),
  private.stock_result(uuid, boolean)
  from public, anon, authenticated;

revoke execute on function
  public.set_quick_status(uuid, text, uuid, integer),
  public.record_stock_movement(uuid, text, numeric, uuid, uuid, text, uuid)
  from public, anon;
grant execute on function
  public.set_quick_status(uuid, text, uuid, integer),
  public.record_stock_movement(uuid, text, numeric, uuid, uuid, text, uuid)
  to authenticated;
