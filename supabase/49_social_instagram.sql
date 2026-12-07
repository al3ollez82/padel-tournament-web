-- Update 26bm-1: Social Media Manager, phase 8: publishing to Instagram through Meta's official API
-- (Instagram API with Instagram Login, graph.instagram.com).
-- smm_instagram_account: the one connected account. The access token is stored ENCRYPTED (AES-GCM, key in the function secret
--   SMM_TOKEN_KEY), so a database export alone does not reveal it. The token never leaves the "smm" function.
-- smm_oauth_states: one-time values that tie Meta's sign-in redirect to the admin who started it (expire after 15 minutes).
-- smm_publish_log: every publish attempt, step by step: the containers Instagram made, the media id, the permalink, the error.
-- smm_posts gains where the post went live. The publish guard trigger of migration 48 still decides whether a draft may move to
--   PUBLISHING or PUBLISHED; nothing here loosens it.
-- Read and written only by the "smm" edge function (service role): RLS on, no policies, no grants. No existing app table is changed.
-- Safe to run twice.

create table if not exists public.smm_instagram_account (
  id                text primary key default 'main' check (id = 'main'),
  ig_user_id        text not null default '',
  username          text not null default '',
  account_type      text not null default '',
  token_encrypted   text not null default '',
  token_expires_at  timestamptz,
  scopes            text not null default '',
  status            text not null default 'DISCONNECTED',      -- CONNECTED | EXPIRED | DISCONNECTED
  last_error        text not null default '',
  connected_by      text not null default '',
  connected_at      timestamptz,
  refreshed_at      timestamptz,
  updated_at        timestamptz not null default now(),
  constraint smm_instagram_account_status_chk check (status in ('CONNECTED', 'EXPIRED', 'DISCONNECTED'))
);

create table if not exists public.smm_oauth_states (
  state       text primary key,
  created_by  text not null,
  created_at  timestamptz not null default now()
);

create table if not exists public.smm_publish_log (
  id               text primary key,
  post_id          text not null references public.smm_posts(id),
  approval_id      text not null default '',
  content_hash     text not null,
  kind             text not null,
  status           text not null default 'STARTED',          -- STARTED | PROCESSING | PUBLISHED | FAILED
  children         text not null default '[]',               -- JSON: carousel item container ids
  container_id     text not null default '',
  ig_media_id      text not null default '',
  permalink        text not null default '',
  error            text not null default '',
  by_id            text not null default '',
  started_at       timestamptz not null default now(),
  finished_at      timestamptz,
  constraint smm_publish_log_status_chk check (status in ('STARTED', 'PROCESSING', 'PUBLISHED', 'FAILED'))
);
create index if not exists smm_publish_log_post_idx on public.smm_publish_log (post_id, started_at desc);
create index if not exists smm_publish_log_status_idx on public.smm_publish_log (status, started_at);

alter table public.smm_posts add column if not exists ig_media_id text not null default '';
alter table public.smm_posts add column if not exists permalink text not null default '';
alter table public.smm_posts add column if not exists published_at timestamptz;

alter table public.smm_instagram_account enable row level security;
alter table public.smm_oauth_states enable row level security;
alter table public.smm_publish_log enable row level security;
revoke all on public.smm_instagram_account, public.smm_oauth_states, public.smm_publish_log from anon, authenticated;
