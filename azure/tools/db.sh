#!/usr/bin/env bash
# Moves the app's database from Supabase to Azure PostgreSQL and checks the copy (26de). See docs/AZURE_MIGRATION.md.
#
#   db.sh inventory          what the Supabase database holds (reads only)
#   db.sh copy               Supabase -> Azure. Makes the Azure database again from nothing, so it can be repeated
#   db.sh compare            every table on both sides: number of rows and a fingerprint of the content (reads only)
#   db.sh live               compares once more, then marks the Azure database as LIVE: "copy" refuses from now on
#   db.sh sql <file.sql>     runs a new SQL file on Azure (the job that the Supabase SQL editor did before)
#   db.sh back               Azure -> Supabase, only to go back after going live. Needs the word yes after it, or CONFIRM_BACK=yes
#   db.sh backup <file>      a full backup file of the Azure database
#
# Settings: SUPABASE_DB_URL (Supabase > Connect > Session pooler), AZURE_DB_URL (…/postgres?sslmode=require, the admin account),
#           REST_PASSWORD (the password PostgREST signs in with). Optional: APP_DB (default jvt).
set -euo pipefail
export PGTZ=UTC PGDATESTYLE='ISO, MDY' PGCLIENTENCODING=UTF8 PGOPTIONS='-c extra_float_digits=1 -c intervalstyle=postgres -c bytea_output=hex' PGAPPNAME=jvt-move
HERE="$(cd "$(dirname "$0")/.." && pwd)"
APP_DB="${APP_DB:-jvt}"
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"; echo "END OF REPORT"' EXIT      # azure/setup.py waits for this line
say() { printf '%s\n' "$*"; }
die() { printf 'STOP: %s\n' "$*" >&2; exit 1; }
need() { [ -n "${!1:-}" ] || die "the setting $1 is missing."; }
[[ "$APP_DB" =~ ^[a-z][a-z0-9_]*$ ]] || die "APP_DB may only have small letters, digits and _."

src()   { psql -X -q -v ON_ERROR_STOP=1 "$SUPABASE_DB_URL" "$@"; }
admin() { psql -X -q -v ON_ERROR_STOP=1 "$AZURE_DB_URL" "$@"; }                       # the server's "postgres" database
app_url() { sed -E "s#^(postgres(ql)?://[^/]+/)[^?]*#\1$APP_DB#" <<<"$AZURE_DB_URL"; }  # the same address with the app's database
app()   { psql -X -q -v ON_ERROR_STOP=1 "$(app_url)" "$@"; }

is_live() { [ "$(admin -At -c "select coalesce(shobj_description(oid, 'pg_database'), '') from pg_database where datname = '$APP_DB'")" = LIVE ]; }

TABLES="select quote_ident(relname) from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') order by relname collate \"C\""

