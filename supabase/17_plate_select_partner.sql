-- 17_plate_select_partner.sql  (update 26v) - "Select Partner": the organizer pairs the Plate Draw players by hand (Men and Ladies Americano).
-- Safe to run more than once.
--   tournaments."platePartnerMode"  'AUTO' (strongest with weakest, default) or 'MANUAL' (Select Partner)
--   tournaments."platePicks"        'playerId>partnerId' entries, one per team, written by the api function (checks: both in the Plate Draw,
--                                   nobody twice, locked once the Plate teams were made)
alter table public.tournaments add column if not exists "platePartnerMode" text not null default 'AUTO';
alter table public.tournaments add column if not exists "platePicks" text[] not null default '{}';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'tournaments_platemode_chk') then
    alter table public.tournaments add constraint tournaments_platemode_chk check ("platePartnerMode" in ('AUTO', 'MANUAL'));
  end if;
end $$;
