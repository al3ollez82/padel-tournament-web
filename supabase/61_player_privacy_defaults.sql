-- =====================================================================================================
-- 61_player_privacy_defaults.sql  -  Update 26dc-1, SCRIPT 1 of 2: every player is private until they choose otherwise.
-- Run after 60_data_protection.sql and after deploying the api function. Then run 62 (organizers).
--
-- What other players can see of a person is five switches in privacy_preferences:
--   show_phone      mobile number in the player card
--   show_email      e-mail address in the player card
--   show_photo      profile picture, everywhere in the app
--   show_stats      career statistics, achievements and tournaments in the player card
--   allow_whatsapp  the "Contact on WhatsApp" button
-- Each is: true = switched on, false = switched off, null = the person has not chosen yet. Not chosen means PRIVATE for
-- players and VISIBLE for organizers and admins (supabase/functions/api/privacy/rules.js, visibilityOf).
-- Organizers and admins always see everything. Results, standings and rankings are not affected.
--
-- Safe to run twice: the reset happens on the first run only, so a player's later choice is never undone.
-- Nothing is deleted: numbers, e-mails and pictures stay stored.
-- =====================================================================================================

do $$
begin
  if to_regclass('public.privacy_preferences') is null then
    raise exception 'Run supabase/60_data_protection.sql first.';
  end if;
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'privacy_preferences' and column_name = 'show_photo') then
    alter table public.privacy_preferences alter column show_phone drop not null;
    alter table public.privacy_preferences alter column show_phone drop default;
    alter table public.privacy_preferences
      add column show_email boolean, add column show_photo boolean, add column show_stats boolean, add column allow_whatsapp boolean;
    -- until now "true" was only the default, not a choice: everybody starts again from "not chosen"; a number somebody hid stays hidden
    update public.privacy_preferences set show_phone = null, updated_at = now() where show_phone;
  end if;
end $$;

-- An organizer who becomes a player again goes back to "not chosen", so nothing stays visible because of the old role.
create or replace function public.privacy_reset_on_demotion() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.privacy_preferences
     set show_phone = null, show_email = null, show_photo = null, show_stats = null, allow_whatsapp = null, updated_at = now()
   where player_id = new.id;
  return null;
end $$;
revoke all on function public.privacy_reset_on_demotion() from public, anon, authenticated;
drop trigger if exists privacy_reset_on_demotion on public.players;
create trigger privacy_reset_on_demotion after update of role on public.players
  for each row when (old.role in ('organizer', 'admin') and new.role = 'player') execute function public.privacy_reset_on_demotion();

-- Direct database access (the app itself reads through the api only): no picture links, and no search that matches phone numbers.
revoke select ("photoUrl") on public.players from authenticated;
do $$
declare p regprocedure;
begin
  for p in select oid::regprocedure from pg_proc where pronamespace = 'public'::regnamespace and proname = 'search_players' loop
    execute format('revoke execute on function %s from public, anon, authenticated', p);
  end loop;
end $$;

-- To make every player private AGAIN later (this undoes the choices players have made), run this by hand:
--   update public.privacy_preferences v
--      set show_phone = null, show_email = null, show_photo = null, show_stats = null, allow_whatsapp = null, updated_at = now()
--     from public.players p where p.id = v.player_id and p.role = 'player';

-- Check: how many players have switched something on (0 right after the first run).
select count(*) as players,
       count(*) filter (where v.show_phone or v.show_email or v.show_photo or v.show_stats or v.allow_whatsapp) as players_with_something_on
from public.players p left join public.privacy_preferences v on v.player_id = p.id
where p.role = 'player';
