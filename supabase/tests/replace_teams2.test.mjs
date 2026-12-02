import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const here = path.dirname(fileURLToPath(import.meta.url));
const { PGlite } = await import(process.env.PGLITE || '@electric-sql/pglite');
const sql = (f) => readFileSync(path.join(here, '..', f), 'utf8');
let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.log('  FAIL  ' + msg); } };
async function throws(p, re, msg) { try { await p; fail++; console.log('  FAIL  (no error) ' + msg); } catch (e) { if (re.test(e.message)) pass++; else { fail++; console.log('  FAIL  ' + msg + ' -> got: ' + e.message); } } }
const q = (db, s, p) => db.query(s, p).then((r) => r.rows);
// One-off script test: node replace_teams.test.mjs
const MOCK = `
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  alter table storage.objects enable row level security;
  create publication supabase_realtime;
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  grant usage on schema public, auth, storage to anon, authenticated, service_role;
  grant select, insert, update, delete on storage.objects to anon, authenticated;
  grant select on storage.buckets to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
`;
const FILES = ['01_schema.sql', '03_functions.sql', '04_rls.sql', '05_indexes.sql', '06_storage_realtime.sql', '07_league_admin.sql', '11_americano_rounds.sql', '12_league_round_save.sql', '13_group_schedule.sql', '14_group_courts_theme.sql', '15_top2_draw.sql', '16_group_reset_load_rank.sql', '17_plate_select_partner.sql', '18_ranking_enrollment.sql', '19_email_partner.sql', '20_partner_views.sql', '21_waiting_requests_theme.sql', '22_autoenroll_uae_v2.sql', '23_history_visibility.sql', '24_cancelled_events.sql', '25_block_players.sql', '26_league_close_knockout.sql', '27_bracket_map.sql', '28_knockout_recorders.sql', '29_ranking_points_margin_games.sql', '30_knockout_formats.sql', '31_special_format.sql'];

const db = new PGlite();
await db.exec(MOCK);
for (const f of FILES) await db.exec(sql(f));
const T = 'tl', mk = (id, f, l) => `('${id}','${f}','${l}','','player','H','S')`;
await db.exec(`
  insert into tournaments (id, name, type, capacity, stage, "drawOption", "scoringTarget") values ('${T}', 'LADIES Tournament - 28th November - UAE National Day', 'GROUP_STAGE', 32, 'GROUP', 'MAIN', 16), ('t9', 'Other', 'GROUP_STAGE', 8, 'GROUP', 'MAIN', 16);
  insert into players (id, username, "firstName", "lastName", role, "passwordHash", salt) values
   ('divya','divya','Divya','Bhola','player','H','S'),('lauren','lauren','Lauren','Gonsalves','player','H','S'),('fajr','fajr','Fajr','Shora','player','H','S'),
   ('mahnoor','mahnoor','Mahnoor','Abbasi','player','H','S'),('mm','mm','Mary','M','player','H','S'),('mp','mp','Mary','P.','player','H','S'),
   ('anna','anna','Anna','Khamelevskaia','player','H','S'),('a1','a1','Ann','One','player','H','S'),('a2','a2','Ann','Two','player','H','S'),('b1','b1','Bea','One','player','H','S'),('b2','b2','Bea','Two','player','H','S'),
   ('c1','c1','Cy','One','player','H','S'),('c2','c2','Cy','Two','player','H','S');
  insert into teams (id, "tournamentId", "playerIds") values
   ('tD1',  '${T}', '{divya,lauren}'), ('tD2', '${T}', '{a1,a2}'), ('tD3', '${T}', '{b1,b2}'),
   ('tC1',  '${T}', '{mahnoor,fajr}'), ('tC2', '${T}', '{c1,c2}'),
   ('soloAnna', '${T}', '{anna}'), ('other', 't9', '{divya,mahnoor}');
  insert into groups (id, "tournamentId", name, "teamIds", "playerIds") values
   ('gD', '${T}', 'Group D', '{tD1,tD2,tD3}', '{divya,lauren,a1,a2,b1,b2}'), ('gC', '${T}', 'C', '{tC1,tC2}', '{mahnoor,fajr,c1,c2}');
  insert into matches (id, "tournamentId", stage, "groupId", slot, round, "homeTeamId", "awayTeamId", "homePlayerIds", "awayPlayerIds", "homeScore", "awayScore", time, "courtId", status) values
   ('d1', '${T}', 'GROUP', 'gD', 0, 1, 'tD1', 'tD2', '{divya,lauren}', '{a1,a2}', 9, 7, '19:00', 'c1', 'FINISHED'),
   ('d2', '${T}', 'GROUP', 'gD', 1, 2, 'tD3', 'tD1', '{b1,b2}', '{divya,lauren}', 5, 11, '19:30', 'c2', 'FINISHED'),
   ('d3', '${T}', 'GROUP', 'gD', 2, 3, 'tD2', 'tD3', '{}', '{}', null, null, '20:00', 'c1', 'NOT_STARTED'),
   ('c1m','${T}', 'GROUP', 'gC', 0, 1, 'tC1', 'tC2', '{mahnoor,fajr}', '{c1,c2}', 8, 8, '19:00', 'c3', 'FINISHED'),
   ('c2m','${T}', 'GROUP', 'gC', 1, 2, 'tC2', 'tC1', '{c1,c2}', '{mahnoor,fajr}', 3, 13, '19:30', 'c3', 'FINISHED'),
   ('k1', '${T}', 'SEMI', '', 0, 0, 'tC1', 'tD1', '{mahnoor,fajr}', '{divya,lauren}', null, null, '21:00', 'c1', 'NOT_STARTED'),
   ('o1', 't9', 'GROUP', '', 0, 1, 'other', 'other', '{divya,mahnoor}', '{divya,mahnoor}', 1, 1, '', '', 'FINISHED');
  insert into draws (id, "tournamentId", kind) values ('dr1', '${T}', 'MAIN');
  insert into "drawTeams" (id, "drawId", "tournamentId", "playerIds", seed) values ('dt1','dr1','${T}','{divya,lauren}',1), ('dt2','dr1','${T}','{mahnoor,fajr}',2);
`);
await db.exec(`select recalculate_group_ranking('gD','WINS')`);

