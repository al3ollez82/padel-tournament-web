-- 26bq-1: Social Media Manager, audit trail for publishing and for Reel renders.
-- smm_publish_log.detail: JSON list of the steps of one publish attempt: what was sent (how many photos, which is the cover,
--   the order), each Instagram container, status changes, Instagram's answer and the error. Ids only, never a link or a token.
-- smm_render_jobs.events: JSON list of what happened to one render job: queued, how the worker was started (or why it could
--   not be), claimed by which worker, progress, finished or failed and why.
-- smm_render_jobs.started_via / stage / heartbeat_at: how the worker was started, what it is doing now, when it last reported.
-- Read and written only by the "smm" edge function (service role). No existing app table is changed. Safe to run twice.

alter table public.smm_publish_log add column if not exists detail text not null default '[]';

alter table public.smm_render_jobs add column if not exists events text not null default '[]';
alter table public.smm_render_jobs add column if not exists started_via text not null default '';
alter table public.smm_render_jobs add column if not exists stage text not null default '';
alter table public.smm_render_jobs add column if not exists heartbeat_at timestamptz;
