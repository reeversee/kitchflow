-- Phase 7c — staff schedules (horarios).
--
-- A planning calendar for the kitchen: shifts (also split and past-midnight), days off, vacations
-- and absences per person and day; shift templates; copying a week; publishing; and notices to the
-- people whose published schedule changes. It is NOT a legal working-time record (registro de
-- jornada) and has nothing to do with payroll.
--
-- Times are local wall-clock times of the restaurant (restaurants.timezone) on the entry's date;
-- an end time not after the start means "next day". Durations that cross a daylight-saving change
-- are computed on the device with the time zone.

-- ---------------------------------------------------------------------------
-- Shape of a shift
-- ---------------------------------------------------------------------------

-- Worked wall-clock minutes of a shift with an optional second part (split shift), or NULL when the
-- shape is invalid: missing or equal times, overlapping parts, or more than 24 h from start to end.
create or replace function private.shift_minutes(s1 time, e1 time, s2 time, e2 time)
returns integer
language plpgsql
immutable
set search_path = ''
as $$
declare
  a integer;
  b integer;
  c integer;
  d integer;
begin
  if s1 is null or e1 is null or s1 = e1 or (s2 is null) <> (e2 is null) then
    return null;
  end if;
  -- Whole minutes only (the app and the totals work in minutes).
  if extract(second from s1) <> 0 or extract(second from e1) <> 0
     or extract(second from coalesce(s2, '00:00')) <> 0
     or extract(second from coalesce(e2, '00:00')) <> 0 then
    return null;
  end if;
  a := (extract(epoch from s1) / 60)::integer;
  b := (extract(epoch from e1) / 60)::integer;
  if b <= a then
    b := b + 1440;
  end if;
  if s2 is null then
    return b - a;
  end if;
  if s2 = e2 then
    return null;
  end if;
  c := (extract(epoch from s2) / 60)::integer;
  d := (extract(epoch from e2) / 60)::integer;
  if c < a then
    c := c + 1440; -- the second part starts after midnight
  end if;
  if c < b then
    return null; -- overlaps the first part
  end if;
  while d <= c loop
    d := d + 1440;
  end loop;
  if d - a > 1440 then
    return null;
  end if;
  return (b - a) + (d - c);
end;
$$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

-- Who sees whose schedule. Absent row = 'team' (the usual kitchen board).
create table public.schedule_settings (
  restaurant_id uuid primary key references public.restaurants (id) on delete cascade,
  visibility text not null default 'team' check (visibility in ('own', 'team')),
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);

create table public.shift_templates (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  start_time time not null,
  end_time time not null,
  start_time_2 time,
  end_time_2 time,
  break_minutes integer not null default 0 check (break_minutes between 0 and 600),
  sort_order integer not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint shift_templates_tenant_key unique (restaurant_id, id),
  constraint shift_templates_shape check (
    private.shift_minutes(start_time, end_time, start_time_2, end_time_2) is not null
    and break_minutes < private.shift_minutes(start_time, end_time, start_time_2, end_time_2)
  )
);
create index shift_templates_restaurant_idx on public.shift_templates (restaurant_id, sort_order);
create trigger shift_templates_touch before update on public.shift_templates
  for each row execute function private.touch_updated_at();
create trigger shift_templates_tenant_immutable before update on public.shift_templates
  for each row execute function private.forbid_restaurant_change();

-- One row per planned week (Monday). Published weeks are visible to the team; drafts only to leads.
create table public.schedule_weeks (
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  week_start date not null check (extract(isodow from week_start) = 1),
  published_at timestamptz,
  published_by uuid references auth.users (id) on delete set null,
  -- Monotonic per week: every change takes the next value (stale editors are detected even when a
  -- cell is removed and created again).
  revision integer not null default 0,
  primary key (restaurant_id, week_start)
);

