-- READ ONLY. Run in Supabase > SQL Editor and send the result to Claude. It changes nothing and shows no personal data.
-- It lists what the live database holds, so nothing is forgotten in the move to Azure.
select jsonb_pretty(jsonb_build_object(
  'postgres',   current_setting('server_version'),
  'size',       pg_size_pretty(pg_database_size(current_database())),
  'tables',     (select jsonb_object_agg(c.relname, (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from public.%I', c.relname), false, true, '')))[1]::text::bigint)
                 from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')),
  'views',      (select jsonb_agg(viewname order by viewname) from pg_views where schemaname = 'public'),
  'functions',  (select count(*) from pg_proc where pronamespace = 'public'::regnamespace),
  'triggers',   (select count(*) from pg_trigger t join pg_class c on c.oid = t.tgrelid where c.relnamespace = 'public'::regnamespace and not t.tgisinternal),
  'extensions', (select jsonb_object_agg(e.extname, n.nspname) from pg_extension e join pg_namespace n on n.oid = e.extnamespace),
  'links_to_other_schemas', (select jsonb_agg(conname || ' -> ' || confrelid::regclass) from pg_constraint
                 where contype = 'f' and connamespace = 'public'::regnamespace and confrelid not in (select oid from pg_class where relnamespace = 'public'::regnamespace)),
  'timed_jobs_installed', to_regclass('cron.job') is not null
)) as inventory;
