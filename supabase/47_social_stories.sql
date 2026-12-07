-- Update 26bk-1: Social Media Manager, phase 6: Stories and Highlights.
-- Stories are drafts in smm_posts (kind STORY), so the approval workflow (phase 7) and publishing (phase 8) treat them like
-- every other draft. The story's template and words are in `storyboard` (JSON); the finished 1080x1920 JPEG is image_path.
-- Instagram has no API for Highlights, so highlight covers live in their own table and are handed over in a download pack
-- with manual steps. Read and written only by the "smm" edge function (service role): RLS on, no policies, no grants.
-- No existing app table is changed (only the module's own smm_posts gains a column and a wider kind check). Safe to run twice.

alter table public.smm_posts add column if not exists image_path text not null default '';
alter table public.smm_posts drop constraint if exists smm_posts_kind_chk;
alter table public.smm_posts add constraint smm_posts_kind_chk check (kind in ('POST', 'CAROUSEL', 'REEL', 'STORY'));

create table if not exists public.smm_highlights (
  id           text primary key,
  name         text not null,                              -- Instagram shows up to 15 characters
  glyph        text not null default '',                   -- the symbol on the cover (one of a fixed set)
  color        text not null default '#F5C928',            -- a JVT brand colour
  cover_path   text not null default '',                   -- 1080x1920 JPEG in bucket social-media
  story_ids    text not null default '[]',                 -- JSON: smm_posts ids of the stories that belong in it
  sort         integer not null default 0,
  archived     boolean not null default false,
  created_by   text not null default '',
  created_at   timestamptz not null default now(),
  updated_by   text not null default '',
  updated_at   timestamptz not null default now()
);

alter table public.smm_highlights enable row level security;
revoke all on public.smm_highlights from anon, authenticated;