create table public.schedule_entries (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  user_id uuid not null,
  work_date date not null,
  week_start date not null,
  kind text not null check (kind in ('shift', 'day_off', 'vacation', 'absence')),
  start_time time,
  end_time time,
  start_time_2 time,
  end_time_2 time,
  break_minutes integer not null default 0 check (break_minutes between 0 and 600),
  template_id uuid,
  station text check (char_length(station) <= 40),
  note text check (char_length(note) <= 200),
  revision integer not null,
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint schedule_entries_member_fk foreign key (restaurant_id, user_id)
    references public.restaurant_memberships (restaurant_id, user_id) on delete cascade,
  constraint schedule_entries_week_fk foreign key (restaurant_id, week_start)
    references public.schedule_weeks (restaurant_id, week_start) on delete cascade,
  constraint schedule_entries_template_fk foreign key (restaurant_id, template_id)
    references public.shift_templates (restaurant_id, id),
  constraint schedule_entries_one_per_day unique (restaurant_id, user_id, work_date),
  constraint schedule_entries_week check (
    week_start = work_date - (extract(isodow from work_date)::integer - 1)
  ),
  constraint schedule_entries_shape check (
    (kind = 'shift'
      and private.shift_minutes(start_time, end_time, start_time_2, end_time_2) is not null
      and break_minutes < private.shift_minutes(start_time, end_time, start_time_2, end_time_2))
    or (kind <> 'shift' and start_time is null and end_time is null and start_time_2 is null
      and end_time_2 is null and break_minutes = 0 and template_id is null)
  )
);
create index schedule_entries_week_idx on public.schedule_entries (restaurant_id, week_start);
create index schedule_entries_user_idx on public.schedule_entries (user_id, work_date);

-- "Your schedule was published / changed": one unseen notice per person and day (or week).
-- Revision at which a cell was last emptied, so a stale editor (or a late retry) that saw the
-- cell empty before it was filled and emptied again cannot bring it back. Internal: no grants.
create table private.schedule_cleared_cells (
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  user_id uuid not null,
  work_date date not null,
  revision integer not null,
  primary key (restaurant_id, user_id, work_date)
);

-- One receipt per copy operation: a retry reports the original result, a reused id with other
-- weeks is refused. Internal: no grants.
create table private.schedule_copy_receipts (
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  operation_id uuid not null,
  from_week date not null,
  to_week date not null,
  copied integer not null,
  created_at timestamptz not null default now(),
  primary key (restaurant_id, operation_id)
);
revoke all on private.schedule_cleared_cells, private.schedule_copy_receipts from public;

create table public.schedule_notices (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  user_id uuid not null,
  week_start date not null,
  work_date date,
  kind text not null check (kind in ('published', 'changed')),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  seen_at timestamptz,
  constraint schedule_notices_member_fk foreign key (restaurant_id, user_id)
    references public.restaurant_memberships (restaurant_id, user_id) on delete cascade
);
create index schedule_notices_unseen_idx on public.schedule_notices (user_id, restaurant_id)
  where seen_at is null;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------

alter table public.schedule_settings enable row level security;
alter table public.shift_templates enable row level security;
alter table public.schedule_weeks enable row level security;
alter table public.schedule_entries enable row level security;
alter table public.schedule_notices enable row level security;

revoke all on public.schedule_settings, public.shift_templates, public.schedule_weeks,
  public.schedule_entries, public.schedule_notices from anon, authenticated;
grant select on public.schedule_settings, public.shift_templates, public.schedule_weeks,
  public.schedule_entries, public.schedule_notices to authenticated;
grant insert (restaurant_id, name, start_time, end_time, start_time_2, end_time_2, break_minutes,
  sort_order) on public.shift_templates to authenticated;
grant update (name, start_time, end_time, start_time_2, end_time_2, break_minutes, sort_order,
  archived_at) on public.shift_templates to authenticated;

create policy schedule_settings_select on public.schedule_settings for select to authenticated
  using ((select private.is_member(restaurant_id)));

