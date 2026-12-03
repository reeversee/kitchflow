-- DEMO DATA — development/test projects ONLY. Never run against the production project.
-- Creates two fictitious restaurants (the second one exists to test tenant isolation).
-- Users must already exist in auth.users (create them in the Supabase dashboard of the TEST
-- project with your own throwaway passwords), then set their ids below.
--
--   \set admin_id   '00000000-0000-0000-0000-000000000000'
--   \set chef_id    '...'
--   \set cook_id    '...'
--   \set other_id   '...'
-- or replace the placeholders manually before running in the SQL editor.

do $$
declare
  admin_id uuid := '00000000-0000-0000-0000-00000000a001'; -- replace
  chef_id  uuid := '00000000-0000-0000-0000-00000000a002'; -- replace
  cook_id  uuid := '00000000-0000-0000-0000-00000000a003'; -- replace
  other_id uuid := '00000000-0000-0000-0000-00000000b001'; -- replace (owner of restaurant B)
  r_demo uuid;
  r_other uuid;
begin
  if current_setting('app.environment', true) = 'production' then
    raise exception 'Refusing to seed demo data in production';
  end if;

  insert into public.profiles (id, display_name, locale) values
    (admin_id, 'Admin Demo', 'es'),
    (chef_id, 'Jefa de Cocina Demo', 'es'),
    (cook_id, 'Cuoco Demo', 'it'),
    (other_id, 'Owner Restaurante B', 'es')
  on conflict (id) do nothing;

  insert into public.restaurants (name, timezone, default_locale, created_by)
    values ('Restaurante Demo (ficticio)', 'Atlantic/Canary', 'es', admin_id) returning id into r_demo;
  insert into public.restaurants (name, timezone, default_locale, created_by)
    values ('Restaurante B — aislamiento (ficticio)', 'Europe/Rome', 'it', other_id) returning id into r_other;

  insert into public.restaurant_memberships (restaurant_id, user_id, role) values
    (r_demo, admin_id, 'admin'),
    (r_demo, chef_id, 'head_chef'),
    (r_demo, cook_id, 'cook'),
    (r_other, other_id, 'admin');
end $$;
