-- KitchFlow — Migration 0003: suppliers, purchase requirements, orders and receipts (phase 4).
--
-- How purchasing works in this kitchen (docs/PRODUCT.md): KitchFlow NEVER buys. Cooks flag stock,
-- KitchFlow keeps one open "need" per product, the head chef reviews/edits them grouped by
-- supplier, shares the text by WhatsApp/apps, then explicitly marks the order as placed. Receiving
-- goods updates the inventory atomically through the same stock RPCs (immutable movements).
--
-- Invariants enforced here:
--   * At most ONE open requirement (pending/reviewed) per product (unique partial index).
--   * No automatic requirement while enough goods are already ordered and not yet received
--     (outstanding order quantities are subtracted).
--   * Automatic needs follow the stock: created when a product becomes low/out, withdrawn when it
--     is back to ok (only untouched automatic ones; manual or reviewed needs are never removed).
--   * Orders, items and receipts are written only by RPCs that re-check role and tenant.

-- ---------------------------------------------------------------------------
-- Suppliers
-- ---------------------------------------------------------------------------

create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  contact_name text check (char_length(contact_name) <= 80),
  phone text check (phone ~ '^[+0-9 ()./-]{3,30}$'),
  whatsapp text check (whatsapp ~ '^[+0-9 ()./-]{3,30}$'),
  email text check (char_length(email) <= 254 and email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'),
  website text check (char_length(website) <= 300 and website ~* '^https?://'),
  app_url text check (char_length(app_url) <= 300 and app_url ~* '^https?://'),
  -- ISO weekdays: 1 = Monday … 7 = Sunday.
  delivery_days smallint[] not null default '{}' check (delivery_days <@ array[1, 2, 3, 4, 5, 6, 7]::smallint[]),
  delivery_notes text check (char_length(delivery_notes) <= 300),
  min_order_note text check (char_length(min_order_note) <= 200),
  notes text check (char_length(notes) <= 1000),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint suppliers_tenant_key unique (restaurant_id, id)
);
create unique index suppliers_name_unique on public.suppliers (restaurant_id, lower(name))
  where archived_at is null;

create table public.supplier_products (
  restaurant_id uuid not null,
  supplier_id uuid not null,
  product_id uuid not null,
  is_primary boolean not null default false,
  supplier_ref text check (char_length(supplier_ref) <= 60),
  created_at timestamptz not null default now(),
  primary key (supplier_id, product_id),
  constraint supplier_products_supplier_fk foreign key (restaurant_id, supplier_id)
    references public.suppliers (restaurant_id, id) on delete cascade,
  constraint supplier_products_product_fk foreign key (restaurant_id, product_id)
    references public.products (restaurant_id, id) on delete cascade
);
create unique index supplier_products_one_primary on public.supplier_products (product_id)
  where is_primary;
create index supplier_products_product_idx on public.supplier_products (product_id);

create trigger suppliers_touch before update on public.suppliers
  for each row execute function private.touch_updated_at();
create trigger suppliers_tenant_immutable before update on public.suppliers
  for each row execute function private.forbid_restaurant_change();

-- ---------------------------------------------------------------------------
-- Requirements, orders, receipts
-- ---------------------------------------------------------------------------

create table public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  supplier_id uuid,
  status text not null default 'placed'
    check (status in ('placed', 'partially_received', 'received', 'closed', 'cancelled')),
  expected_date date,
  notes text check (char_length(notes) <= 500),
  operation_id uuid not null,
  -- Fingerprint of the request: a retry must be the same request (else operation_conflict).
  request_hash text not null,
  placed_at timestamptz not null default now(),
  placed_by uuid references auth.users (id) on delete set null,
  closed_at timestamptz,
  closed_by uuid references auth.users (id) on delete set null,
  constraint orders_tenant_key unique (restaurant_id, id),
  constraint orders_supplier_fk foreign key (restaurant_id, supplier_id)
    references public.suppliers (restaurant_id, id),
  constraint orders_operation_unique unique (restaurant_id, operation_id)
);
create index orders_restaurant_idx on public.purchase_orders (restaurant_id, placed_at desc);

