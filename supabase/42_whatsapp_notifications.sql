-- Update 26bf-1: WhatsApp notifications (UltraMsg now, Meta WhatsApp Cloud API later).
-- Four tables, written only by the api edge function (service role). Browsers have no access at all: RLS on, no policies.
--   notification_queue     every message: the send queue AND the history (status QUEUED > SENDING > SENT, or RETRY / FAILED / SKIPPED)
--   notification_audit     append-only audit trail: one row per state change of a message, settings change and opt in / out
--   notification_prefs     a player's own on/off switch (no row = on)
--   notification_settings  the admin switches (master on/off, per event, reminder lead time)
-- Safe to run twice.

create table if not exists public.notification_queue (
  id                  text primary key,
  seq                 bigserial,                            -- insertion order (stable sort for the logs and the worker)
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  event               text not null,                        -- registration | partner_invitation | partner_accepted | draw_released | match_reminder | attendance | results | winner | test
  channel             text not null default 'whatsapp',
  player_id           text not null default '',
  recipient           text not null default '',             -- international number, digits only
  body                text not null default '',
  data                text not null default '{}',           -- the template data (JSON)
  dedupe_key          text unique,                          -- the same event is never queued twice
  related_id          text not null default '',             -- tournament or league id
  actor_id            text not null default '',             -- who caused it
  status              text not null default 'QUEUED',
  attempts            integer not null default 0,
  max_attempts        integer not null default 5,
  next_attempt_at     timestamptz not null default now(),
  last_error          text not null default '',
  provider            text not null default '',
  provider_message_id text not null default '',
  sent_at             timestamptz
);
alter table public.notification_queue drop constraint if exists notification_queue_status_chk;
alter table public.notification_queue add constraint notification_queue_status_chk check (status in ('QUEUED', 'SENDING', 'RETRY', 'SENT', 'FAILED', 'SKIPPED'));
create index if not exists notification_queue_due_idx on public.notification_queue (next_attempt_at) where status in ('QUEUED', 'RETRY');
create index if not exists notification_queue_status_idx on public.notification_queue (status, created_at desc);
create index if not exists notification_queue_seq_idx on public.notification_queue (seq desc);
create index if not exists notification_queue_player_idx on public.notification_queue (player_id, created_at desc);

create table if not exists public.notification_audit (
  id                  text primary key,
  seq                 bigserial,                            -- insertion order
  at                  timestamptz not null default now(),
  queue_id            text not null default '',
  event               text not null default '',
  player_id           text not null default '',
  recipient           text not null default '',             -- masked: +9715*****567
  action              text not null,                        -- QUEUED | SKIPPED | SENT | RETRY | FAILED | REQUEUED | SETTINGS | OPT_IN | OPT_OUT
  provider            text not null default '',
  provider_message_id text not null default '',
  attempt             integer not null default 0,
  detail              text not null default '',
  actor_id            text not null default ''
);
create index if not exists notification_audit_seq_idx on public.notification_audit (seq desc);
create index if not exists notification_audit_queue_idx on public.notification_audit (queue_id);

-- the audit trail cannot be edited (rows can still be deleted by the database owner for clean-up)
create or replace function public.notification_audit_no_update() returns trigger language plpgsql as $$
begin
  raise exception 'notification_audit is append-only';
end $$;
drop trigger if exists notification_audit_no_update on public.notification_audit;
create trigger notification_audit_no_update before update on public.notification_audit for each row execute function public.notification_audit_no_update();

create table if not exists public.notification_prefs (
  player_id        text primary key references public.players(id) on delete cascade,
  whatsapp_enabled boolean not null default true,
  updated_at       timestamptz not null default now()
);

create table if not exists public.notification_settings (
  id         text primary key,
  value      text not null default '{}',
  updated_at timestamptz not null default now(),
  updated_by text not null default ''
);
insert into public.notification_settings (id, value) values ('whatsapp', '{"enabled":false}') on conflict (id) do nothing;

-- only the edge function (service role, which bypasses RLS) reads and writes these tables
alter table public.notification_queue enable row level security;
alter table public.notification_audit enable row level security;
alter table public.notification_prefs enable row level security;
alter table public.notification_settings enable row level security;
revoke all on public.notification_queue, public.notification_audit, public.notification_prefs, public.notification_settings from anon, authenticated;