fingerprint() {      # $1 = src | app, $2 = file. One line per table, plus counters and structure
  local run="$1" list
  list="$($run -At -c "$TABLES")"
  { say "begin isolation level repeatable read read only;"
    while IFS= read -r t; do
      [ -n "$t" ] && say "select '$(sed "s/'/''/g" <<<"$t")', count(*), coalesce(md5(string_agg(h, '' order by h collate \"C\")), '-') from (select md5(t::text) as h from public.$t t) x;"
    done <<<"$list"
    say "select 'counter ' || quote_ident(sequencename), coalesce(last_value, 0), '-' from pg_sequences where schemaname = 'public' order by sequencename collate \"C\";"
    say "select 'views', count(*), '-' from pg_views where schemaname = 'public';"
    say "select 'functions', count(*), '-' from pg_proc where pronamespace = 'public'::regnamespace;"
    say "select 'triggers', count(*), '-' from pg_trigger g join pg_class c on c.oid = g.tgrelid where c.relnamespace = 'public'::regnamespace and not g.tgisinternal;"
    say "select 'indexes', count(*), '-' from pg_indexes where schemaname = 'public';"
    say "select 'checks and links inside the app', count(*), '-' from pg_constraint where connamespace = 'public'::regnamespace and contype in ('p', 'u', 'f', 'c') and (contype <> 'f' or confrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace));"
    say "commit;"
  } > "$WORK/fp.sql"
  $run -At -F ' | ' -f "$WORK/fp.sql" > "$2"
}

compare() {
  need SUPABASE_DB_URL; need AZURE_DB_URL
  fingerprint src "$WORK/source.txt"; fingerprint app "$WORK/target.txt"
  local n; n="$(grep -c . "$WORK/source.txt")"
  [ "$n" -gt 10 ] || die "the source has almost no tables. Is SUPABASE_DB_URL right?"
  if diff "$WORK/source.txt" "$WORK/target.txt" > "$WORK/diff.txt"; then
    say "SAME: all $n lines match (tables, rows, content, counters, structure)."
    awk -F ' [|] ' '$3 != "-" || $2 == 0 { t++; r += $2 } END { print "Rows compared: " r }' "$WORK/source.txt"
  else
    say "DIFFERENT ('<' = Supabase, '>' = Azure; name | rows | fingerprint):"; cat "$WORK/diff.txt"; return 1
  fi
}

copy() {
  need SUPABASE_DB_URL; need AZURE_DB_URL; need REST_PASSWORD
  is_live && die "the Azure database is LIVE. A copy would delete everything entered since the move."
  local s t
  s="$(src -At -c "select current_setting('server_version_num')::int / 10000")"; t="$(admin -At -c "select current_setting('server_version_num')::int / 10000")"
  say "Supabase runs PostgreSQL $s, Azure runs PostgreSQL $t."
  [ "$t" -ge 16 ] || die "Azure must run PostgreSQL 16 or newer."
  [ "$t" -ge "$s" ] || die "Azure must run the same main version as Supabase ($s) or newer."
  say "1/5 Reading the Supabase database..."
  pg_dump "$SUPABASE_DB_URL" --schema=public --format=custom --no-owner --no-publications --no-subscriptions --no-security-labels --file="$WORK/app.dump"
  # left out: the public schema itself (Azure has one), Supabase's default rights, and links to tables outside the app (auth.users)
  src -At -c "select conname from pg_constraint where contype = 'f' and connamespace = 'public'::regnamespace and confrelid not in (select oid from pg_class where relnamespace = 'public'::regnamespace)" > "$WORK/outside.txt"
  pg_restore --list "$WORK/app.dump" | grep -vE ' DEFAULT ACL | SCHEMA - public |(ACL|COMMENT) - SCHEMA public ' > "$WORK/list.txt"
  while IFS= read -r c; do [ -n "$c" ] && { grep -vF " FK CONSTRAINT public players $c " "$WORK/list.txt" > "$WORK/l2" || true; mv "$WORK/l2" "$WORK/list.txt"; say "    left out: link $c (to a table outside the app)"; }; done < "$WORK/outside.txt"
  say "2/5 Making the Azure database '$APP_DB' new..."
  admin -v rest_password="$REST_PASSWORD" -f "$HERE/sql/10_roles.sql"
  admin -c "drop database if exists $APP_DB with (force)"
  # the same sorting rules for text as in Supabase, so lists come back in the same order
  local lc; lc="$(src -At -c "select datcollate from pg_database where datname = current_database()")"
  [[ "$lc" =~ ^[A-Za-z0-9_.@-]+$ ]] || die "unexpected sorting rule in Supabase: $lc"
  admin -c "create database $APP_DB template template0 encoding 'UTF8' locale_provider libc locale '$lc'" || die "Azure does not know Supabase's sorting rule '$lc'. Send this message to Claude."
  app -f "$HERE/sql/20_before_copy.sql"
  say "3/5 Writing structure and data..."
  pg_restore --dbname="$(app_url)" --no-owner --exit-on-error --use-list="$WORK/list.txt" "$WORK/app.dump"
  say "4/5 Setting the server's rights..."
  app -f "$HERE/sql/30_after_copy.sql"
  app -c 'analyze'
  say "5/5 Comparing both sides..."
  compare
}

back() {
  need SUPABASE_DB_URL; need AZURE_DB_URL
  [ "${CONFIRM_BACK:-}" = yes ] || [ "${1:-}" = yes ] || die "this REPLACES all app data in Supabase with the Azure data. Set CONFIRM_BACK=yes to go on."
  is_live || die "the Azure database is not marked LIVE, so it has nothing newer than Supabase."
  diff <(src -At -c "$TABLES") <(app -At -c "$TABLES") >/dev/null || die "the two sides do not have the same tables. Run the newer SQL files in Supabase first."
  say "1/3 Reading Azure..."
  pg_dump "$(app_url)" --schema=public --data-only --no-owner --file="$WORK/data.sql"
  say "2/3 Replacing the data in Supabase (all or nothing)..."
  { say "begin;"; say "set local session_replication_role = replica;"      # no triggers and no link checks while the tables are filled
    src -At -c "select 'truncate ' || string_agg('public.' || quote_ident(relname), ', ') || ';' from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p')"
    grep -vE '^\\(un)?restrict |^SET transaction_timeout' "$WORK/data.sql"
    say 'update public.players p set "authId" = null where "authId" is not null and not exists (select 1 from auth.users u where u.id = p."authId");'
    say "commit;"; } > "$WORK/back.sql"
  src -f "$WORK/back.sql" > /dev/null
  say "3/3 Comparing both sides..."
  compare
}

case "${1:-}" in
  inventory) need SUPABASE_DB_URL; src -At -f "$HERE/sql/inventory.sql" ;;
  copy)      copy ;;
  compare)   compare ;;
  live)      need AZURE_DB_URL; [ "${SKIP_COMPARE:-}" = yes ] || compare || die "the two sides differ. Run copy again first."; app -At -c "select 'players: ' || count(*) from public.players"; admin -c "comment on database $APP_DB is 'LIVE'"; say "Marked LIVE. 'copy' is now refused." ;;
  sql)       need AZURE_DB_URL; [ -f "${2:-}" ] || die "give the SQL file, for example: db.sh sql supabase/63_example.sql"; app --single-transaction -f "$2"; app -f "$HERE/sql/30_after_copy.sql"; say "Done: $2" ;;
  back)      back "${2:-}" ;;
  backup)    need AZURE_DB_URL; pg_dump "$(app_url)" --format=custom --no-owner --file="${2:?give a file name}"; say "Saved: $2" ;;
  *)         sed -n '2,16p' "$0"; exit 1 ;;
esac
