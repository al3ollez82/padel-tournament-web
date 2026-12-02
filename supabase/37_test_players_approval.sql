-- =====================================================================================================
-- 37_test_players_approval.sql  -  v26av. Run after 36 / 35. Safe to re-run.
-- 1. Hidden test players: players.is_test_player (default false). Only organizers can find or see them.
-- 2. Registration approval: a new account is inactive until an organizer approves it.
--      is_approved boolean (default false), approval_status 'PENDING' | 'APPROVED' | 'REJECTED', approved_by (organizer id), approved_at (UTC time text).
--    Every account that exists when you run this file is APPROVED, so nobody is locked out.
-- 3. "approvalLog": who approved or rejected whom, and when (written by the api function only; organizers can read it).
-- 4. The players table is only readable for organizers, for yourself, and for approved real players.
-- =====================================================================================================
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'players' and column_name = 'is_approved') then
    alter table public.players add column is_approved boolean not null default false;
    alter table public.players add column approval_status text not null default 'PENDING';
    update public.players set is_approved = true, approval_status = 'APPROVED';       -- first run only: existing accounts stay active
  end if;
end $$;
alter table public.players add column if not exists is_test_player boolean not null default false;
alter table public.players add column if not exists approved_by text not null default '';
alter table public.players add column if not exists approved_at text not null default '';
alter table public.players drop constraint if exists players_approval_chk;
alter table public.players add constraint players_approval_chk check (approval_status in ('PENDING', 'APPROVED', 'REJECTED'));
create index if not exists players_approval_idx on public.players (approval_status) where approval_status <> 'APPROVED';
create index if not exists players_test_idx on public.players (is_test_player) where is_test_player;

create table if not exists public."approvalLog" (
  id              text primary key,
  at              text not null default '',
  action          text not null default '',          -- APPROVED | REJECTED
  "organizerId"   text not null default '',
  "organizerName" text not null default '',
  "playerId"      text not null default '',
  "playerName"    text not null default ''
);
alter table public."approvalLog" enable row level security;
drop policy if exists approval_log_read on public."approvalLog";
create policy approval_log_read on public."approvalLog" for select to authenticated using (public.is_organizer());
grant select on public."approvalLog" to authenticated;
create index if not exists approval_log_player_idx on public."approvalLog" ("playerId", at desc);

-- a player row is listable for everybody only when it is approved and not a test player (organizers and the owner always see it)
create or replace function public.player_listable(_id text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.players p where p.id = _id and p.approval_status = 'APPROVED' and not p.is_test_player)
$$;
drop policy if exists players_read on public.players;
create policy players_read on public.players for select to authenticated
  using (public.is_organizer() or public.player_listable(id) or "authId" = auth.uid());
