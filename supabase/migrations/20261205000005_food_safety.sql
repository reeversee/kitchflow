-- KitchFlow — Migration 0005: food safety I (phase 6a) — temperature controls (APPCC support),
-- corrective actions and incidents.
--
--   * Equipment limits are configured by the restaurant from ITS APPCC plan; the app proposes no
--     universal values. Limit changes are audited.
--   * Temperature records are IMMUTABLE. A mistake is fixed with a correction: a new record that
--     points at the one it replaces (corrects_id), with a mandatory reason. The original stays
--     visible forever, so history is never modified silently.
--   * Every measurement event has a root record (root_id). An out-of-range measurement requires
--     the corrective action taken; a lead then reviews it.
--   * Records carry a snapshot of the limits in force when measured, so editing equipment never
--     reinterprets the past.
--   * Incidents are written only through RPCs; every change leaves an immutable event.

-- ---------------------------------------------------------------------------
-- Equipment
-- ---------------------------------------------------------------------------

create table public.haccp_equipment (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  type text not null default 'fridge' check (type in (
    'fridge', 'cold_room', 'freezer', 'refrigerated_table', 'hot_holding', 'other'
  )),
  zone_id uuid,
  min_temp numeric(4, 1) check (min_temp between -60 and 120),
  max_temp numeric(4, 1) check (max_temp between -60 and 120),
  -- Local times of day at which a reading is expected (empty = readings on demand only).
  check_times time[] not null default '{}' check (cardinality(check_times) <= 12),
  active boolean not null default true,
  archived_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint haccp_equipment_tenant_key unique (restaurant_id, id),
  constraint haccp_equipment_zone_fk foreign key (restaurant_id, zone_id)
    references public.restaurant_zones (restaurant_id, id),
  constraint haccp_equipment_limits check (
    (min_temp is not null or max_temp is not null)
    and (min_temp is null or max_temp is null or min_temp <= max_temp)
  )
);
create unique index haccp_equipment_name_unique on public.haccp_equipment (restaurant_id, lower(name))
  where archived_at is null;

create trigger haccp_equipment_touch before update on public.haccp_equipment
  for each row execute function private.touch_updated_at();
create trigger haccp_equipment_tenant_immutable before update on public.haccp_equipment
  for each row execute function private.forbid_restaurant_change();
create trigger haccp_equipment_creator before insert on public.haccp_equipment
  for each row execute function private.stamp_creator();

-- Sorted, without duplicates: keeps slot computation simple and predictable.
create or replace function private.normalize_check_times()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.check_times := coalesce((select array_agg(distinct t order by t) from unnest(new.check_times) t where t is not null), '{}');
  return new;
end;
$$;
create trigger haccp_equipment_check_times before insert or update of check_times on public.haccp_equipment
  for each row execute function private.normalize_check_times();

-- APPCC limits are part of the plan: every change is recorded in the audit log.
create or replace function private.audit_equipment_limits()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.min_temp is distinct from old.min_temp or new.max_temp is distinct from old.max_temp then
    perform private.audit(new.restaurant_id, 'haccp.limits_changed', 'haccp_equipment', new.id,
      jsonb_build_object('name', new.name, 'old_min', old.min_temp, 'old_max', old.max_temp,
                         'new_min', new.min_temp, 'new_max', new.max_temp));
  end if;
  return null;
end;
$$;
create trigger haccp_equipment_audit_limits after update of min_temp, max_temp on public.haccp_equipment
  for each row execute function private.audit_equipment_limits();

-- ---------------------------------------------------------------------------
-- Temperature records & corrective actions
-- ---------------------------------------------------------------------------