create table public.purchase_requirements (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null,
  product_id uuid not null,
  supplier_id uuid,
  quantity numeric(12, 3) check (quantity > 0 and quantity = round(quantity, 3)),
  unit_id uuid,
  priority text not null default 'normal' check (priority in ('normal', 'urgent')),
  note text check (char_length(note) <= 300),
  source text not null check (source in ('auto', 'manual')),
  -- A person annotated or flagged this need: it is never withdrawn automatically.
  touched boolean not null default false,
  status text not null default 'pending'
    check (status in ('pending', 'reviewed', 'ordered', 'done', 'cancelled')),
  order_id uuid,
  cancel_reason text check (cancel_reason in ('manual', 'stock_ok', 'product_archived', 'order_cancelled', 'superseded')),
  requested_by uuid references auth.users (id) on delete set null,
  reviewed_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint requirements_product_fk foreign key (restaurant_id, product_id)
    references public.products (restaurant_id, id) on delete cascade,
  constraint requirements_supplier_fk foreign key (restaurant_id, supplier_id)
    references public.suppliers (restaurant_id, id),
  constraint requirements_unit_fk foreign key (restaurant_id, unit_id)
    references public.units (restaurant_id, id),
  constraint requirements_order_fk foreign key (restaurant_id, order_id)
    references public.purchase_orders (restaurant_id, id),
  constraint requirements_order_consistent check ((status in ('ordered', 'done')) = (order_id is not null) or status = 'cancelled')
);
-- One open need per product: duplicates are impossible, whoever adds them.
create unique index requirements_one_open on public.purchase_requirements (product_id)
  where status in ('pending', 'reviewed');
create index requirements_restaurant_idx on public.purchase_requirements (restaurant_id, status);

create trigger requirements_touch before update on public.purchase_requirements
  for each row execute function private.touch_updated_at();

create table public.purchase_order_items (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null,
  order_id uuid not null,
  product_id uuid not null,
  requirement_id uuid references public.purchase_requirements (id) on delete set null,
  quantity_ordered numeric(12, 3) not null check (quantity_ordered > 0),
  quantity_received numeric(12, 3) not null default 0 check (quantity_received >= 0),
  unit_id uuid not null,
  -- Conversion SNAPSHOT taken when ordering: later edits to the product (purchase factor, base
  -- unit) never reinterpret goods already ordered. Null = not convertible (quick products).
  base_unit_id uuid,
  base_factor numeric(14, 6) check (base_factor > 0),
  note text check (char_length(note) <= 300),
  constraint order_items_order_fk foreign key (restaurant_id, order_id)
    references public.purchase_orders (restaurant_id, id) on delete cascade,
  constraint order_items_product_fk foreign key (restaurant_id, product_id)
    references public.products (restaurant_id, id),
  constraint order_items_unit_fk foreign key (restaurant_id, unit_id)
    references public.units (restaurant_id, id),
  constraint order_items_one_per_product unique (order_id, product_id),
  constraint order_items_not_over_received check (quantity_received <= quantity_ordered)
);
create index order_items_product_idx on public.purchase_order_items (product_id);

create table public.purchase_receipts (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null,
  order_id uuid not null,
  notes text check (char_length(notes) <= 500),
  operation_id uuid not null,
  request_hash text not null,
  received_at timestamptz not null default now(),
  received_by uuid references auth.users (id) on delete set null,
  constraint receipts_order_fk foreign key (restaurant_id, order_id)
    references public.purchase_orders (restaurant_id, id) on delete cascade,
  constraint receipts_operation_unique unique (restaurant_id, operation_id)
);

