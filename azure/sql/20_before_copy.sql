-- Azure PostgreSQL, in the new empty database BEFORE the copy. Run by azure/tools/db.sh.
-- Our functions ask auth.uid() "who is signed in?". The server always acts as service_role and passes the person itself, so on
-- Azure the answer comes from the request's key if it names somebody, and is empty otherwise (as with the service key in Supabase).
create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(nullif(current_setting('request.jwt.claims', true), '')::json ->> 'sub', '')::uuid
$$;
grant usage on schema auth to service_role;
