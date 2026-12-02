-- =====================================================================================================
-- 03_functions.sql  -  helper functions, RPCs and triggers.   Run after 01 (and 02 if you used it).
-- Safe to re-run (create or replace).
-- =====================================================================================================

-- ---------- who is calling? ----------------------------------------------------------------------
-- auth.uid() is the Supabase Auth user. players."authId" links it to the legacy player id (p1, p2, ...).
create or replace function public.current_player_id() returns text
language sql stable security definer set search_path = public as $$
  select id from public.players where "authId" = auth.uid() limit 1
$$;

create or replace function public.current_player_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.players where "authId" = auth.uid() limit 1
$$;

create or replace function public.is_organizer() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.current_player_role() in ('organizer', 'admin'), false)
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.current_player_role() = 'admin', false)
$$;

-- true for the Supabase dashboard / SQL editor / service_role key (server-side code), never for browser users
create or replace function public._is_service() returns boolean
language sql stable as $$
  select coalesce(nullif(current_setting('role', true), ''), 'none') in ('none', 'postgres', 'service_role', 'supabase_admin')
$$;

create or replace function public.tournament_is_closed(tid text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select status = 'closed' from public.tournaments where id = tid), false)
$$;

-- a tournament that still accepts changes from organizers (admins may always edit)
create or replace function public.tournament_is_editable(tid text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or not public.tournament_is_closed(tid)
$$;

-- a tournament players may still enter or leave
create or replace function public.tournament_accepts_entries(tid text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select stage = 'REGISTRATION' and status = 'active' from public.tournaments where id = tid), false)
$$;

create or replace function public._now_iso() returns text language sql stable as $$
  select to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
$$;

-- ---------- Match result (replaces the Apps Script action "recordResult"/"updateLiveScore") ----------
-- One call does what the sheet code did in several steps, atomically:
--   validates the score, saves it, moves the winner into the next bracket match, stores the draw champion,
--   and closes the tournament when every selected draw has a champion.
create or replace function public.save_match_result(
  p_match_id text, p_home integer, p_away integer, p_finish boolean default true
) returns public.matches
language plpgsql security definer set search_path = public as $$
declare
  m public.matches; t public.tournaments; parent public.matches;
  unit text; w text; kinds text[]; k text; undone integer;
begin
  if not (public.is_organizer() or public._is_service()) then
    raise exception 'Only organizers can save match results.' using errcode = '42501';
  end if;

  select * into m from public.matches where id = p_match_id for update;
  if not found then raise exception 'Match not found.' using errcode = 'P0002'; end if;
  select * into t from public.tournaments where id = m."tournamentId";
  if t.status = 'closed' then raise exception 'This tournament is closed. It is read-only.' using errcode = '55000'; end if;

  if m."homeTeamId" = '' or m."awayTeamId" = '' then raise exception 'Both sides must be known first.'; end if;
  if m.status = 'FINISHED' and not p_finish then
    raise exception 'This match is finished. Finish it again with the corrected score.';
  end if;
  if p_home is null or p_away is null then raise exception 'Enter both scores as whole numbers.'; end if;
  if p_home < 0 or p_away < 0 then raise exception 'Scores cannot be negative.'; end if;

  unit := case when t."scoringMode" = 'GAMES' then 'games' else 'points' end;
  if t.type = 'AMERICANO' and m.stage = 'GROUP' then
    if p_home + p_away > t."scoringTarget" then
      raise exception 'The scores cannot add up to more than % %.', t."scoringTarget", unit;
    end if;
    if p_finish and p_home + p_away <> t."scoringTarget" then
      raise exception 'A finished match has % % in total. These scores add up to %.', t."scoringTarget", unit, p_home + p_away;
    end if;
  elsif p_finish and m.stage <> 'GROUP' and p_home = p_away then
    raise exception 'A knockout match needs a winner.';
  end if;

  -- a bracket result cannot change once the next round has started
  if p_finish and m.stage <> 'GROUP' and m."nextMatchId" <> '' then
    select * into parent from public.matches where id = m."nextMatchId";
    if found and parent.status in ('LIVE', 'FINISHED') then raise exception 'The next round has already started.'; end if;
  end if;

  update public.matches
     set "homeScore" = p_home, "awayScore" = p_away, status = case when p_finish then 'FINISHED' else 'LIVE' end
   where id = p_match_id;

  if p_finish and m.stage <> 'GROUP' then
    w := case when p_home > p_away then m."homeTeamId" else m."awayTeamId" end;
    if m."nextMatchId" <> '' then
      if (case when m."nextSide" <> '' then m."nextSide" = 'home' else m.slot % 2 = 0 end) then
        update public.matches set "homeTeamId" = w where id = m."nextMatchId";
      else
        update public.matches set "awayTeamId" = w where id = m."nextMatchId";
      end if;
    end if;
    if m.stage = 'FINAL' and m.draw <> '' then
      update public.draws set "championId" = w, status = 'FINISHED' where "tournamentId" = m."tournamentId" and kind = m.draw;
    end if;

    -- every selected draw has a champion: close the tournament (stage FINISHED, status closed, not active)
    if t.stage = 'KNOCKOUT' then
      kinds := case t."drawOption" when 'BOTH' then array['MAIN', 'PLATE'] else array[t."drawOption"] end;
      undone := 0;
      foreach k in array kinds loop
        if not exists (select 1 from public.draws d where d."tournamentId" = t.id and d.kind = k and d."championId" <> '') then
          undone := undone + 1;
        end if;
      end loop;
      if undone = 0 then
        update public.tournaments
           set stage = 'FINISHED', status = 'closed', "isActive" = false, "closedAt" = public._now_iso()
         where id = t.id;
      end if;
    end if;
  end if;

  select * into m from public.matches where id = p_match_id;
  return m;
