-- Update 26bi-1: Social Media Manager, phase 4: Media Library and the AI tools.
-- Photos and videos for Instagram live in a NEW private bucket "social-media": nothing in it is public. The browser uploads
-- straight into it with a one-time signed upload link made by the "smm" edge function (after the role check), and sees files
-- through signed links that expire. Existing tournament and league pictures are not copied: the library links to them.
-- smm_assets: one row per photo or video. smm_ai_runs: one row per AI call (who, which role, tokens), for cost and audit.
-- Read and written only by the "smm" edge function (service role): RLS on, no policies, no grants. No existing table is changed.
-- Safe to run twice.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('social-media', 'social-media', false, 104857600,
        array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'video/mp4', 'video/quicktime'])
on conflict (id) do update set public = false, file_size_limit = 104857600, allowed_mime_types = excluded.allowed_mime_types;

create table if not exists public.smm_assets (
  id           text primary key,
  campaign_id  text references public.smm_campaigns(id) on delete set null,
  kind         text not null,                              -- PHOTO | VIDEO
  source       text not null default 'UPLOAD',             -- UPLOAD (bucket social-media) | GALLERY (tournament gallery) | EVENT_IMAGE (tournament / league picture)
  source_ref   text not null default '',                   -- GALLERY: media.id; EVENT_IMAGE: 'tournament:<id>' / 'league:<id>'
  path         text not null default '',                   -- UPLOAD: object path in bucket social-media
  thumb_path   text not null default '',                   -- UPLOAD: small JPEG made by the browser (used by the AI photo curator)
  url          text not null default '',                   -- GALLERY / EVENT_IMAGE: the existing public link
  mime         text not null default '',
  bytes        bigint not null default 0,
  width        integer not null default 0,
  height       integer not null default 0,
  duration     real not null default 0,                    -- seconds (videos)
  sha256       text not null default '',                   -- exact duplicate check
  dhash        text not null default '',                   -- 64-bit picture fingerprint (hex) for near duplicates
  title        text not null default '',
  tags         text not null default '',                   -- comma separated
  ai_score     real,                                       -- 0..10 from the photo curator
  ai_notes     text not null default '',
  ai_use       text not null default '',                   -- COVER | CAROUSEL | STORY | SKIP
  archived     boolean not null default false,
  uploaded_by  text not null default '',
  created_at   timestamptz not null default now(),
  updated_by   text not null default '',
  updated_at   timestamptz not null default now(),
  constraint smm_assets_kind_chk check (kind in ('PHOTO', 'VIDEO')),
  constraint smm_assets_source_chk check (source in ('UPLOAD', 'GALLERY', 'EVENT_IMAGE'))
);
create index if not exists smm_assets_campaign_idx on public.smm_assets (campaign_id, created_at desc);
create index if not exists smm_assets_sha_idx on public.smm_assets (sha256);

create table if not exists public.smm_ai_runs (
  id             text primary key,
  agent          text not null,                            -- ANALYST | CURATOR | CREATOR | QC
  model          text not null default '',
  campaign_id    text not null default '',
  ok             boolean not null default true,
  input_tokens   integer not null default 0,
  output_tokens  integer not null default 0,
  output         text not null default '',                 -- JSON of what the AI returned (after the fact check)
  error          text not null default '',
  by_player      text not null default '',
  at             timestamptz not null default now()
);
create index if not exists smm_ai_runs_by_idx on public.smm_ai_runs (by_player, at desc);

alter table public.smm_assets enable row level security;
alter table public.smm_ai_runs enable row level security;
revoke all on public.smm_assets from anon, authenticated;
revoke all on public.smm_ai_runs from anon, authenticated;
