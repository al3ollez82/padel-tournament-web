-- =====================================================================================================
-- 20_partner_views.sql  -  v26y: read-only views over the partner data, in the shape the spec asks for. Run after 19. Safe to re-run.
--   partner_requests : request_id, tournament_id, sender_id, receiver_id, status (pending | approved | rejected | cancelled), "timestamp"
--   player_partner_status : tournament_id, player_id, partner_status ('none' = No Partner / looking for a partner, 'confirmed' = official team), partner_id, team_id
-- The app keeps the requests in tournaments."partnerRequests" (text[] 'senderId>receiverId>STATUS>time'), so every backend (Supabase, Sheets) behaves the same.
-- 'cancelled' is how the app removes a request: when one request is approved, the other pending requests of both players become cancelled.
-- Writes always go through the api function (it enforces the 3-requests limit, the approval rules and the organizer override).
-- =====================================================================================================
create or replace view public.partner_requests as
select t.id || ':' || e.entry as request_id,
       t.id                   as tournament_id,
       split_part(e.entry, '>', 1) as sender_id,
       split_part(e.entry, '>', 2) as receiver_id,
       lower(split_part(e.entry, '>', 3)) as status,
       nullif(split_part(e.entry, '>', 4), '')::timestamptz as "timestamp"
  from public.tournaments t
  cross join lateral unnest(t."partnerRequests") as e(entry)
 where split_part(e.entry, '>', 3) in ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');

create or replace view public.player_partner_status as
select tm."tournamentId" as tournament_id,
       pid               as player_id,
       case when cardinality(tm."playerIds") > 1 then 'confirmed' else 'none' end as partner_status,
       (select o from unnest(tm."playerIds") o where o <> pid limit 1) as partner_id,
       tm.id             as team_id
  from public.teams tm
  cross join lateral unnest(tm."playerIds") as pid;

-- who is looking for a partner in one tournament (the public list, without contact data)
-- select p.id, p."firstName", p."lastName", p.level from public.player_partner_status s join public.players p on p.id = s.player_id
--  where s.tournament_id = '<tournament id>' and s.partner_status = 'none';
-- an organizer's overview of the confirmed teams
-- select tournament_id, team_id, array_agg(player_id) from public.player_partner_status where partner_status = 'confirmed' group by 1, 2;
-- grants: the api function reads with the service role; the website does not read these views directly.
revoke all on public.partner_requests, public.player_partner_status from anon, authenticated;
