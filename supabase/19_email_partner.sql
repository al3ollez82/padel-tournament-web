-- =====================================================================================================
-- 19_email_partner.sql  -  v26x: e-mail capture, partner requests. Run once in the Supabase SQL editor. Safe to re-run.
--   * players.email        already exists (01_schema.sql). Here: a format check, so a bad address can never be stored.
--   * tournaments.partnerRequests   'fromId>toId>STATUS>isoTime' entries (STATUS = PENDING | APPROVED | REJECTED | CANCELLED).
--     A team is official only when the chosen partner approved; a player with a PENDING request or none is "No Partner".
--   * Ranking type names (Points / Win/Draw/Loss / Difference / Head to Head) are labels in the app; the stored keys do not change.
-- =====================================================================================================
alter table public.tournaments add column if not exists "partnerRequests" text[] not null default '{}';

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'players_email_format') then
    alter table public.players add constraint players_email_format
      check (email = '' or email ~* '^[a-z0-9.!#$%&''*+/=?^_`{|}~-]+@[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$') not valid;
  end if;
end $$;
-- existing rows are not checked (NOT VALID); new and updated rows are. Run  alter table public.players validate constraint players_email_format;  once every stored address is clean.

-- how many players still have to give an e-mail address
-- select count(*) from public.players where coalesce(email, '') = '';
