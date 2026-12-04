-- KitchFlow — Migration 0004: operational organisation (phase 5).
--
-- One engine for checklists AND cleaning (kind = 'cleaning'), plus mise en place (preparations).
--   * Templates describe WHAT and WHEN (daily / weekly days / monthly day / once).
--   * Runs are the concrete instance for one local date. Items are COPIED from the template when
--     the run is created, so editing a template never rewrites history.
--   * Runs and recurring preparations are generated lazily by ensure_today() when someone opens the
--     app (no cron, zero cost). UNIQUE (template_id, date) makes generation idempotent: concurrent
--     calls can never create duplicates.
--   * "Today" is always the restaurant's local date (restaurants.timezone), computed in SQL.

-- ---------------------------------------------------------------------------
-- Zones
-- ---------------------------------------------------------------------------

create table public.restaurant_zones (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  sort_order integer not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  constraint zones_tenant_key unique (restaurant_id, id)
);
create unique index zones_name_unique on public.restaurant_zones (restaurant_id, lower(name))
  where archived_at is null;
create trigger zones_tenant_immutable before update on public.restaurant_zones
  for each row execute function private.forbid_restaurant_change();

-- ---------------------------------------------------------------------------
-- Checklist & cleaning templates
-- ---------------------------------------------------------------------------

create table public.checklist_templates (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  description text check (char_length(description) <= 500),
  kind text not null default 'custom' check (kind in (
    'opening', 'closing', 'shift_change', 'service_prep', 'inventory', 'cleaning', 'food_safety', 'custom'
  )),
  zone_id uuid,
  frequency text not null default 'daily' check (frequency in ('daily', 'weekly', 'monthly', 'once')),
  weekdays smallint[] not null default '{}' check (weekdays <@ array[1, 2, 3, 4, 5, 6, 7]::smallint[]),
  month_day smallint check (month_day between 1 and 31),
  once_date date,
  due_time time,
  assigned_to uuid references auth.users (id) on delete set null,
  active boolean not null default true,
  archived_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint checklist_templates_tenant_key unique (restaurant_id, id),
  constraint checklist_templates_zone_fk foreign key (restaurant_id, zone_id)
    references public.restaurant_zones (restaurant_id, id),
  constraint checklist_templates_schedule check (
    (frequency = 'daily')
    or (frequency = 'weekly' and cardinality(weekdays) > 0)
    or (frequency = 'monthly' and month_day is not null)
    or (frequency = 'once' and once_date is not null)
  )
);
create index checklist_templates_restaurant_idx on public.checklist_templates (restaurant_id)
  where archived_at is null;

create table public.checklist_template_items (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null,
  template_id uuid not null,
  position integer not null default 0,
  text text not null check (char_length(btrim(text)) between 1 and 200),
  description text check (char_length(description) <= 500),
  response_type text not null default 'check' check (response_type in ('check', 'number', 'pass_fail', 'text')),
  unit_label text check (char_length(unit_label) <= 12),
  required boolean not null default true,
  archived_at timestamptz,
  constraint template_items_template_fk foreign key (restaurant_id, template_id)
    references public.checklist_templates (restaurant_id, id) on delete cascade
);
create index template_items_template_idx on public.checklist_template_items (template_id, position);

create table public.checklist_runs (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null,
  template_id uuid not null,
  run_date date not null,
  -- Snapshots: what the checklist WAS on that day.
  title text not null,
  kind text not null,
  zone_id uuid,
  due_at timestamptz,
  assigned_to uuid references auth.users (id) on delete set null,
  status text not null default 'open' check (status in ('open', 'completed', 'cancelled')),
  completed_at timestamptz,
  completed_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint checklist_runs_tenant_key unique (restaurant_id, id),
  constraint checklist_runs_template_fk foreign key (restaurant_id, template_id)
    references public.checklist_templates (restaurant_id, id) on delete cascade,
  constraint checklist_runs_zone_fk foreign key (restaurant_id, zone_id)
    references public.restaurant_zones (restaurant_id, id),
  constraint checklist_runs_one_per_day unique (template_id, run_date),
  constraint checklist_runs_completed_consistent check ((status = 'completed') = (completed_at is not null))
);
create index checklist_runs_restaurant_date_idx on public.checklist_runs (restaurant_id, run_date desc);

