-- =====================================================================================================
-- 21_waiting_requests_theme.sql  -  v26z. Run after 20_partner_views.sql. Safe to re-run.
--   waiting_list         : who is looking for a partner, per tournament (waiting_list = true, partner_status 'none')
--   tournament_requests  : the multi-tournament request table: every partner request with its tournament, names and status
--   themes               : theme configuration (colours, accents, assets) incl. the new "UAE National Day" theme
--   set_default_theme    : now accepts every key in public.themes
-- Requests stay in tournaments."partnerRequests" (one list per tournament), so a confirmation in tournament A can never touch tournament B.
-- =====================================================================================================
create or replace view public.waiting_list as
select s.tournament_id, s.player_id, s.team_id, true as waiting_list, s.partner_status,
       p."firstName", p."lastName", p.level, p."preferredSide", tm."enrolledOn"
  from public.player_partner_status s
  join public.players p on p.id = s.player_id
  join public.teams tm on tm.id = s.team_id
 where s.partner_status = 'none';

create or replace view public.tournament_requests as
select r.request_id, r.tournament_id, t.name as tournament_name, r.sender_id, r.receiver_id,
       sp."firstName" || ' ' || sp."lastName" as sender_name, rp."firstName" || ' ' || rp."lastName" as receiver_name,
       r.status, r."timestamp"
  from public.partner_requests r
  join public.tournaments t on t.id = r.tournament_id
  left join public.players sp on sp.id = r.sender_id
  left join public.players rp on rp.id = r.receiver_id
 where r.status in ('pending', 'approved', 'rejected');

create table if not exists public.themes (
  key        text primary key,
  label      text not null,
  config     jsonb not null default '{}'::jsonb,
  sort_order int  not null default 0
);
alter table public.themes enable row level security;
drop policy if exists themes_read on public.themes;
create policy themes_read on public.themes for select using (true);

insert into public.themes (key, label, sort_order, config) values
  ('default',         'Default Theme',              1, '{"palette":{"black":"#0a0a0a","gold":"#d4af37"}}'),
  ('padel-pro',       'Padel Pro Theme',            2, '{}'),
  ('ladies',          'Ladies Theme',               3, '{}'),
  ('men',             'Men''s Theme',               4, '{}'),
  ('halloween',       'Halloween Theme',            5, '{}'),
  ('halloween-scary', 'Halloween (Scary Edition)',  6, '{}'),
  ('uae-national-day','UAE National Day',           7,
   '{"palette":{"red":"#E4002B","green":"#00843D","black":"#0B0B0B","white":"#FFFFFF"},"accents":["flag-stripe","flag-bar"],"assets":{"background":"skyline","ornament":"falcon"},"applies":["tournament-cards","headers","buttons","background","winner-screen","league-dashboard"]}')
on conflict (key) do update set label = excluded.label, config = excluded.config, sort_order = excluded.sort_order;

create or replace function public.set_default_theme(p_theme text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_organizer() or public._is_service()) then raise exception 'Only the organizer can do this' using errcode = '42501'; end if;
  if not exists (select 1 from public.themes where key = p_theme) then raise exception 'Unknown theme.'; end if;
  insert into public.settings (id, value) values ('defaultTheme', p_theme) on conflict (id) do update set value = excluded.value;
end $$;
grant execute on function public.set_default_theme(text) to authenticated, service_role;

revoke all on public.waiting_list, public.tournament_requests from anon, authenticated;
