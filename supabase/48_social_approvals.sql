-- Update 26bl-1: Social Media Manager, phase 7: the approval workflow.
-- smm_approvals: the approval history of every draft, append-only (a trigger refuses updates and deletes).
--   Each row is bound to the draft's content_hash: the fingerprint of exactly what would be published (caption, hashtags,
--   alt text, the photos and videos in order, the cover, the rendered video or story picture).
--   decision: SUBMITTED | APPROVED | REJECTED | CHANGES_REQUESTED | INVALIDATED (the content changed after submission or approval).
-- smm_posts.status gains the review states. A trigger refuses to move a draft to PUBLISHING or PUBLISHED unless its latest
--   approval row is APPROVED for the same content_hash, so even a mistake in the server code cannot publish unapproved content.
-- Read and written only by the "smm" edge function (service role): RLS on, no policies, no grants.
-- No existing app table is changed (only the module's own smm_posts gains a status check). Safe to run twice.

update public.smm_posts set status = 'DRAFT' where status not in ('DRAFT', 'IN_REVIEW', 'APPROVED', 'CHANGES_REQUESTED', 'REJECTED', 'ARCHIVED', 'PUBLISHING', 'PUBLISHED', 'FAILED');
alter table public.smm_posts drop constraint if exists smm_posts_status_chk;
alter table public.smm_posts add constraint smm_posts_status_chk
  check (status in ('DRAFT', 'IN_REVIEW', 'APPROVED', 'CHANGES_REQUESTED', 'REJECTED', 'ARCHIVED', 'PUBLISHING', 'PUBLISHED', 'FAILED'));

create table if not exists public.smm_approvals (
  seq          bigserial primary key,                     -- order of the history (ids are random)
  id           text not null unique,
  post_id      text not null references public.smm_posts(id),
  content_hash text not null,
  decision     text not null,
  note         text not null default '',
  by_id        text not null default '',
  by_role      text not null default '',
  at           timestamptz not null default now(),
  constraint smm_approvals_decision_chk check (decision in ('SUBMITTED', 'APPROVED', 'REJECTED', 'CHANGES_REQUESTED', 'INVALIDATED'))
);
create index if not exists smm_approvals_post_idx on public.smm_approvals (post_id, seq desc);

create or replace function public.smm_approvals_append_only() returns trigger language plpgsql as $$
begin
  raise exception 'smm_approvals is append-only';
end $$;
drop trigger if exists smm_approvals_append_only on public.smm_approvals;
create trigger smm_approvals_append_only before update or delete on public.smm_approvals for each row execute function public.smm_approvals_append_only();

-- Nothing reaches PUBLISHING or PUBLISHED without an approval of exactly this content.
create or replace function public.smm_posts_publish_guard() returns trigger language plpgsql as $$
declare last_decision text; last_hash text;
begin
  if new.status in ('PUBLISHING', 'PUBLISHED') and new.status is distinct from old.status then
    select a.decision, a.content_hash into last_decision, last_hash
      from public.smm_approvals a where a.post_id = new.id order by a.seq desc limit 1;
    if last_decision is distinct from 'APPROVED' or last_hash is distinct from new.content_hash then
      raise exception 'smm_posts %: not approved for this content', new.id;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists smm_posts_publish_guard on public.smm_posts;
create trigger smm_posts_publish_guard before update on public.smm_posts for each row execute function public.smm_posts_publish_guard();

insert into public.smm_settings (id, value) values ('approval', '{"selfApprove":true}') on conflict (id) do nothing;

alter table public.smm_approvals enable row level security;
revoke all on public.smm_approvals from anon, authenticated;
revoke all on sequence public.smm_approvals_seq_seq from anon, authenticated;
