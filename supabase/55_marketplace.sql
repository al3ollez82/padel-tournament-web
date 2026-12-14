-- =====================================================================================================
-- 55_marketplace.sql  -  Update 26cd-1: the Padel Community Marketplace (phase 2 of the Marketplace plan). Run after 54. Safe to run twice.
--
-- A private marketplace and Lost & Found noticeboard for registered players. Nothing existing is changed: every object here is new.
--   market_categories          admin-managed categories (Rackets, Shoes, ...), deactivated rather than deleted
--   market_locations           admin-managed places (courts, Clubhouse, ...)
--   market_settings            one row: expiry, limits, the organizer number for assisted returns, the community guidelines
--   market_guideline_accepts   who accepted which version of the guidelines
--   market_access              per-person switches: an organizer may moderate, a player may post (no row = yes)
--   market_listings            one row per listing: kind SALE | FREE | WANTED | LOST | FOUND, status, outcome, expiry, counters
--   market_lost_found          date and place lost or found, assisted return, resolution (LOST and FOUND listings only)
--   market_private_details     what only the finder and organizers may read (never in a list or for another player)
--   market_images              at most 4 pictures per listing (trigger); state LIVE | PENDING (new, waiting for approval) | REMOVING
--   market_revisions           an edit of an approved listing, waiting for approval (one at a time)
--   market_moderation          every status change and moderation action (append-only)
--   market_reports             players' reports (one open report per player per listing)
--   market_views, market_contacts   one view per player per listing per day; every WhatsApp contact (counts and rate limit)
-- Pictures live in the PRIVATE bucket "marketplace"; players see them through short-lived signed links.
-- All tables: RLS on, no policies, no grants. Only the "api" edge function (service role) reads and writes them. Status changes go
-- through market_write (one transaction, version check, audit) and a trigger refuses any status jump that is not in the list.
-- =====================================================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('marketplace', 'marketplace', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = 2097152, allowed_mime_types = excluded.allowed_mime_types;

-- ---- lists the admin manages
create table if not exists public.market_categories (
  id          text primary key,
  name        text not null,
  icon        text not null default '',
  active      boolean not null default true,
  sort        integer not null default 0,
  created_at  timestamptz not null default now(),
  constraint market_categories_name_chk check (length(btrim(name)) between 1 and 40)
);
create unique index if not exists market_categories_name_uq on public.market_categories (lower(btrim(name)));

create table if not exists public.market_locations (
  id          text primary key,
  name        text not null,
  active      boolean not null default true,
  sort        integer not null default 0,
  created_at  timestamptz not null default now(),
  constraint market_locations_name_chk check (length(btrim(name)) between 1 and 40)
);
create unique index if not exists market_locations_name_uq on public.market_locations (lower(btrim(name)));

insert into public.market_categories (id, name, icon, sort) values
  ('rackets', 'Rackets', 'racket', 1), ('shoes', 'Shoes', 'shoe', 2), ('bags', 'Bags', 'bag', 3), ('balls', 'Balls', 'ball', 4),
  ('clothing', 'Clothing', 'shirt', 5), ('accessories', 'Accessories', 'grip', 6), ('other', 'Other', 'box', 99)
on conflict (id) do nothing;
insert into public.market_locations (id, name, sort) values
  ('clubhouse', 'Clubhouse', 50), ('parking', 'Parking', 51), ('jvt', 'JVT Community', 52), ('other', 'Other', 99)
on conflict (id) do nothing;
insert into public.market_locations (id, name, sort)      -- the app's courts, once
  select 'court_' || x.id, x.name, 10 + row_number() over (order by x.name) from (
    select distinct on (lower(btrim(left(c.name, 40)))) c.id, btrim(left(c.name, 40)) as name from public.courts c
    where length(btrim(c.name)) > 0 order by lower(btrim(left(c.name, 40))), c.id) x
  where not exists (select 1 from public.market_locations l where lower(btrim(l.name)) = lower(x.name))
on conflict (id) do nothing;

create table if not exists public.market_settings (
  id                  text primary key default 'main',
  enabled             boolean not null default true,
  expiry_days         integer not null default 30,
  lf_expiry_days      integer not null default 60,
  warn_days           integer not null default 3,
  per_day             integer not null default 5,
  max_open            integer not null default 15,
  reports_per_day     integer not null default 10,
  contacts_per_hour   integer not null default 30,
  max_featured        integer not null default 6,
  assisted_phone      text not null default '',
  guidelines          text not null default '',
  guidelines_version  integer not null default 1,
  updated_by          text not null default '',
  updated_at          timestamptz not null default now(),
  constraint market_settings_one check (id = 'main'),
  constraint market_settings_ranges check (expiry_days between 1 and 365 and lf_expiry_days between 1 and 365 and warn_days between 0 and 30
    and per_day between 1 and 100 and max_open between 1 and 200 and reports_per_day between 1 and 100 and contacts_per_hour between 1 and 500 and max_featured between 0 and 50)
);
insert into public.market_settings (id, guidelines) values ('main',
  'Sell, give away, find and return padel things within our community.' || chr(10) ||
  '- No prohibited, illegal, counterfeit or stolen items.' || chr(10) ||
  '- Describe items honestly, with real pictures and a fair price.' || chr(10) ||
  '- No spam, repeated posts or advertising for businesses.' || chr(10) ||
  '- Respect other members: no harassment, no inappropriate content.' || chr(10) ||
  '- Lost & Found: never publish personal details found inside an item.' || chr(10) ||
  'Every listing is checked by an organizer before it is published.')
on conflict (id) do nothing;

create table if not exists public.market_guideline_accepts (
  player_id   text primary key references public.players (id) on delete cascade,
  version     integer not null,
  at          timestamptz not null default now()
);

create table if not exists public.market_access (
  player_id     text primary key references public.players (id) on delete cascade,
  can_moderate  boolean not null default true,
  can_post      boolean not null default true,
  updated_by    text not null default '',
  updated_at    timestamptz not null default now()
);

-- ---- listings
create table if not exists public.market_listings (
  id               text primary key,
  player_id        text not null references public.players (id) on delete cascade,
  kind             text not null,
  title            text not null,
  description      text not null default '',
  category_id      text references public.market_categories (id),
  price            numeric(10, 2),
  currency         text not null default 'AED',
  condition        text not null default '',
  location_id      text references public.market_locations (id),
  location_text    text not null default '',
  contact_mode     text not null default 'REGISTERED',
  contact_phone    text not null default '',
  status           text not null default 'PENDING',
  outcome          text not null default '',
  reason           text not null default '',
  priority         text not null default 'NORMAL',
  featured_until   timestamptz,
  is_test          boolean not null default false,
  version          integer not null default 1,
  views            integer not null default 0,
  contacts         integer not null default 0,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  submitted_at     timestamptz not null default now(),
  approved_at      timestamptz,
  approved_by      text not null default '',
  published_at     timestamptz,
  expires_at       timestamptz,
  expiry_warned_at timestamptz,
  closed_at        timestamptz,
  constraint market_listings_kind_chk check (kind in ('SALE', 'FREE', 'WANTED', 'LOST', 'FOUND')),
  constraint market_listings_status_chk check (status in ('PENDING', 'CHANGES', 'REJECTED', 'PUBLISHED', 'PAUSED', 'SUSPENDED', 'EXPIRED', 'COMPLETED', 'REMOVED')),
  constraint market_listings_outcome_chk check (outcome in ('', 'SOLD', 'GIVEN', 'FULFILLED', 'RECOVERED', 'RETURNED')),
  constraint market_listings_condition_chk check (condition in ('', 'NEW', 'LIKE_NEW', 'GOOD', 'USED', 'PARTS')),
  constraint market_listings_contact_chk check (contact_mode in ('REGISTERED', 'OTHER', 'ORGANIZER')),
  constraint market_listings_priority_chk check (priority in ('NORMAL', 'URGENT')),
  constraint market_listings_title_chk check (length(btrim(title)) between 3 and 80),
  constraint market_listings_text_chk check (length(description) <= 2000 and length(location_text) <= 80 and length(reason) <= 500 and length(contact_phone) <= 30),
  constraint market_listings_currency_chk check (currency = 'AED'),
  constraint market_listings_price_chk check (
    (kind = 'FREE' and price = 0) or (kind = 'SALE' and price is not null and price >= 0 and price <= 100000)
    or (kind in ('WANTED', 'LOST', 'FOUND') and (price is null or (price >= 0 and price <= 100000)))),
  constraint market_listings_sale_cat_chk check (kind <> 'SALE' or category_id is not null)
);
create index if not exists market_listings_public_idx on public.market_listings (status, published_at desc);
create index if not exists market_listings_kind_idx on public.market_listings (kind, status);
create index if not exists market_listings_player_idx on public.market_listings (player_id, created_at desc);
create index if not exists market_listings_category_idx on public.market_listings (category_id);
create index if not exists market_listings_price_idx on public.market_listings (price);
create index if not exists market_listings_expiry_idx on public.market_listings (expires_at) where status in ('PUBLISHED', 'PAUSED');

create table if not exists public.market_lost_found (
  listing_id   text primary key references public.market_listings (id) on delete cascade,
  event_date   date,
  place        text not null default '',
  extra        text not null default '',
  assisted     boolean not null default false,
  resolved_at  timestamptz,
  resolution   text not null default '',
  constraint market_lost_found_chk check (length(place) <= 120 and length(extra) <= 1000 and resolution in ('', 'RECOVERED', 'RETURNED'))
);

create table if not exists public.market_private_details (
  listing_id  text primary key references public.market_listings (id) on delete cascade,
  details     text not null default '',
  constraint market_private_details_chk check (length(details) <= 1000)
);

create table if not exists public.market_revisions (
  id           text primary key,
  listing_id   text not null references public.market_listings (id) on delete cascade,
  payload      jsonb not null default '{}'::jsonb,
  status       text not null default 'PENDING',
  reason       text not null default '',
  created_at   timestamptz not null default now(),
  decided_by   text not null default '',
  decided_at   timestamptz,
  constraint market_revisions_status_chk check (status in ('PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN'))
);
create unique index if not exists market_revisions_one_pending on public.market_revisions (listing_id) where status = 'PENDING';

create table if not exists public.market_images (
  id          text primary key,
  listing_id  text not null references public.market_listings (id) on delete cascade,
  path        text not null unique,
  mime        text not null,
  bytes       integer not null,
  width       integer not null default 0,
  height      integer not null default 0,
  is_primary  boolean not null default false,
  sort        integer not null default 0,
  state       text not null default 'LIVE',
  created_at  timestamptz not null default now(),
  constraint market_images_mime_chk check (mime in ('image/jpeg', 'image/png', 'image/webp')),
  constraint market_images_bytes_chk check (bytes between 1 and 2097152),
  constraint market_images_state_chk check (state in ('LIVE', 'PENDING', 'REMOVING'))
);
create index if not exists market_images_listing_idx on public.market_images (listing_id, sort);

create table if not exists public.market_moderation (
  seq         bigint generated always as identity primary key,
  listing_id  text not null,
  action      text not null,
  actor_id    text not null default '',
  actor_role  text not null default '',
  from_status text not null default '',
  to_status   text not null default '',
  reason      text not null default '',
  detail      jsonb not null default '{}'::jsonb,
  at          timestamptz not null default now()
);
create index if not exists market_moderation_listing_idx on public.market_moderation (listing_id, seq desc);

create table if not exists public.market_reports (
  id           text primary key,
  listing_id   text not null references public.market_listings (id) on delete cascade,
  reporter_id  text not null references public.players (id) on delete cascade,
  reason       text not null,
  details      text not null default '',
  status       text not null default 'OPEN',
  reviewed_by  text not null default '',
  reviewed_at  timestamptz,
  note         text not null default '',
  created_at   timestamptz not null default now(),
  constraint market_reports_reason_chk check (reason in ('INAPPROPRIATE', 'MISLEADING', 'SPAM', 'SUSPICIOUS', 'OTHER')),
  constraint market_reports_status_chk check (status in ('OPEN', 'UPHELD', 'DISMISSED')),
  constraint market_reports_text_chk check (length(details) <= 500 and length(note) <= 500)
);
create unique index if not exists market_reports_one_open on public.market_reports (listing_id, reporter_id) where status = 'OPEN';
create index if not exists market_reports_status_idx on public.market_reports (status, created_at desc);

create table if not exists public.market_views (
  listing_id  text not null references public.market_listings (id) on delete cascade,
  player_id   text not null,
  day         date not null,
  primary key (listing_id, player_id, day)
);

create table if not exists public.market_contacts (
  seq         bigint generated always as identity primary key,
  listing_id  text not null references public.market_listings (id) on delete cascade,
  player_id   text not null,
  at          timestamptz not null default now()
);
create index if not exists market_contacts_player_idx on public.market_contacts (player_id, at desc);

-- ---- guards
-- a status may only move along these lines, whoever writes it
create or replace function public.market_status_ok(f text, t text) returns boolean language sql immutable as $$
  select f = t or (f, t) in (
    ('PENDING', 'PUBLISHED'), ('PENDING', 'REJECTED'), ('PENDING', 'CHANGES'), ('PENDING', 'REMOVED'),
    ('CHANGES', 'PENDING'), ('CHANGES', 'REMOVED'),
    ('REJECTED', 'PENDING'), ('REJECTED', 'REMOVED'),
    ('PUBLISHED', 'PAUSED'), ('PUBLISHED', 'COMPLETED'), ('PUBLISHED', 'SUSPENDED'), ('PUBLISHED', 'REMOVED'), ('PUBLISHED', 'EXPIRED'),
    ('PAUSED', 'PUBLISHED'), ('PAUSED', 'COMPLETED'), ('PAUSED', 'SUSPENDED'), ('PAUSED', 'REMOVED'), ('PAUSED', 'EXPIRED'),
    ('SUSPENDED', 'PUBLISHED'), ('SUSPENDED', 'REMOVED'),
    ('EXPIRED', 'PENDING'), ('EXPIRED', 'PUBLISHED'), ('EXPIRED', 'COMPLETED'), ('EXPIRED', 'REMOVED'),
    ('COMPLETED', 'REMOVED'))
$$;
create or replace function public.market_guard_listing() returns trigger language plpgsql as $$
begin
  if not public.market_status_ok(old.status, new.status) then
    raise exception 'market: a listing cannot go from % to %', old.status, new.status;
  end if;
  if new.kind <> old.kind then raise exception 'market: the kind of a listing cannot change'; end if;
  if new.player_id <> old.player_id then raise exception 'market: the owner of a listing cannot change'; end if;
  if new.status = 'PUBLISHED' and (new.approved_at is null or new.approved_by = '') then
    raise exception 'market: a listing is published only after approval';
  end if;
  if new.status = 'PUBLISHED' and new.approved_by = new.player_id then
    raise exception 'market: nobody approves their own listing';
  end if;
  return new;
end $$;
drop trigger if exists market_guard_listing on public.market_listings;
create trigger market_guard_listing before update on public.market_listings for each row execute function public.market_guard_listing();

create or replace function public.market_guard_new_listing() returns trigger language plpgsql as $$
begin
  if new.status <> 'PENDING' then raise exception 'market: a new listing starts as PENDING'; end if;
  return new;
end $$;
drop trigger if exists market_guard_new_listing on public.market_listings;
create trigger market_guard_new_listing before insert on public.market_listings for each row execute function public.market_guard_new_listing();

-- at most 4 pictures: the set players see after any waiting edit (LIVE + PENDING) never passes 4
create or replace function public.market_guard_images() returns trigger language plpgsql as $$
declare n integer;
begin
  if new.state = 'REMOVING' then return new; end if;
  select count(*) into n from public.market_images
    where listing_id = new.listing_id and state <> 'REMOVING' and id <> new.id;
  if n >= 4 then raise exception 'market: a listing has at most 4 pictures'; end if;
  return new;
end $$;
drop trigger if exists market_guard_images on public.market_images;
create trigger market_guard_images before insert or update on public.market_images for each row execute function public.market_guard_images();

create or replace function public.market_lf_only() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from public.market_listings where id = new.listing_id and kind in ('LOST', 'FOUND')) then
    raise exception 'market: Lost & Found details belong to a LOST or FOUND listing';
  end if;
  return new;
