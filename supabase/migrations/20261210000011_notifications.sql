-- Phase 8a: internal notification centre.
--
-- Two sources, no cron and no paid service:
--  * Events (a reading out of range, a new or assigned incident, a task assigned by someone else,
--    a schedule change) are written by triggers, in the same transaction as the event.
--  * Situations (stock out or low, things to order, late orders, expiring lots, overdue tasks,
--    today's prep) are recomputed for the caller by refresh_notifications() when the app opens:
--    at most one notification per kind and day, kept up to date while unread and withdrawn when
--    the situation is gone.
-- Each person only ever sees their own notifications; kinds follow role, enabled modules and the
-- person's preferences. Duplicates are impossible by a unique key per person.

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  user_id uuid not null,
  kind text not null check (kind in (
    'stock_out', 'stock_low', 'to_order', 'order_late', 'expiry_soon', 'expired',
    'task_overdue', 'prep_pending', 'task_assigned', 'temperature', 'incident', 'schedule'
  )),
  dedupe_key text not null check (char_length(dedupe_key) between 1 and 200),
  -- Parameters for the text, which the app writes in the reader's language.
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object'),
  -- Always a path inside the app (never another site).
  link text not null check (link ~ '^/[A-Za-z0-9/_?=&.-]*$' and link !~ '^//'),
  occurrences integer not null default 1 check (occurrences > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  read_at timestamptz,
  constraint notifications_member_fk foreign key (restaurant_id, user_id)
    references public.restaurant_memberships (restaurant_id, user_id) on delete cascade,
  constraint notifications_dedupe unique (restaurant_id, user_id, dedupe_key)
);
create index notifications_user_idx on public.notifications (user_id, restaurant_id, updated_at desc);
create index notifications_unread_idx on public.notifications (user_id, restaurant_id)
  where read_at is null;

-- Only "off" switches are stored: everything relevant to the role is on by default.
create table public.notification_preferences (
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  user_id uuid not null,
  kind text not null check (kind in (
    'stock_out', 'stock_low', 'to_order', 'order_late', 'expiry_soon', 'expired',
    'task_overdue', 'prep_pending', 'task_assigned', 'temperature', 'incident', 'schedule'
  )),
  enabled boolean not null,
  updated_at timestamptz not null default now(),
  primary key (restaurant_id, user_id, kind),
  constraint notification_preferences_member_fk foreign key (restaurant_id, user_id)
    references public.restaurant_memberships (restaurant_id, user_id) on delete cascade
);

-- Last situation check per person (internal throttle). No grants.
create table private.notification_refreshes (
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  user_id uuid not null,
  refreshed_at timestamptz not null,
  primary key (restaurant_id, user_id)
);
revoke all on private.notification_refreshes from public;

-- Kinds only kitchen leads receive (they manage stock, purchasing and food-safety follow-up).
create or replace function private.notification_lead_kind(p_kind text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_kind in ('stock_out', 'stock_low', 'to_order', 'order_late', 'task_overdue', 'temperature');
$$;

-- Modules a kind belongs to (it is sent if any of them is enabled).
create or replace function private.notification_modules(p_kind text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case p_kind
    when 'stock_out' then array['inventory']
    when 'stock_low' then array['inventory']
    when 'to_order' then array['purchasing']
    when 'order_late' then array['purchasing']
    when 'expiry_soon' then array['expiry']
    when 'expired' then array['expiry']
    when 'task_overdue' then array['checklists', 'cleaning', 'mise_en_place']
    when 'prep_pending' then array['mise_en_place']
    when 'task_assigned' then array['mise_en_place']
    when 'temperature' then array['haccp']
    when 'incident' then array['incidents']
    when 'schedule' then array['schedules']
    else array[]::text[]
  end;
$$;

-- Can this person (still) receive this kind here? Active member, role and enabled modules.
create or replace function private.notification_eligible(p_restaurant_id uuid, p_user_id uuid, p_kind text)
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
    where m.restaurant_id = p_restaurant_id and m.user_id = p_user_id and m.status = 'active'
      and r.archived_at is null
      and (not private.notification_lead_kind(p_kind) or m.role in ('admin', 'head_chef'))
      and r.enabled_modules && private.notification_modules(p_kind)
  );
$$;

-- The same, for the caller only: used by RLS.
create or replace function private.my_notification_kind(p_restaurant_id uuid, p_kind text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null and private.notification_eligible(p_restaurant_id, auth.uid(), p_kind);
$$;

alter table public.notifications enable row level security;
alter table public.notification_preferences enable row level security;
revoke all on public.notifications, public.notification_preferences from anon, authenticated;
grant select on public.notifications, public.notification_preferences to authenticated;

-- Visible only while the kind still applies to the reader (current role and enabled modules): a
-- demoted cook no longer sees stock notices, a switched-off module hides its notices.
create policy notifications_select on public.notifications for select to authenticated
  using (user_id = (select auth.uid()) and private.my_notification_kind(restaurant_id, kind));
create policy notification_preferences_select on public.notification_preferences for select
  to authenticated
  using (user_id = (select auth.uid()) and (select private.is_member(restaurant_id)));

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- Active member, right role, module enabled and not switched off by the person.
create or replace function private.notification_wanted(p_restaurant_id uuid, p_user_id uuid, p_kind text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.notification_eligible(p_restaurant_id, p_user_id, p_kind)
    and not exists (
      select 1 from public.notification_preferences p
      where p.restaurant_id = p_restaurant_id and p.user_id = p_user_id and p.kind = p_kind
        and not p.enabled
    );
$$;

-- An event: new, or the same one again (unread again, counted, latest details).
create or replace function private.add_notification(
  p_restaurant_id uuid,
  p_user_id uuid,
  p_kind text,
  p_key text,
  p_data jsonb,
  p_link text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_user_id is null or not private.notification_wanted(p_restaurant_id, p_user_id, p_kind) then
    return;
  end if;
  insert into public.notifications (restaurant_id, user_id, kind, dedupe_key, data, link)
  values (p_restaurant_id, p_user_id, p_kind, p_key, p_data, p_link)
  on conflict (restaurant_id, user_id, dedupe_key) do update
    set data = excluded.data,
        link = excluded.link,
        occurrences = public.notifications.occurrences + 1,
        updated_at = now(),
        read_at = null;
end;
$$;

-- A situation today: one per kind and day, refreshed while unread, withdrawn when it is over.
-- Unread notices of earlier days of the same kind are superseded by today's.
create or replace function private.set_state_notification(
  p_restaurant_id uuid,
  p_user_id uuid,
  p_kind text,
  p_today date,
  p_count bigint,
  p_names text[],
  p_link text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text := p_kind || ':' || p_today;
  v_wanted boolean := p_count > 0 and private.notification_wanted(p_restaurant_id, p_user_id, p_kind);
  v_data jsonb := jsonb_build_object('count', p_count, 'names', to_jsonb(coalesce(p_names, '{}')));
begin
  delete from public.notifications
  where restaurant_id = p_restaurant_id and user_id = p_user_id and kind = p_kind
    and read_at is null and (dedupe_key <> v_key or not v_wanted);
  if not v_wanted then
    return;
  end if;
  insert into public.notifications (restaurant_id, user_id, kind, dedupe_key, data, link)
  values (p_restaurant_id, p_user_id, p_kind, v_key, v_data, p_link)
  on conflict (restaurant_id, user_id, dedupe_key) do update
    set data = excluded.data, updated_at = now()
    where public.notifications.read_at is null and public.notifications.data <> excluded.data;
end;
$$;

-- Same columns and rules as before; the balance is now summed per product (lateral), so filtering
-- by restaurant or product never aggregates other restaurants' balances first.
create or replace view public.product_stock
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
left join lateral (
  select sum(ib.quantity) as total
  from public.inventory_balances ib
  where ib.product_id = p.id
) b on true;

-- ---------------------------------------------------------------------------
-- Event triggers
-- ---------------------------------------------------------------------------

-- Out-of-range reading → leads (not the person who took it); one per equipment and day.
create or replace function private.notify_temperature()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
  v_day date;
  v_user uuid;
begin
  if new.in_range then
    return null;
  end if;
  select e.name into v_name from public.haccp_equipment e where e.id = new.equipment_id;
  select (new.measured_at at time zone r.timezone)::date into v_day
  from public.restaurants r where r.id = new.restaurant_id;
  for v_user in
    select m.user_id from public.restaurant_memberships m
    where m.restaurant_id = new.restaurant_id and m.status = 'active'
      and m.role in ('admin', 'head_chef') and m.user_id is distinct from new.recorded_by
  loop
    perform private.add_notification(new.restaurant_id, v_user, 'temperature',
      'temperature:' || new.equipment_id || ':' || v_day,
      jsonb_build_object('equipment', v_name, 'value', new.value, 'min', new.min_temp,
                         'max', new.max_temp, 'date', v_day),
      '/haccp/equipment/' || new.equipment_id);
  end loop;
  return null;
end;
$$;

create trigger temperature_records_notify after insert on public.temperature_records
  for each row execute function private.notify_temperature();

-- New incident → leads; assigned → the assignee; resolved → whoever reported it.
-- Nobody is told about their own action.
create or replace function private.notify_incident()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- Who acted: the caller; for a new incident without a caller (SQL editor), whoever reported it.
  v_actor uuid := case when tg_op = 'INSERT' then coalesce(auth.uid(), new.created_by) else auth.uid() end;
  v_link text := '/incidents/' || new.id;
  v_user uuid;
begin
  if tg_op = 'INSERT' then
    for v_user in
      select m.user_id from public.restaurant_memberships m
      where m.restaurant_id = new.restaurant_id and m.status = 'active'
        and m.role in ('admin', 'head_chef') and m.user_id is distinct from v_actor
        and m.user_id is distinct from new.assigned_to
    loop
      perform private.add_notification(new.restaurant_id, v_user, 'incident', 'incident:' || new.id,
        jsonb_build_object('event', 'created', 'title', new.title, 'priority', new.priority), v_link);
    end loop;
  end if;
  if new.assigned_to is not null and new.assigned_to is distinct from v_actor
     and (tg_op = 'INSERT' or new.assigned_to is distinct from old.assigned_to) then
    perform private.add_notification(new.restaurant_id, new.assigned_to, 'incident',
      'incident_assigned:' || new.id,
      jsonb_build_object('event', 'assigned', 'title', new.title, 'priority', new.priority), v_link);
  end if;
  if tg_op = 'UPDATE' and new.status = 'resolved' and old.status is distinct from 'resolved'
     and new.created_by is distinct from v_actor then
    perform private.add_notification(new.restaurant_id, new.created_by, 'incident',
      'incident_resolved:' || new.id,
      jsonb_build_object('event', 'resolved', 'title', new.title, 'priority', new.priority), v_link);
  end if;
  return null;
end;
$$;

create trigger incidents_notify after insert or update of assigned_to, status on public.incidents
  for each row execute function private.notify_incident();

-- A prep task assigned by someone else. Daily tasks generated from a template are covered by the
-- "today's prep" situation instead (otherwise every day would bring the same notice).
create or replace function private.notify_prep_assignment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.assigned_to is null or new.assigned_to is not distinct from auth.uid()
     or new.status in ('done', 'cancelled')
     or (tg_op = 'INSERT' and new.template_id is not null)
     or (tg_op = 'UPDATE' and new.assigned_to is not distinct from old.assigned_to) then
    return null;
  end if;
  perform private.add_notification(new.restaurant_id, new.assigned_to, 'task_assigned',
    'prep_assigned:' || new.id,
    jsonb_build_object('name', new.name, 'date', new.task_date), '/mise-en-place');
  return null;
end;
$$;

create trigger prep_tasks_notify after insert or update of assigned_to on public.prep_tasks
  for each row execute function private.notify_prep_assignment();

-- Schedule published or changed (the notice already skips the person's own edits).
create or replace function private.notify_schedule_notice()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.add_notification(new.restaurant_id, new.user_id, 'schedule',
    'schedule:' || new.week_start,
    jsonb_build_object('event', new.kind, 'week_start', new.week_start, 'date', new.work_date),
    '/schedules');
  return null;
end;
$$;

create trigger schedule_notices_notify after insert or update of created_at on public.schedule_notices
  for each row when (new.seen_at is null) execute function private.notify_schedule_notice();

-- ---------------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------------

-- Recomputes the caller's situations (at most once a minute) and clears old notifications.
create or replace function public.refresh_notifications(p_restaurant_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_tz text;
  v_modules text[];
  v_today date;
  v_count bigint;
  v_names text[];
begin
  if v_uid is null or not private.is_member(p_restaurant_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  insert into private.notification_refreshes as nr (restaurant_id, user_id, refreshed_at)
  values (p_restaurant_id, v_uid, now())
  on conflict (restaurant_id, user_id) do update set refreshed_at = now()
    where nr.refreshed_at < now() - interval '1 minute';
  if not found then
    return;
  end if;

  select r.timezone, r.enabled_modules into v_tz, v_modules
  from public.restaurants r where r.id = p_restaurant_id;
  v_today := (now() at time zone v_tz)::date;

  delete from public.notifications
  where restaurant_id = p_restaurant_id and user_id = v_uid
    and (read_at < now() - interval '30 days' or updated_at < now() - interval '90 days');

  -- Each situation is only computed for kinds the caller receives (0 = withdraw what is unread).
  -- Stock (active products).
  v_count := 0;
  v_names := null;
  if private.notification_wanted(p_restaurant_id, v_uid, 'stock_out') then
    select count(*), (array_agg(p.name order by p.name))[1:3] into v_count, v_names
    from public.products p join public.product_stock s on s.product_id = p.id
    where p.restaurant_id = p_restaurant_id and p.archived_at is null and s.status = 'out';
  end if;
  perform private.set_state_notification(p_restaurant_id, v_uid, 'stock_out', v_today, v_count,
    v_names, '/inventory?status=out');
  v_count := 0;
  v_names := null;
  if private.notification_wanted(p_restaurant_id, v_uid, 'stock_low') then
    select count(*), (array_agg(p.name order by p.name))[1:3] into v_count, v_names
    from public.products p join public.product_stock s on s.product_id = p.id
    where p.restaurant_id = p_restaurant_id and p.archived_at is null and s.status = 'low';
  end if;
  perform private.set_state_notification(p_restaurant_id, v_uid, 'stock_low', v_today, v_count,
    v_names, '/inventory?status=low');

  -- Purchasing: needs not yet ordered, and orders past their expected date.
  v_count := 0;
  v_names := null;
  if private.notification_wanted(p_restaurant_id, v_uid, 'to_order') then
    select count(*), (array_agg(p.name order by p.name))[1:3] into v_count, v_names
    from public.purchase_requirements q join public.products p on p.id = q.product_id
    where q.restaurant_id = p_restaurant_id and q.status in ('pending', 'reviewed');
  end if;
  perform private.set_state_notification(p_restaurant_id, v_uid, 'to_order', v_today, v_count,
    v_names, '/purchasing');
  v_count := 0;
  v_names := null;
  if private.notification_wanted(p_restaurant_id, v_uid, 'order_late') then
    select count(*), (array_agg(coalesce(s.name, '') order by o.expected_date))[1:3]
      into v_count, v_names
    from public.purchase_orders o left join public.suppliers s on s.id = o.supplier_id
    where o.restaurant_id = p_restaurant_id and o.status in ('placed', 'partially_received')
      and o.expected_date < v_today;
  end if;
  perform private.set_state_notification(p_restaurant_id, v_uid, 'order_late', v_today, v_count,
    v_names, '/purchasing');

  -- Expiry (active lots): use-by date passed, or any date within two days.
  v_count := 0;
  v_names := null;
  if private.notification_wanted(p_restaurant_id, v_uid, 'expired') then
    select count(*), (array_agg(coalesce(p.name, l.item_name) order by l.expiry_date))[1:3]
      into v_count, v_names
    from public.product_lots l left join public.products p on p.id = l.product_id
    where l.restaurant_id = p_restaurant_id and l.status = 'active' and l.date_type = 'use_by'
      and l.expiry_date < v_today;
  end if;
  perform private.set_state_notification(p_restaurant_id, v_uid, 'expired', v_today, v_count,
    v_names, '/expiry');
  v_count := 0;
  v_names := null;
  if private.notification_wanted(p_restaurant_id, v_uid, 'expiry_soon') then
    select count(*), (array_agg(coalesce(p.name, l.item_name) order by l.expiry_date))[1:3]
      into v_count, v_names
    from public.product_lots l left join public.products p on p.id = l.product_id
    where l.restaurant_id = p_restaurant_id and l.status = 'active'
      and l.expiry_date between v_today and v_today + 2;
  end if;
  perform private.set_state_notification(p_restaurant_id, v_uid, 'expiry_soon', v_today, v_count,
    v_names, '/expiry');

  -- Overdue in the last 7 days: checklists/cleaning left open and prep not done.
  v_count := 0;
  v_names := null;
  if private.notification_wanted(p_restaurant_id, v_uid, 'task_overdue') then
    select count(*), (array_agg(x.name order by x.d, x.name))[1:3] into v_count, v_names
    from (
      select r.title as name, r.run_date as d from public.checklist_runs r
      where r.restaurant_id = p_restaurant_id and r.status = 'open'
        and r.run_date between v_today - 7 and v_today - 1
        and (case when r.kind = 'cleaning' then 'cleaning' else 'checklists' end) = any (v_modules)
      union all
      select t.name, t.task_date from public.prep_tasks t
      where t.restaurant_id = p_restaurant_id and t.status in ('pending', 'in_progress', 'blocked')
        and t.task_date between v_today - 7 and v_today - 1 and 'mise_en_place' = any (v_modules)
    ) x;
  end if;
  perform private.set_state_notification(p_restaurant_id, v_uid, 'task_overdue', v_today, v_count,
    v_names, '/tasks');

  -- My prep for today.
  v_count := 0;
  v_names := null;
  if private.notification_wanted(p_restaurant_id, v_uid, 'prep_pending') then
    select count(*), (array_agg(t.name order by t.name))[1:3] into v_count, v_names
    from public.prep_tasks t
    where t.restaurant_id = p_restaurant_id and t.assigned_to = v_uid and t.task_date = v_today
      and t.status in ('pending', 'in_progress', 'blocked');
  end if;
  perform private.set_state_notification(p_restaurant_id, v_uid, 'prep_pending', v_today, v_count,
    v_names, '/mise-en-place');
end;
$$;

-- Marks the caller's notifications as read: the given ones, or all of them when p_ids is null.
create or replace function public.mark_notifications_read(p_restaurant_id uuid, p_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if auth.uid() is null or not private.is_member(p_restaurant_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.notifications set read_at = now()
  where restaurant_id = p_restaurant_id and user_id = auth.uid() and read_at is null
    and (p_ids is null or id = any (p_ids));
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Switches a kind on or off for the caller. Lead-only kinds cannot be set by cooks. Switching off
-- also marks what is pending of that kind as read.
create or replace function public.set_notification_preference(
  p_restaurant_id uuid,
  p_kind text,
  p_enabled boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.is_member(p_restaurant_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_enabled is null or cardinality(private.notification_modules(p_kind)) = 0
     or (private.notification_lead_kind(p_kind)
         and not private.has_role(p_restaurant_id, array['admin', 'head_chef'])) then
    raise exception 'invalid_kind' using errcode = '22023';
  end if;
  insert into public.notification_preferences (restaurant_id, user_id, kind, enabled)
  values (p_restaurant_id, auth.uid(), p_kind, p_enabled)
  on conflict (restaurant_id, user_id, kind) do update
    set enabled = excluded.enabled, updated_at = now();
  if not p_enabled then
    update public.notifications set read_at = now()
    where restaurant_id = p_restaurant_id and user_id = auth.uid() and kind = p_kind
      and read_at is null;
  end if;
end;
$$;

-- "Seen" on the schedule page also reads the schedule notifications.
create or replace function public.ack_schedule_notices(p_restaurant_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_member(p_restaurant_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.schedule_notices set seen_at = now()
  where restaurant_id = p_restaurant_id and user_id = auth.uid() and seen_at is null;
  update public.notifications set read_at = now()
  where restaurant_id = p_restaurant_id and user_id = auth.uid() and kind = 'schedule'
    and read_at is null;
end;
$$;

-- ---------------------------------------------------------------------------
-- Function privileges
-- ---------------------------------------------------------------------------

revoke execute on function
  private.notification_eligible(uuid, uuid, text),
  private.notification_lead_kind(text),
  private.notification_modules(text),
  private.notification_wanted(uuid, uuid, text),
  private.add_notification(uuid, uuid, text, text, jsonb, text),
  private.set_state_notification(uuid, uuid, text, date, bigint, text[], text),
  private.notify_temperature(),
  private.notify_incident(),
  private.notify_prep_assignment(),
  private.notify_schedule_notice()
  from public, anon, authenticated;
-- Used by the notifications RLS policy (answers only about the caller).
revoke execute on function private.my_notification_kind(uuid, text) from public, anon;
grant execute on function private.my_notification_kind(uuid, text) to authenticated;

revoke execute on function
  public.refresh_notifications(uuid),
  public.mark_notifications_read(uuid, uuid[]),
  public.set_notification_preference(uuid, text, boolean)
  from public, anon;
grant execute on function
  public.refresh_notifications(uuid),
  public.mark_notifications_read(uuid, uuid[]),
  public.set_notification_preference(uuid, text, boolean)
  to authenticated;