create table public.checklist_run_items (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null,
  run_id uuid not null,
  position integer not null default 0,
  text text not null,
  description text,
  response_type text not null check (response_type in ('check', 'number', 'pass_fail', 'text')),
  unit_label text,
  required boolean not null default true,
  done boolean not null default false,
  value_number numeric(12, 3),
  value_text text check (char_length(value_text) <= 300),
  result text check (result in ('ok', 'fail')),
  issue_note text check (char_length(issue_note) <= 300),
  done_by uuid references auth.users (id) on delete set null,
  done_at timestamptz,
  constraint run_items_run_fk foreign key (restaurant_id, run_id)
    references public.checklist_runs (restaurant_id, id) on delete cascade,
  constraint run_items_done_consistent check (done = (done_at is not null))
);
create index run_items_run_idx on public.checklist_run_items (run_id, position);

-- ---------------------------------------------------------------------------
-- Mise en place
-- ---------------------------------------------------------------------------

create table public.prep_templates (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  description text check (char_length(description) <= 500),
  quantity numeric(12, 3) check (quantity > 0 and quantity = round(quantity, 3)),
  unit_id uuid,
  zone_id uuid,
  shift text check (shift in ('morning', 'afternoon', 'evening')),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high')),
  weekdays smallint[] not null check (cardinality(weekdays) > 0 and weekdays <@ array[1, 2, 3, 4, 5, 6, 7]::smallint[]),
  assigned_to uuid references auth.users (id) on delete set null,
  active boolean not null default true,
  archived_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint prep_templates_tenant_key unique (restaurant_id, id),
  constraint prep_templates_unit_fk foreign key (restaurant_id, unit_id) references public.units (restaurant_id, id),
  constraint prep_templates_zone_fk foreign key (restaurant_id, zone_id) references public.restaurant_zones (restaurant_id, id)
);

create table public.prep_tasks (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  template_id uuid,
  task_date date not null,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  description text check (char_length(description) <= 500),
  quantity_target numeric(12, 3) check (quantity_target > 0 and quantity_target = round(quantity_target, 3)),
  quantity_done numeric(12, 3) not null default 0 check (quantity_done >= 0),
  unit_id uuid,
  zone_id uuid,
  shift text check (shift in ('morning', 'afternoon', 'evening')),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high')),
  assigned_to uuid references auth.users (id) on delete set null,
  status text not null default 'pending' check (status in ('pending', 'in_progress', 'done', 'blocked', 'cancelled')),
  block_reason text check (char_length(block_reason) <= 300),
  notes text check (char_length(notes) <= 500),
  created_by uuid references auth.users (id) on delete set null,
  completed_by uuid references auth.users (id) on delete set null,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint prep_tasks_tenant_key unique (restaurant_id, id),
  constraint prep_tasks_template_fk foreign key (restaurant_id, template_id)
    references public.prep_templates (restaurant_id, id) on delete set null (template_id),
  constraint prep_tasks_unit_fk foreign key (restaurant_id, unit_id) references public.units (restaurant_id, id),
  constraint prep_tasks_zone_fk foreign key (restaurant_id, zone_id) references public.restaurant_zones (restaurant_id, id),
  constraint prep_tasks_done_consistent check ((status = 'done') = (completed_at is not null)),
  constraint prep_tasks_blocked_reason check (status <> 'blocked' or block_reason is not null)
);
create unique index prep_tasks_one_per_template_day on public.prep_tasks (template_id, task_date)
  where template_id is not null;