const before = await q(db, `select id, time, "courtId", "homeScore", "awayScore", round, slot, "homeTeamId", "awayTeamId", "nextMatchId" from matches order by id`);
const script = readFileSync(path.join(here, '..', '33_ladies_28nov_group_c_anna.sql'), 'utf8');
const names = async (id) => (await q(db, `select "playerIds" from teams where id=$1`, [id]))[0].playerIds.join();
// 1. Fajr is also in the Group D team -> refused, nothing changed
await db.exec(`update teams set "playerIds"='{fajr,lauren}' where id='tD1'`);
await throws(db.exec(script), /CHECK FAILED \(nothing was changed\): Fajr Shora \(2 teams\)/, 'a player in two teams is refused');
await db.exec('rollback').catch(() => {});
ok(await names('tC1') === 'mahnoor,fajr', 'rolled back after the refusal');
await db.exec(`update teams set "playerIds"='{divya,lauren}' where id='tD1'`);
// 2. the normal run
await db.exec(script);
ok(await names('tC1') === 'anna,fajr', 'team C1 = Anna & Fajr, got ' + await names('tC1'));
const gc = (await q(db, `select "teamIds","playerIds" from groups where id='gC'`))[0];
ok(gc.teamIds.join() === 'tC1,tC2' && gc.playerIds.join() === 'anna,fajr,c1,c2', 'group C lists (same position): ' + gc.playerIds.join());
const m = Object.fromEntries((await q(db, `select id, "homePlayerIds" h, "awayPlayerIds" a from matches`)).map((r) => [r.id, r]));
ok(m.c1m.h.join() === 'anna,fajr' && m.c2m.a.join() === 'anna,fajr' && m.k1.h.join() === 'anna,fajr', 'group C + knockout matches show Anna & Fajr');
ok(m.d1.h.join() === 'divya,lauren' && m.o1.h.join() === 'divya,mahnoor', 'group D and other tournament untouched');
const after = await q(db, `select id, time, "courtId", "homeScore", "awayScore", round, slot, "homeTeamId", "awayTeamId", "nextMatchId" from matches order by id`);
ok(JSON.stringify(before) === JSON.stringify(after), 'times, courts, scores, rounds, slots and links untouched');
const dt = (await q(db, `select id, "playerIds" p from "drawTeams" order by id`)).map((r) => r.id + ':' + r.p.join());
ok(dt.join() === 'dt1:divya,lauren,dt2:anna,fajr', 'draw entry/seed follows: ' + dt.join());
const solos = (await q(db, `select "playerIds"[1] p from teams where "tournamentId"='${T}' and cardinality("playerIds")=1 order by 1`)).map((r) => r.p);
ok(solos.join() === 'mahnoor', 'Mahnoor single again, Anna\'s single used up: ' + solos.join());
// 3. twice is safe
await db.exec(script);
ok(await names('tC1') === 'anna,fajr' && (await q(db, `select count(*)::int n from teams where "tournamentId"='${T}'`))[0].n === 6, 'second run changes nothing');
// 4. stored ranking rows get recalculated
await db.exec(`update teams set "playerIds"='{mahnoor,fajr}' where id='tC1'; update groups set "playerIds"='{mahnoor,fajr,c1,c2}' where id='gC'; update matches set "homePlayerIds"='{mahnoor,fajr}' where id in ('c1m','k1'); update matches set "awayPlayerIds"='{mahnoor,fajr}' where id='c2m'`);
await db.exec(`select recalculate_group_ranking('gC','WINS')`);
await db.exec(script);
const gr = (await q(db, `select player_id from group_rankings where group_id='gC'`)).map((r) => r.player_id).sort();
ok(gr.join() === 'anna,c1,c2,fajr', 'group C ranking rows recalculated: ' + gr.join());
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
