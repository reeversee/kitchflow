-- Phase 7d: reports.
--
-- One read-only function aggregates what was actually recorded in a period (local dates of the
-- restaurant). SECURITY INVOKER: every table is read under the caller's own RLS, plus an explicit
-- leads-only check (statistics are for admins and head chefs). Nothing here estimates or infers:
-- counts of records, states and dates only. Stock and expiry "now" figures are current snapshots.

create or replace function public.report_overview(
  p_restaurant_id uuid,
  p_from date,
  p_to date,
  p_category_id uuid default null,
  p_zone_id uuid default null,
  p_supplier_id uuid default null
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_tz text;
  v_today date;
  -- Last finished day of the period: "days without readings" never counts a day still running.
  v_last date;
  -- The period as instants: [start of p_from, start of p_to + 1) in the restaurant's zone. Plain
  -- timestamp comparisons let every date limit use the (restaurant_id, timestamp) indexes.
  v_start timestamptz;
  v_end timestamptz;
  v_stock jsonb;
  v_waste jsonb;
  v_checklists jsonb;
  v_prep jsonb;
  v_orders jsonb;
  v_haccp jsonb;
  v_expiry jsonb;
  v_incidents jsonb;
  v_activity jsonb;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if not private.has_role(p_restaurant_id, array['admin', 'head_chef']) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 366 then
    raise exception 'invalid_range' using errcode = '22023';
  end if;
  select r.timezone into v_tz from public.restaurants r where r.id = p_restaurant_id;
  v_today := (now() at time zone v_tz)::date;
  v_last := least(p_to, v_today - 1);
  v_start := p_from::timestamp at time zone v_tz;
  v_end := (p_to + 1)::timestamp at time zone v_tz;

  -- Stock now (active products; category filter).
  select jsonb_build_object(
    'total', count(*),
    'unknown', count(*) filter (where s.status = 'unknown'),
    'out', coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'category', c.name)
             order by p.name) filter (where s.status = 'out'), '[]'::jsonb),
    'low', coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'category', c.name)
             order by p.name) filter (where s.status = 'low'), '[]'::jsonb)
  ) into v_stock
  from public.products p
  join public.product_stock s on s.product_id = p.id
  left join public.product_categories c on c.id = p.category_id
  where p.restaurant_id = p_restaurant_id and p.archived_at is null
    and (p_category_id is null or p.category_id = p_category_id);

  -- Waste in the period (by occurrence date; category filter keeps products of that category).
  with w as (
    select r.reason_id, r.voided_at, coalesce(p.name, r.item_name) as item
    from public.waste_records r
    left join public.products p on p.id = r.product_id
    where r.restaurant_id = p_restaurant_id and r.occurred_on between p_from and p_to
      and (p_category_id is null or p.category_id = p_category_id)
  )
  select jsonb_build_object(
    'records', (select count(*) from w where voided_at is null),
    'voided', (select count(*) from w where voided_at is not null),
    'by_reason', coalesce((
      select jsonb_agg(jsonb_build_object('name', x.name, 'count', x.n) order by x.n desc, x.name)
      from (select wr.name, count(*) as n from w join public.waste_reasons wr on wr.id = w.reason_id
            where w.voided_at is null group by wr.id, wr.name) x), '[]'::jsonb),
    'top_items', coalesce((
      select jsonb_agg(jsonb_build_object('name', x.item, 'count', x.n) order by x.n desc, x.item)
      from (select item, count(*) as n from w where voided_at is null
            group by item order by count(*) desc, item limit 10) x), '[]'::jsonb)
  ) into v_waste;

  -- Checklists and cleaning (runs of the period; zone filter). Cancelled runs do not count.
  with r as (
    select id, kind, status, run_date from public.checklist_runs
    where restaurant_id = p_restaurant_id and run_date between p_from and p_to
      and status <> 'cancelled' and (p_zone_id is null or zone_id = p_zone_id)
  )
  select jsonb_build_object(
    'total', count(*) filter (where kind <> 'cleaning'),
    'completed', count(*) filter (where kind <> 'cleaning' and status = 'completed'),
    'missed', count(*) filter (where kind <> 'cleaning' and status = 'open' and run_date < v_today),
    'cleaning_total', count(*) filter (where kind = 'cleaning'),
    'cleaning_completed', count(*) filter (where kind = 'cleaning' and status = 'completed'),
    'cleaning_missed', count(*) filter (where kind = 'cleaning' and status = 'open' and run_date < v_today),
    'open_today', count(*) filter (where status = 'open' and run_date = v_today),
    'failed_items', (select count(*) from public.checklist_run_items i join r on r.id = i.run_id
                     where i.result = 'fail')
  ) into v_checklists
  from r;

  -- Mise en place (tasks of the period; zone filter). Cancelled tasks do not count.
  select jsonb_build_object(
    'total', count(*),
    'done', count(*) filter (where status = 'done'),
    'in_progress', count(*) filter (where status = 'in_progress'),
    'blocked', count(*) filter (where status = 'blocked'),
    'pending', count(*) filter (where status = 'pending' and task_date >= v_today),
    'overdue', count(*) filter (where status in ('pending', 'in_progress', 'blocked') and task_date < v_today)
  ) into v_prep
  from public.prep_tasks
  where restaurant_id = p_restaurant_id and task_date between p_from and p_to
    and status <> 'cancelled' and (p_zone_id is null or zone_id = p_zone_id);

  -- Orders placed in the period (supplier filter).
  with o as (
    select o.status, o.expected_date, o.supplier_id, s.name as supplier
    from public.purchase_orders o
    left join public.suppliers s on s.id = o.supplier_id
    where o.restaurant_id = p_restaurant_id
      and o.placed_at >= v_start and o.placed_at < v_end
      and (p_supplier_id is null or o.supplier_id = p_supplier_id)
  )
  select jsonb_build_object(
    'placed', (select count(*) from o where status <> 'cancelled'),
    'open', (select count(*) from o where status = 'placed'),
    'partial', (select count(*) from o where status = 'partially_received'),
    'received', (select count(*) from o where status = 'received'),
    'closed', (select count(*) from o where status = 'closed'),
    'cancelled', (select count(*) from o where status = 'cancelled'),
    'late', (select count(*) from o where status in ('placed', 'partially_received')
             and expected_date < v_today),
    'by_supplier', coalesce((
      select jsonb_agg(jsonb_build_object('name', x.supplier, 'count', x.n) order by x.n desc, x.supplier)
      from (select supplier, count(*) as n from o where status <> 'cancelled' and supplier is not null
            group by supplier order by count(*) desc, supplier limit 10) x), '[]'::jsonb)
  ) into v_orders;

  -- Temperatures: readings in force (corrected ones are replaced by their correction); zone filter.
  with eq as (
    select e.id, e.name, e.active, e.archived_at, cardinality(e.check_times) as checks,
           (e.created_at at time zone v_tz)::date as since
    from public.haccp_equipment e
    where e.restaurant_id = p_restaurant_id and (p_zone_id is null or e.zone_id = p_zone_id)
  ),
  rec as (
    select t.id, t.root_id, t.equipment_id, t.in_range, (t.measured_at at time zone v_tz)::date as d
    from public.temperature_records t
    join eq on eq.id = t.equipment_id
    where t.restaurant_id = p_restaurant_id
      and t.measured_at >= v_start and t.measured_at < v_end
      and not exists (select 1 from public.temperature_records c where c.corrects_id = t.id)
  ),
  per as (
    select eq.id, eq.name, eq.checks, eq.since, eq.active, eq.archived_at,
           count(rec.id) as readings,
           count(rec.id) filter (where not rec.in_range) as out_of_range,
           count(distinct rec.d) filter (where rec.d <= v_last) as days_with
    from eq left join rec on rec.equipment_id = eq.id
    group by eq.id, eq.name, eq.checks, eq.since, eq.active, eq.archived_at
  )
  select jsonb_build_object(
    'readings', (select count(*) from rec),
    'out_of_range', (select count(*) from rec where not in_range),
    'without_action', (select count(*) from rec where not in_range and not exists (
                         select 1 from public.corrective_actions a where a.record_id = rec.root_id)),
    'pending_review', (select count(distinct a.id) from public.corrective_actions a
                       join rec on rec.root_id = a.record_id where a.status = 'pending_review'),
    'equipment', coalesce((
      select jsonb_agg(jsonb_build_object(
          'name', per.name,
          'readings', per.readings,
          'out_of_range', per.out_of_range,
          -- Finished days in the period (since the equipment existed) with scheduled checks and
          -- not a single reading. Uses the current schedule; null when it has none.
          'days_without', case when per.checks > 0 and per.active and per.archived_at is null then
              greatest(0, v_last - greatest(p_from, per.since) + 1) - per.days_with end
        ) order by per.out_of_range desc, per.name)
      from per
      where (per.active and per.archived_at is null) or per.readings > 0), '[]'::jsonb)
  ) into v_haccp;

  -- Expiry: lots finished in the period, and the current state of active lots.
  with l as (
    select l.status, l.date_type, l.expiry_date, l.withdrawal_reason,
           (l.finished_at at time zone v_tz)::date as finished_on,
           (l.created_at at time zone v_tz)::date as created_on
    from public.product_lots l
    left join public.products p on p.id = l.product_id
    where l.restaurant_id = p_restaurant_id
      -- Only what the report can count: registered or finished in the period, or active now.
      and (l.status = 'active' or l.created_at >= v_start and l.created_at < v_end or l.finished_at >= v_start and l.finished_at < v_end)
      and (p_category_id is null or p.category_id = p_category_id)
      and (p_supplier_id is null or l.supplier_id = p_supplier_id)
  )
  select jsonb_build_object(
    'registered', (select count(*) from l where created_on between p_from and p_to),
    'consumed', (select count(*) from l where status = 'consumed' and finished_on between p_from and p_to),
    'withdrawn', (select count(*) from l where status = 'withdrawn' and finished_on between p_from and p_to),
    'withdrawn_by_reason', coalesce((
      select jsonb_agg(jsonb_build_object('reason', x.withdrawal_reason, 'count', x.n)
                       order by x.n desc, x.withdrawal_reason)
      from (select withdrawal_reason, count(*) as n from l
            where status = 'withdrawn' and finished_on between p_from and p_to
            group by withdrawal_reason) x), '[]'::jsonb),
    'expired_now', (select count(*) from l where status = 'active' and date_type = 'use_by'
                    and expiry_date < v_today),
    'best_before_past_now', (select count(*) from l where status = 'active'
                             and date_type = 'best_before' and expiry_date < v_today),
    'expiring_soon_now', (select count(*) from l where status = 'active'
                          and expiry_date between v_today and v_today + 2)
  ) into v_expiry;

  -- Incidents (zone filter).
  with i as (
    select i.status, i.priority, i.category, i.equipment_id, i.created_at, i.resolved_at,
           (i.created_at at time zone v_tz)::date as created_on,
           (i.resolved_at at time zone v_tz)::date as resolved_on
    from public.incidents i
    where i.restaurant_id = p_restaurant_id and (p_zone_id is null or i.zone_id = p_zone_id)
      -- Only what the report can count: created or resolved in the period, or open now.
      and (i.status in ('open', 'in_review', 'in_progress')
           or i.created_at >= v_start and i.created_at < v_end or i.resolved_at >= v_start and i.resolved_at < v_end)
  )
  select jsonb_build_object(
    'created', (select count(*) from i where created_on between p_from and p_to),
    'resolved', (select count(*) from i where resolved_on between p_from and p_to),
    'open_now', (select count(*) from i where status in ('open', 'in_review', 'in_progress')),
    'urgent_open_now', (select count(*) from i where status in ('open', 'in_review', 'in_progress')
                        and priority = 'urgent'),
    'median_hours_to_resolve', (
      select round((percentile_cont(0.5) within group (
               order by extract(epoch from resolved_at - created_at)) / 3600)::numeric, 1)
      from i where resolved_on between p_from and p_to),
    'by_category', coalesce((
      select jsonb_agg(jsonb_build_object('category', x.category, 'count', x.n) order by x.n desc, x.category)
      from (select category, count(*) as n from i where created_on between p_from and p_to
            group by category) x), '[]'::jsonb),
    'top_equipment', coalesce((
      select jsonb_agg(jsonb_build_object('name', x.name, 'count', x.n) order by x.n desc, x.name)
      from (select e.name, count(*) as n from i join public.haccp_equipment e on e.id = i.equipment_id
            where i.created_on between p_from and p_to
            group by e.id, e.name order by count(*) desc, e.name limit 5) x), '[]'::jsonb)
  ) into v_incidents;

  -- Activity: what was recorded in the period, whatever the filters.
  select jsonb_build_object(
    'stock_movements', (select count(*) from public.inventory_movements m
      where m.restaurant_id = p_restaurant_id
        and m.created_at >= v_start and m.created_at < v_end),
    'temperature_readings', (select count(*) from public.temperature_records t
      where t.restaurant_id = p_restaurant_id
        and t.measured_at >= v_start and t.measured_at < v_end),
    'checklists_completed', (select count(*) from public.checklist_runs r
      where r.restaurant_id = p_restaurant_id
        and r.completed_at >= v_start and r.completed_at < v_end),
    'prep_done', (select count(*) from public.prep_tasks pt
      where pt.restaurant_id = p_restaurant_id
        and pt.completed_at >= v_start and pt.completed_at < v_end),
    'waste_records', (select count(*) from public.waste_records w
      where w.restaurant_id = p_restaurant_id
        and w.occurred_on between p_from and p_to),
    'orders_placed', (select count(*) from public.purchase_orders o
      where o.restaurant_id = p_restaurant_id
        and o.placed_at >= v_start and o.placed_at < v_end),
    'receipts', (select count(*) from public.purchase_receipts pr
      where pr.restaurant_id = p_restaurant_id
        and pr.received_at >= v_start and pr.received_at < v_end),
    'incidents_created', (select count(*) from public.incidents i
      where i.restaurant_id = p_restaurant_id
        and i.created_at >= v_start and i.created_at < v_end),
    'lots_registered', (select count(*) from public.product_lots l
      where l.restaurant_id = p_restaurant_id
        and l.created_at >= v_start and l.created_at < v_end)
  ) into v_activity;

  return jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'today', v_today,
    'timezone', v_tz,
    'generated_at', now(),
    'stock', v_stock,
    'waste', v_waste,
    'checklists', v_checklists,
    'prep', v_prep,
    'orders', v_orders,
    'haccp', v_haccp,
    'expiry', v_expiry,
    'incidents', v_incidents,
    'activity', v_activity
  );
end;
$$;

-- Date limits of the activity counts and of finished lots / resolved incidents.
create index checklist_runs_completed_idx on public.checklist_runs (restaurant_id, completed_at)
  where completed_at is not null;
create index prep_tasks_completed_idx on public.prep_tasks (restaurant_id, completed_at)
  where completed_at is not null;
create index purchase_receipts_restaurant_idx on public.purchase_receipts (restaurant_id, received_at);
create index product_lots_finished_idx on public.product_lots (restaurant_id, finished_at)
  where finished_at is not null;
create index incidents_resolved_idx on public.incidents (restaurant_id, resolved_at)
  where resolved_at is not null;
create index incidents_created_idx on public.incidents (restaurant_id, created_at);

revoke execute on function public.report_overview(uuid, date, date, uuid, uuid, uuid)
  from public, anon;
grant execute on function public.report_overview(uuid, date, date, uuid, uuid, uuid)
  to authenticated;