create index prep_tasks_restaurant_date_idx on public.prep_tasks (restaurant_id, task_date);

create trigger checklist_templates_touch before update on public.checklist_templates
  for each row execute function private.touch_updated_at();
create trigger prep_tasks_touch before update on public.prep_tasks
  for each row execute function private.touch_updated_at();
create trigger checklist_templates_tenant_immutable before update on public.checklist_templates
  for each row execute function private.forbid_restaurant_change();
create trigger prep_templates_tenant_immutable before update on public.prep_templates
  for each row execute function private.forbid_restaurant_change();
create trigger prep_tasks_tenant_immutable before update on public.prep_tasks
  for each row execute function private.forbid_restaurant_change();

-- ---------------------------------------------------------------------------
-- Integrity helpers
-- ---------------------------------------------------------------------------

-- An assignee must be an active member of the same restaurant (not any account id).
create or replace function private.check_assignee()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.assigned_to is not null and not exists (
    select 1 from public.restaurant_memberships
    where restaurant_id = new.restaurant_id and user_id = new.assigned_to and status = 'active'
  ) then
    raise exception 'invalid_assignee' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger checklist_templates_assignee before insert or update of assigned_to on public.checklist_templates
  for each row execute function private.check_assignee();
create trigger prep_templates_assignee before insert or update of assigned_to on public.prep_templates
  for each row execute function private.check_assignee();
create trigger prep_tasks_assignee before insert or update of assigned_to on public.prep_tasks
  for each row execute function private.check_assignee();

create or replace function private.stamp_creator()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.created_by := auth.uid();
  return new;
end;
$$;
create trigger checklist_templates_creator before insert on public.checklist_templates
  for each row execute function private.stamp_creator();
create trigger prep_templates_creator before insert on public.prep_templates
  for each row execute function private.stamp_creator();
create trigger prep_tasks_creator before insert on public.prep_tasks
  for each row execute function private.stamp_creator();

-- Local "today" of a restaurant.
create or replace function private.local_today(p_restaurant_id uuid)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select (now() at time zone r.timezone)::date from public.restaurants r where r.id = p_restaurant_id;
$$;

-- Whether a template is due on a given local date. A monthly "31" runs on the last day of
-- shorter months (never silently skipped).
create or replace function private.checklist_due_on(p_t public.checklist_templates, p_date date)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case p_t.frequency
    when 'daily' then true
    when 'weekly' then extract(isodow from p_date)::smallint = any (p_t.weekdays)
    when 'monthly' then extract(day from p_date)::int = least(
      p_t.month_day::int,
      extract(day from (date_trunc('month', p_date) + interval '1 month - 1 day'))::int
    )
    when 'once' then p_t.once_date = p_date
    else false
  end;
$$;

