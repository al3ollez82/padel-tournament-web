-- =====================================================================================================
-- 06_storage_realtime.sql  -  picture storage (replaces Google Drive) and live updates.
-- Run after 04. Safe to re-run.
-- =====================================================================================================

-- ---------- Storage: one public-read bucket "images" -------------------------------------------------
-- Layout the app uses:  players/<playerId>.jpg   tournaments/<tournamentId>.jpg   media/<tournamentId>/<file>
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('images', 'images', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = 5242880, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists images_read          on storage.objects;
drop policy if exists images_player_write  on storage.objects;
drop policy if exists images_player_update on storage.objects;
drop policy if exists images_organizer     on storage.objects;

create policy images_read on storage.objects for select to anon, authenticated using (bucket_id = 'images');

-- a player writes only players/<their own id>.*
create policy images_player_write on storage.objects for insert to authenticated
  with check (bucket_id = 'images' and name like 'players/' || public.current_player_id() || '.%');
create policy images_player_update on storage.objects for update to authenticated
  using (bucket_id = 'images' and name like 'players/' || public.current_player_id() || '.%');

-- organizers write everywhere in the bucket
create policy images_organizer on storage.objects for all to authenticated
  using (bucket_id = 'images' and public.is_organizer()) with check (bucket_id = 'images' and public.is_organizer());

-- ---------- Storage: bucket "tournament-gallery" (v25) ----------------------------------------------------
-- One folder per tournament, e.g. ladies-halloween/<file>.jpg. Everybody can view and download (public bucket);
-- uploads and deletes go through the "api" Edge Function (service role) after it has checked the caller is an organizer.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('tournament-gallery', 'tournament-gallery', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = 5242880, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists gallery_read      on storage.objects;
drop policy if exists gallery_organizer on storage.objects;
create policy gallery_read on storage.objects for select to anon, authenticated using (bucket_id = 'tournament-gallery');
create policy gallery_organizer on storage.objects for all to authenticated
  using (bucket_id = 'tournament-gallery' and public.is_organizer()) with check (bucket_id = 'tournament-gallery' and public.is_organizer());

-- ---------- Realtime: live scores, brackets and alerts without polling -------------------------------
do $$ declare t text; begin
  foreach t in array array['matches', 'tournaments', 'teams', 'groups', 'draws', 'alerts'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
-- Realtime respects the RLS policies above: a client only receives rows it is allowed to select.
