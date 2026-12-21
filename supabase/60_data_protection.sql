-- =====================================================================================================
-- 60_data_protection.sql  -  Update 26da-1: data protection (security fixes + privacy records).
-- Run after 59. Safe to run twice. Nothing here deletes or changes an existing player, tournament or league row.
-- See docs/DATA_PROTECTION_AUDIT.md (findings D1-D6) and docs/DATA_PROTECTION_IMPLEMENTATION_PLAN.md.
--
-- Part A  security fixes for direct database access (the anon key is public, and a signed-in user holds a real
--         Supabase token, so every grant below is reachable from outside the app):
--   A1  blocked, pending and rejected accounts are nobody to the row-level policies (they could sign in to Supabase
--       Auth directly and act as "authenticated", although the app refuses them)
--   A2  players may change only the profile columns the app lets them change themselves (e-mail, theme, picture);
--       name, phone, address, gender, level and side stay organizer-only, as in the app
--   A3  league_sync_week_status had no permission check and was callable by anyone: server-side only now
--   A4  SECURITY DEFINER write / lookup functions: not callable by anonymous visitors (signed-in users keep access;
--       every function still checks the role inside)
--   A5  anonymous visitors can no longer LIST every profile picture (public picture links keep working)
--   A6  tables created after 04_rls.sql: no write privileges for anon / authenticated (no write policy existed anyway)
-- Part B  privacy records, written only by the api Edge Function (service role). Browsers have no access at all.
-- Part C  privacy_anonymize_player(): the account deletion that keeps tournament history (server-side only).
-- =====================================================================================================

-- ------------------------------------------------------------------------------------------------ A1
create or replace function public.current_player_id() returns text
language sql stable security definer set search_path = public as $$
  select p.id from public.players p
  where p."authId" = auth.uid()
    and (p.role in ('organizer', 'admin')
         or (not coalesce(p.blocked, false) and coalesce(p.approval_status, 'APPROVED') = 'APPROVED'))
  limit 1
$$;
create or replace function public.current_player_role() returns text
language sql stable security definer set search_path = public as $$
  select p.role from public.players p
  where p."authId" = auth.uid()
    and (p.role in ('organizer', 'admin')
         or (not coalesce(p.blocked, false) and coalesce(p.approval_status, 'APPROVED') = 'APPROVED'))
  limit 1
$$;

-- ------------------------------------------------------------------------------------------------ A2
revoke update on public.players from authenticated;
grant update (email, "preferredTheme", "photoUrl") on public.players to authenticated;
revoke insert on public.players from authenticated;      -- accounts are created by the api only (players_insert allowed admins)

-- ------------------------------------------------------------------------------------------------ A3
revoke all on function public.league_sync_week_status(text) from public, anon, authenticated;
grant execute on function public.league_sync_week_status(text) to service_role;

-- ------------------------------------------------------------------------------------------------ A4
do $$
declare f text; p regprocedure;
begin
  foreach f in array array[
    'public.americano_save_round(text, integer, jsonb)', 'public.americano_unlock_round(text, integer)',
    'public.americano_set_partner_pick(text, text, text)', 'public.americano_assert_group_scorer(text, text)', 'public.americano_assert_organizer()',
    'public.insert_group_matches_with_results(text, jsonb)', 'public.reset_group_matches(text, boolean)', 'public.recalculate_group_ranking(text, text)',
    'public.set_default_theme(text)', 'public.set_group_organizer(text, text)', 'public.set_group_schedule(text, text[], text, text)',
    'public.set_group_schedule(text, text, text, integer)', 'public.league_save_round(text, integer, jsonb)', 'public.league_unlock_round(text, integer)',
    'public.expire_group_organizers()', 'public.find_group_id(text, text, text)', 'public._group_player(text, text)',
    'public.league_week_lock(text)', 'public.league_week_total_games(text)', 'public.league_assert_organizer()', 'public.league_award_points(text, integer)']
  loop
    p := to_regprocedure(f);
    if p is not null then
      execute format('revoke execute on function %s from public, anon', p);
      execute format('grant execute on function %s to authenticated, service_role', p);
    end if;
  end loop;
end $$;

-- ------------------------------------------------------------------------------------------------ A5
drop policy if exists images_read on storage.objects;

