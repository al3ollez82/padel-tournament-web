-- =====================================================================================================
-- 57_fix_ladies_beginners_podium.sql  -  v26cr. ONE-OFF data fix, not a migration (not in the test file lists). Safe to re-run.
-- The Ladies Beginners League was closed without the Close League button, so its final top three was never stored and each
-- browser worked it out from the data it had. Alyaa (now on the waiting list, she only receives her own ranking lines)
-- was shown as League Champion with the crown on her own screen. Store the real top three, confirmed by the organizer:
-- 1st Zahra Malik (gold + League crown), 2nd Reine Daou (silver), 3rd Natasha Smallwood (bronze).
-- =====================================================================================================
update public.leagues
   set "podium" = '{"gold":"u_96c067a4","silver":"u_7c07f6f5","bronze":"u_4a0a9711"}'
 where "id" = 'lg_mv6n0qhj4hm4n5'
   and "name" = 'Ladies Beginners League';

-- check: one row, with the podium above
select "id", "name", "status", "podium" from public.leagues where "id" = 'lg_mv6n0qhj4hm4n5';