create policy shift_templates_select on public.shift_templates for select to authenticated
  using ((select private.is_member(restaurant_id)));
create policy shift_templates_insert on public.shift_templates for insert to authenticated
  with check ((select private.has_role(restaurant_id, array['admin', 'head_chef'])));
create policy shift_templates_update on public.shift_templates for update to authenticated
  using ((select private.has_role(restaurant_id, array['admin', 'head_chef'])))
  with check ((select private.has_role(restaurant_id, array['admin', 'head_chef'])));

create policy schedule_weeks_select on public.schedule_weeks for select to authenticated
  using (
    (select private.has_role(restaurant_id, array['admin', 'head_chef']))
    or (published_at is not null and (select private.is_member(restaurant_id)))
  );

-- Leads see everything (drafts included). Others see published weeks only: their own entries, and
-- colleagues' when the restaurant shows the team schedule.
create policy schedule_entries_select on public.schedule_entries for select to authenticated
  using (
    (select private.has_role(restaurant_id, array['admin', 'head_chef']))
    or (
      (select private.is_member(restaurant_id))
      and exists (
        select 1 from public.schedule_weeks w
        where w.restaurant_id = schedule_entries.restaurant_id
          and w.week_start = schedule_entries.week_start
          and w.published_at is not null)
      and (
        user_id = (select auth.uid())
        or coalesce((select s.visibility from public.schedule_settings s
                     where s.restaurant_id = schedule_entries.restaurant_id), 'team') = 'team')
    )
  );

create policy schedule_notices_select on public.schedule_notices for select to authenticated
  using (user_id = (select auth.uid()) and (select private.is_member(restaurant_id)));

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function private.schedule_week(p_restaurant_id uuid, p_week_start date)
returns public.schedule_weeks
language plpgsql
security definer
set search_path = ''
as $$
declare
  w public.schedule_weeks;
begin
  insert into public.schedule_weeks (restaurant_id, week_start)
  values (p_restaurant_id, p_week_start)
  on conflict do nothing;
  select * into w from public.schedule_weeks
  where restaurant_id = p_restaurant_id and week_start = p_week_start
  for update;
  return w;
end;
$$;