-- Default zones in the restaurant's language (editable).
create or replace function private.seed_operation_defaults(p_restaurant_id uuid, p_locale text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  it boolean := p_locale = 'it';
begin
  if exists (select 1 from public.restaurant_zones where restaurant_id = p_restaurant_id) then
    return;
  end if;
  insert into public.restaurant_zones (restaurant_id, name, sort_order) values
    (p_restaurant_id, case when it then 'Cucina calda' else 'Cocina caliente' end, 10),
    (p_restaurant_id, case when it then 'Cucina fredda' else 'Cocina fría' end, 20),
    (p_restaurant_id, case when it then 'Pasticceria' else 'Pastelería' end, 30),
    (p_restaurant_id, case when it then 'Lavaggio' else 'Zona de lavado' end, 40),
    (p_restaurant_id, case when it then 'Magazzino e celle' else 'Almacén y cámaras' end, 50);
end;
$$;
select private.seed_operation_defaults(id, default_locale) from public.restaurants;

create or replace function private.seed_new_restaurant_operations()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.seed_operation_defaults(new.id, new.default_locale);
  return new;
end;
$$;
create trigger restaurants_seed_operations after insert on public.restaurants
  for each row execute function private.seed_new_restaurant_operations();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.restaurant_zones enable row level security;
alter table public.checklist_templates enable row level security;
alter table public.checklist_template_items enable row level security;
alter table public.checklist_runs enable row level security;
alter table public.checklist_run_items enable row level security;
alter table public.prep_templates enable row level security;
alter table public.prep_tasks enable row level security;

revoke all on public.restaurant_zones, public.checklist_templates, public.checklist_template_items,
  public.checklist_runs, public.checklist_run_items, public.prep_templates, public.prep_tasks
  from anon, authenticated;

-- Definition tables: members read, leads write (no DELETE: archive instead).
grant select on public.restaurant_zones, public.checklist_templates, public.checklist_template_items,
  public.prep_templates to authenticated;

grant insert (restaurant_id, name, sort_order) on public.restaurant_zones to authenticated;
grant update (name, sort_order, archived_at) on public.restaurant_zones to authenticated;

grant insert (restaurant_id, name, description, kind, zone_id, frequency, weekdays, month_day, once_date,
  due_time, assigned_to, active) on public.checklist_templates to authenticated;
grant update (name, description, kind, zone_id, frequency, weekdays, month_day, once_date, due_time,
  assigned_to, active, archived_at) on public.checklist_templates to authenticated;

grant insert (restaurant_id, template_id, position, text, description, response_type, unit_label, required)
  on public.checklist_template_items to authenticated;
grant update (position, text, description, response_type, unit_label, required, archived_at)
  on public.checklist_template_items to authenticated;

grant insert (restaurant_id, name, description, quantity, unit_id, zone_id, shift, priority, weekdays,
  assigned_to, active) on public.prep_templates to authenticated;
grant update (name, description, quantity, unit_id, zone_id, shift, priority, weekdays, assigned_to,
  active, archived_at) on public.prep_templates to authenticated;

do $$
declare
  t text;
begin
  foreach t in array array['restaurant_zones', 'checklist_templates', 'checklist_template_items', 'prep_templates']
  loop
    execute format('create policy %I on public.%I for select to authenticated using ((select private.is_member(restaurant_id)))', t || '_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check ((select private.has_role(restaurant_id, array[''admin'', ''head_chef''])))', t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using ((select private.has_role(restaurant_id, array[''admin'', ''head_chef'']))) with check ((select private.has_role(restaurant_id, array[''admin'', ''head_chef''])))', t || '_update', t);
  end loop;
end;
$$;

-- Runs & items: read by members; written only through RPCs.
grant select on public.checklist_runs, public.checklist_run_items to authenticated;
create policy checklist_runs_select on public.checklist_runs for select to authenticated
  using ((select private.is_member(restaurant_id)));
create policy checklist_run_items_select on public.checklist_run_items for select to authenticated
  using ((select private.is_member(restaurant_id)));

-- Prep tasks: members read; leads create and edit the definition; progress through an RPC.
grant select on public.prep_tasks to authenticated;
grant insert (restaurant_id, task_date, name, description, quantity_target, unit_id, zone_id, shift,
  priority, assigned_to, notes) on public.prep_tasks to authenticated;
grant update (task_date, name, description, quantity_target, unit_id, zone_id, shift, priority,
  assigned_to, notes) on public.prep_tasks to authenticated;
create policy prep_tasks_select on public.prep_tasks for select to authenticated
  using ((select private.is_member(restaurant_id)));
create policy prep_tasks_insert on public.prep_tasks for insert to authenticated
  with check ((select private.has_role(restaurant_id, array['admin', 'head_chef'])));
create policy prep_tasks_update on public.prep_tasks for update to authenticated
  using ((select private.has_role(restaurant_id, array['admin', 'head_chef'])))
  with check ((select private.has_role(restaurant_id, array['admin', 'head_chef'])));

-- ---------------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------------

-- Generates today's checklist runs and recurring preparations (idempotent). Any member may call it.
create or replace function public.ensure_today(p_restaurant_id uuid)
returns date
language plpgsql
security definer
set search_path = ''
as $$
declare
  today date;
  tz text;
  tpl public.checklist_templates;
  ptpl public.prep_templates;
  new_run uuid;
begin
  if not private.is_member(p_restaurant_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select timezone into tz from public.restaurants where id = p_restaurant_id;
  today := (now() at time zone tz)::date;

  for tpl in
    select * from public.checklist_templates
    where restaurant_id = p_restaurant_id and active and archived_at is null
  loop
    if private.checklist_due_on(tpl, today) then
      new_run := null;
      insert into public.checklist_runs
        (restaurant_id, template_id, run_date, title, kind, zone_id, due_at, assigned_to)
      values
        (p_restaurant_id, tpl.id, today, tpl.name, tpl.kind, tpl.zone_id,
         case when tpl.due_time is null then null else (today + tpl.due_time) at time zone tz end,
         tpl.assigned_to)
      on conflict (template_id, run_date) do nothing
      returning id into new_run;
      if new_run is not null then
        insert into public.checklist_run_items
          (restaurant_id, run_id, position, text, description, response_type, unit_label, required)
        select p_restaurant_id, new_run, position, text, description, response_type, unit_label, required
        from public.checklist_template_items
        where template_id = tpl.id and archived_at is null
        order by position;
      end if;
    end if;
  end loop;

  for ptpl in
    select * from public.prep_templates
    where restaurant_id = p_restaurant_id and active and archived_at is null
      and extract(isodow from today)::smallint = any (weekdays)
  loop
    insert into public.prep_tasks
      (restaurant_id, template_id, task_date, name, description, quantity_target, unit_id, zone_id,
       shift, priority, assigned_to)
    values
      (p_restaurant_id, ptpl.id, today, ptpl.name, ptpl.description, ptpl.quantity, ptpl.unit_id,
       ptpl.zone_id, ptpl.shift, ptpl.priority, ptpl.assigned_to)
    on conflict (template_id, task_date) where template_id is not null do nothing;
  end loop;

  return today;
end;
$$;

-- Records one checklist answer. Cooks may only fill in today's runs; leads may correct any day.
-- The run completes itself when every required item is done, and reopens if one is undone.
create or replace function public.set_run_item(
  p_item_id uuid,
  p_done boolean,
  p_value_number numeric default null,
  p_value_text text default null,
  p_result text default null,
  p_issue_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  item public.checklist_run_items;
  run public.checklist_runs;
  remaining integer;
begin
  select * into item from public.checklist_run_items where id = p_item_id;
  if item.id is null or not private.is_member(item.restaurant_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  select * into run from public.checklist_runs where id = item.run_id for update;
  if run.status = 'cancelled' then
    raise exception 'run_cancelled' using errcode = '22023';
  end if;
  if run.run_date <> private.local_today(run.restaurant_id)
     and not private.has_role(run.restaurant_id, array['admin', 'head_chef']) then
    raise exception 'past_run_locked' using errcode = '42501';
  end if;

  if p_done then
    if item.response_type = 'number' and (p_value_number is null or p_value_number <> round(p_value_number, 3)
        or abs(p_value_number) > 999999) then
      raise exception 'value_required' using errcode = '22023';
    end if;
    if item.response_type = 'pass_fail' and p_result is null then
      raise exception 'result_required' using errcode = '22023';
    end if;
    if item.response_type = 'text' and coalesce(btrim(p_value_text), '') = '' then
      raise exception 'value_required' using errcode = '22023';
    end if;
    if p_result = 'fail' and coalesce(btrim(p_issue_note), '') = '' then
      raise exception 'issue_note_required' using errcode = '22023';
    end if;
  end if;

  update public.checklist_run_items
    set done = p_done,
        value_number = case when p_done and item.response_type = 'number' then p_value_number else null end,
        value_text = case when p_done and item.response_type = 'text' then btrim(p_value_text) else null end,
        result = case when p_done and item.response_type = 'pass_fail' then p_result else null end,
        issue_note = case when p_done then nullif(btrim(p_issue_note), '') else null end,
        done_by = case when p_done then auth.uid() else null end,
        done_at = case when p_done then now() else null end
    where id = item.id;

  select count(*) into remaining from public.checklist_run_items
    where run_id = run.id and required and not done;
  if remaining = 0 and run.status = 'open' then
    update public.checklist_runs set status = 'completed', completed_at = now(), completed_by = auth.uid()
      where id = run.id;
  elsif remaining > 0 and run.status = 'completed' then
    update public.checklist_runs set status = 'open', completed_at = null, completed_by = null
      where id = run.id;
  end if;

  return jsonb_build_object('remaining', remaining,
    'status', (select status from public.checklist_runs where id = run.id));
end;
$$;

create or replace function public.cancel_run(p_run_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  run public.checklist_runs;
begin
  select * into run from public.checklist_runs where id = p_run_id for update;
  if run.id is null or not private.is_member(run.restaurant_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform private.require_role(run.restaurant_id, array['admin', 'head_chef']);
  update public.checklist_runs set status = 'cancelled', completed_at = null, completed_by = null
    where id = run.id;
end;
$$;

-- Progress on a preparation (any member). Quantities are what was actually made.
create or replace function public.set_prep_progress(
  p_task_id uuid,
  p_status text,
  p_quantity_done numeric default null,
  p_block_reason text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  task public.prep_tasks;
begin
  select * into task from public.prep_tasks where id = p_task_id for update;
  if task.id is null or not private.is_member(task.restaurant_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if p_status not in ('pending', 'in_progress', 'done', 'blocked', 'cancelled') then
    raise exception 'invalid_status' using errcode = '22023';
  end if;
  if p_status = 'cancelled' then
    perform private.require_role(task.restaurant_id, array['admin', 'head_chef']);
  end if;
  if task.status = 'cancelled' and not private.has_role(task.restaurant_id, array['admin', 'head_chef']) then
    raise exception 'task_cancelled' using errcode = '22023';
  end if;
  if p_quantity_done is not null and (p_quantity_done < 0 or p_quantity_done > 999999
      or p_quantity_done <> round(p_quantity_done, 3)) then
    raise exception 'invalid_quantity' using errcode = '22023';
  end if;
  if p_status = 'blocked' and coalesce(btrim(p_block_reason), '') = '' then
    raise exception 'block_reason_required' using errcode = '22023';
  end if;

  update public.prep_tasks
    set status = p_status,
        quantity_done = coalesce(p_quantity_done, quantity_done),
        block_reason = case when p_status = 'blocked' then btrim(p_block_reason) else null end,
        completed_at = case when p_status = 'done' then coalesce(completed_at, now()) else null end,
        completed_by = case when p_status = 'done' then coalesce(completed_by, auth.uid()) else null end
    where id = task.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Function privileges
-- ---------------------------------------------------------------------------

revoke execute on function
  private.check_assignee(),
  private.stamp_creator(),
  private.local_today(uuid),
  private.checklist_due_on(public.checklist_templates, date),
  private.seed_operation_defaults(uuid, text),
  private.seed_new_restaurant_operations()
  from public, anon, authenticated;

revoke execute on function
  public.ensure_today(uuid),
  public.set_run_item(uuid, boolean, numeric, text, text, text),
  public.cancel_run(uuid),
  public.set_prep_progress(uuid, text, numeric, text)
  from public, anon;
grant execute on function
  public.ensure_today(uuid),
  public.set_run_item(uuid, boolean, numeric, text, text, text),
  public.cancel_run(uuid),
  public.set_prep_progress(uuid, text, numeric, text)
  to authenticated;
