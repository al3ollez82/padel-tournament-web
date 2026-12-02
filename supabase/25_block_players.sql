-- =====================================================================================================
-- 25_block_players.sql  -  v26af. Run after 24. Safe to re-run.
-- Organizers can block a player ("Banned"). A blocked player cannot log in, register or be chosen as a partner; everybody can still see the profile.
-- One flag on the players row; it stays until an organizer lifts it.
-- =====================================================================================================
alter table public.players add column if not exists blocked boolean not null default false;
-- every signed-in or anonymous reader may see the flag (it drives the "Banned" label); the write goes through the api function only
grant select (blocked) on public.players to anon, authenticated;