-- ------------------------------------------------------------------------------------------------ A6
do $$
declare t text;
begin
  foreach t in array array['themes', 'group_rankings', 'approvalLog'] loop
    if to_regclass('public.' || quote_ident(t)) is not null then
      execute format('revoke insert, update, delete, truncate, references, trigger on public.%I from anon, authenticated', t);
    end if;
  end loop;
  if to_regclass('public.settings') is not null then
    execute 'revoke insert, update, delete, truncate, references, trigger on public.settings from anon';
  end if;
end $$;

-- ================================================================================================ Part B
-- privacy_documents: every version of the Privacy Policy, Terms, Cookie Policy and marketing notice. One CURRENT per kind.
create table if not exists public.privacy_documents (
  id           text primary key,                                 -- e.g. privacy-2.0
  kind         text not null,                                    -- PRIVACY | TERMS | COOKIES | MARKETING
  version      text not null,
  title        text not null default '',
  url          text not null default '',                         -- the public page, e.g. /privacy-policy
  summary      text not null default '',                         -- what changed
  status       text not null default 'DRAFT',                    -- DRAFT | CURRENT | RETIRED
  published_at timestamptz,
  created_at   timestamptz not null default now(),
  created_by   text not null default '',
  constraint privacy_documents_kind_chk check (kind in ('PRIVACY', 'TERMS', 'COOKIES', 'MARKETING')),
  constraint privacy_documents_status_chk check (status in ('DRAFT', 'CURRENT', 'RETIRED')),
  constraint privacy_documents_version_uq unique (kind, version)
);
create unique index if not exists privacy_documents_one_current on public.privacy_documents (kind) where status = 'CURRENT';
insert into public.privacy_documents (id, kind, version, title, url, summary, status, published_at) values
  ('privacy-2.0', 'PRIVACY', '2.0', 'Privacy Policy', '/privacy-policy', 'Rewritten from the data protection audit (26da-1): what the app really collects, who receives it, your rights.', 'CURRENT', now()),
  ('terms-1.0', 'TERMS', '1.0', 'Terms and Conditions', '/terms-and-conditions', 'First version (26da-1).', 'CURRENT', now()),
  ('cookies-1.0', 'COOKIES', '1.0', 'Cookie Policy', '/cookie-policy', 'First version (26da-1): no cookies, browser storage only.', 'CURRENT', now()),
  ('marketing-1.0', 'MARKETING', '1.0', 'Club news on WhatsApp', '/privacy-policy#marketing', 'Optional club news and offers on WhatsApp.', 'CURRENT', now())
on conflict (id) do nothing;

-- privacy_consents: append-only evidence of every consent given, refused or withdrawn (PDPL Art. 6: the controller must
-- be able to prove consent). No foreign key: the record outlives the account (it is anonymised, never deleted).
create table if not exists public.privacy_consents (
  id               text primary key,
  seq              bigserial,
  player_id        text not null,
  purpose          text not null,      -- PRIVACY_NOTICE | TERMS | MARKETING_WHATSAPP
  granted          boolean not null,
  document_id      text not null default '',
  document_version text not null default '',
  source           text not null default '',      -- REGISTER | PRIVACY_CENTER | ADMIN
  actor_id         text not null default '',
  at               timestamptz not null default now(),
  constraint privacy_consents_purpose_chk check (purpose in ('PRIVACY_NOTICE', 'TERMS', 'MARKETING_WHATSAPP'))
);
create index if not exists privacy_consents_player_idx on public.privacy_consents (player_id, seq desc);
create index if not exists privacy_consents_purpose_idx on public.privacy_consents (purpose, seq desc);

-- privacy_preferences: the player's current choices (no row = the defaults below)
create table if not exists public.privacy_preferences (
  player_id          text primary key references public.players (id) on delete cascade,
  marketing_whatsapp boolean not null default false,      -- optional, never pre-selected
  show_phone         boolean not null default true,       -- true = today's behaviour (members see the phone in the profile pop-up)
  anonymized_at      timestamptz,
  updated_at         timestamptz not null default now()
);

