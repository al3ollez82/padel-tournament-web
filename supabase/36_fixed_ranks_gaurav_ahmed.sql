-- 36_fixed_ranks_gaurav_ahmed.sql - ONE-OFF special exception. Run 35_rank_overrides.sql first, then this, in the Supabase SQL editor.
--   Gaurav B. / Liam K.  -> Overall Ranking rank 13
--   Ahmed S. / Namit G.  -> Overall Ranking rank 14
-- It only writes tournaments."rankOverrides" of ONE tournament. The app puts these two teams at exactly those ranks whatever their results; every other
-- team keeps the normal order and closes the gaps. Brackets built from the Overall Ranking (Regenerate bracket) use these ranks.
-- The tournament name was not given, so the script finds the tournament in which BOTH of these teams exist. If that is more than one tournament (or none),
-- it stops and lists them: then put the exact tournament name between the quotes in t_name below and run it again.
-- One transaction; safe to run twice. To rehearse, change the last line "commit;" to "rollback;".
begin;

do $$
declare
  t_name text := '';                       -- <- optional: exact tournament name
  tid text; ids text[]; seen text;
  pairs jsonb := '[{"p1":["Gaurav","B"],"p2":["Liam","K"],"rank":13},{"p1":["Ahmed","S"],"p2":["Namit","G"],"rank":14}]';
  x jsonb; a text; b text; tm text; n integer; cur jsonb; out jsonb := '{}'; cnt integer;
begin
  -- the tournaments in which both teams exist
  select array_agg(distinct t.id) into ids from public.tournaments t
   where (t_name = '' or lower(btrim(t.name)) = lower(btrim(t_name)))
     and not exists (
       select 1 from jsonb_array_elements(pairs) e
       where not exists (
         select 1 from public.teams tm join public.players pa on pa.id = tm."playerIds"[1] or pa.id = tm."playerIds"[2]
                     join public.players pb on (pb.id = tm."playerIds"[1] or pb.id = tm."playerIds"[2]) and pb.id <> pa.id
          where tm."tournamentId" = t.id and cardinality(tm."playerIds") = 2
            and lower(pa."firstName") = lower(e -> 'p1' ->> 0) and lower(left(pa."lastName", 1)) = lower(e -> 'p1' ->> 1)
            and lower(pb."firstName") = lower(e -> 'p2' ->> 0) and lower(left(pb."lastName", 1)) = lower(e -> 'p2' ->> 1)));
  if ids is null then
    raise exception 'No tournament has both teams (Gaurav B. / Liam K. and Ahmed S. / Namit G.). Check the player names, or set t_name.';
  end if;
  if array_length(ids, 1) > 1 then
    select string_agg(format('%s | %s | id=%s', name, date, id), E'\n') into seen from public.tournaments where id = any (ids);
    raise exception E'More than one tournament has both teams. Put the exact name in t_name and run again:\n%', seen;
  end if;
  tid := ids[1];
  raise notice 'Tournament: % (id %)', (select name from public.tournaments where id = tid), tid;

  for x in select e from jsonb_array_elements(pairs) e loop
    select tm.id into tm from public.teams tm join public.players pa on pa.id = tm."playerIds"[1] or pa.id = tm."playerIds"[2]
                     join public.players pb on (pb.id = tm."playerIds"[1] or pb.id = tm."playerIds"[2]) and pb.id <> pa.id
     where tm."tournamentId" = tid and cardinality(tm."playerIds") = 2
       and lower(pa."firstName") = lower(x -> 'p1' ->> 0) and lower(left(pa."lastName", 1)) = lower(x -> 'p1' ->> 1)
       and lower(pb."firstName") = lower(x -> 'p2' ->> 0) and lower(left(pb."lastName", 1)) = lower(x -> 'p2' ->> 1) limit 1;
    out := out || jsonb_build_object(tm, (x ->> 'rank')::int);
  end loop;

  select count(*) into cnt from public.groups g, unnest(g."teamIds") u where g."tournamentId" = tid;
  if cnt < 14 then raise exception 'The tournament has only % teams in its groups, so ranks 13 and 14 do not exist.', cnt; end if;

  select coalesce(nullif("rankOverrides", ''), '{}')::jsonb into cur from public.tournaments where id = tid;
  -- keep other fixed ranks, but not on 13 / 14 or on these two teams
  cur := (select coalesce(jsonb_object_agg(k, v), '{}') from jsonb_each(cur) j(k, v) where not (k in (select jsonb_object_keys(out))) and (v)::text::int not in (13, 14));
  update public.tournaments set "rankOverrides" = (cur || out)::text where id = tid;
  raise notice 'Fixed ranks saved: %', (cur || out)::text;
end $$;

select t.name as tournament, t."rankOverrides" from public.tournaments t where t."rankOverrides" <> '' order by t.date desc limit 5;

commit;   -- change to "rollback;" to rehearse without saving
