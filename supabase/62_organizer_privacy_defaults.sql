-- =====================================================================================================
-- 62_organizer_privacy_defaults.sql  -  Update 26dc-1, SCRIPT 2 of 2: everything is on for organizers and admins.
-- Run after 61. Mobile number, e-mail, picture, statistics and WhatsApp contact become visible to players for every
-- organizer and admin, until that person switches something off in their Profile.
-- Safe to run again at any time: it only fills in what somebody has not chosen yet and never undoes a "switched off".
-- (People made organizer later are visible by default too; they do not need this script.)
-- =====================================================================================================
insert into public.privacy_preferences (player_id, show_phone, show_email, show_photo, show_stats, allow_whatsapp)
select p.id, true, true, true, true, true from public.players p where p.role in ('organizer', 'admin')
on conflict (player_id) do update set
  show_phone     = coalesce(privacy_preferences.show_phone, true),
  show_email     = coalesce(privacy_preferences.show_email, true),
  show_photo     = coalesce(privacy_preferences.show_photo, true),
  show_stats     = coalesce(privacy_preferences.show_stats, true),
  allow_whatsapp = coalesce(privacy_preferences.allow_whatsapp, true),
  updated_at     = now();

-- Check: one line per organizer / admin.
select p."firstName", p."lastName", p.role, v.show_phone, v.show_email, v.show_photo, v.show_stats, v.allow_whatsapp
from public.players p join public.privacy_preferences v on v.player_id = p.id
where p.role in ('organizer', 'admin') order by p."firstName";
