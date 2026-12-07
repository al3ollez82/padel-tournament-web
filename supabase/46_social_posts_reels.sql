-- Update 26bj-1: Social Media Manager, phase 5: Post Studio and Reel Studio.
-- smm_posts: one draft per Instagram post, carousel or Reel (status DRAFT or ARCHIVED; the approval states arrive in phase 7).
--   content_hash is a fingerprint of everything that would be published; phase 7 ties each approval to it, so any edit
--   after approval is visible.
-- smm_render_jobs: the queue for the Reel render worker (FFmpeg runs outside Supabase). The worker never reads this table
--   itself: it asks the "smm" function with its own secret and gets signed links.
-- smm_music: licensed background music uploaded by an admin. The AI only chooses from this list.
-- Read and written only by the "smm" edge function (service role): RLS on, no policies, no grants. No existing table is changed.
-- Safe to run twice.

create table if not exists public.smm_posts (
  id               text primary key,
  campaign_id      text not null references public.smm_campaigns(id) on delete cascade,
  kind             text not null,                          -- POST | CAROUSEL | REEL
  title            text not null default '',
  caption          text not null default '',
  hashtags         text not null default '',               -- comma separated, without #
  alt_text         text not null default '',
  items            text not null default '[]',             -- JSON: asset ids in order (POST: 1, CAROUSEL: 2 to 10)
  cover_id         text not null default '',               -- asset id of the cover photo
  storyboard       text not null default '',               -- REEL: JSON from the Reel Director or the organizer
  music_id         text not null default '',
  video_path       text not null default '',               -- REEL: rendered MP4 in bucket social-media
  video_cover_path text not null default '',
  rendered_hash    text not null default '',               -- storyboard fingerprint of the rendered video (stale when it differs)
  render_job_id    text not null default '',
  issues           text not null default '[]',             -- JSON: fact-check findings on the current text
  blocked          boolean not null default false,
  status           text not null default 'DRAFT',          -- DRAFT | ARCHIVED (phase 7 adds the approval states)
  content_hash     text not null default '',
  created_by       text not null default '',
  created_at       timestamptz not null default now(),
  updated_by       text not null default '',
  updated_at       timestamptz not null default now(),
  constraint smm_posts_kind_chk check (kind in ('POST', 'CAROUSEL', 'REEL'))
);
create index if not exists smm_posts_campaign_idx on public.smm_posts (campaign_id, updated_at desc);

create table if not exists public.smm_render_jobs (
  id           text primary key,
  post_id      text not null references public.smm_posts(id) on delete cascade,
  status       text not null default 'QUEUED',             -- QUEUED | RUNNING | DONE | FAILED
  spec         text not null default '{}',                 -- JSON: the checked storyboard
  spec_hash    text not null default '',
  attempts     integer not null default 0,
  worker       text not null default '',
  log          text not null default '',
  video_path   text not null default '',
  cover_path   text not null default '',
  duration     real not null default 0,
  bytes        bigint not null default 0,
  created_by   text not null default '',
  created_at   timestamptz not null default now(),
  claimed_at   timestamptz,
  finished_at  timestamptz,
  constraint smm_render_jobs_status_chk check (status in ('QUEUED', 'RUNNING', 'DONE', 'FAILED'))
);
create index if not exists smm_render_jobs_status_idx on public.smm_render_jobs (status, created_at);

create table if not exists public.smm_music (
  id           text primary key,
  title        text not null,
  artist       text not null default '',
  licence      text not null default '',                   -- where the licence comes from (shop, receipt number, "own recording")
  mood         text not null default '',                   -- e.g. energetic, calm, celebration
  path         text not null,                              -- bucket social-media
  mime         text not null default '',
  bytes        bigint not null default 0,
  duration     real not null default 0,
  archived     boolean not null default false,
  uploaded_by  text not null default '',
  created_at   timestamptz not null default now()
);

alter table public.smm_posts enable row level security;
alter table public.smm_render_jobs enable row level security;
alter table public.smm_music enable row level security;
revoke all on public.smm_posts from anon, authenticated;
revoke all on public.smm_render_jobs from anon, authenticated;
revoke all on public.smm_music from anon, authenticated;

-- Music files (MP3, M4A, WAV) and the logo (PNG) are added to the private bucket's allowed types.
update storage.buckets set allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'video/mp4', 'video/quicktime', 'audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/wav', 'audio/x-wav']
where id = 'social-media';