create table public.temperature_records (
  id uuid primary key,
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  equipment_id uuid not null,
  value numeric(4, 1) not null check (value between -60 and 120),
  -- Snapshot of the limits in force at measurement time.
  min_temp numeric(4, 1),
  max_temp numeric(4, 1),
  in_range boolean not null,
  measured_at timestamptz not null,
  notes text check (char_length(notes) <= 300),
  recorded_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  root_id uuid not null,
  corrects_id uuid,
  correction_reason text check (char_length(correction_reason) between 3 and 300),
  operation_id uuid not null,
  request_hash text not null,
  constraint temperature_records_tenant_key unique (restaurant_id, id),
  constraint temperature_records_equipment_fk foreign key (restaurant_id, equipment_id)
    references public.haccp_equipment (restaurant_id, id) on delete cascade,
  constraint temperature_records_root_fk foreign key (restaurant_id, root_id)
    references public.temperature_records (restaurant_id, id) on delete cascade,
  constraint temperature_records_corrects_fk foreign key (restaurant_id, corrects_id)
    references public.temperature_records (restaurant_id, id) on delete cascade,
  constraint temperature_records_correction_reason check ((corrects_id is null) = (correction_reason is null)),
  constraint temperature_records_root_consistent check ((corrects_id is null) = (root_id = id)),
  -- A record can be corrected once: corrections form a single chain, the last one is in force.
  constraint temperature_records_one_correction unique (corrects_id),
  constraint temperature_records_operation unique (restaurant_id, operation_id)
);
create index temperature_records_equipment_idx on public.temperature_records (equipment_id, measured_at desc);
create index temperature_records_restaurant_idx on public.temperature_records (restaurant_id, measured_at desc);

create table public.corrective_actions (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null,
  -- The measurement event (root record) that deviated.
  record_id uuid not null,
  action text not null check (char_length(btrim(action)) between 3 and 500),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  status text not null default 'pending_review' check (status in ('pending_review', 'reviewed')),
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  review_note text check (char_length(review_note) <= 300),
  constraint corrective_actions_tenant_key unique (restaurant_id, id),
  constraint corrective_actions_record_fk foreign key (restaurant_id, record_id)
    references public.temperature_records (restaurant_id, id) on delete cascade,
  constraint corrective_actions_one_per_record unique (record_id),
  constraint corrective_actions_reviewed_consistent check ((status = 'reviewed') = (reviewed_at is not null))
);
create index corrective_actions_pending_idx on public.corrective_actions (restaurant_id)
  where status = 'pending_review';

-- ---------------------------------------------------------------------------
-- Incidents
-- ---------------------------------------------------------------------------

create table public.incidents (
  -- Generated by the client so that a retried creation never duplicates the incident.
  id uuid primary key,
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 3 and 100),
  description text check (char_length(description) <= 1000),
  category text not null check (category in (
    'breakdown', 'missing_product', 'cleaning', 'temperature', 'supplier', 'equipment', 'operational', 'other'
  )),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  zone_id uuid,
  equipment_id uuid,
  status text not null default 'open' check (status in ('open', 'in_review', 'in_progress', 'resolved', 'closed')),
  assigned_to uuid references auth.users (id) on delete set null,
  resolution text check (char_length(resolution) <= 1000),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references auth.users (id) on delete set null,
  closed_at timestamptz,
  request_hash text not null,
  constraint incidents_tenant_key unique (restaurant_id, id),
  constraint incidents_zone_fk foreign key (restaurant_id, zone_id)
    references public.restaurant_zones (restaurant_id, id),
  constraint incidents_equipment_fk foreign key (restaurant_id, equipment_id)
    references public.haccp_equipment (restaurant_id, id),
  constraint incidents_resolution_required check (status not in ('resolved', 'closed') or resolution is not null)
);
create index incidents_restaurant_idx on public.incidents (restaurant_id, status, created_at desc);

create trigger incidents_touch before update on public.incidents
  for each row execute function private.touch_updated_at();
create trigger incidents_assignee before insert or update of assigned_to on public.incidents
  for each row execute function private.check_assignee();

create table public.incident_events (
  -- Client-generated as well: a retried comment or change is applied once.
  id uuid primary key,
  restaurant_id uuid not null,
  incident_id uuid not null,
  kind text not null check (kind in ('created', 'comment', 'status', 'assigned', 'priority')),
  body text check (char_length(body) <= 1000),
  from_value text,
  to_value text,
  actor_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint incident_events_incident_fk foreign key (restaurant_id, incident_id)
    references public.incidents (restaurant_id, id) on delete cascade
);
create index incident_events_incident_idx on public.incident_events (incident_id, created_at);

