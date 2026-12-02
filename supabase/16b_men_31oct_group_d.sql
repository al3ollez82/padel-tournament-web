-- 16b_men_31oct_group_d.sql - ONE-OFF: Men tournament, 31 October 2026, Group D. Run 16_group_reset_load_rank.sql first.
-- Resets Group D, loads the 7 rounds (14 matches) with their results and recalculates the ranking, all in one transaction:
-- if any name or score is wrong, nothing changes.
begin;

do $$
declare gid text := public.find_group_id('2026-10-31', 'MEN', 'D');
begin
  raise notice 'Group D id: %, matches deleted: %', gid, public.reset_group_matches(gid);

  raise notice 'matches inserted: %', public.insert_group_matches_with_results(gid, $json$[
    {"round":1,"team1":["Quentin Dutartre","Farid Khalife"],"team2":["Patrick Saba","Tony Saade"],"score":"02-14"},
    {"round":1,"team1":["Aneesh Bagga","Abdallah Alghifari"],"team2":["Mohamad Nsouli","Graham Hodgson"],"score":"08-08"},

    {"round":2,"team1":["Graham Hodgson","Aneesh Bagga"],"team2":["Tony Saade","Quentin Dutartre"],"score":"07-09"},
    {"round":2,"team1":["Farid Khalife","Patrick Saba"],"team2":["Abdallah Alghifari","Mohamad Nsouli"],"score":"13-03"},

    {"round":3,"team1":["Graham Hodgson","Patrick Saba"],"team2":["Abdallah Alghifari","Quentin Dutartre"],"score":"14-02"},
    {"round":3,"team1":["Mohamad Nsouli","Tony Saade"],"team2":["Aneesh Bagga","Farid Khalife"],"score":"04-12"},

    {"round":4,"team1":["Tony Saade","Graham Hodgson"],"team2":["Patrick Saba","Mohamad Nsouli"],"score":"12-04"},
    {"round":4,"team1":["Farid Khalife","Abdallah Alghifari"],"team2":["Quentin Dutartre","Aneesh Bagga"],"score":"14-02"},

    {"round":5,"team1":["Abdallah Alghifari","Patrick Saba"],"team2":["Aneesh Bagga","Tony Saade"],"score":"12-04"},
    {"round":5,"team1":["Graham Hodgson","Quentin Dutartre"],"team2":["Farid Khalife","Mohamad Nsouli"],"score":"05-11"},

    {"round":6,"team1":["Quentin Dutartre","Mohamad Nsouli"],"team2":["Tony Saade","Abdallah Alghifari"],"score":"02-14"},
    {"round":6,"team1":["Patrick Saba","Aneesh Bagga"],"team2":["Farid Khalife","Graham Hodgson"],"score":"09-07"},

    {"round":7,"team1":["Aneesh Bagga","Mohamad Nsouli"],"team2":["Quentin Dutartre","Patrick Saba"],"score":"05-11"},
    {"round":7,"team1":["Farid Khalife","Tony Saade"],"team2":["Graham Hodgson","Abdallah Alghifari"],"score":"09-07"}
  ]$json$::jsonb);

  perform public.recalculate_group_ranking(gid);   -- 'GOALS': points = goals scored
end $$;

-- check: 14 matches, 7 per player, and the new ranking
select count(*) as matches from public.matches where "groupId" = public.find_group_id('2026-10-31', 'MEN', 'D');
select r.rank_position, p."firstName" || ' ' || p."lastName" as player, r.total_points, r.goal_difference
  from public.group_rankings r join public.players p on p.id = r.player_id
 where r.group_id = public.find_group_id('2026-10-31', 'MEN', 'D') order by r.rank_position;

commit;