end $$;

-- ---------- Roles (clients can never write the role column; only an admin may call this) ----------
create or replace function public.set_player_role(p_player_id text, p_role text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_admin() or public._is_service()) then
    raise exception 'Only an admin can change roles.' using errcode = '42501';
  end if;
  if p_role not in ('player', 'organizer', 'admin') then raise exception 'Unknown role %.', p_role; end if;
  if p_role <> 'admin' and (select role from public.players where id = p_player_id) = 'admin'
     and (select count(*) from public.players where role = 'admin') <= 1 then
    raise exception 'There must be at least one admin.';
  end if;
  update public.players set role = p_role where id = p_player_id;
  if not found then raise exception 'Player not found.' using errcode = 'P0002'; end if;
end $$;

-- ---------- Private profile data ----------------------------------------------------------------
-- The browser can read every player column EXCEPT phone, address, passwordHash, salt, authId (see 04_rls.sql).
-- The signed-in player reads their own full profile here ...
drop function if exists public.get_my_profile();
drop function if exists public.players_with_contact();
create or replace function public.get_my_profile() returns table (
  id text, username text, "firstName" text, "lastName" text, gender text, level text, phone text, address text,
  "joinedOn" text, role text, "preferredSide" text, "photoUrl" text, ranking integer, email text, is_jvt_resident boolean, allow_players_create_match boolean
) language sql stable security definer set search_path = public as $$
  select p.id, p.username, p."firstName", p."lastName", p.gender, p.level, p.phone, p.address,
         p."joinedOn", p.role, p."preferredSide", p."photoUrl", p.ranking, p.email, p.is_jvt_resident, p.allow_players_create_match
  from public.players p where p."authId" = auth.uid()
$$;

-- ... and organizers read the full list (phone + address) here.
create or replace function public.players_with_contact() returns table (
  id text, username text, "firstName" text, "lastName" text, gender text, level text, phone text, address text,
  "joinedOn" text, role text, "preferredSide" text, "photoUrl" text, ranking integer, email text, is_jvt_resident boolean, allow_players_create_match boolean
) language sql stable security definer set search_path = public as $$
  select p.id, p.username, p."firstName", p."lastName", p.gender, p.level, p.phone, p.address,
         p."joinedOn", p.role, p."preferredSide", p."photoUrl", p.ranking, p.email, p.is_jvt_resident, p.allow_players_create_match
  from public.players p where public.is_organizer() order by p."firstName", p."lastName"
$$;

-- Partner search (same rules as the engine): 3+ characters, matches name or phone, phone returned masked,
-- admins and the caller are skipped, and with a tournament id players already in a complete team are skipped.
create or replace function public.search_players(q text, tid text default null) returns table (
  id text, "firstName" text, "lastName" text, level text, "preferredSide" text, "photoUrl" text, phone text, waiting boolean
) language plpgsql stable security definer set search_path = public as $$
declare qq text := lower(btrim(coalesce(q, ''))); qd text := regexp_replace(coalesce(q, ''), '\D', '', 'g'); me text := public.current_player_id();
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if length(qq) < 3 then raise exception 'Type at least 3 characters.'; end if;
  return query
    select p.id, p."firstName", p."lastName", p.level, p."preferredSide", p."photoUrl",
           case when length(regexp_replace(p.phone, '\D', '', 'g')) > 3
                then '••• ' || right(regexp_replace(p.phone, '\D', '', 'g'), 3) else '' end,
           exists (select 1 from public.teams t where t."tournamentId" = tid and p.id = any (t."playerIds") and cardinality(t."playerIds") < 2)
    from public.players p
    where p.id <> coalesce(me, '') and p.role <> 'admin'
      and (public.is_organizer() or p.is_jvt_resident or p.role <> 'player')     -- v26g: a player cannot pick a non-JVT partner
      and (tid is null or not exists (select 1 from public.teams t where t."tournamentId" = tid and p.id = any (t."playerIds") and cardinality(t."playerIds") >= 2))
      and (tid is null or public._gender_fits((select tt.category from public.tournaments tt where tt.id = tid), p.gender))
      and (lower(p."firstName") like '%' || qq || '%' or lower(p."lastName") like '%' || qq || '%'
           or lower(p."firstName" || ' ' || p."lastName") like '%' || qq || '%'
           or (length(qd) >= 3 and regexp_replace(p.phone, '\D', '', 'g') like '%' || qd || '%'))
    order by p."firstName", p."lastName";