-- privacy_requests: data subject requests (access, export, correction, deletion, objection, questions)
create table if not exists public.privacy_requests (
  id          text primary key,
  seq         bigserial,
  player_id   text not null,
  kind        text not null,
  status      text not null default 'OPEN',
  details     text not null default '',
  response    text not null default '',
  target_date date,                                 -- set by an admin; no deadline is assumed by the app
  handled_by  text not null default '',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  closed_at   timestamptz,
  constraint privacy_requests_kind_chk check (kind in ('ACCESS', 'EXPORT', 'CORRECTION', 'DELETION', 'OBJECTION', 'RESTRICTION', 'QUESTION', 'OTHER')),
  constraint privacy_requests_status_chk check (status in ('OPEN', 'IN_PROGRESS', 'COMPLETED', 'REJECTED', 'CANCELLED')),
  constraint privacy_requests_text_chk check (length(details) <= 2000 and length(response) <= 2000)
);
create index if not exists privacy_requests_player_idx on public.privacy_requests (player_id, seq desc);
create index if not exists privacy_requests_status_idx on public.privacy_requests (status, seq desc);

-- privacy_audit: append-only log of every privacy action (who looked at, exported, changed or anonymised what)
create table if not exists public.privacy_audit (
  id         text primary key,
  seq        bigserial,
  at         timestamptz not null default now(),
  actor_id   text not null default '',
  action     text not null,
  player_id  text not null default '',
  request_id text not null default '',
  detail     text not null default ''
);
create index if not exists privacy_audit_seq_idx on public.privacy_audit (seq desc);
create index if not exists privacy_audit_player_idx on public.privacy_audit (player_id, seq desc);

-- data_retention_policies: one row per data category. No period is pre-filled: the owner decides (no legal period is assumed).
create table if not exists public.data_retention_policies (
  category       text primary key,
  label          text not null default '',
  description    text not null default '',
  retention_days integer,                              -- null = not decided
  action         text not null default 'REVIEW',       -- REDACT | ANONYMIZE | REVIEW | KEEP
  automated      boolean not null default false,       -- the app can run this category itself
  enabled        boolean not null default false,
  last_run_at    timestamptz,
  updated_at     timestamptz not null default now(),
  updated_by     text not null default '',
  constraint data_retention_action_chk check (action in ('REDACT', 'ANONYMIZE', 'REVIEW', 'KEEP')),
  constraint data_retention_days_chk check (retention_days is null or retention_days between 1 and 36500)
);
insert into public.data_retention_policies (category, label, description, action, automated) values
  ('whatsapp_content', 'WhatsApp message content', 'Number and text of sent, failed and skipped WhatsApp messages (notification_queue). Redacting keeps the date, event and status.', 'REDACT', true),
  ('rejected_registrations', 'Refused registrations', 'Accounts an organizer refused (approval REJECTED). Anonymised like a deleted account.', 'ANONYMIZE', true),
  ('closed_privacy_requests', 'Closed privacy requests', 'Completed, refused or cancelled requests and their answers.', 'REVIEW', false),
  ('marketplace_closed', 'Closed marketplace listings', 'Listings that are completed, removed, rejected or expired, with their pictures and contact numbers.', 'REVIEW', false),
  ('tournament_records', 'Tournament and league results', 'Matches, draws, rankings and league tables (the sporting record).', 'KEEP', false),
  ('security_incidents', 'Security incident records', 'The incident register on the Data Protection page.', 'REVIEW', false)
on conflict (category) do nothing;

