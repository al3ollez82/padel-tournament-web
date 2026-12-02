-- =====================================================================================================
-- 22_autoenroll_uae_v2.sql  -  v26aa. Run after 21. Safe to re-run.
--   partner_request_flags    : every partner request with auto_enroll (receiver is not enrolled yet: approving enrolls him) and
--                              collision (the other player has a pending request back: the app blocks the second request)
--   partner_request_collisions: pending request pairs that exist in BOTH directions. Must always be empty; the api blocks them.
--   themes                   : UAE National Day configuration v2 (flag wave, falcon, skyline, sand gradient, gold accents + asset paths)
-- =====================================================================================================
create or replace view public.partner_request_flags as
select r.*,
       not exists (select 1 from public.player_partner_status s where s.tournament_id = r.tournament_id and s.player_id = r.receiver_id) as auto_enroll,
       exists (select 1 from public.partner_requests b where b.tournament_id = r.tournament_id and b.sender_id = r.receiver_id and b.receiver_id = r.sender_id
                  and b.status = 'pending' and r.status = 'pending') as collision
  from public.partner_requests r;

create or replace view public.partner_request_collisions as
select tournament_id, sender_id, receiver_id from public.partner_request_flags where collision and sender_id < receiver_id;

update public.themes set label = 'UAE National Day', sort_order = 7, config =
 '{"version":2,"palette":{"red":"#E4002B","green":"#00843D","black":"#0B0B0B","white":"#FFFFFF","gold":"#D4AF37","sand":"#C9A25B"},"accents":["flag-stripe","flag-bar","gold-hairline"],"effects":["flag-wave","falcon","skyline","sand-gradient","gold-accents"],"assets":{"flagWave":"assets/themes/uae/flag-wave.svg","falcon":"assets/themes/uae/falcon.svg","skyline":"assets/themes/uae/skyline.svg","preview":"assets/themes/uae/preview.png","skylinePng":"assets/themes/uae/skyline.png"},"applies":["tournament-cards","headers","buttons","background","winner-screen","league-dashboard","partner-selection"]}'::jsonb
 where key = 'uae-national-day';

revoke all on public.partner_request_flags, public.partner_request_collisions from anon, authenticated;
