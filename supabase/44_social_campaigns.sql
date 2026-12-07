-- Update 26bh-1: Social Media Manager, phase 3: campaigns.
-- A campaign is a folder of Instagram work for one event. Tournaments and leagues ARE the events: a campaign links to the
-- existing row instead of copying it. Training sessions and community events have no record in the app, so their campaign
-- holds its own title and date. Read and written only by the "smm" edge function (service role): RLS on, no policies, no grants.
-- No existing table is changed. If a linked tournament or league is deleted, the campaign stays and only loses its link.
-- Safe to run twice.

create table if not exists public.smm_campaigns (
  id               text primary key,
  kind             text not null,                                    -- TOURNAMENT | LEAGUE | LEAGUE_DAY | TRAINING | COMMUNITY
  title            text not null,
  tournament_id    text references public.tournaments(id) on delete set null,
  league_id        text references public.leagues(id) on delete set null,
  event_date       text not null default '',                         -- YYYY-MM-DD (a league day: the date of that day)
  notes            text not null default '',
  organizer_facts  text not null default '{}',                       -- JSON: answers to the AI's questions (phase 4)
  status           text not null default 'ACTIVE',                   -- ACTIVE | ARCHIVED
  created_by       text not null default '',
  created_at       timestamptz not null default now(),
  updated_by       text not null default '',
  updated_at       timestamptz not null default now(),
  constraint smm_campaigns_kind_chk check (kind in ('TOURNAMENT', 'LEAGUE', 'LEAGUE_DAY', 'TRAINING', 'COMMUNITY')),
  constraint smm_campaigns_status_chk check (status in ('ACTIVE', 'ARCHIVED'))
);
create index if not exists smm_campaigns_status_idx on public.smm_campaigns (status, updated_at desc);
create index if not exists smm_campaigns_tournament_idx on public.smm_campaigns (tournament_id);
create index if not exists smm_campaigns_league_idx on public.smm_campaigns (league_id);

alter table public.smm_campaigns enable row level security;
revoke all on public.smm_campaigns from anon, authenticated;