end $$;

-- v11: who may enter a Men / Ladies / Mix Double tournament. Players whose gender is "Other" are not restricted.
create or replace function public._gender_fits(cat text, g text) returns boolean
language sql immutable as $$
  select coalesce(cat, 'MIX') = 'MIX' or coalesce(g, '') not in ('MALE', 'FEMALE')
      or (cat = 'MEN' and g = 'MALE') or (cat = 'LADIES' and g = 'FEMALE')
$$;

-- ---------- Enrolment rules (replaces the checks in engine.enroll / joinTeam) -------------------
-- Runs for browser users only; server-side code (service_role) and the SQL editor are not restricted.
create or replace function public.teams_guard() returns trigger
language plpgsql set search_path = public as $$
declare
  t public.tournaments; need integer; me text := public.current_player_id(); organizer boolean := public.is_organizer();
  complete_now integer; pid text;
begin
  if public._is_service() then return new; end if;
  select * into t from public.tournaments where id = new."tournamentId";
  if not found then raise exception 'Tournament not found.'; end if;
  if t.status = 'closed' and not public.is_admin() then raise exception 'This tournament is closed. It is read-only.'; end if;
  if not organizer and (t.stage <> 'REGISTRATION' or not t."isActive") then
    raise exception 'Registration for this tournament is closed.';
  end if;

  need := case when t.type = 'AMERICANO' then 1 else 2 end;
  if cardinality(new."playerIds") < 1 or cardinality(new."playerIds") > need then
    raise exception 'A team in this tournament has % player(s).', need;
  end if;
  if (select count(distinct x) from unnest(new."playerIds") x) <> cardinality(new."playerIds") then
    raise exception 'A player can only be on a team once.';
  end if;
  foreach pid in array new."playerIds" loop
    if not exists (select 1 from public.players where id = pid) then raise exception 'Unknown player %.', pid; end if;
    if exists (select 1 from public.teams o where o."tournamentId" = new."tournamentId" and o.id <> new.id and pid = any (o."playerIds")) then
      raise exception 'A player is already entered in this tournament.';
    end if;
  end loop;

  if not organizer then
    if me is null or not (me = any (new."playerIds")) then raise exception 'You can only enter yourself.'; end if;
    -- v11: gender rule (organizers who add entries are not restricted, like the engine)
    foreach pid in array new."playerIds" loop
      if not public._gender_fits(t.category, (select gender from public.players where id = pid)) then
        if pid = me then
          raise exception 'Depends on your gender you can''t enroll in this tournament. Please enroll in your category tournament.';
        end if;
        raise exception 'Your partner can''t enroll in this tournament because of their gender. Please choose a partner from the right category.';
      end if;
    end loop;
    if tg_op = 'UPDATE' and exists (select 1 from unnest(old."playerIds") x where x <> me and not (x = any (new."playerIds"))) then
      raise exception 'You cannot remove your partner.';
    end if;
  end if;

  -- capacity counts complete entries; applies when this row becomes complete
  if cardinality(new."playerIds") >= need and not (tg_op = 'UPDATE' and cardinality(old."playerIds") >= need) then
    select count(*) into complete_now from public.teams o
     where o."tournamentId" = new."tournamentId" and o.id <> new.id and cardinality(o."playerIds") >= need;
    if complete_now >= t.capacity then raise exception 'This tournament is full.'; end if;
  end if;

  if tg_op = 'INSERT' and new."enrolledOn" = '' then new."enrolledOn" := public._now_iso(); end if;
  return new;
end $$;

drop trigger if exists teams_guard_trg on public.teams;
create trigger teams_guard_trg before insert or update on public.teams
  for each row execute function public.teams_guard();

-- Execute rights: nobody by default, then exactly what the app needs.
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.current_player_id(), public.current_player_role(), public.is_organizer(), public.is_admin(),
  public._is_service(), public.tournament_is_closed(text), public.tournament_is_editable(text),
  public.tournament_accepts_entries(text), public._now_iso() to anon, authenticated;
grant execute on function public.save_match_result(text, integer, integer, boolean), public.set_player_role(text, text),
  public.get_my_profile(), public.players_with_contact(), public.search_players(text, text), public._gender_fits(text, text) to authenticated;
