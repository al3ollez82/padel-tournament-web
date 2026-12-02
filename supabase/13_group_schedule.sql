-- 13_group_schedule.sql  (update 26r; 26s replaces set_group_schedule with the courts/From-To version in 14_group_courts_theme.sql) - court, start time and organizer per group.
-- Safe to run more than once. Run after 01_schema.sql and 11_americano_rounds.sql.
-- groups."courtId"      main court of the group (empty = none)
-- groups."startTime"    'HH:MM' of round 1 (empty = no schedule)
-- groups."roundMinutes" minutes per round (default 30). Round n starts at startTime + (n-1) x roundMinutes.
-- groups."organizerId"  any registered user (auth user id). That user may save scores of this group only.
alter table public.groups add column if not exists "courtId" text not null default '';
alter table public.groups add column if not exists "startTime" text not null default '';
alter table public.groups add column if not exists "roundMinutes" integer not null default 30;
alter table public.groups add column if not exists "organizerId" text not null default '';

create or replace function public.set_group_organizer(p_group_id text, p_user_id text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_organizer() or public._is_service()) then
    raise exception 'Only the organizer can do this' using errcode = '42501';
  end if;
  update public.groups set "organizerId" = coalesce(p_user_id, '') where id = p_group_id;
  if not found then raise exception 'Group not found.'; end if;
end $$;

create or replace function public.set_group_schedule(p_group_id text, p_court_id text, p_start text, p_minutes integer) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_organizer() or public._is_service()) then
    raise exception 'Only the organizer can do this' using errcode = '42501';
  end if;
  if coalesce(p_start, '') <> '' and p_start !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'Start time must look like 07:00.'; end if;
  if p_minutes is null or p_minutes < 5 or p_minutes > 240 then raise exception 'Minutes per round must be between 5 and 240.'; end if;
  update public.groups set "courtId" = coalesce(p_court_id, ''), "startTime" = coalesce(p_start, ''), "roundMinutes" = p_minutes where id = p_group_id;
  if not found then raise exception 'Group not found.'; end if;
end $$;

grant execute on function public.set_group_organizer(text, text), public.set_group_schedule(text, text, text, integer) to authenticated, service_role;