-- Receipt of every incident operation (comment, status, triage), even when nothing changed:
-- a retried request is recognised and a reused id with different content is rejected.
-- Internal: written and read only by the RPCs below (RLS on, no client grants).
create table public.incident_operations (
  id uuid primary key,
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  incident_id uuid not null,
  actor_id uuid references auth.users (id) on delete set null,
  kind text not null check (kind in ('comment', 'status', 'triage')),
  request_hash text not null,
  created_at timestamptz not null default now(),
  constraint incident_operations_incident_fk foreign key (restaurant_id, incident_id)
    references public.incidents (restaurant_id, id) on delete cascade
);
create index incident_operations_incident_idx on public.incident_operations (incident_id);

-- Removing a member unassigns their unfinished incidents (as with checklists and preparations).
create or replace function private.clear_incident_assignments()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'removed' and old.status = 'active' then
    -- Keep the timeline truthful: record the automatic unassignment.
    insert into public.incident_events (id, restaurant_id, incident_id, kind, from_value, to_value, actor_id)
    select gen_random_uuid(), i.restaurant_id, i.id, 'assigned', new.user_id::text, null, auth.uid()
      from public.incidents i
      where i.restaurant_id = new.restaurant_id and i.assigned_to = new.user_id
        and i.status not in ('resolved', 'closed');
    update public.incidents set assigned_to = null
      where restaurant_id = new.restaurant_id and assigned_to = new.user_id
        and status not in ('resolved', 'closed');
  end if;
  return null;
end;
$$;
create trigger memberships_clear_incident_assignments after update of status on public.restaurant_memberships
  for each row execute function private.clear_incident_assignments();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.haccp_equipment enable row level security;
alter table public.temperature_records enable row level security;
alter table public.corrective_actions enable row level security;
alter table public.incidents enable row level security;
alter table public.incident_events enable row level security;
alter table public.incident_operations enable row level security;

revoke all on public.haccp_equipment, public.temperature_records, public.corrective_actions,
  public.incidents, public.incident_events, public.incident_operations from anon, authenticated;

-- Equipment: members read, leads configure (no DELETE: archive instead).
grant select on public.haccp_equipment to authenticated;
-- The client chooses the id so that a retried creation (lost response) cannot duplicate equipment.
grant insert (id, restaurant_id, name, type, zone_id, min_temp, max_temp, check_times, active)
  on public.haccp_equipment to authenticated;
grant update (name, type, zone_id, min_temp, max_temp, check_times, active, archived_at)
  on public.haccp_equipment to authenticated;
create policy haccp_equipment_select on public.haccp_equipment for select to authenticated
  using ((select private.is_member(restaurant_id)));
create policy haccp_equipment_insert on public.haccp_equipment for insert to authenticated
  with check ((select private.has_role(restaurant_id, array['admin', 'head_chef'])));
create policy haccp_equipment_update on public.haccp_equipment for update to authenticated
  using ((select private.has_role(restaurant_id, array['admin', 'head_chef'])))
  with check ((select private.has_role(restaurant_id, array['admin', 'head_chef'])));

-- Records, actions, incidents, events: members read; written only through RPCs.
grant select on public.temperature_records, public.corrective_actions, public.incidents,
  public.incident_events to authenticated;
create policy temperature_records_select on public.temperature_records for select to authenticated
  using ((select private.is_member(restaurant_id)));
create policy corrective_actions_select on public.corrective_actions for select to authenticated
  using ((select private.is_member(restaurant_id)));
create policy incidents_select on public.incidents for select to authenticated
  using ((select private.is_member(restaurant_id)));
create policy incident_events_select on public.incident_events for select to authenticated
  using ((select private.is_member(restaurant_id)));

-- ---------------------------------------------------------------------------
-- Temperature RPCs
-- ---------------------------------------------------------------------------

create or replace function private.valid_temperature(p_value numeric)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_value is not null and p_value between -60 and 120 and p_value = round(p_value, 1);
$$;

