-- Phase 9b: security and performance hardening (from the audit in supabase/tests/audit.test.ts).
--
-- * RLS on the private tables too. They already have no grants (clients cannot reach them); RLS
--   without policies is a second lock if a grant ever slips in.
-- * private.shift_minutes: helper used by CHECK constraints; no reason for anon to execute it.
-- * recipe_ingredients had two identical indexes (the unique one stays).
-- * purchase_requirements looked up by order (place/receive/close order) without an index.
-- * export_restaurant: optional start of the history. A year of a busy kitchen is ~45 MB of JSON
--   (measured), too much for a phone if it keeps growing; catalogues, settings, recipes, orders,
--   lots and schedules are always complete, the long logs (movements, temperatures, checklists,
--   prep, waste, incident/lot events, audit) from the chosen date. Internal idempotency fields
--   (operation_id, request_hash) are left out. The full history is in the weekly database backup.

alter table private.notification_refreshes enable row level security;
alter table private.operation_receipts enable row level security;
alter table private.schedule_cleared_cells enable row level security;
alter table private.schedule_copy_receipts enable row level security;

-- CHECK constraints on shifts call it: whoever writes shifts keeps it (signed-in users through
-- RLS-checked writes, the service role for maintenance); anonymous visitors do not.
revoke execute on function private.shift_minutes(time, time, time, time) from public, anon;
grant execute on function private.shift_minutes(time, time, time, time) to authenticated, service_role;

-- Default privileges gave client roles the audit log's id sequence; only SECURITY DEFINER
-- functions (the owner) write audit entries.
revoke all on sequence public.audit_logs_id_seq from anon, authenticated;

drop index public.recipe_ingredients_version_idx;

create index purchase_requirements_order_idx on public.purchase_requirements (order_id)
  where order_id is not null;

drop function public.export_restaurant(uuid);

create function public.export_restaurant(p_restaurant_id uuid, p_history_from date default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  rid constant uuid := p_restaurant_id;
  -- Start of the history, as an instant in the restaurant's time zone (null = all of it).
  v_from timestamptz;
begin
  perform private.require_role(rid, array['admin']);
  if p_history_from > current_date + 1 then
    raise exception 'invalid_period' using errcode = '22023';
  end if;
  select p_history_from::timestamp at time zone r.timezone into v_from
    from public.restaurants r where r.id = rid;
  if not private.rate_limit_ok('restaurant_export', auth.uid()::text, 10, interval '1 hour') then
    raise exception 'rate_limited' using errcode = '54000';
  end if;
  perform private.rate_limit_hit('restaurant_export', auth.uid()::text);
  perform private.audit(rid, 'restaurant.exported', 'restaurant', rid,
    jsonb_build_object('history_from', p_history_from));

  return (
    select jsonb_build_object(
      'format', 'kitchflow.restaurant',
      'version', 1,
      'exported_at', now(),
      'history_from', p_history_from,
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
        'inventory_movements', (select coalesce(jsonb_agg(to_jsonb(t) - 'operation_id'), '[]') from public.inventory_movements t where t.restaurant_id = rid
          and (v_from is null or t.created_at >= v_from)),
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
        'checklist_runs', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.checklist_runs t where t.restaurant_id = rid
          and (p_history_from is null or t.run_date >= p_history_from)),
        'checklist_run_items', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.checklist_run_items t where t.restaurant_id = rid
          and (p_history_from is null or exists (select 1 from public.checklist_runs r
            where r.id = t.run_id and r.run_date >= p_history_from))),
        'prep_templates', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.prep_templates t where t.restaurant_id = rid),
        'prep_tasks', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.prep_tasks t where t.restaurant_id = rid
          and (p_history_from is null or t.task_date >= p_history_from)),
        'haccp_equipment', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.haccp_equipment t where t.restaurant_id = rid),
        'temperature_records', (select coalesce(jsonb_agg(to_jsonb(t) - 'operation_id' - 'request_hash'), '[]') from public.temperature_records t where t.restaurant_id = rid
          -- Whole measurement chains: by the time of the original (root) measurement.
          and (v_from is null or exists (select 1 from public.temperature_records r
            where r.restaurant_id = rid and r.id = t.root_id and r.measured_at >= v_from))),
        'corrective_actions', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.corrective_actions t where t.restaurant_id = rid
          -- With their measurement (an action written today for an old reading goes with it).
          and (v_from is null or exists (select 1 from public.temperature_records r
            where r.restaurant_id = rid and r.id = t.record_id and r.measured_at >= v_from))),
        'incidents', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.incidents t where t.restaurant_id = rid),
        'incident_events', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.incident_events t where t.restaurant_id = rid
          and (v_from is null or t.created_at >= v_from)),
        'product_lots', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.product_lots t where t.restaurant_id = rid),
        'lot_events', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.lot_events t where t.restaurant_id = rid
          and (v_from is null or t.created_at >= v_from)),
        'product_allergen_profiles', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.product_allergen_profiles t where t.restaurant_id = rid),
        'product_allergens', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.product_allergens t where t.restaurant_id = rid),
        'waste_reasons', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.waste_reasons t where t.restaurant_id = rid),
        'waste_records', (select coalesce(jsonb_agg(to_jsonb(t) - 'request_hash'), '[]') from public.waste_records t where t.restaurant_id = rid
          and (p_history_from is null or t.occurred_on >= p_history_from)),
        'recipes', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.recipes t where t.restaurant_id = rid),
        'recipe_versions', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.recipe_versions t where t.restaurant_id = rid),
        'recipe_ingredients', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.recipe_ingredients t where t.restaurant_id = rid),
        'recipe_steps', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.recipe_steps t where t.restaurant_id = rid),
        'recipe_version_allergens', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.recipe_version_allergens t where t.restaurant_id = rid),
        'schedule_settings', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.schedule_settings t where t.restaurant_id = rid),
        'shift_templates', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.shift_templates t where t.restaurant_id = rid),
        'schedule_weeks', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.schedule_weeks t where t.restaurant_id = rid),
        'schedule_entries', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.schedule_entries t where t.restaurant_id = rid),
        'audit_logs', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.audit_logs t where t.restaurant_id = rid
          and (v_from is null or t.created_at >= v_from))
      )
    )
  );
end;
$$;

revoke all on function public.export_restaurant(uuid, date) from public, anon;
grant execute on function public.export_restaurant(uuid, date) to authenticated;