create or replace function private.notify_schedule(
  p_restaurant_id uuid,
  p_user_id uuid,
  p_week_start date,
  p_work_date date,
  p_kind text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Nobody is told about their own edit.
  if p_user_id is not distinct from auth.uid() then
    return;
  end if;
  update public.schedule_notices
    set created_at = now(), created_by = auth.uid(), kind = p_kind
  where restaurant_id = p_restaurant_id and user_id = p_user_id and seen_at is null
    and week_start = p_week_start and work_date is not distinct from p_work_date;
  if not found then
    insert into public.schedule_notices (restaurant_id, user_id, week_start, work_date, kind, created_by)
    values (p_restaurant_id, p_user_id, p_week_start, p_work_date, p_kind, auth.uid());
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------------

-- A lead sets (or clears, with p_entry null or without kind) one person's day. p_expected_revision
-- is the cell as the editor saw it: the entry's revision (always > 0), or, for an empty cell, minus
-- the week revision seen then (0 for a week never touched). Someone else's change in between --
-- including a cell filled and emptied again -- is refused (stale_version) instead of overwritten.
-- Asking for what is already there is a no-op (retries). Returns the cell's new token.
-- Changes to a published week notify the person.
create or replace function public.set_schedule_entry(
  p_restaurant_id uuid,
  p_user_id uuid,
  p_work_date date,
  p_expected_revision integer,
  p_entry jsonb
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  w public.schedule_weeks;
  e public.schedule_entries;
  v_week date;
  v_kind text;
  v_s1 time;
  v_e1 time;
  v_s2 time;
  v_e2 time;
  v_break integer := 0;
  v_break_raw numeric;
  v_template uuid;
  v_station text;
  v_note text;
  v_minutes integer;
  v_same boolean;
  v_cleared integer;
begin
  perform private.require_role(p_restaurant_id, array['admin', 'head_chef']);
  if p_work_date is null or p_user_id is null then
    raise exception 'invalid_date' using errcode = '22023';
  end if;
  if not exists (select 1 from public.restaurant_memberships
                 where restaurant_id = p_restaurant_id and user_id = p_user_id and status = 'active') then
    raise exception 'invalid_member' using errcode = '22023';
  end if;
  if p_entry is not null and jsonb_typeof(p_entry) <> 'object' then
    raise exception 'invalid_entry' using errcode = '22023';
  end if;

  v_kind := nullif(p_entry ->> 'kind', '');
  if v_kind is not null and v_kind not in ('shift', 'day_off', 'vacation', 'absence') then
    raise exception 'invalid_entry' using errcode = '22023';
  end if;
  if v_kind = 'shift' then
    v_s1 := nullif(p_entry ->> 'start_time', '')::time;
    v_e1 := nullif(p_entry ->> 'end_time', '')::time;
    v_s2 := nullif(p_entry ->> 'start_time_2', '')::time;
    v_e2 := nullif(p_entry ->> 'end_time_2', '')::time;
    if jsonb_typeof(coalesce(p_entry -> 'break_minutes', '0'::jsonb)) <> 'number' then
      raise exception 'invalid_break' using errcode = '22023';
    end if;
    v_break_raw := coalesce((p_entry ->> 'break_minutes')::numeric, 0);
    v_minutes := private.shift_minutes(v_s1, v_e1, v_s2, v_e2);
    if v_minutes is null then
      raise exception 'invalid_shift' using errcode = '22023';
    end if;
    if v_break_raw < 0 or v_break_raw > 600 or v_break_raw <> trunc(v_break_raw)
       or v_break_raw >= v_minutes then
      raise exception 'invalid_break' using errcode = '22023';
    end if;
    v_break := v_break_raw::integer;
    v_template := nullif(p_entry ->> 'template_id', '')::uuid;
    if v_template is not null and not exists (
        select 1 from public.shift_templates where id = v_template and restaurant_id = p_restaurant_id) then
      raise exception 'invalid_template' using errcode = '22023';
    end if;
  end if;
  if v_kind is not null then
    v_station := private.clean_text(p_entry ->> 'station', 40);
    v_note := private.clean_text(p_entry ->> 'note', 200);
  end if;

  v_week := p_work_date - (extract(isodow from p_work_date)::integer - 1);
  w := private.schedule_week(p_restaurant_id, v_week);
  select * into e from public.schedule_entries
  where restaurant_id = p_restaurant_id and user_id = p_user_id and work_date = p_work_date
  for update;

  -- Already as requested (a retry, or two leads making the same change): nothing to do.
  v_same := case
    when e.id is null then v_kind is null
    else v_kind is not distinct from e.kind
      and v_s1 is not distinct from e.start_time and v_e1 is not distinct from e.end_time
      and v_s2 is not distinct from e.start_time_2 and v_e2 is not distinct from e.end_time_2
      and v_break = e.break_minutes and v_template is not distinct from e.template_id
      and v_station is not distinct from e.station and v_note is not distinct from e.note
  end;
  if v_same then
    return coalesce(e.revision, -w.revision);
  end if;
  if p_expected_revision is null then
    raise exception 'stale_version' using errcode = '40001';
  end if;
  if e.id is not null then
    if p_expected_revision <> e.revision then
      raise exception 'stale_version' using errcode = '40001';
    end if;
  else
    select revision into v_cleared from private.schedule_cleared_cells
    where restaurant_id = p_restaurant_id and user_id = p_user_id and work_date = p_work_date;
    if p_expected_revision > 0 or coalesce(v_cleared, 0) > -p_expected_revision then
      raise exception 'stale_version' using errcode = '40001';
    end if;
  end if;

  update public.schedule_weeks set revision = revision + 1
  where restaurant_id = p_restaurant_id and week_start = v_week
  returning * into w;

  if v_kind is null then
    delete from public.schedule_entries where id = e.id;
    insert into private.schedule_cleared_cells (restaurant_id, user_id, work_date, revision)
    values (p_restaurant_id, p_user_id, p_work_date, w.revision)
    on conflict (restaurant_id, user_id, work_date) do update set revision = excluded.revision;
  elsif e.id is null then
    insert into public.schedule_entries
      (restaurant_id, user_id, work_date, week_start, kind, start_time, end_time, start_time_2,
       end_time_2, break_minutes, template_id, station, note, revision, updated_by)
    values
      (p_restaurant_id, p_user_id, p_work_date, v_week, v_kind, v_s1, v_e1, v_s2, v_e2, v_break,
       v_template, v_station, v_note, w.revision, auth.uid());
  else
    update public.schedule_entries set
      kind = v_kind, start_time = v_s1, end_time = v_e1, start_time_2 = v_s2, end_time_2 = v_e2,
      break_minutes = v_break, template_id = v_template, station = v_station, note = v_note,
      revision = w.revision, updated_by = auth.uid(), updated_at = now()
    where id = e.id;
  end if;

  if w.published_at is not null then
    perform private.notify_schedule(p_restaurant_id, p_user_id, v_week, p_work_date, 'changed');
  end if;
  perform private.audit(p_restaurant_id, 'schedules.entry_set', 'schedule_entry', p_user_id,
    jsonb_build_object('date', p_work_date, 'kind', v_kind));
  return case when v_kind is null then -w.revision else w.revision end;
end;
$$;

-- Copy every active member's week into an empty week (e.g. the next one). Retried with the same
-- operation id it reports the earlier copy instead of failing.
create or replace function public.copy_schedule_week(
  p_restaurant_id uuid,
  p_from date,
  p_to date,
  p_operation_id uuid
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  w public.schedule_weeks;
  r private.schedule_copy_receipts;
  v_count integer;
begin
  perform private.require_role(p_restaurant_id, array['admin', 'head_chef']);
  if p_operation_id is null then
    raise exception 'id_required' using errcode = '22023';
  end if;
  if p_from is null or p_to is null or extract(isodow from p_from) <> 1
     or extract(isodow from p_to) <> 1 or p_from = p_to then
    raise exception 'invalid_week' using errcode = '22023';
  end if;
  w := private.schedule_week(p_restaurant_id, p_to);
  select * into r from private.schedule_copy_receipts
  where restaurant_id = p_restaurant_id and operation_id = p_operation_id;
  if r.operation_id is not null then
    if r.from_week <> p_from or r.to_week <> p_to then
      raise exception 'operation_conflict' using errcode = '22023';
    end if;
    return r.copied;
  end if;
  if exists (select 1 from public.schedule_entries
             where restaurant_id = p_restaurant_id and week_start = p_to) then
    raise exception 'week_not_empty' using errcode = '22023';
  end if;

  update public.schedule_weeks set revision = revision + 1
  where restaurant_id = p_restaurant_id and week_start = p_to
  returning * into w;
  insert into public.schedule_entries
    (restaurant_id, user_id, work_date, week_start, kind, start_time, end_time, start_time_2,
     end_time_2, break_minutes, template_id, station, note, revision, updated_by)
  select e.restaurant_id, e.user_id, e.work_date + (p_to - p_from), p_to, e.kind, e.start_time,
         e.end_time, e.start_time_2, e.end_time_2, e.break_minutes, e.template_id, e.station,
         e.note, w.revision, auth.uid()
  from public.schedule_entries e
  join public.restaurant_memberships m
    on m.restaurant_id = e.restaurant_id and m.user_id = e.user_id and m.status = 'active'
  where e.restaurant_id = p_restaurant_id and e.week_start = p_from;
  get diagnostics v_count = row_count;

  if w.published_at is not null then
    perform private.notify_schedule(p_restaurant_id, x.user_id, p_to, null, 'changed')
    from (select distinct user_id from public.schedule_entries
          where restaurant_id = p_restaurant_id and week_start = p_to) x;
  end if;
  perform private.audit(p_restaurant_id, 'schedules.week_copied', 'schedule_week', null,
    jsonb_build_object('from', p_from, 'to', p_to, 'entries', v_count));
  insert into private.schedule_copy_receipts (restaurant_id, operation_id, from_week, to_week, copied)
  values (p_restaurant_id, p_operation_id, p_from, p_to, v_count);
  return v_count;
end;
$$;

-- Publish a week: the team can see it and everyone with entries is told. Idempotent.
create or replace function public.publish_schedule_week(p_restaurant_id uuid, p_week_start date)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  w public.schedule_weeks;
begin
  perform private.require_role(p_restaurant_id, array['admin', 'head_chef']);
  if p_week_start is null or extract(isodow from p_week_start) <> 1 then
    raise exception 'invalid_week' using errcode = '22023';
  end if;
  w := private.schedule_week(p_restaurant_id, p_week_start);
  if w.published_at is not null then
    return w.published_at;
  end if;
  update public.schedule_weeks set published_at = now(), published_by = auth.uid()
  where restaurant_id = p_restaurant_id and week_start = p_week_start
  returning * into w;
  perform private.notify_schedule(p_restaurant_id, x.user_id, p_week_start, null, 'published')
  from (select distinct user_id from public.schedule_entries
        where restaurant_id = p_restaurant_id and week_start = p_week_start) x;
  perform private.audit(p_restaurant_id, 'schedules.published', 'schedule_week', null,
    jsonb_build_object('week', p_week_start));
  return w.published_at;
end;
$$;

-- Leads choose whether cooks see the whole team's published schedule or only their own.
create or replace function public.set_schedule_visibility(p_restaurant_id uuid, p_visibility text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_role(p_restaurant_id, array['admin', 'head_chef']);
  if p_visibility is null or p_visibility not in ('own', 'team') then
    raise exception 'invalid_visibility' using errcode = '22023';
  end if;
  insert into public.schedule_settings (restaurant_id, visibility, updated_by)
  values (p_restaurant_id, p_visibility, auth.uid())
  on conflict (restaurant_id) do update
    set visibility = excluded.visibility, updated_by = excluded.updated_by, updated_at = now();
  perform private.audit(p_restaurant_id, 'schedules.visibility', 'restaurant', p_restaurant_id,
    jsonb_build_object('visibility', p_visibility));
end;
$$;

-- "Seen": clears the caller's own notices in a restaurant.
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
end;
$$;

-- ---------------------------------------------------------------------------
-- Function privileges
-- ---------------------------------------------------------------------------

revoke execute on function
  private.schedule_week(uuid, date),
  private.notify_schedule(uuid, uuid, date, date, text)
  from public, anon, authenticated;
grant execute on function private.shift_minutes(time, time, time, time) to authenticated;

revoke execute on function
  public.set_schedule_entry(uuid, uuid, date, integer, jsonb),
  public.copy_schedule_week(uuid, date, date, uuid),
  public.publish_schedule_week(uuid, date),
  public.set_schedule_visibility(uuid, text),
  public.ack_schedule_notices(uuid)
  from public, anon;
grant execute on function
  public.set_schedule_entry(uuid, uuid, date, integer, jsonb),
  public.copy_schedule_week(uuid, date, date, uuid),
  public.publish_schedule_week(uuid, date),
  public.set_schedule_visibility(uuid, text),
  public.ack_schedule_notices(uuid)
  to authenticated;
