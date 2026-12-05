-- Phase 8b: writes that may arrive late from a device that was offline.
--
-- Each queued operation is idempotent and carries a concurrency reference, so a late or repeated
-- delivery never applies twice and never silently overwrites someone else's newer change:
--  * record_temperature: the reading keeps the time it was taken on the device (p_measured_at,
--    up to 24 h back); created_at stays the server time, so a late entry is always visible.
--    The operation id identifies the reading: a re-delivery (even with another time, e.g. a lost
--    online response retried from the queue) returns the first one.
--  * set_run_item / set_prep_progress: operation id with a receipt (a repeated delivery is
--    acknowledged, never applied twice) and an optional expected revision (what the device saw).
--    If the item changed meanwhile → stale_version (the app asks the person).
-- Online calls without the new parameters behave exactly as before.

-- ---------------------------------------------------------------------------
-- Temperature readings: time of measurement from the device
-- ---------------------------------------------------------------------------

drop function public.record_temperature(uuid, numeric, uuid, text, text);

create function public.record_temperature(
  p_equipment_id uuid,
  p_value numeric,
  p_operation_id uuid,
  p_notes text default null,
  p_action text default null,
  p_measured_at timestamptz default null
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

  -- A reading taken offline may arrive later, but never from the future (a few minutes of device
  -- clock drift are tolerated and clamped to now) nor older than a day.
  if p_measured_at is not null
     and (p_measured_at > now() + interval '5 minutes' or p_measured_at < now() - interval '24 hours') then
    raise exception 'invalid_measured_at' using errcode = '22023';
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
    (v_id, eq.restaurant_id, eq.id, p_value, eq.min_temp, eq.max_temp, v_in_range,
     least(coalesce(p_measured_at, now()), now()),
     nullif(btrim(p_notes), ''), auth.uid(), v_id, p_operation_id, v_hash);

  if not v_in_range then
    insert into public.corrective_actions (restaurant_id, record_id, action, created_by)
    values (eq.restaurant_id, v_id, btrim(p_action), auth.uid());
  end if;

  return jsonb_build_object('id', v_id, 'in_range', v_in_range, 'replayed', false);
end;
$$;

-- ---------------------------------------------------------------------------
-- Revisions and operation receipts (checklist answers, prep progress)
-- ---------------------------------------------------------------------------
-- revision: bumped by a trigger on every change of an answer / of the progress, never written by
-- clients. It is the reference a device keeps while offline: unlike done_at or the status, it
-- never comes back to an earlier value (A → B → A is still two changes).
-- Receipts: one per operation id, so a delivery repeated after a lost response is acknowledged
-- without applying it again, even if someone changed the item in between.

alter table public.checklist_run_items add column revision integer not null default 0;
alter table public.prep_tasks add column revision integer not null default 0;

create function private.bump_run_item_revision()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.done, new.value_number, new.value_text, new.result, new.issue_note, new.done_by, new.done_at)
     is distinct from
     (old.done, old.value_number, old.value_text, old.result, old.issue_note, old.done_by, old.done_at) then
    new.revision := old.revision + 1;
  else
    new.revision := old.revision;
  end if;
  return new;
end;
$$;
create trigger checklist_run_items_revision before update on public.checklist_run_items
  for each row execute function private.bump_run_item_revision();

create function private.bump_prep_revision()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.status, new.quantity_done, new.block_reason, new.completed_by, new.completed_at)
     is distinct from
     (old.status, old.quantity_done, old.block_reason, old.completed_by, old.completed_at) then
    new.revision := old.revision + 1;
  else
    new.revision := old.revision;
  end if;
  return new;
end;
$$;
create trigger prep_tasks_revision before update on public.prep_tasks
  for each row execute function private.bump_prep_revision();

-- Internal: no grants.
create table private.operation_receipts (
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  operation_id uuid not null,
  user_id uuid not null,
  kind text not null,
  request_hash text not null,
  created_at timestamptz not null default now(),
  primary key (restaurant_id, operation_id)
);
create index operation_receipts_age_idx on private.operation_receipts (restaurant_id, created_at);
revoke all on private.operation_receipts from public;

-- True when this person already applied this exact operation; a reused id with other content
-- (or from someone else) is refused, never reported as saved.
create function private.operation_seen(p_restaurant_id uuid, p_operation_id uuid, p_kind text, p_hash text)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  prior private.operation_receipts;
begin
  if p_operation_id is null then
    return false;
  end if;
  select * into prior from private.operation_receipts
    where restaurant_id = p_restaurant_id and operation_id = p_operation_id;
  if prior.operation_id is null then
    return false;
  end if;
  if prior.kind <> p_kind or prior.request_hash <> p_hash or prior.user_id is distinct from auth.uid() then
    raise exception 'operation_conflict' using errcode = '22023';
  end if;
  return true;
end;
$$;

create function private.record_operation(p_restaurant_id uuid, p_operation_id uuid, p_kind text, p_hash text)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_operation_id is null then
    return;
  end if;
  insert into private.operation_receipts (restaurant_id, operation_id, user_id, kind, request_hash)
  values (p_restaurant_id, p_operation_id, auth.uid(), p_kind, p_hash);
  -- Receipts outlive any change a device may still send: the app stops sending changes older
  -- than 21 days (they can only be discarded), so a lost response is never applied twice.
  delete from private.operation_receipts
    where restaurant_id = p_restaurant_id and created_at < now() - interval '60 days';
