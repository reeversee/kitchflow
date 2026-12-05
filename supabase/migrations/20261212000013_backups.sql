-- Phase 9a: restaurant export (portable copy) and validated catalog import.
--
-- export_restaurant: one admin downloads every operational record of one restaurant as JSON, read
-- in a single statement (one consistent snapshot). Secrets and per-person ephemera are left out:
-- invitation and reset code hashes, rate limits, receipts, notifications, favourites. Members are
-- exported with their display name and role only (no e-mail).
--
-- import_catalog: products or suppliers from a spreadsheet. The same function previews (dry run)
-- and imports, so the preview is exactly what the server will accept. All or nothing; existing
-- names are skipped, never overwritten; idempotent with an operation id.

create function public.export_restaurant(p_restaurant_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  rid constant uuid := p_restaurant_id;
begin
  perform private.require_role(rid, array['admin']);
  if not private.rate_limit_ok('restaurant_export', auth.uid()::text, 10, interval '1 hour') then
    raise exception 'rate_limited' using errcode = '54000';
  end if;
  perform private.rate_limit_hit('restaurant_export', auth.uid()::text);
  perform private.audit(rid, 'restaurant.exported', 'restaurant', rid);

  return (
    select jsonb_build_object(
      'format', 'kitchflow.restaurant',
      'version', 1,
      'exported_at', now(),
      'restaurant', (select to_jsonb(r) from public.restaurants r where r.id = rid),
      'data', jsonb_build_object(
        'members', (
          select coalesce(jsonb_agg(jsonb_build_object(
            'user_id', m.user_id, 'display_name', p.display_name, 'role', m.role,
            'status', m.status, 'created_at', m.created_at, 'removed_at', m.removed_at
          ) order by m.created_at), '[]'::jsonb)
          from public.restaurant_memberships m
          left join public.profiles p on p.id = m.user_id
          where m.restaurant_id = rid
        ),
        'units', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.units t where t.restaurant_id = rid),
        'product_categories', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.product_categories t where t.restaurant_id = rid),
        'storage_locations', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.storage_locations t where t.restaurant_id = rid),
        'restaurant_zones', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.restaurant_zones t where t.restaurant_id = rid),
        'products', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.products t where t.restaurant_id = rid),
        'inventory_balances', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.inventory_balances t where t.restaurant_id = rid),
        'inventory_movements', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.inventory_movements t where t.restaurant_id = rid),
        'suppliers', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.suppliers t where t.restaurant_id = rid),
        'supplier_products', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.supplier_products t where t.restaurant_id = rid),
        'purchase_requirements', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.purchase_requirements t where t.restaurant_id = rid),
        'purchase_orders', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.purchase_orders t where t.restaurant_id = rid),
        'purchase_order_items', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.purchase_order_items t where t.restaurant_id = rid),
        'purchase_receipts', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.purchase_receipts t where t.restaurant_id = rid),
        'purchase_receipt_items', (
          select coalesce(jsonb_agg(to_jsonb(t)), '[]')
          from public.purchase_receipt_items t
          join public.purchase_receipts pr on pr.id = t.receipt_id
          where pr.restaurant_id = rid
        ),
        'checklist_templates', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.checklist_templates t where t.restaurant_id = rid),
        'checklist_template_items', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.checklist_template_items t where t.restaurant_id = rid),
        'checklist_runs', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.checklist_runs t where t.restaurant_id = rid),
        'checklist_run_items', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.checklist_run_items t where t.restaurant_id = rid),
        'prep_templates', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.prep_templates t where t.restaurant_id = rid),
        'prep_tasks', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.prep_tasks t where t.restaurant_id = rid),
        'haccp_equipment', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.haccp_equipment t where t.restaurant_id = rid),
        'temperature_records', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.temperature_records t where t.restaurant_id = rid),
        'corrective_actions', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.corrective_actions t where t.restaurant_id = rid),
        'incidents', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.incidents t where t.restaurant_id = rid),
        'incident_events', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.incident_events t where t.restaurant_id = rid),
        'product_lots', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.product_lots t where t.restaurant_id = rid),
        'lot_events', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.lot_events t where t.restaurant_id = rid),
        'product_allergen_profiles', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.product_allergen_profiles t where t.restaurant_id = rid),
        'product_allergens', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.product_allergens t where t.restaurant_id = rid),
        'waste_reasons', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.waste_reasons t where t.restaurant_id = rid),
        'waste_records', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.waste_records t where t.restaurant_id = rid),
        'recipes', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.recipes t where t.restaurant_id = rid),
        'recipe_versions', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.recipe_versions t where t.restaurant_id = rid),
        'recipe_ingredients', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.recipe_ingredients t where t.restaurant_id = rid),
        'recipe_steps', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.recipe_steps t where t.restaurant_id = rid),
        'recipe_version_allergens', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.recipe_version_allergens t where t.restaurant_id = rid),
        'schedule_settings', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.schedule_settings t where t.restaurant_id = rid),
        'shift_templates', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.shift_templates t where t.restaurant_id = rid),
        'schedule_weeks', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.schedule_weeks t where t.restaurant_id = rid),
        'schedule_entries', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.schedule_entries t where t.restaurant_id = rid),
        'audit_logs', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.audit_logs t where t.restaurant_id = rid)
      )
    )
  );
