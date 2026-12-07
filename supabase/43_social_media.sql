-- Update 26bg-1: Social Media Manager (Instagram @JVT.PAdel.Lovers), phase 2: access control.
-- Two new tables, read and written only by the "smm" edge function (service role). Browsers have no access at all: RLS on, no policies.
--   smm_settings  module settings as key -> JSON (brand identity, approval rules, ... in later phases)
--   smm_access    per-organizer switch set by an admin (no row = the organizer may use the module)
-- No existing table is changed. Later phases add campaigns, assets, content, approvals, render jobs and the publish log.
-- Safe to run twice.

create table if not exists public.smm_settings (
  id         text primary key,
  value      text not null default '{}',
  updated_at timestamptz not null default now(),
  updated_by text not null default ''
);

create table if not exists public.smm_access (
  player_id  text primary key references public.players(id) on delete cascade,
  enabled    boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by text not null default ''
);

insert into public.smm_settings (id, value) values ('brand', '{"account":"@JVT.PAdel.Lovers","colors":{"black":"#171717","red":"#D92532","yellow":"#F5C928","white":"#FFFFFF"}}') on conflict (id) do nothing;

-- only the edge function (service role, which bypasses RLS) reads and writes these tables
alter table public.smm_settings enable row level security;
alter table public.smm_access enable row level security;
revoke all on public.smm_settings, public.smm_access from anon, authenticated;