end $$;
drop trigger if exists market_lf_only on public.market_lost_found;
create trigger market_lf_only before insert or update on public.market_lost_found for each row execute function public.market_lf_only();

create or replace function public.market_append_only() returns trigger language plpgsql as $$
begin
  raise exception 'market: the moderation history cannot be changed';
end $$;
drop trigger if exists market_append_only on public.market_moderation;
create trigger market_append_only before update or delete on public.market_moderation for each row execute function public.market_append_only();

-- ---- market_write: one status change or revision decision, in one transaction
-- p: { id, version, to, from: [allowed current statuses], action, actor_id, actor_role, reason,
--      set: { outcome, reason, priority, featured_until, expires_at, approved_at, approved_by, published_at, closed_at, submitted_at,
--             expiry_warned_at } (only these keys),
--      lf: { resolved_at, resolution, assisted } , revision: { id, decision: APPROVE | REJECT } , detail: {...} }
-- Returns the listing row as jsonb. Errors start with "market_write: " so the server can show them.
create or replace function public.market_write(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  cur public.market_listings;
  nxt text;
  s jsonb := coalesce(p -> 'set', '{}'::jsonb);
  k text;
  rev public.market_revisions;
  pl jsonb;
  out public.market_listings;
begin
  select * into cur from public.market_listings where id = p ->> 'id' for update;
  if not found then raise exception 'market_write: Listing not found.'; end if;
  if p ? 'version' and (p ->> 'version')::int <> cur.version then
    raise exception 'market_write: This listing was changed by someone else. Reload and try again.';
  end if;
  if p ? 'from' and not (cur.status in (select jsonb_array_elements_text(p -> 'from'))) then
    raise exception 'market_write: This cannot be done while the listing is %.', lower(cur.status);
  end if;
  for k in select jsonb_object_keys(s) loop
    if k not in ('outcome', 'reason', 'priority', 'featured_until', 'expires_at', 'approved_at', 'approved_by', 'published_at', 'closed_at', 'submitted_at', 'expiry_warned_at') then
      raise exception 'market_write: unknown field %', k;
    end if;
  end loop;
  nxt := coalesce(nullif(p ->> 'to', ''), cur.status);

  -- a waiting edit: approve copies it in, reject drops it; the live version is untouched until then
  if p ? 'revision' then
    select * into rev from public.market_revisions where id = p -> 'revision' ->> 'id' and listing_id = cur.id and status = 'PENDING' for update;
    if not found then raise exception 'market_write: That edit is no longer waiting.'; end if;
    if p -> 'revision' ->> 'decision' = 'APPROVE' then
      pl := rev.payload;
      update public.market_listings set
        title = coalesce(pl ->> 'title', title), description = coalesce(pl ->> 'description', description),
        category_id = case when pl ? 'category_id' then nullif(pl ->> 'category_id', '') else category_id end,
        condition = coalesce(pl ->> 'condition', condition)
      where id = cur.id;
      if cur.kind in ('LOST', 'FOUND') and (pl ? 'event_date' or pl ? 'place' or pl ? 'extra') then
        update public.market_lost_found set
          event_date = case when pl ? 'event_date' then nullif(pl ->> 'event_date', '')::date else event_date end,
          place = coalesce(pl ->> 'place', place), extra = coalesce(pl ->> 'extra', extra)
        where listing_id = cur.id;
      end if;
      if pl ? 'private_details' then
        insert into public.market_private_details (listing_id, details) values (cur.id, pl ->> 'private_details')
          on conflict (listing_id) do update set details = excluded.details;
      end if;
      delete from public.market_images where listing_id = cur.id and state = 'REMOVING';
      update public.market_images set state = 'LIVE' where listing_id = cur.id and state = 'PENDING';
      update public.market_revisions set status = 'APPROVED', decided_by = coalesce(p ->> 'actor_id', ''), decided_at = now() where id = rev.id;
    else
      delete from public.market_images where listing_id = cur.id and state = 'PENDING';
      update public.market_images set state = 'LIVE' where listing_id = cur.id and state = 'REMOVING';
      update public.market_revisions set status = case when p -> 'revision' ->> 'decision' = 'WITHDRAW' then 'WITHDRAWN' else 'REJECTED' end,
        reason = coalesce(p ->> 'reason', ''), decided_by = coalesce(p ->> 'actor_id', ''), decided_at = now() where id = rev.id;
    end if;
    -- one primary picture among those players see
    if not exists (select 1 from public.market_images where listing_id = cur.id and is_primary and state <> 'PENDING') then
      update public.market_images set is_primary = (id = (select id from public.market_images where listing_id = cur.id and state <> 'PENDING' order by sort, created_at limit 1))
        where listing_id = cur.id;
    end if;
  end if;

  update public.market_listings set
    status = nxt,
    outcome = case when s ? 'outcome' then s ->> 'outcome' else outcome end,
    reason = case when s ? 'reason' then s ->> 'reason' else reason end,
    priority = case when s ? 'priority' then s ->> 'priority' else priority end,
    featured_until = case when s ? 'featured_until' then nullif(s ->> 'featured_until', '')::timestamptz else featured_until end,
    expires_at = case when s ? 'expires_at' then nullif(s ->> 'expires_at', '')::timestamptz else expires_at end,
    approved_at = case when s ? 'approved_at' then nullif(s ->> 'approved_at', '')::timestamptz else approved_at end,
    approved_by = case when s ? 'approved_by' then s ->> 'approved_by' else approved_by end,
    published_at = case when s ? 'published_at' then nullif(s ->> 'published_at', '')::timestamptz else published_at end,
    closed_at = case when s ? 'closed_at' then nullif(s ->> 'closed_at', '')::timestamptz else closed_at end,
    submitted_at = case when s ? 'submitted_at' then nullif(s ->> 'submitted_at', '')::timestamptz else submitted_at end,
    expiry_warned_at = case when s ? 'expiry_warned_at' then nullif(s ->> 'expiry_warned_at', '')::timestamptz else expiry_warned_at end,
    version = version + 1, updated_at = now()
  where id = cur.id returning * into out;

  if p ? 'lf' and cur.kind in ('LOST', 'FOUND') then
    update public.market_lost_found set
      resolved_at = case when (p -> 'lf') ? 'resolved_at' then nullif(p -> 'lf' ->> 'resolved_at', '')::timestamptz else resolved_at end,
      resolution = case when (p -> 'lf') ? 'resolution' then p -> 'lf' ->> 'resolution' else resolution end,
      assisted = case when (p -> 'lf') ? 'assisted' then (p -> 'lf' ->> 'assisted')::boolean else assisted end
    where listing_id = cur.id;
  end if;

  insert into public.market_moderation (listing_id, action, actor_id, actor_role, from_status, to_status, reason, detail)
  values (cur.id, coalesce(p ->> 'action', 'STATUS'), coalesce(p ->> 'actor_id', ''), coalesce(p ->> 'actor_role', ''), cur.status, nxt,
          coalesce(p ->> 'reason', ''), coalesce(p -> 'detail', '{}'::jsonb));
  return to_jsonb(out);
end $$;

-- ---- market_search: what an ordinary player may see, filtered, sorted and paged in one query. Never returns a phone number or
-- private details. p: { q, kind (SALE|FREE|WANTED|LOST|FOUND|LF), category, location, condition [..], min, max, availability
-- (AVAILABLE | COMPLETED | ALL), lf (LOST | FOUND | RESOLVED), days, sort (NEWEST | OLDEST | PRICE_ASC | PRICE_DESC), offset, limit,
-- test (true = the caller is a test player: test listings only) }
create or replace function public.market_search(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  words text[];
  lim integer := least(greatest(coalesce((p ->> 'limit')::int, 24), 1), 48);
  off integer := greatest(coalesce((p ->> 'offset')::int, 0), 0);
  avail text := coalesce(nullif(p ->> 'availability', ''), 'AVAILABLE');
  srt text := coalesce(nullif(p ->> 'sort', ''), 'NEWEST');
  tst boolean := coalesce((p ->> 'test')::boolean, false);
  res jsonb; counts jsonb;
begin
  words := array(select replace(replace(replace(w, '\', '\\'), '%', '\%'), '_', '\_')
                 from regexp_split_to_table(lower(btrim(coalesce(p ->> 'q', ''))), '\s+') w where w <> '' limit 8);
  with hits as (
    select l.id, coalesce(l.featured_until > now(), false) as featured, coalesce(l.published_at, l.created_at) as posted, l.price
    from public.market_listings l
    left join public.market_categories c on c.id = l.category_id
    left join public.market_locations o on o.id = l.location_id
    left join public.market_lost_found f on f.listing_id = l.id
    where l.is_test = tst
      and case avail
            when 'COMPLETED' then l.status = 'COMPLETED' and l.closed_at > now() - interval '30 days'
            when 'ALL' then (l.status = 'PUBLISHED' and l.expires_at > now()) or (l.status = 'COMPLETED' and l.closed_at > now() - interval '30 days')
            else l.status = 'PUBLISHED' and l.expires_at > now() end
      and (coalesce(p ->> 'kind', '') = '' or (p ->> 'kind' = 'LF' and l.kind in ('LOST', 'FOUND')) or l.kind = p ->> 'kind')
      and (coalesce(p ->> 'lf', '') = '' or (p ->> 'lf' = 'RESOLVED' and l.kind in ('LOST', 'FOUND') and l.status = 'COMPLETED')
           or (p ->> 'lf' in ('LOST', 'FOUND') and l.kind = p ->> 'lf'))
      and (coalesce(p ->> 'category', '') = '' or l.category_id = p ->> 'category')
      and (coalesce(p ->> 'location', '') = '' or l.location_id = p ->> 'location')
      and (jsonb_typeof(p -> 'condition') is distinct from 'array' or jsonb_array_length(p -> 'condition') = 0
           or l.condition in (select jsonb_array_elements_text(p -> 'condition')))
      and (p ->> 'min' is null or l.price >= (p ->> 'min')::numeric)
      and (p ->> 'max' is null or l.price <= (p ->> 'max')::numeric)
      and (p ->> 'days' is null or coalesce(l.published_at, l.created_at) >= now() - make_interval(days => (p ->> 'days')::int))
      and not exists (
        select 1 from unnest(words) w
        where not (lower(l.title || ' ' || l.description || ' ' || coalesce(c.name, '') || ' ' || coalesce(o.name, '') || ' ' || l.location_text
                         || ' ' || coalesce(f.place, '') || ' ' || coalesce(f.extra, '')) like '%' || w || '%' escape '\'))
  ), ranked as (
    select h.id, count(*) over () as total, row_number() over (order by h.featured desc,
      case when srt = 'PRICE_ASC' then h.price end asc nulls last,
      case when srt = 'PRICE_DESC' then h.price end desc nulls last,
      case when srt = 'OLDEST' then h.posted end asc,
      h.posted desc, h.id) as ord
    from hits h
  )
  select jsonb_build_object('total', coalesce(max(total), 0),
                            'ids', coalesce(jsonb_agg(id order by ord) filter (where ord > off and ord <= off + lim), '[]'::jsonb))
    into res from ranked;
  select jsonb_object_agg(k, n) into counts from (
    select l.kind as k, count(*) as n from public.market_listings l
    where l.is_test = tst and l.status = 'PUBLISHED' and l.expires_at > now() group by l.kind) z;
  return res || jsonb_build_object('counts', coalesce(counts, '{}'::jsonb));
end $$;

-- ---- counters: one view per player per listing per day, every contact counted
create or replace function public.market_bump(p_id text, p_what text, p_player text) returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if p_what = 'view' then
    insert into public.market_views (listing_id, player_id, day) values (p_id, p_player, (now() at time zone 'Asia/Dubai')::date)
      on conflict do nothing;
    if not found then select views into n from public.market_listings where id = p_id; return n; end if;
    update public.market_listings set views = views + 1 where id = p_id returning views into n;
  elsif p_what = 'contact' then
    insert into public.market_contacts (listing_id, player_id) values (p_id, p_player);
    update public.market_listings set contacts = contacts + 1 where id = p_id returning contacts into n;
  else
    raise exception 'market_write: unknown counter %', p_what;
  end if;
  return n;
end $$;

-- ---- closed to everyone but the service role
alter table public.market_categories enable row level security;
alter table public.market_locations enable row level security;
alter table public.market_settings enable row level security;
alter table public.market_guideline_accepts enable row level security;
alter table public.market_access enable row level security;
alter table public.market_listings enable row level security;
alter table public.market_lost_found enable row level security;
alter table public.market_private_details enable row level security;
alter table public.market_revisions enable row level security;
alter table public.market_images enable row level security;
alter table public.market_moderation enable row level security;
alter table public.market_reports enable row level security;
alter table public.market_views enable row level security;
alter table public.market_contacts enable row level security;
revoke all on public.market_categories, public.market_locations, public.market_settings, public.market_guideline_accepts, public.market_access,
              public.market_listings, public.market_lost_found, public.market_private_details, public.market_revisions, public.market_images,
              public.market_moderation, public.market_reports, public.market_views, public.market_contacts from anon, authenticated;
revoke all on function public.market_write(jsonb) from public, anon, authenticated;
revoke all on function public.market_search(jsonb) from public, anon, authenticated;
revoke all on function public.market_bump(text, text, text) from public, anon, authenticated;
