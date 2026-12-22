-- Azure PostgreSQL, AFTER the copy (safe to run again). Run by azure/tools/db.sh.
-- In Supabase the server's rights on new tables and functions come from the project's default settings, not from our SQL files,
-- so here they are written out: once for everything that was copied, and as the default for what later SQL files create.
grant usage on schema public to service_role;
grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;
-- Only the server reads and writes. Browsers have no way in, and no rights either.
revoke all on all tables    in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;
alter default privileges revoke execute on functions from public;
-- Only if this server did not let us make a role that passes row rules (10_roles.sql): one open rule per table, for the server alone.
do $$ declare t text; begin
  if (select rolbypassrls from pg_roles where rolname = 'service_role') then return; end if;
  for t in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
             and not exists (select 1 from pg_policy p where p.polrelid = c.oid and p.polname = 'azure_server') loop
    execute format('create policy azure_server on public.%I for all to service_role using (true) with check (true)', t);
  end loop;
end $$;
notify pgrst, 'reload schema';