end;
$$;

revoke execute on function
  private.bump_run_item_revision(),
  private.bump_prep_revision(),
  private.operation_seen(uuid, uuid, text, text),
  private.record_operation(uuid, uuid, text, text)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Checklist items
-- ---------------------------------------------------------------------------

drop function public.set_run_item(uuid, boolean, numeric, text, text, text);

create function public.set_run_item(
  p_item_id uuid,
  p_done boolean,
  p_value_number numeric default null,
  p_value_text text default null,
  p_result text default null,
  p_issue_note text default null,
  -- Idempotency key (optional for compatibility; the app always sends it).
  p_operation_id uuid default null,
  -- Offline delivery: the item must still be at the revision the device saw.
  p_expected_revision integer default null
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
  v_number numeric;
  v_text text;
  v_result text;
  v_note text;
  v_hash text;
begin
  select * into item from public.checklist_run_items where id = p_item_id;
  if item.id is null or not private.is_member(item.restaurant_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  select * into run from public.checklist_runs where id = item.run_id for update;
  -- Re-read under the run lock (another answer may have just changed it).
  select * into item from public.checklist_run_items where id = p_item_id;

  v_number := case when p_done and item.response_type = 'number' then p_value_number end;
  v_text := case when p_done and item.response_type = 'text' then btrim(p_value_text) end;
  v_result := case when p_done and item.response_type = 'pass_fail' then p_result end;
  v_note := case when p_done then nullif(btrim(p_issue_note), '') end;
  v_hash := encode(sha256(convert_to(jsonb_build_object(
    'item', item.id, 'done', p_done, 'number', v_number, 'text', v_text, 'result', v_result,
    'note', v_note
  )::text, 'UTF8')), 'hex');

  -- Already applied (a lost response retried later): acknowledge, change nothing.
  if private.operation_seen(item.restaurant_id, p_operation_id, 'run_item', v_hash) then
    select count(*) into remaining from public.checklist_run_items
      where run_id = run.id and required and not done;
    return jsonb_build_object('remaining', remaining, 'status', run.status, 'replayed', true,
      'revision', item.revision);
  end if;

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

  if p_expected_revision is not null and item.revision <> p_expected_revision then
    raise exception 'stale_version' using errcode = '40001';
  end if;

  update public.checklist_run_items
    set done = p_done,
        value_number = v_number,
        value_text = v_text,
        result = v_result,
        issue_note = v_note,
        done_by = case when p_done then auth.uid() else null end,
        done_at = case when p_done then now() else null end
    where id = item.id;
  perform private.record_operation(item.restaurant_id, p_operation_id, 'run_item', v_hash);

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
    'status', (select status from public.checklist_runs where id = run.id), 'replayed', false,
    'revision', (select revision from public.checklist_run_items where id = item.id));
end;
$$;

-- ---------------------------------------------------------------------------
-- Prep tasks
-- ---------------------------------------------------------------------------

drop function public.set_prep_progress(uuid, text, numeric, text);

create function public.set_prep_progress(
  p_task_id uuid,
  p_status text,
  p_quantity_done numeric default null,
  p_block_reason text default null,
  p_operation_id uuid default null,
  -- Offline delivery: the task must still be at the revision the device saw.
  p_expected_revision integer default null
)
-- The task's revision after the call (the app's reference for its next change).
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  task public.prep_tasks;
  v_quantity numeric;
  v_reason text;
  v_hash text;
begin
  select * into task from public.prep_tasks where id = p_task_id for update;
  if task.id is null or not private.is_member(task.restaurant_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  v_reason := case when p_status = 'blocked' then btrim(p_block_reason) end;
  v_hash := encode(sha256(convert_to(jsonb_build_object(
    'task', task.id, 'status', p_status, 'quantity', p_quantity_done, 'reason', v_reason
  )::text, 'UTF8')), 'hex');
  if private.operation_seen(task.restaurant_id, p_operation_id, 'prep_progress', v_hash) then
    return task.revision;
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
  if p_expected_revision is not null and task.revision <> p_expected_revision then
    raise exception 'stale_version' using errcode = '40001';
  end if;

  v_quantity := coalesce(p_quantity_done, task.quantity_done);
  update public.prep_tasks
    set status = p_status,
        quantity_done = v_quantity,
        block_reason = v_reason,
        completed_at = case when p_status = 'done' then coalesce(completed_at, now()) else null end,
        completed_by = case when p_status = 'done' then coalesce(completed_by, auth.uid()) else null end
    where id = task.id;
  perform private.record_operation(task.restaurant_id, p_operation_id, 'prep_progress', v_hash);
  return (select revision from public.prep_tasks where id = task.id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Function privileges
-- ---------------------------------------------------------------------------

revoke execute on function
  public.record_temperature(uuid, numeric, uuid, text, text, timestamptz),
  public.set_run_item(uuid, boolean, numeric, text, text, text, uuid, integer),
  public.set_prep_progress(uuid, text, numeric, text, uuid, integer)
  from public, anon;
grant execute on function
  public.record_temperature(uuid, numeric, uuid, text, text, timestamptz),
  public.set_run_item(uuid, boolean, numeric, text, text, text, uuid, integer),
  public.set_prep_progress(uuid, text, numeric, text, uuid, integer)
  to authenticated;
