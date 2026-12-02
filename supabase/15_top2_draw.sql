-- 15_top2_draw.sql  (update 26t) - Americano draw method "Top 2 + Partner Selection" (Men and Ladies) and the matches-per-player check.
-- Safe to run more than once. Run after 01_schema.sql and 11_americano_rounds.sql. No new columns: tournaments."drawMethod" takes the value 'TOP2'
-- and tournaments."partnerPicks" holds 'seedId>partnerId' entries (both exist since 01_schema.sql).
--   select * from public.americano_top_seeds('<tournament id>');            -- the Top 8: top 2 of every group, ranked 1..8 by points, with their partner
--   select public.americano_set_partner_pick('<tid>', '<seed id>', '<partner id>');   -- organizer; '' as partner clears the pick
--   select * from public.americano_match_counts('<tid>');                    -- matches of every player (8-player group: 7 each)

-- The seeds: rank 1 and 2 of every group (rank = group points, then difference, then games scored), ordered 1..N by points, difference, games scored, name.
create or replace function public.americano_top_seeds(p_tid text)
returns table (seed_rank integer, player_id text, group_id text, group_name text, group_rank integer, points integer, difference integer, scored integer, partner_id text)
language sql stable security definer set search_path = public as $$
  with top2 as (
    select gr.*, row_number() over (order by gr.points desc, gr.difference desc, gr.scored desc,
             lower(coalesce(pl."firstName", '') || ' ' || coalesce(pl."lastName", ''))) pos
    from public.americano_group_ranking(p_tid) gr left join public.players pl on pl.id = gr.player_id
    where gr.rank <= 2
  ), picks as (
    select split_part(x, '>', 1) seed, split_part(x, '>', 2) partner
    from public.tournaments t, unnest(t."partnerPicks") x where t.id = p_tid
  )
  select t2.pos::int, t2.player_id, t2.group_id, t2.group_name, t2.rank, t2.points, t2.difference, t2.scored, coalesce(pk.partner, '')
  from top2 t2 left join picks pk on pk.seed = t2.player_id
  order by t2.pos
$$;

-- One partner pick: the seed must be in the Top 8, the partner must not be, and nobody can be chosen twice. '' clears the pick.
create or replace function public.americano_set_partner_pick(p_tid text, p_seed text, p_partner text default '')
returns void language plpgsql security definer set search_path = public as $$
declare t public.tournaments%rowtype; cat text;
begin
  if not (public.is_organizer() or public._is_service()) then raise exception 'Only the organizer can do this' using errcode = '42501'; end if;
  select * into t from public.tournaments where id = p_tid;
  if not found then raise exception 'Tournament not found.'; end if;
  if t."drawMethod" <> 'TOP2' then raise exception 'Select the draw method Top 2 + Partner Selection first.'; end if;
  if upper(coalesce(t.category, 'MIX')) not in ('MEN', 'LADIES') then raise exception 'Top 2 + Partner Selection is only for Men and Ladies tournaments.'; end if;
  if exists (select 1 from public.draws d where d."tournamentId" = p_tid and d.kind = 'MAIN') then raise exception 'The Main Draw already exists.'; end if;
  if not exists (select 1 from public.americano_top_seeds(p_tid) where player_id = p_seed) then raise exception 'That player is not in the Top 8.'; end if;
  if coalesce(p_partner, '') <> '' then
    if p_partner = p_seed or exists (select 1 from public.americano_top_seeds(p_tid) where player_id = p_partner) then raise exception 'A partner cannot be one of the Top 8.'; end if;
    if not exists (select 1 from public.groups g where g."tournamentId" = p_tid and p_partner = any (g."playerIds")) then raise exception 'That player is not in this tournament.'; end if;
    if exists (select 1 from unnest(t."partnerPicks") x where split_part(x, '>', 2) = p_partner and split_part(x, '>', 1) <> p_seed) then raise exception 'That player was already chosen by another seed.'; end if;
  end if;
  update public.tournaments set "partnerPicks" =
    array(select x from unnest("partnerPicks") x where split_part(x, '>', 1) <> p_seed) || case when coalesce(p_partner, '') <> '' then array[p_seed || '>' || p_partner] else array[]::text[] end
  where id = p_tid;
end $$;

-- Matches per player in every group (expected = group size - 1; an 8-player group gives every player 7).
create or replace function public.americano_match_counts(p_tid text)
returns table (group_id text, group_name text, player_id text, matches integer, expected integer)
language sql stable security definer set search_path = public as $$
  select g.id, g.name, p.pid, (select count(*)::int from public.matches m where m."tournamentId" = p_tid and m."groupId" = g.id and m.stage = 'GROUP'
           and (p.pid = any (m."homePlayerIds") or p.pid = any (m."awayPlayerIds"))), cardinality(g."playerIds") - 1
  from public.groups g cross join lateral unnest(g."playerIds") p(pid)
  where g."tournamentId" = p_tid order by g.name, p.pid
$$;

grant execute on function public.americano_top_seeds(text), public.americano_match_counts(text) to authenticated, service_role;
grant execute on function public.americano_set_partner_pick(text, text, text) to authenticated, service_role;
