-- 14_group_courts_theme.sql  (update 26s) - several courts per group, From -> To window, group organizer expiry, default theme.
-- Safe to run more than once (11 defines americano_assert_group_scorer and _dubai_now). Run after 01_schema.sql, 11_americano_rounds.sql and 13_group_schedule.sql.
--   groups."courtIds"            courts of the group, in the order ticked; matches rotate across them
--   groups."fromTime"/"toTime"   the time window of the group; round length = window / number of rounds that fit the courts
--   groups."finishedAt"          when the last match of the group was saved (Dubai time)
--   groups."organizerExpiresAt"  finishedAt + 20 minutes: after this the group organizer can view but not edit
--   tournaments.theme            theme the tournament was created with (the default theme at that moment)
--   settings(id, value)          app settings; id 'defaultTheme' is the default theme
alter table public.groups add column if not exists "courtIds" text[] not null default '{}';
alter table public.groups add column if not exists "fromTime" text not null default '';
alter table public.groups add column if not exists "toTime" text not null default '';
alter table public.groups add column if not exists "finishedAt" text not null default '';
alter table public.groups add column if not exists "organizerExpiresAt" text not null default '';
alter table public.tournaments add column if not exists theme text not null default 'default';

create table if not exists public.settings (id text primary key, value text not null default '');
alter table public.settings enable row level security;
grant select on public.settings to anon, authenticated;
grant insert, update, delete on public.settings to authenticated;
drop policy if exists settings_read on public.settings;
drop policy if exists settings_write on public.settings;
create policy settings_read  on public.settings for select to anon, authenticated using (true);
create policy settings_write on public.settings for all to authenticated using (public.is_organizer()) with check (public.is_organizer());

-- True while the group organizer of a group may still edit: always before the group finished, and until finishedAt + 20 minutes after.
create or replace function public.group_organizer_active(p_group_id text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select g."organizerId" <> '' and (g."organizerExpiresAt" = '' or public._dubai_now() < g."organizerExpiresAt") from public.groups g where g.id = p_group_id), false)
$$;

-- Stamps finishedAt / organizerExpiresAt of finished groups and clears them for groups that were unlocked again. Returns the groups whose
-- organizer lost the edit rights. Run it every few minutes (pg_cron or the api's scheduled call); the app also calls it after every action.
create or replace function public.expire_group_organizers() returns table (group_id text, organizer_id text, expired_at text)
language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_organizer() or public._is_service()) then raise exception 'Only the organizer can do this' using errcode = '42501'; end if;
  update public.groups g set "finishedAt" = public._dubai_now(), "organizerExpiresAt" = to_char((now() + interval '20 minutes') at time zone 'Asia/Dubai', 'YYYY-MM-DD"T"HH24:MI')
   where g."finishedAt" = ''
     and exists (select 1 from public.matches m where m."groupId" = g.id and m.stage = 'GROUP')
     and not exists (select 1 from public.matches m where m."groupId" = g.id and m.stage = 'GROUP' and m.status <> 'FINISHED');
  update public.groups g set "finishedAt" = '', "organizerExpiresAt" = ''
   where g."finishedAt" <> ''
     and exists (select 1 from public.matches m where m."groupId" = g.id and m.stage = 'GROUP' and m.status <> 'FINISHED');
  return query select g.id, g."organizerId", g."organizerExpiresAt" from public.groups g
   where g."organizerId" <> '' and g."organizerExpiresAt" <> '' and public._dubai_now() >= g."organizerExpiresAt";
end $$;

-- Group schedule: courts (array) and From -> To window. Round length is the window divided by the rounds that fit the courts.
create or replace function public.set_group_schedule(p_group_id text, p_court_ids text[], p_from text, p_to text) returns integer
language plpgsql security definer set search_path = public as $$
declare slots integer := 0; r record; n integer; mins integer;
begin
  if not (public.is_organizer() or public._is_service()) then raise exception 'Only the organizer can do this' using errcode = '42501'; end if;
  if coalesce(p_from, '') <> '' and p_from !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'Enter the From time as hours and minutes, for example 07:00.'; end if;
  if coalesce(p_to, '') <> '' and p_to !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'Enter the To time as hours and minutes, for example 11:00.'; end if;
  if coalesce(p_to, '') <> '' and coalesce(p_from, '') = '' then raise exception 'Enter the From time as well as the To time.'; end if;
  if coalesce(p_to, '') <> '' and p_to <= p_from then raise exception 'The To time must be after the From time.'; end if;
  if exists (select 1 from unnest(coalesce(p_court_ids, '{}')) c where not exists (select 1 from public.courts x where x.id = c)) then raise exception 'Court not found.'; end if;
  n := greatest(coalesce(array_length(p_court_ids, 1), 0), 1);
  for r in select count(*)::int c from public.matches where "groupId" = p_group_id and stage = 'GROUP' group by case when round > 0 then round else 0 end loop
    slots := slots + ceil(r.c::numeric / n)::int;
  end loop;
  mins := 30;
  if coalesce(p_to, '') <> '' and slots > 0 then
    mins := floor(((extract(hour from p_to::time) * 60 + extract(minute from p_to::time)) - (extract(hour from p_from::time) * 60 + extract(minute from p_from::time))) / slots)::int;
    if mins < 5 then raise exception 'That window is too short: the group needs % rounds of at least 5 minutes. Choose more courts or a longer window.', slots; end if;
  end if;
  update public.groups set "courtIds" = coalesce(p_court_ids, '{}'), "courtId" = coalesce(p_court_ids[1], ''), "fromTime" = coalesce(p_from, ''), "startTime" = coalesce(p_from, ''),
         "toTime" = coalesce(p_to, ''), "roundMinutes" = mins where id = p_group_id;
  if not found then raise exception 'Group not found.'; end if;
  return mins;
end $$;

-- Default theme: organizer / admin only
create or replace function public.set_default_theme(p_theme text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_organizer() or public._is_service()) then raise exception 'Only the organizer can do this' using errcode = '42501'; end if;
  if p_theme not in ('default', 'padel-pro', 'ladies', 'men', 'halloween', 'halloween-scary') then raise exception 'Unknown theme.'; end if;
  insert into public.settings (id, value) values ('defaultTheme', p_theme) on conflict (id) do update set value = excluded.value;
end $$;

grant execute on function public.group_organizer_active(text), public.expire_group_organizers(), public.set_default_theme(text), public.set_group_schedule(text, text[], text, text) to authenticated, service_role;
drop function if exists public.set_group_schedule(text, text, text, integer);