create table public.purchase_receipt_items (
  id uuid primary key default gen_random_uuid(),
  receipt_id uuid not null references public.purchase_receipts (id) on delete cascade,
  order_item_id uuid not null references public.purchase_order_items (id) on delete cascade,
  quantity numeric(12, 3) not null check (quantity > 0),
  location_id uuid
);

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- Factor to convert an amount in p_unit into the product's base unit; null if not convertible.
create or replace function private.unit_factor_to_base(p_product public.products, p_unit_id uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_unit_id = p_product.base_unit_id then 1::numeric
    when p_unit_id = p_product.purchase_unit_id then p_product.purchase_factor
    else (
      select case
        when u.dimension = b.dimension and u.dimension <> 'count' and u.factor_to_si is not null
             and b.factor_to_si is not null
          then u.factor_to_si / b.factor_to_si
        else null
      end
      from public.units u, public.units b
      where u.id = p_unit_id and b.id = p_product.base_unit_id
    )
  end;
$$;

-- Quantity still to be received for a product across open orders, in base units.
-- Returns -1 when something is outstanding but cannot be converted (treated as "already ordered").
create or replace function private.outstanding_base_qty(p_product public.products)
returns numeric
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  total numeric := 0;
  item record;
begin
  -- Uses the conversion snapshot taken when ordering, never the product's current definition.
  for item in
    select oi.quantity_ordered - oi.quantity_received as remaining, oi.base_factor, oi.base_unit_id
    from public.purchase_order_items oi
    join public.purchase_orders o on o.id = oi.order_id
    where oi.product_id = p_product.id
      and o.status in ('placed', 'partially_received')
      and oi.quantity_received < oi.quantity_ordered
  loop
    if item.base_factor is null or item.base_unit_id is distinct from p_product.base_unit_id then
      return -1;
    end if;
    total := total + item.remaining * item.base_factor;
  end loop;
  return total;
end;
$$;

create or replace function private.primary_supplier(p_product_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select supplier_id from public.supplier_products sp
  join public.suppliers s on s.id = sp.supplier_id
  where sp.product_id = p_product_id and sp.is_primary and s.archived_at is null;
$$;

-- Keeps the automatic need of ONE product in line with its stock. Called after every stock
-- movement and after threshold/mode changes. Never touches manual or already reviewed needs.
create or replace function private.refresh_requirement(p_product_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  prod public.products;
  stock_status text;
  stock_qty numeric;
  outstanding numeric;
  goal numeric;
  missing numeric;
  qty numeric;
  unit uuid;
begin
  select * into prod from public.products where id = p_product_id;
  if prod.id is null then
    return;
  end if;

  if prod.archived_at is not null then
    update public.purchase_requirements
      set status = 'cancelled', cancel_reason = 'product_archived'
      where product_id = prod.id and status in ('pending', 'reviewed');
    return;
  end if;

  select status, quantity into stock_status, stock_qty from public.product_stock where product_id = prod.id;

  if stock_status = 'ok' then
    update public.purchase_requirements
      set status = 'cancelled', cancel_reason = 'stock_ok'
      where product_id = prod.id and status = 'pending' and source = 'auto' and not touched;
    return;
  end if;
  if stock_status not in ('low', 'out') then
    return;
  end if;
  if exists (
    select 1 from public.purchase_requirements
    where product_id = prod.id and status in ('pending', 'reviewed')
  ) then
    return;
  end if;

  outstanding := private.outstanding_base_qty(prod);
  if outstanding <> 0 and prod.tracking_mode = 'quick' then
    return; -- already ordered; quick mode has no quantities to compare
  end if;
  if outstanding < 0 then
    return;
  end if;

  qty := null;
  unit := coalesce(prod.purchase_unit_id, prod.base_unit_id);
  if prod.tracking_mode = 'exact' then
    goal := coalesce(prod.target_stock, prod.min_stock);
    if goal is not null then
      missing := goal - (coalesce(stock_qty, 0) + outstanding);
      if missing <= 0 then
        return; -- what is already on its way covers it
      end if;
      if prod.purchase_unit_id is not null and prod.purchase_factor > 0 then
        qty := ceil(missing / prod.purchase_factor); -- whole purchase units, never less than needed
      else
        unit := prod.base_unit_id;
        qty := round(missing, 3);
      end if;
    elsif outstanding > 0 then
      return;
    end if;
  end if;

  insert into public.purchase_requirements
    (restaurant_id, product_id, supplier_id, quantity, unit_id, source, status)
  values
    (prod.restaurant_id, prod.id, private.primary_supplier(prod.id), qty, unit, 'auto', 'pending')
  on conflict do nothing;
end;
$$;

create or replace function private.on_movement_refresh()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.refresh_requirement(new.product_id);
  return null;
end;
$$;
create trigger movements_refresh_requirement after insert on public.inventory_movements
  for each row execute function private.on_movement_refresh();

create or replace function private.on_product_refresh()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.refresh_requirement(new.id);
  return null;
end;
$$;
create trigger products_refresh_requirement
  after update of min_stock, target_stock, tracking_mode, archived_at on public.products
  for each row execute function private.on_product_refresh();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.suppliers enable row level security;
alter table public.supplier_products enable row level security;
alter table public.purchase_requirements enable row level security;
alter table public.purchase_orders enable row level security;
alter table public.purchase_order_items enable row level security;
alter table public.purchase_receipts enable row level security;
alter table public.purchase_receipt_items enable row level security;

revoke all on public.suppliers, public.supplier_products, public.purchase_requirements,
  public.purchase_orders, public.purchase_order_items, public.purchase_receipts,
  public.purchase_receipt_items
  from anon, authenticated;

-- Suppliers: everyone in the kitchen can look up a supplier; leads manage them. No DELETE.
grant select on public.suppliers to authenticated;
grant insert (restaurant_id, name, contact_name, phone, whatsapp, email, website, app_url,
  delivery_days, delivery_notes, min_order_note, notes) on public.suppliers to authenticated;
grant update (name, contact_name, phone, whatsapp, email, website, app_url, delivery_days,
  delivery_notes, min_order_note, notes, archived_at) on public.suppliers to authenticated;
create policy suppliers_select on public.suppliers for select to authenticated
  using ((select private.is_member(restaurant_id)));
create policy suppliers_insert on public.suppliers for insert to authenticated
  with check ((select private.has_role(restaurant_id, array['admin', 'head_chef'])));
create policy suppliers_update on public.suppliers for update to authenticated
  using ((select private.has_role(restaurant_id, array['admin', 'head_chef'])))
  with check ((select private.has_role(restaurant_id, array['admin', 'head_chef'])));

-- Supplier ↔ product links (alternates). The primary flag changes only via set_primary_supplier.
grant select on public.supplier_products to authenticated;
grant insert (restaurant_id, supplier_id, product_id, supplier_ref) on public.supplier_products to authenticated;
grant update (supplier_ref) on public.supplier_products to authenticated;
grant delete on public.supplier_products to authenticated;
create policy supplier_products_select on public.supplier_products for select to authenticated
  using ((select private.is_member(restaurant_id)));
create policy supplier_products_insert on public.supplier_products for insert to authenticated
  with check ((select private.has_role(restaurant_id, array['admin', 'head_chef'])));
create policy supplier_products_update on public.supplier_products for update to authenticated
  using ((select private.has_role(restaurant_id, array['admin', 'head_chef'])))
  with check ((select private.has_role(restaurant_id, array['admin', 'head_chef'])));
create policy supplier_products_delete on public.supplier_products for delete to authenticated
  using ((select private.has_role(restaurant_id, array['admin', 'head_chef'])));

-- Purchasing records: read by members, written only through RPCs.
grant select on public.purchase_requirements, public.purchase_orders, public.purchase_order_items,
  public.purchase_receipts, public.purchase_receipt_items to authenticated;
create policy requirements_select on public.purchase_requirements for select to authenticated
  using ((select private.is_member(restaurant_id)));
create policy orders_select on public.purchase_orders for select to authenticated
  using ((select private.is_member(restaurant_id)));
create policy order_items_select on public.purchase_order_items for select to authenticated
  using ((select private.is_member(restaurant_id)));
create policy receipts_select on public.purchase_receipts for select to authenticated
  using ((select private.is_member(restaurant_id)));
create policy receipt_items_select on public.purchase_receipt_items for select to authenticated
  using (exists (
    select 1 from public.purchase_receipts r
    where r.id = receipt_id and (select private.is_member(r.restaurant_id))
  ));

-- ---------------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------------

create or replace function private.validate_requirement_unit(p_product public.products, p_unit_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_unit_id is null then
    return;
  end if;
  if not exists (
    select 1 from public.units where id = p_unit_id and restaurant_id = p_product.restaurant_id
  ) then
    raise exception 'invalid_unit' using errcode = '22023';
  end if;
end;
$$;

-- Any member may propose a product for the next order. Never duplicates.
create or replace function public.add_requirement(
  p_product_id uuid,
  p_quantity numeric default null,
  p_unit_id uuid default null,
  p_note text default null,
  p_priority text default 'normal'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  prod public.products;
  existing uuid;
  new_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  select * into prod from public.products where id = p_product_id for update;
  if prod.id is null or not private.is_member(prod.restaurant_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if prod.archived_at is not null then
    raise exception 'product_archived' using errcode = '22023';
  end if;
  if p_quantity is not null and (p_quantity <= 0 or p_quantity > 999999 or p_quantity <> round(p_quantity, 3)) then
    raise exception 'invalid_quantity' using errcode = '22023';
  end if;
  if p_priority not in ('normal', 'urgent') then
    raise exception 'invalid_priority' using errcode = '22023';
  end if;
  perform private.validate_requirement_unit(prod, p_unit_id);

  select id into existing from public.purchase_requirements
    where product_id = prod.id and status in ('pending', 'reviewed');
  if existing is not null then
    -- Make an urgent flag or a note from the kitchen visible on the existing need.
    update public.purchase_requirements
      set priority = case when p_priority = 'urgent' then 'urgent' else priority end,
          note = coalesce(note, nullif(btrim(p_note), '')),
          touched = true
      where id = existing;
    return jsonb_build_object('ok', true, 'id', existing, 'existing', true);
  end if;
  if private.outstanding_base_qty(prod) <> 0 then
    return jsonb_build_object('ok', false, 'error', 'already_ordered');
  end if;

  insert into public.purchase_requirements
    (restaurant_id, product_id, supplier_id, quantity, unit_id, priority, note, source, status, requested_by)
  values
    (prod.restaurant_id, prod.id, private.primary_supplier(prod.id), p_quantity,
     coalesce(p_unit_id, prod.purchase_unit_id, prod.base_unit_id), p_priority,
     nullif(btrim(p_note), ''), 'manual', 'pending', auth.uid())
  returning id into new_id;
  return jsonb_build_object('ok', true, 'id', new_id, 'existing', false);
end;
$$;

-- Leads review a need: quantity, unit, supplier, priority, note. Marks it reviewed.
create or replace function public.update_requirement(
  p_requirement_id uuid,
  p_quantity numeric,
  p_unit_id uuid,
  p_supplier_id uuid,
  p_priority text,
  p_note text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  req public.purchase_requirements;
  prod public.products;
begin
  select * into req from public.purchase_requirements where id = p_requirement_id for update;
  if req.id is null or not private.is_member(req.restaurant_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform private.require_role(req.restaurant_id, array['admin', 'head_chef']);
  if req.status not in ('pending', 'reviewed') then
    raise exception 'requirement_closed' using errcode = '22023';
  end if;
  if p_quantity is not null and (p_quantity <= 0 or p_quantity > 999999 or p_quantity <> round(p_quantity, 3)) then
    raise exception 'invalid_quantity' using errcode = '22023';
  end if;
  if p_priority not in ('normal', 'urgent') then
    raise exception 'invalid_priority' using errcode = '22023';
  end if;
  select * into prod from public.products where id = req.product_id;
  perform private.validate_requirement_unit(prod, p_unit_id);
  -- Supplier tenancy is enforced by the composite FK.
  update public.purchase_requirements
    set quantity = p_quantity,
        unit_id = coalesce(p_unit_id, unit_id),
        supplier_id = p_supplier_id,
        priority = p_priority,
        note = nullif(btrim(p_note), ''),
        status = 'reviewed',
        reviewed_by = auth.uid()
    where id = req.id;
end;
$$;

-- Leads may discard any open need; the cook who asked may withdraw their own pending one.
create or replace function public.cancel_requirement(p_requirement_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  req public.purchase_requirements;
begin
  select * into req from public.purchase_requirements where id = p_requirement_id for update;
  if req.id is null or not private.is_member(req.restaurant_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if req.status not in ('pending', 'reviewed') then
    raise exception 'requirement_closed' using errcode = '22023';
  end if;
  if not (
    private.has_role(req.restaurant_id, array['admin', 'head_chef'])
    -- coalesce: automatic needs have no requester; NULL must mean "not yours", never "allowed".
    or coalesce(req.requested_by = auth.uid() and req.status = 'pending', false)
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.purchase_requirements
    set status = 'cancelled', cancel_reason = 'manual'
    where id = req.id;
end;
$$;

-- The head chef confirms that the order was actually sent (WhatsApp/app). Opening WhatsApp is
-- not enough: this explicit call is what moves needs to "ordered". Idempotent per operation id;
-- reusing an id for a DIFFERENT request is refused (operation_conflict), never reported as saved.
create or replace function public.place_order(
  p_restaurant_id uuid,
  p_supplier_id uuid,
  p_requirement_ids uuid[],
  p_operation_id uuid,
  p_expected_date date default null,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order_id uuid;
  v_hash text;
  prior public.purchase_orders;
  req public.purchase_requirements;
  prod public.products;
  factor numeric;
  n integer := 0;
begin
  perform private.require_role(p_restaurant_id, array['admin', 'head_chef']);
  if p_operation_id is null then
    raise exception 'operation_id_required' using errcode = '22023';
  end if;
  if coalesce(array_length(p_requirement_ids, 1), 0) = 0 then
    raise exception 'empty_order' using errcode = '22023';
  end if;

  v_hash := encode(sha256(convert_to(jsonb_build_object(
    'supplier', p_supplier_id,
    'requirements', (select jsonb_agg(x order by x) from unnest(p_requirement_ids) as x),
    'expected', p_expected_date,
    'notes', nullif(btrim(p_notes), '')
  )::text, 'UTF8')), 'hex');

  select * into prior from public.purchase_orders
    where restaurant_id = p_restaurant_id and operation_id = p_operation_id;
  if prior.id is not null then
    if prior.request_hash <> v_hash then
      raise exception 'operation_conflict' using errcode = '22023';
    end if;
    return prior.id; -- retry of an order already placed
  end if;

  insert into public.purchase_orders
    (restaurant_id, supplier_id, expected_date, notes, operation_id, request_hash, placed_by)
  values
    (p_restaurant_id, p_supplier_id, p_expected_date, nullif(btrim(p_notes), ''), p_operation_id, v_hash, auth.uid())
  returning id into v_order_id;

  for req in
    select * from public.purchase_requirements
    where id = any (p_requirement_ids)
    order by id
    for update
  loop
    if req.restaurant_id <> p_restaurant_id or req.status not in ('pending', 'reviewed') then
      raise exception 'requirement_not_open' using errcode = '22023';
    end if;
    if req.quantity is null or req.unit_id is null then
      raise exception 'quantity_required' using errcode = '22023';
    end if;
    if req.supplier_id is distinct from p_supplier_id then
      raise exception 'supplier_mismatch' using errcode = '22023';
    end if;
    select * into prod from public.products where id = req.product_id;
    factor := private.unit_factor_to_base(prod, req.unit_id);
    if prod.tracking_mode = 'exact' and factor is null then
      raise exception 'unit_not_convertible' using errcode = '22023';
    end if;
    insert into public.purchase_order_items
      (restaurant_id, order_id, product_id, requirement_id, quantity_ordered, unit_id, base_unit_id, base_factor, note)
    values
      (p_restaurant_id, v_order_id, req.product_id, req.id, req.quantity, req.unit_id,
       case when factor is null then null else prod.base_unit_id end, factor, req.note);
    update public.purchase_requirements
      set status = 'ordered', order_id = v_order_id
      where id = req.id;
    n := n + 1;
  end loop;

  if n <> array_length(p_requirement_ids, 1) then
    raise exception 'requirement_not_found' using errcode = 'P0002';
  end if;

  perform private.audit(p_restaurant_id, 'order.placed', 'purchase_order', v_order_id,
    jsonb_build_object('items', n, 'supplier_id', p_supplier_id));
  return v_order_id;
end;
$$;

-- Records goods received (all or part). Exact-mode products get a 'receipt' movement in their base
-- unit (using the conversion snapshot taken when ordering) at the chosen location; quick-mode
-- products are marked as sufficient. One transaction; never more than what is still outstanding.
create or replace function public.receive_order(
  p_order_id uuid,
  p_lines jsonb,
  p_operation_id uuid,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  ord public.purchase_orders;
  v_hash text;
  prior public.purchase_receipts;
  v_receipt_id uuid;
  line jsonb;
  item public.purchase_order_items;
  prod public.products;
  qty numeric;
  loc uuid;
  products_touched uuid[] := '{}';
  pid uuid;
begin
  select * into ord from public.purchase_orders where id = p_order_id for update;
  if ord.id is null or not private.is_member(ord.restaurant_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform private.require_role(ord.restaurant_id, array['admin', 'head_chef']);
  if p_operation_id is null then
    raise exception 'operation_id_required' using errcode = '22023';
  end if;
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'empty_receipt' using errcode = '22023';
  end if;

  v_hash := encode(sha256(convert_to(jsonb_build_object(
    'order', ord.id, 'lines', p_lines, 'notes', nullif(btrim(p_notes), ''))::text, 'UTF8')), 'hex');
  select * into prior from public.purchase_receipts
    where restaurant_id = ord.restaurant_id and operation_id = p_operation_id;
  if prior.id is not null then
    if prior.order_id <> ord.id or prior.request_hash <> v_hash then
      raise exception 'operation_conflict' using errcode = '22023';
    end if;
    return jsonb_build_object('ok', true, 'status', ord.status, 'replayed', true);
  end if;
  if ord.status not in ('placed', 'partially_received') then
    raise exception 'order_closed' using errcode = '22023';
  end if;

  -- Lock every product of this order in a fixed order BEFORE touching stock, so two receipts
  -- sharing products can never lock them in opposite orders (deadlock).
  perform 1 from public.products p
    where p.id in (select product_id from public.purchase_order_items where order_id = ord.id)
    order by p.id
    for update;

  insert into public.purchase_receipts (restaurant_id, order_id, notes, operation_id, request_hash, received_by)
  values (ord.restaurant_id, ord.id, nullif(btrim(p_notes), ''), p_operation_id, v_hash, auth.uid())
  returning id into v_receipt_id;

  for line in select * from jsonb_array_elements(p_lines)
  loop
    select * into item from public.purchase_order_items
      where id = (line ->> 'order_item_id')::uuid and order_id = ord.id
      for update;
    if item.id is null then
      raise exception 'invalid_line' using errcode = '22023';
    end if;
    qty := (line ->> 'quantity')::numeric;
    if qty is null or qty <= 0 or qty > 999999 or qty <> round(qty, 3) then
      raise exception 'invalid_quantity' using errcode = '22023';
    end if;
    if qty > item.quantity_ordered - item.quantity_received then
      raise exception 'over_receipt' using errcode = '22023';
    end if;
    select * into prod from public.products where id = item.product_id;
    if prod.archived_at is not null then
      raise exception 'product_archived' using errcode = '22023';
    end if;
    loc := nullif(line ->> 'location_id', '')::uuid;

    insert into public.purchase_receipt_items (receipt_id, order_item_id, quantity, location_id)
    values (v_receipt_id, item.id, qty, loc);
    update public.purchase_order_items
      set quantity_received = quantity_received + qty
      where id = item.id;

    if prod.tracking_mode = 'exact' then
      if item.base_factor is null or item.base_unit_id is distinct from prod.base_unit_id then
        raise exception 'unit_not_convertible' using errcode = '22023';
      end if;
      loc := coalesce(loc, prod.default_location_id);
      if loc is null then
        raise exception 'location_required' using errcode = '22023';
      end if;
      perform public.record_stock_movement(
        prod.id, 'receipt', round(qty * item.base_factor, 3), loc, gen_random_uuid(),
        'order:' || ord.id::text, null);
    else
      perform public.set_quick_status(prod.id, 'ok', gen_random_uuid(), null);
    end if;
    products_touched := array_append(products_touched, prod.id);
  end loop;

  if not exists (
    select 1 from public.purchase_order_items
    where order_id = ord.id and quantity_received < quantity_ordered
  ) then
    update public.purchase_orders set status = 'received', closed_at = now(), closed_by = auth.uid()
      where id = ord.id;
    update public.purchase_requirements set status = 'done' where order_id = ord.id and status = 'ordered';
  else
    update public.purchase_orders set status = 'partially_received' where id = ord.id;
  end if;

  foreach pid in array products_touched loop
    perform private.refresh_requirement(pid);
  end loop;

  perform private.audit(ord.restaurant_id, 'order.received', 'purchase_order', ord.id,
    jsonb_build_object('lines', jsonb_array_length(p_lines)));
  select status into ord.status from public.purchase_orders where id = ord.id;
  return jsonb_build_object('ok', true, 'status', ord.status, 'replayed', false);
end;
$$;

-- Cancel (nothing received) or close (rest will not arrive) an open order.
create or replace function public.close_order(p_order_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  ord public.purchase_orders;
  req public.purchase_requirements;
  new_status text;
  pid uuid;
begin
  select * into ord from public.purchase_orders where id = p_order_id for update;
  if ord.id is null or not private.is_member(ord.restaurant_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform private.require_role(ord.restaurant_id, array['admin', 'head_chef']);
  if ord.status not in ('placed', 'partially_received') then
    raise exception 'order_closed' using errcode = '22023';
  end if;

  if ord.status = 'placed' then
    new_status := 'cancelled';
    -- The needs are still real: they go back to the review list (unless a newer one exists).
    for req in select * from public.purchase_requirements where order_id = ord.id for update loop
      if exists (
        select 1 from public.purchase_requirements
        where product_id = req.product_id and status in ('pending', 'reviewed')
      ) then
        update public.purchase_requirements set status = 'cancelled', cancel_reason = 'superseded'
          where id = req.id;
      else
        update public.purchase_requirements set status = 'reviewed', order_id = null
          where id = req.id;
      end if;
    end loop;
  else
    new_status := 'closed';
    update public.purchase_requirements set status = 'done' where order_id = ord.id and status = 'ordered';
  end if;

  update public.purchase_orders set status = new_status, closed_at = now(), closed_by = auth.uid()
    where id = ord.id;
  for pid in select product_id from public.purchase_order_items where order_id = ord.id loop
    perform private.refresh_requirement(pid);
  end loop;
  perform private.audit(ord.restaurant_id, 'order.' || new_status, 'purchase_order', ord.id);
  return new_status;
end;
$$;

-- Primary supplier of a product (one per product). Also re-targets the product's open need.
create or replace function public.set_primary_supplier(p_product_id uuid, p_supplier_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  prod public.products;
begin
  select * into prod from public.products where id = p_product_id for update;
  if prod.id is null or not private.is_member(prod.restaurant_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform private.require_role(prod.restaurant_id, array['admin', 'head_chef']);

  update public.supplier_products set is_primary = false where product_id = prod.id and is_primary;
  if p_supplier_id is not null then
    -- Composite FKs guarantee the supplier belongs to the same restaurant.
    insert into public.supplier_products (restaurant_id, supplier_id, product_id, is_primary)
    values (prod.restaurant_id, p_supplier_id, prod.id, true)
    on conflict (supplier_id, product_id) do update set is_primary = true;
  end if;
  update public.purchase_requirements
    set supplier_id = p_supplier_id
    where product_id = prod.id and status = 'pending';
end;
$$;

-- ---------------------------------------------------------------------------
-- Function privileges
-- ---------------------------------------------------------------------------

revoke execute on function
  private.unit_factor_to_base(public.products, uuid),
  private.outstanding_base_qty(public.products),
  private.primary_supplier(uuid),
  private.refresh_requirement(uuid),
  private.on_movement_refresh(),
  private.on_product_refresh(),
  private.validate_requirement_unit(public.products, uuid)
  from public, anon, authenticated;

revoke execute on function
  public.add_requirement(uuid, numeric, uuid, text, text),
  public.update_requirement(uuid, numeric, uuid, uuid, text, text),
  public.cancel_requirement(uuid),
  public.place_order(uuid, uuid, uuid[], uuid, date, text),
  public.receive_order(uuid, jsonb, uuid, text),
  public.close_order(uuid),
  public.set_primary_supplier(uuid, uuid)
  from public, anon;
grant execute on function
  public.add_requirement(uuid, numeric, uuid, text, text),
  public.update_requirement(uuid, numeric, uuid, uuid, text, text),
  public.cancel_requirement(uuid),
  public.place_order(uuid, uuid, uuid[], uuid, date, text),
  public.receive_order(uuid, jsonb, uuid, text),
  public.close_order(uuid),
  public.set_primary_supplier(uuid, uuid)
  to authenticated;
