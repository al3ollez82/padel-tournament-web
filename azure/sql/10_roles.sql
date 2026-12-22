-- Azure PostgreSQL, once per SERVER (safe to run again). Run by azure/tools/db.sh, which passes :rest_password.
-- Supabase creates these roles itself; Azure does not have them.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon')          then create role anon nologin; end if;            -- named in our policies; nobody signs in with it
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;   -- the same
  if not exists (select 1 from pg_roles where rolname = 'service_role')  then      -- what the server functions act as
    begin create role service_role nologin bypassrls;
    exception when insufficient_privilege then create role service_role nologin; end;      -- then 30_after_copy.sql gives it its own row rule on every table
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticator') then create role authenticator login noinherit; end if;    -- what PostgREST signs in as; has no rights of its own
end $$;
set client_min_messages = warning;
grant service_role to authenticator;
grant authenticator to current_user;      -- so the admin may close PostgREST's connections when the database is made again
select format('alter role authenticator with password %L', :'rest_password') \gexec