-- security_incidents: the incident register (PDPL Art. 9 requires notifying the Data Office and affected people of
-- breaches; the deadlines are set by the Executive Regulations, so the app records dates and does not assume one)
create table if not exists public.security_incidents (
  id                    text primary key,
  seq                   bigserial,
  title                 text not null,
  severity              text not null default 'MEDIUM',
  status                text not null default 'OPEN',
  detected_at           timestamptz,
  description           text not null default '',
  data_categories       text not null default '',
  affected_count        integer,
  actions               text not null default '',
  regulator_notified_at timestamptz,
  people_notified_at    timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  updated_by            text not null default '',
  constraint security_incidents_severity_chk check (severity in ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
  constraint security_incidents_status_chk check (status in ('OPEN', 'CONTAINED', 'RESOLVED', 'CLOSED')),
  constraint security_incidents_text_chk check (length(title) <= 200 and length(description) <= 4000 and length(actions) <= 4000 and length(data_categories) <= 500)
);

-- append-only: consents and the privacy audit can never be edited or removed through the API
create or replace function public.privacy_append_only() returns trigger language plpgsql as $$
begin
  raise exception '% is append-only', tg_table_name;
end $$;
drop trigger if exists privacy_consents_append_only on public.privacy_consents;
create trigger privacy_consents_append_only before update or delete on public.privacy_consents for each row execute function public.privacy_append_only();
drop trigger if exists privacy_audit_append_only on public.privacy_audit;
create trigger privacy_audit_append_only before update or delete on public.privacy_audit for each row execute function public.privacy_append_only();

alter table public.privacy_documents enable row level security;
alter table public.privacy_consents enable row level security;
alter table public.privacy_preferences enable row level security;
alter table public.privacy_requests enable row level security;
alter table public.privacy_audit enable row level security;
alter table public.data_retention_policies enable row level security;
alter table public.security_incidents enable row level security;
revoke all on public.privacy_documents, public.privacy_consents, public.privacy_preferences, public.privacy_requests, public.privacy_audit,
  public.data_retention_policies, public.security_incidents from anon, authenticated;
revoke all on sequence public.privacy_consents_seq_seq, public.privacy_requests_seq_seq, public.privacy_audit_seq_seq, public.security_incidents_seq_seq from anon, authenticated;

-- ================================================================================================ Part C
-- privacy_anonymize_player: removes a person's identity and contact data in one transaction and keeps the sporting
-- record (matches, draws, rankings, league tables) under the name "Former player". Refused while the person is in a
-- tournament or league that is still running, or has a marketplace listing that is still open: the admin uses the
-- existing tools first, so no business rule is bypassed. Returns { ok, playerId, authId, photoUrl } or { ok:false, blockers }.
-- The api then deletes the Supabase Auth login and the profile picture file.
create or replace function public.privacy_anonymize_player(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  pid text := coalesce(p ->> 'playerId', '');
  actor text := coalesce(p ->> 'actorId', '');
  req text := coalesce(p ->> 'requestId', '');
  force_rejected boolean := coalesce((p ->> 'rejectedOnly')::boolean, false);
  pl record; blockers jsonb := '[]'::jsonb; n_json jsonb;
begin
  select * into pl from public.players where id = pid for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'Player not found.'); end if;
  if pl.username = 'deleted-' || pl.id then return jsonb_build_object('ok', false, 'error', 'This account is already anonymised.'); end if;
  if pl.role = 'admin' then return jsonb_build_object('ok', false, 'error', 'An admin account cannot be anonymised. Change its role first.'); end if;
  if force_rejected and pl.approval_status <> 'REJECTED' then return jsonb_build_object('ok', false, 'error', 'Not a refused registration.'); end if;

  -- still taking part in something that is running
  blockers := blockers || coalesce((
    select jsonb_agg(distinct jsonb_build_object('kind', 'TOURNAMENT', 'id', t.id, 'name', t.name))
    from public.tournaments t
    where coalesce(t.status, '') <> 'closed' and coalesce(t.stage, '') <> 'FINISHED'
      and (exists (select 1 from public.teams tm where tm."tournamentId" = t.id and pid = any (tm."playerIds"))
        or exists (select 1 from public."waitingList" w where w."tournamentId" = t.id and pid = any (w."playerIds")))), '[]'::jsonb);
  blockers := blockers || coalesce((
    select jsonb_agg(distinct jsonb_build_object('kind', 'LEAGUE', 'id', l.id, 'name', l.name))
    from public.leagues l join public."leagueMembers" m on m."leagueId" = l.id
    where m."playerId" = pid and coalesce(l.status, '') <> 'closed'), '[]'::jsonb);
  if to_regclass('public.market_listings') is not null then
    execute $q$ select coalesce(jsonb_agg(jsonb_build_object('kind', 'LISTING', 'id', id, 'name', title)), '[]'::jsonb)
                from public.market_listings where player_id = $1 and status in ('PENDING', 'CHANGES', 'PUBLISHED', 'PAUSED') $q$
      into n_json using pid;
    blockers := blockers || n_json;
  end if;
  if jsonb_array_length(blockers) > 0 then return jsonb_build_object('ok', false, 'error', 'Finish or withdraw these first.', 'blockers', blockers); end if;

  update public.players set
    "firstName" = 'Former', "lastName" = 'player', username = 'deleted-' || id, phone = '', email = '', address = '',
    "photoUrl" = '', "passwordHash" = '', salt = '', "authId" = null, "preferredTheme" = 'default'
  where id = pid;
  delete from public.alerts where "userId" = pid;
  if to_regclass('public.notification_prefs') is not null then delete from public.notification_prefs where player_id = pid; end if;
  if to_regclass('public.notification_queue') is not null then
    update public.notification_queue set recipient = '', body = '[removed: account anonymised]', data = '{}' where player_id = pid;
  end if;
  if to_regclass('public.market_listings') is not null then
    execute 'update public.market_listings set contact_phone = '''' where player_id = $1' using pid;
  end if;
  insert into public.privacy_preferences (player_id, marketing_whatsapp, show_phone, anonymized_at, updated_at)
    values (pid, false, false, now(), now())
    on conflict (player_id) do update set marketing_whatsapp = false, show_phone = false, anonymized_at = now(), updated_at = now();
  insert into public.privacy_audit (id, actor_id, action, player_id, request_id, detail)
    values ('pa_' || replace(gen_random_uuid()::text, '-', ''), actor, 'ANONYMIZED', pid, req, 'Identity and contact data removed; sporting record kept.');
  return jsonb_build_object('ok', true, 'playerId', pid, 'authId', coalesce(pl."authId"::text, ''), 'photoUrl', coalesce(pl."photoUrl", ''));
end $$;
revoke all on function public.privacy_anonymize_player(jsonb) from public, anon, authenticated;
grant execute on function public.privacy_anonymize_player(jsonb) to service_role;

-- privacy_retention(p): preview (run = false) or run (run = true) one retention category, only when the admin has set a
-- period and switched the category on. Returns { ok, category, cutoff, count, authIds, photoUrls }. Server-side only.
create or replace function public.privacy_retention(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  cat text := coalesce(p ->> 'category', '');
  do_run boolean := coalesce((p ->> 'run')::boolean, false);
  actor text := coalesce(p ->> 'actorId', '');
  pol record; cutoff timestamptz; n integer := 0; r record; res jsonb; auth_ids jsonb := '[]'::jsonb; photos jsonb := '[]'::jsonb;
begin
  select * into pol from public.data_retention_policies where category = cat;
  if not found then return jsonb_build_object('ok', false, 'error', 'Unknown category.'); end if;
  if not pol.automated then return jsonb_build_object('ok', false, 'error', 'This category is reviewed by hand; the app does not delete it.'); end if;
  if pol.retention_days is null then return jsonb_build_object('ok', false, 'error', 'Set a retention period first.'); end if;
  if do_run and not pol.enabled then return jsonb_build_object('ok', false, 'error', 'Switch this category on first.'); end if;
  cutoff := now() - make_interval(days => pol.retention_days);
  if cat = 'whatsapp_content' then
    select count(*) into n from public.notification_queue
      where created_at < cutoff and status in ('SENT', 'FAILED', 'SKIPPED') and (recipient <> '' or body not like '[removed%');
    if do_run then
      update public.notification_queue set recipient = '', body = '[removed: retention period]', data = '{}'
        where created_at < cutoff and status in ('SENT', 'FAILED', 'SKIPPED') and (recipient <> '' or body not like '[removed%');
    end if;
  elsif cat = 'rejected_registrations' then
    for r in select id from public.players
      where approval_status = 'REJECTED' and username <> 'deleted-' || id and role = 'player'
        and coalesce(approved_at, '') ~ '^\d{4}-\d{2}-\d{2}' and left(approved_at, 10)::date < cutoff::date
    loop
      n := n + 1;
      if do_run then
        res := public.privacy_anonymize_player(jsonb_build_object('playerId', r.id, 'actorId', actor, 'requestId', 'retention', 'rejectedOnly', true));
        if coalesce((res ->> 'ok')::boolean, false) then
          if coalesce(res ->> 'authId', '') <> '' then auth_ids := auth_ids || to_jsonb(res ->> 'authId'); end if;
          if coalesce(res ->> 'photoUrl', '') <> '' then photos := photos || to_jsonb(res ->> 'photoUrl'); end if;
        end if;
      end if;
    end loop;
  else
    return jsonb_build_object('ok', false, 'error', 'This category has no automatic action.');
  end if;
  if do_run then
    update public.data_retention_policies set last_run_at = now() where category = cat;
    insert into public.privacy_audit (id, actor_id, action, detail)
      values ('pa_' || replace(gen_random_uuid()::text, '-', ''), actor, 'RETENTION_RUN', cat || ': ' || n || ' record(s), older than ' || pol.retention_days || ' days');
  end if;
  return jsonb_build_object('ok', true, 'category', cat, 'cutoff', cutoff, 'count', n, 'run', do_run, 'authIds', auth_ids, 'photoUrls', photos);
end $$;
revoke all on function public.privacy_retention(jsonb) from public, anon, authenticated;
grant execute on function public.privacy_retention(jsonb) to service_role;