end;
$$;

-- Matching for imports: trimmed, case-insensitive (same rule as the unique name indexes).
create function private.import_key(p_value text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(lower(btrim(p_value)), '');
$$;

create function public.import_catalog(
  p_restaurant_id uuid,
  p_kind text,
  p_rows jsonb,
  p_operation_id uuid default null,
  p_dry_run boolean default true,
  p_preview text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  rid constant uuid := p_restaurant_id;
  req_hash text;
  item record;
  r jsonb;
  errs text[];
  status text;
  results jsonb := '[]'::jsonb;
  seen text[] := '{}';
  new_categories text[] := '{}';
  new_locations text[] := '{}';
  n_new integer := 0;
  n_exists integer := 0;
  n_invalid integer := 0;
  v_name text;
  v_key text;
  v_unit uuid;
  v_min numeric;
  v_target numeric;
  v_days smallint[];
  v_supplier uuid;
  v_category uuid;
  v_location uuid;
  v_product uuid;
  inserted integer := 0;
  plan text[] := '{}';
  v_plan text;
  v_cat_ref text;
  v_loc_ref text;
begin
  perform private.require_role(rid, array['admin', 'head_chef']);
  if p_kind not in ('products', 'suppliers') then
    raise exception 'invalid_kind' using errcode = '22023';
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception 'invalid_payload' using errcode = '22023';
  end if;
  if jsonb_array_length(p_rows) = 0 then
    raise exception 'no_rows' using errcode = '22023';
  end if;
  if jsonb_array_length(p_rows) > 500 then
    raise exception 'too_many_rows' using errcode = '22023';
  end if;
  if not private.rate_limit_ok('catalog_import', auth.uid()::text, 60, interval '1 hour') then
    raise exception 'rate_limited' using errcode = '54000';
  end if;
  perform private.rate_limit_hit('catalog_import', auth.uid()::text);

  -- One import at a time per restaurant: names checked here cannot be taken meanwhile.
  perform pg_advisory_xact_lock(hashtextextended('catalog_import:' || rid::text, 0));

  req_hash := md5(p_kind || ':' || p_rows::text);
  if not p_dry_run then
    if p_operation_id is null then
      raise exception 'operation_required' using errcode = '22023';
    end if;
    if p_preview is null then
      raise exception 'preview_required' using errcode = '22023';
    end if;
    if private.operation_seen(rid, p_operation_id, 'import_' || p_kind, req_hash) then
      return jsonb_build_object('replayed', true);
    end if;
  end if;

  for item in select value, ordinality from jsonb_array_elements(p_rows) with ordinality loop
    r := item.value;
    errs := '{}';
    if jsonb_typeof(r) is distinct from 'object' then
      raise exception 'invalid_payload' using errcode = '22023';
    end if;
    v_name := btrim(r ->> 'name');
    v_cat_ref := null;
    v_loc_ref := null;
    v_key := private.import_key(v_name);

    if v_key is null or char_length(v_name) > 80 then
      errs := array_append(errs, 'name_invalid');
    elsif v_key = any (seen) then
      errs := array_append(errs, 'duplicate_in_file');
    end if;

    if p_kind = 'products' then
      select u.id into v_unit from public.units u
        where u.restaurant_id = rid and u.archived_at is null
          and private.import_key(r ->> 'unit') in (lower(u.code), lower(btrim(u.symbol)), lower(btrim(u.name)))
        order by u.sort_order, u.created_at limit 1;
      if v_unit is null then
        errs := array_append(errs, 'unknown_unit');
      end if;
      if coalesce(r ->> 'tracking', 'quick') not in ('quick', 'exact') then
        errs := array_append(errs, 'tracking_invalid');
      end if;
      v_min := null;
      v_target := null;
      if coalesce(r ->> 'min_stock', '') <> '' then
        if (r ->> 'min_stock') ~ '^\d{1,9}(\.\d{1,3})?$' then v_min := (r ->> 'min_stock')::numeric;
        else errs := array_append(errs, 'min_invalid'); end if;
      end if;
      if coalesce(r ->> 'target_stock', '') <> '' then
        if (r ->> 'target_stock') ~ '^\d{1,9}(\.\d{1,3})?$' then v_target := (r ->> 'target_stock')::numeric;
        else errs := array_append(errs, 'target_invalid'); end if;
      end if;
      if v_min is not null and v_target is not null and v_target < v_min then
        errs := array_append(errs, 'target_below_min');
      end if;
      if char_length(btrim(r ->> 'category')) > 60 then errs := array_append(errs, 'category_invalid'); end if;
      if char_length(btrim(r ->> 'location')) > 60 then errs := array_append(errs, 'location_invalid'); end if;
      if char_length(r ->> 'notes') > 1000 then errs := array_append(errs, 'notes_invalid'); end if;
      v_supplier := null;
      if private.import_key(r ->> 'supplier') is not null then
        select s.id into v_supplier from public.suppliers s
          where s.restaurant_id = rid and s.archived_at is null
            and lower(s.name) = private.import_key(r ->> 'supplier');
        if v_supplier is null then errs := array_append(errs, 'unknown_supplier'); end if;
      end if;
      status := case when cardinality(errs) > 0 then 'invalid'
        when exists (select 1 from public.products p where p.restaurant_id = rid
          and p.archived_at is null and lower(p.name) = v_key) then 'exists'
        else 'new' end;
      if status = 'new' then
        if private.import_key(r ->> 'category') is not null
          and not exists (select 1 from public.product_categories c where c.restaurant_id = rid
            and c.archived_at is null and lower(c.name) = private.import_key(r ->> 'category'))
          and not private.import_key(r ->> 'category') = any (array(select lower(x) from unnest(new_categories) x)) then
          new_categories := new_categories || btrim(r ->> 'category');
        end if;
        if private.import_key(r ->> 'location') is not null
          and not exists (select 1 from public.storage_locations l where l.restaurant_id = rid
            and l.archived_at is null and lower(l.name) = private.import_key(r ->> 'location'))
          and not private.import_key(r ->> 'location') = any (array(select lower(x) from unnest(new_locations) x)) then
          new_locations := new_locations || btrim(r ->> 'location');
        end if;
        -- Which category/location the row will use, for the preview fingerprint: one created by
        -- this import (same in preview and import, though the import has already written it) or
        -- the id of an existing one (a replacement with the same name must be previewed again).
        if private.import_key(r ->> 'category') is not null then
          if private.import_key(r ->> 'category') = any (array(select lower(x) from unnest(new_categories) x)) then
            v_cat_ref := 'new:' || private.import_key(r ->> 'category');
          else
            select c.id::text into v_cat_ref from public.product_categories c
              where c.restaurant_id = rid and c.archived_at is null
                and lower(c.name) = private.import_key(r ->> 'category');
          end if;
        end if;
        if private.import_key(r ->> 'location') is not null then
          if private.import_key(r ->> 'location') = any (array(select lower(x) from unnest(new_locations) x)) then
            v_loc_ref := 'new:' || private.import_key(r ->> 'location');
          else
            select l.id::text into v_loc_ref from public.storage_locations l
              where l.restaurant_id = rid and l.archived_at is null
                and lower(l.name) = private.import_key(r ->> 'location');
          end if;
        end if;
      end if;
    else
      if coalesce(r ->> 'contact_name', '') <> '' and char_length(r ->> 'contact_name') > 80 then errs := array_append(errs, 'contact_invalid'); end if;
      if coalesce(r ->> 'phone', '') <> '' and (r ->> 'phone') !~ '^[+0-9 ()./-]{3,30}$' then errs := array_append(errs, 'phone_invalid'); end if;
      if coalesce(r ->> 'whatsapp', '') <> '' and (r ->> 'whatsapp') !~ '^[+0-9 ()./-]{3,30}$' then errs := array_append(errs, 'whatsapp_invalid'); end if;
      if coalesce(r ->> 'email', '') <> ''
        and (char_length(r ->> 'email') > 254 or (r ->> 'email') !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$') then
        errs := array_append(errs, 'email_invalid');
      end if;
      if coalesce(r ->> 'website', '') <> ''
        and (char_length(r ->> 'website') > 300 or (r ->> 'website') !~* '^https?://') then
        errs := array_append(errs, 'website_invalid');
      end if;
      v_days := '{}';
      if r ? 'delivery_days' and jsonb_typeof(r -> 'delivery_days') <> 'null' then
        if jsonb_typeof(r -> 'delivery_days') <> 'array'
          or exists (select 1 from jsonb_array_elements(r -> 'delivery_days') d
            where jsonb_typeof(d) <> 'number' or d::text !~ '^[1-7]$') then
          errs := array_append(errs, 'days_invalid');
        else
          select coalesce(array_agg(distinct d::text::smallint order by d::text::smallint), '{}')
            into v_days from jsonb_array_elements(r -> 'delivery_days') d;
        end if;
      end if;
      if char_length(r ->> 'delivery_notes') > 300 then errs := array_append(errs, 'delivery_notes_invalid'); end if;
      if char_length(r ->> 'notes') > 1000 then errs := array_append(errs, 'notes_invalid'); end if;
      status := case when cardinality(errs) > 0 then 'invalid'
        when exists (select 1 from public.suppliers s where s.restaurant_id = rid
          and s.archived_at is null and lower(s.name) = v_key) then 'exists'
        else 'new' end;
    end if;

    if v_key is not null then
      seen := seen || v_key;
    end if;
    case status
      when 'new' then n_new := n_new + 1;
      when 'exists' then n_exists := n_exists + 1;
      else n_invalid := n_invalid + 1;
    end case;
    results := results || jsonb_build_object('row', item.ordinality, 'name', v_name,
      'status', status, 'errors', to_jsonb(errs));
    -- What this row will do, with the references it resolved to (fingerprinted below).
    plan := plan || concat_ws(':', status, coalesce(v_unit::text, ''), coalesce(v_supplier::text, ''),
      coalesce(v_cat_ref, ''), coalesce(v_loc_ref, ''));

    -- Import pass: only once the whole file is known to be valid (checked after the loop for
    -- the count, but rows are written here to reuse the lookups; an invalid row aborts below).
    if not p_dry_run and status = 'new' and n_invalid = 0 then
      if p_kind = 'products' then
        v_category := null;
        if private.import_key(r ->> 'category') is not null then
          select c.id into v_category from public.product_categories c
            where c.restaurant_id = rid and c.archived_at is null
              and lower(c.name) = private.import_key(r ->> 'category');
          if v_category is null then
            insert into public.product_categories (restaurant_id, name, sort_order)
              values (rid, btrim(r ->> 'category'),
                (select coalesce(max(sort_order), 0) + 1 from public.product_categories where restaurant_id = rid))
              returning id into v_category;
          end if;
        end if;
        v_location := null;
        if private.import_key(r ->> 'location') is not null then
          select l.id into v_location from public.storage_locations l
            where l.restaurant_id = rid and l.archived_at is null
              and lower(l.name) = private.import_key(r ->> 'location');
          if v_location is null then
            insert into public.storage_locations (restaurant_id, name, sort_order)
              values (rid, btrim(r ->> 'location'),
                (select coalesce(max(sort_order), 0) + 1 from public.storage_locations where restaurant_id = rid))
              returning id into v_location;
          end if;
        end if;
        insert into public.products (restaurant_id, name, category_id, tracking_mode, base_unit_id,
          min_stock, target_stock, default_location_id, notes)
        values (rid, v_name, v_category, coalesce(r ->> 'tracking', 'quick'), v_unit, v_min, v_target,
          v_location, nullif(btrim(r ->> 'notes'), ''))
        returning id into v_product;
        if v_supplier is not null then
          insert into public.supplier_products (restaurant_id, supplier_id, product_id, is_primary)
            values (rid, v_supplier, v_product, true);
        end if;
      else
        insert into public.suppliers (restaurant_id, name, contact_name, phone, whatsapp, email,
          website, delivery_days, delivery_notes, notes)
        values (rid, v_name, nullif(btrim(r ->> 'contact_name'), ''), nullif(btrim(r ->> 'phone'), ''),
          nullif(btrim(r ->> 'whatsapp'), ''), nullif(btrim(r ->> 'email'), ''),
          nullif(btrim(r ->> 'website'), ''), v_days, nullif(btrim(r ->> 'delivery_notes'), ''),
          nullif(btrim(r ->> 'notes'), ''));
      end if;
      inserted := inserted + 1;
    end if;
  end loop;

  -- Fingerprint of the decisions shown in the preview. The import must reach the same ones, or
  -- the catalogue changed meanwhile (a name archived, a unit renamed…) and the cook must look again.
  v_plan := md5(array_to_string(plan, '|') || '#' || array_to_string(new_categories, '|')
    || '#' || array_to_string(new_locations, '|'));

  if not p_dry_run then
    -- All or nothing: any invalid row or a changed plan rolls back everything written above.
    if n_invalid > 0 then
      raise exception 'invalid_rows' using errcode = '22023';
    end if;
    if v_plan is distinct from p_preview then
      raise exception 'preview_stale' using errcode = '40001';
    end if;
    perform private.record_operation(rid, p_operation_id, 'import_' || p_kind, req_hash);
    perform private.audit(rid, 'catalog.imported', p_kind, null,
      jsonb_build_object('imported', inserted, 'skipped', n_exists));
  end if;

  return jsonb_build_object(
    'rows', results,
    'new', n_new,
    'exists', n_exists,
    'invalid', n_invalid,
    'new_categories', to_jsonb(new_categories),
    'new_locations', to_jsonb(new_locations),
    'imported', case when p_dry_run then null else inserted end,
    'preview', v_plan
  );
end;
$$;

revoke all on function public.export_restaurant(uuid) from public, anon;
revoke all on function public.import_catalog(uuid, text, jsonb, uuid, boolean, text) from public, anon;
revoke all on function private.import_key(text) from public, anon, authenticated;
grant execute on function public.export_restaurant(uuid) to authenticated;
grant execute on function public.import_catalog(uuid, text, jsonb, uuid, boolean, text) to authenticated;