-- Records a reading. Any member. Out of range => the corrective action taken is required.
-- Idempotent per operation id (a retried request returns the same record).
create or replace function public.record_temperature(
  p_equipment_id uuid,
  p_value numeric,
  p_operation_id uuid,
  p_notes text default null,
  p_action text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  eq public.haccp_equipment;
  prior public.temperature_records;
  v_id uuid := gen_random_uuid();
  v_hash text;
  v_in_range boolean;
begin
  select * into eq from public.haccp_equipment where id = p_equipment_id;
  if eq.id is null or not private.is_member(eq.restaurant_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if p_operation_id is null then
    raise exception 'operation_id_required' using errcode = '22023';
  end if;
  if not private.valid_temperature(p_value) then
    raise exception 'invalid_value' using errcode = '22023';
  end if;

  v_hash := encode(sha256(convert_to(jsonb_build_object(
    'kind', 'record', 'equipment', p_equipment_id, 'value', p_value,
    'notes', nullif(btrim(p_notes), ''), 'action', nullif(btrim(p_action), '')
  )::text, 'UTF8')), 'hex');
  select * into prior from public.temperature_records
    where restaurant_id = eq.restaurant_id and operation_id = p_operation_id;
  if prior.id is not null then
    if prior.request_hash <> v_hash then
      raise exception 'operation_conflict' using errcode = '22023';
    end if;
    return jsonb_build_object('id', prior.id, 'in_range', prior.in_range, 'replayed', true);
  end if;

  if eq.archived_at is not null or not eq.active then
    raise exception 'equipment_inactive' using errcode = '22023';
  end if;
  v_in_range := (eq.min_temp is null or p_value >= eq.min_temp) and (eq.max_temp is null or p_value <= eq.max_temp);
  if not v_in_range and char_length(coalesce(btrim(p_action), '')) < 3 then
    raise exception 'action_required' using errcode = '22023';
  end if;

  insert into public.temperature_records
    (id, restaurant_id, equipment_id, value, min_temp, max_temp, in_range, measured_at, notes, recorded_by,
     root_id, operation_id, request_hash)
  values
    (v_id, eq.restaurant_id, eq.id, p_value, eq.min_temp, eq.max_temp, v_in_range, now(),
     nullif(btrim(p_notes), ''), auth.uid(), v_id, p_operation_id, v_hash);

  if not v_in_range then
    insert into public.corrective_actions (restaurant_id, record_id, action, created_by)
    values (eq.restaurant_id, v_id, btrim(p_action), auth.uid());
  end if;

  return jsonb_build_object('id', v_id, 'in_range', v_in_range, 'replayed', false);
end;
$$;

-- Corrects a reading: a NEW record replaces the last one in its chain; the original is kept.
-- Allowed to whoever recorded the reading being corrected, and to leads. A reason is mandatory.
-- Limits are those in force at measurement time (snapshot), not the current ones.
create or replace function public.correct_temperature(
  p_record_id uuid,
  p_value numeric,
  p_reason text,
  p_operation_id uuid,
  p_action text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  rec public.temperature_records;
  prior public.temperature_records;
  v_id uuid := gen_random_uuid();
  v_hash text;
  v_in_range boolean;
  has_action boolean;
begin
  select * into rec from public.temperature_records where id = p_record_id for update;
  if rec.id is null or not private.is_member(rec.restaurant_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if rec.recorded_by is distinct from auth.uid()
     and not private.has_role(rec.restaurant_id, array['admin', 'head_chef']) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_operation_id is null then
    raise exception 'operation_id_required' using errcode = '22023';
  end if;
  if not private.valid_temperature(p_value) then
    raise exception 'invalid_value' using errcode = '22023';
  end if;
  if char_length(coalesce(btrim(p_reason), '')) < 3 then
    raise exception 'reason_required' using errcode = '22023';
  end if;

  v_hash := encode(sha256(convert_to(jsonb_build_object(
    'kind', 'correction', 'record', p_record_id, 'value', p_value,
    'reason', btrim(p_reason), 'action', nullif(btrim(p_action), '')
  )::text, 'UTF8')), 'hex');
  select * into prior from public.temperature_records
    where restaurant_id = rec.restaurant_id and operation_id = p_operation_id;
  if prior.id is not null then
    if prior.request_hash <> v_hash then
      raise exception 'operation_conflict' using errcode = '22023';
    end if;
    return jsonb_build_object('id', prior.id, 'in_range', prior.in_range, 'replayed', true);
  end if;

  if exists (select 1 from public.temperature_records where corrects_id = rec.id) then
    raise exception 'already_corrected' using errcode = '22023';
  end if;

  v_in_range := (rec.min_temp is null or p_value >= rec.min_temp) and (rec.max_temp is null or p_value <= rec.max_temp);
  select exists (select 1 from public.corrective_actions where record_id = rec.root_id) into has_action;
  if not v_in_range and not has_action and char_length(coalesce(btrim(p_action), '')) < 3 then
    raise exception 'action_required' using errcode = '22023';
  end if;

  insert into public.temperature_records
    (id, restaurant_id, equipment_id, value, min_temp, max_temp, in_range, measured_at, notes, recorded_by,
     root_id, corrects_id, correction_reason, operation_id, request_hash)
  values
    (v_id, rec.restaurant_id, rec.equipment_id, p_value, rec.min_temp, rec.max_temp, v_in_range, rec.measured_at,
     rec.notes, auth.uid(), rec.root_id, rec.id, btrim(p_reason), p_operation_id, v_hash);

  if not v_in_range and not has_action then
    insert into public.corrective_actions (restaurant_id, record_id, action, created_by)
    values (rec.restaurant_id, rec.root_id, btrim(p_action), auth.uid());
  end if;

  perform private.audit(rec.restaurant_id, 'haccp.record_corrected', 'temperature_record', v_id,
    jsonb_build_object('corrects', rec.id, 'old_value', rec.value, 'new_value', p_value, 'reason', btrim(p_reason)));

  return jsonb_build_object('id', v_id, 'in_range', v_in_range, 'replayed', false);
end;
$$;

-- A lead signs off a corrective action (idempotent).
create or replace function public.review_corrective_action(p_action_id uuid, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  ca public.corrective_actions;
begin
  select * into ca from public.corrective_actions where id = p_action_id for update;
  if ca.id is null or not private.is_member(ca.restaurant_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform private.require_role(ca.restaurant_id, array['admin', 'head_chef']);
  if ca.status = 'reviewed' then
    return;
  end if;
  if char_length(coalesce(p_note, '')) > 300 then
    raise exception 'invalid_note' using errcode = '22023';
  end if;
  update public.corrective_actions
    set status = 'reviewed', reviewed_by = auth.uid(), reviewed_at = now(),
        review_note = nullif(btrim(p_note), '')
    where id = ca.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Incident RPCs
-- ---------------------------------------------------------------------------

-- Any member reports an incident. Idempotent by the client-generated id.
create or replace function public.create_incident(
  p_restaurant_id uuid,
  p_incident_id uuid,
  p_title text,
  p_category text,
  p_priority text default 'normal',
  p_description text default null,
  p_zone_id uuid default null,
  p_equipment_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  prior public.incidents;
  v_hash text;
begin
  if not private.is_member(p_restaurant_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_incident_id is null then
    raise exception 'incident_id_required' using errcode = '22023';
  end if;
  if char_length(coalesce(btrim(p_title), '')) not between 3 and 100 then
    raise exception 'invalid_title' using errcode = '22023';
  end if;
  if p_category is null or p_category not in
     ('breakdown', 'missing_product', 'cleaning', 'temperature', 'supplier', 'equipment', 'operational', 'other') then
    raise exception 'invalid_category' using errcode = '22023';
  end if;
  if coalesce(p_priority, 'normal') not in ('low', 'normal', 'high', 'urgent') then
    raise exception 'invalid_priority' using errcode = '22023';
  end if;
  if char_length(coalesce(p_description, '')) > 1000 then
    raise exception 'invalid_description' using errcode = '22023';
  end if;
  if p_zone_id is not null and not exists (
    select 1 from public.restaurant_zones where id = p_zone_id and restaurant_id = p_restaurant_id
  ) then
    raise exception 'invalid_zone' using errcode = '22023';
  end if;
  if p_equipment_id is not null and not exists (
    select 1 from public.haccp_equipment where id = p_equipment_id and restaurant_id = p_restaurant_id
  ) then
    raise exception 'invalid_equipment' using errcode = '22023';
  end if;

  v_hash := encode(sha256(convert_to(jsonb_build_object(
    'restaurant', p_restaurant_id, 'title', btrim(p_title), 'category', p_category,
    'priority', coalesce(p_priority, 'normal'), 'description', nullif(btrim(p_description), ''),
    'zone', p_zone_id, 'equipment', p_equipment_id
  )::text, 'UTF8')), 'hex');

  select * into prior from public.incidents where id = p_incident_id;
  if prior.id is not null then
    if prior.restaurant_id <> p_restaurant_id or prior.created_by is distinct from auth.uid()
       or prior.request_hash <> v_hash then
      raise exception 'operation_conflict' using errcode = '22023';
    end if;
    return prior.id;
  end if;

  insert into public.incidents
    (id, restaurant_id, title, description, category, priority, zone_id, equipment_id, created_by, request_hash)
  values
    (p_incident_id, p_restaurant_id, btrim(p_title), nullif(btrim(p_description), ''), p_category,
     coalesce(p_priority, 'normal'), p_zone_id, p_equipment_id, auth.uid(), v_hash);
  insert into public.incident_events (id, restaurant_id, incident_id, kind, to_value, actor_id)
  values (gen_random_uuid(), p_restaurant_id, p_incident_id, 'created', 'open', auth.uid());
  return p_incident_id;
end;
$$;

-- Locks an incident and tells whether this event id was already applied (retry).
create or replace function private.lock_incident(p_incident_id uuid, p_event_id uuid)
returns public.incidents
language plpgsql
security definer
set search_path = ''
as $$
declare
  inc public.incidents;
begin
  select * into inc from public.incidents where id = p_incident_id for update;
  if inc.id is null or not private.is_member(inc.restaurant_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if p_event_id is null then
    raise exception 'event_id_required' using errcode = '22023';
  end if;
  return inc;
end;
$$;

-- Records the operation receipt (call after lock_incident). Returns true when this exact operation
-- was already applied (retry); raises operation_conflict when the id was used for anything else.
-- The receipt is written even if the operation turns out to change nothing, so a late retry can
-- never overwrite later work; if the operation fails, the transaction removes the receipt too.
create or replace function private.operation_replayed(
  p_inc public.incidents,
  p_event_id uuid,
  p_kind text,
  p_payload jsonb
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  op public.incident_operations;
  v_hash text := encode(sha256(convert_to(p_payload::text, 'UTF8')), 'hex');
begin
  select * into op from public.incident_operations where id = p_event_id;
  if op.id is not null then
    if op.incident_id <> p_inc.id or op.actor_id is distinct from auth.uid()
       or op.kind <> p_kind or op.request_hash <> v_hash then
      raise exception 'operation_conflict' using errcode = '22023';
    end if;
    return true;
  end if;
  insert into public.incident_operations (id, restaurant_id, incident_id, actor_id, kind, request_hash)
  values (p_event_id, p_inc.restaurant_id, p_inc.id, auth.uid(), p_kind, v_hash);
  return false;
end;
$$;

create or replace function public.comment_incident(p_incident_id uuid, p_event_id uuid, p_body text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  inc public.incidents;
begin
  inc := private.lock_incident(p_incident_id, p_event_id);
  if private.operation_replayed(inc, p_event_id, 'comment', jsonb_build_object('body', btrim(p_body))) then
    return;
  end if;
  if char_length(coalesce(btrim(p_body), '')) not between 1 and 1000 then
    raise exception 'invalid_comment' using errcode = '22023';
  end if;
  if inc.status = 'closed' then
    raise exception 'incident_closed' using errcode = '22023';
  end if;
  insert into public.incident_events (id, restaurant_id, incident_id, kind, body, actor_id)
  values (p_event_id, inc.restaurant_id, inc.id, 'comment', btrim(p_body), auth.uid());
  update public.incidents set updated_at = now() where id = inc.id;
end;
$$;

-- Status workflow. Leads: any transition. The assignee: work on it and resolve it.
-- Resolving or closing requires a resolution (given now, or already recorded).
create or replace function public.set_incident_status(
  p_incident_id uuid,
  p_event_id uuid,
  p_status text,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  inc public.incidents;
  lead boolean;
  v_resolution text;
begin
  inc := private.lock_incident(p_incident_id, p_event_id);
  if private.operation_replayed(inc, p_event_id, 'status',
       jsonb_build_object('status', p_status, 'note', nullif(btrim(p_note), ''))) then
    return;
  end if;
  if p_status is null or p_status not in ('open', 'in_review', 'in_progress', 'resolved', 'closed') then
    raise exception 'invalid_status' using errcode = '22023';
  end if;
  if char_length(coalesce(p_note, '')) > 1000 then
    raise exception 'invalid_comment' using errcode = '22023';
  end if;
  if p_status = inc.status then
    return;
  end if;

  lead := private.has_role(inc.restaurant_id, array['admin', 'head_chef']);
  if not lead and not (
    coalesce(inc.assigned_to = auth.uid(), false)
    and inc.status in ('open', 'in_review', 'in_progress')
    and p_status in ('in_progress', 'resolved')
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  v_resolution := coalesce(nullif(btrim(p_note), ''), case when p_status = 'closed' then inc.resolution end);
  if p_status in ('resolved', 'closed') and v_resolution is null then
    raise exception 'resolution_required' using errcode = '22023';
  end if;

  update public.incidents set
    status = p_status,
    resolution = case when p_status in ('resolved', 'closed') then v_resolution else resolution end,
    resolved_at = case
      when p_status = 'resolved' then now()
      when p_status = 'closed' then coalesce(resolved_at, now())
      else null end,
    resolved_by = case
      when p_status = 'resolved' then auth.uid()
      when p_status = 'closed' then coalesce(resolved_by, auth.uid())
      else null end,
    closed_at = case when p_status = 'closed' then now() else null end
  where id = inc.id;

  insert into public.incident_events (id, restaurant_id, incident_id, kind, body, from_value, to_value, actor_id)
  values (p_event_id, inc.restaurant_id, inc.id, 'status', nullif(btrim(p_note), ''), inc.status, p_status, auth.uid());
end;
$$;

-- Leads assign the incident and/or change its priority (one event per change).
create or replace function public.triage_incident(
  p_incident_id uuid,
  p_event_id uuid,
  p_assigned_to uuid,
  p_priority text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  inc public.incidents;
begin
  inc := private.lock_incident(p_incident_id, p_event_id);
  if private.operation_replayed(inc, p_event_id, 'triage',
       jsonb_build_object('assigned_to', p_assigned_to, 'priority', p_priority)) then
    return;
  end if;
  perform private.require_role(inc.restaurant_id, array['admin', 'head_chef']);
  if p_priority is null or p_priority not in ('low', 'normal', 'high', 'urgent') then
    raise exception 'invalid_priority' using errcode = '22023';
  end if;
  if inc.status = 'closed' then
    raise exception 'incident_closed' using errcode = '22023';
  end if;

  -- check_assignee (trigger) rejects anyone who is not an active member of this restaurant.
  update public.incidents set assigned_to = p_assigned_to, priority = p_priority where id = inc.id;

  if p_assigned_to is distinct from inc.assigned_to then
    insert into public.incident_events (id, restaurant_id, incident_id, kind, from_value, to_value, actor_id)
    values (p_event_id, inc.restaurant_id, inc.id, 'assigned', inc.assigned_to::text, p_assigned_to::text, auth.uid());
  end if;
  if p_priority <> inc.priority then
    insert into public.incident_events (id, restaurant_id, incident_id, kind, from_value, to_value, actor_id)
    values (
      case when p_assigned_to is distinct from inc.assigned_to then gen_random_uuid() else p_event_id end,
      inc.restaurant_id, inc.id, 'priority', inc.priority, p_priority, auth.uid());
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Function privileges
-- ---------------------------------------------------------------------------

revoke execute on function
  private.normalize_check_times(),
  private.audit_equipment_limits(),
  private.clear_incident_assignments(),
  private.valid_temperature(numeric),
  private.lock_incident(uuid, uuid),
  private.operation_replayed(public.incidents, uuid, text, jsonb)
  from public, anon, authenticated;

revoke execute on function
  public.record_temperature(uuid, numeric, uuid, text, text),
  public.correct_temperature(uuid, numeric, text, uuid, text),
  public.review_corrective_action(uuid, text),
  public.create_incident(uuid, uuid, text, text, text, text, uuid, uuid),
  public.comment_incident(uuid, uuid, text),
  public.set_incident_status(uuid, uuid, text, text),
  public.triage_incident(uuid, uuid, uuid, text)
  from public, anon;
grant execute on function
  public.record_temperature(uuid, numeric, uuid, text, text),
  public.correct_temperature(uuid, numeric, text, uuid, text),
  public.review_corrective_action(uuid, text),
  public.create_incident(uuid, uuid, text, text, text, text, uuid, uuid),
  public.comment_incident(uuid, uuid, text),
  public.set_incident_status(uuid, uuid, text, text),
  public.triage_incident(uuid, uuid, uuid, text)
  to authenticated;
