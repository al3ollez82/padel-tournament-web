-- Run this first if 16b says "No group D found": it lists every group D with its tournament's date and category exactly as stored.
select t.name as tournament, t.date, t.category, g.name as group_name, g.id as group_id, cardinality(g."playerIds") as players
from public.groups g join public.tournaments t on t.id = g."tournamentId"
where upper(g.name) like '%D' order by t.date desc;
