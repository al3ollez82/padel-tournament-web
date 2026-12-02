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
   ('a1','a1','Ann','One','player','H','S'),('a2','a2','Ann','Two','player','H','S'),('b1','b1','Bea','One','player','H','S'),('b2','b2','Bea','Two','player','H','S'),
   ('c1','c1','Cy','One','player','H','S'),('c2','c2','Cy','Two','player','H','S');
  insert into teams (id, "tournamentId", "playerIds") values
   ('tD1',  '${T}', '{divya,lauren}'), ('tD2', '${T}', '{a1,a2}'), ('tD3', '${T}', '{b1,b2}'),
   ('tC1',  '${T}', '{mahnoor,fajr}'), ('tC2', '${T}', '{c1,c2}'),
   ('soloMM', '${T}', '{mm}'), ('soloMP', '${T}', '{mp}'), ('other', 't9', '{divya,mahnoor}');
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
const script = readFileSync(path.join(here, '..', '32_ladies_28nov_team_replacements.sql'), 'utf8');

// 1. missing player -> everything rolled back
await db.exec(`update players set "lastName" = 'Q' where id = 'mp'`);
await throws(db.exec(script), /No registered player named "Mary P"/, 'a missing new player stops the script');
await db.exec('rollback').catch(() => {});
ok((await q(db, `select "playerIds" from teams where id='tC1'`))[0].playerIds.join() === 'mahnoor,fajr', 'nothing changed after the failed run');
await db.exec(`update players set "lastName" = 'P.' where id = 'mp'`);

// 2. the real run
await db.exec(script);
const names = async (id) => (await q(db, `select "playerIds" from teams where id=$1`, [id]))[0].playerIds.join();
ok(await names('tD1') === 'fajr,lauren', 'team D1 = Fajr & Lauren, got ' + await names('tD1'));
ok(await names('tC1') === 'mm,mp', 'team C1 = Mary M & Mary P, got ' + await names('tC1'));
const gd = (await q(db, `select "teamIds","playerIds" from groups where id='gD'`))[0], gc = (await q(db, `select "teamIds","playerIds" from groups where id='gC'`))[0];
ok(gd.teamIds.join() === 'tD1,tD2,tD3' && gd.playerIds.join() === 'fajr,lauren,a1,a2,b1,b2', 'group D lists, got ' + gd.playerIds.join());
ok(gc.teamIds.join() === 'tC1,tC2' && gc.playerIds.join() === 'mm,mp,c1,c2', 'group C lists, got ' + gc.playerIds.join());
const m = Object.fromEntries((await q(db, `select id, "homePlayerIds" h, "awayPlayerIds" a from matches`)).map((r) => [r.id, r]));
ok(m.d1.h.join() === 'fajr,lauren' && m.d1.a.join() === 'a1,a2', 'd1 players');
ok(m.d2.a.join() === 'fajr,lauren' && m.d2.h.join() === 'b1,b2', 'd2 players');
ok(m.d3.h.length === 0 && m.d3.a.length === 0, 'empty player lists stay empty');
ok(m.c1m.h.join() === 'mm,mp' && m.c2m.a.join() === 'mm,mp', 'group C matches');
ok(m.k1.h.join() === 'mm,mp' && m.k1.a.join() === 'fajr,lauren', 'knockout match follows its teams');
ok(m.o1.h.join() === 'divya,mahnoor', 'other tournament untouched');
const after = await q(db, `select id, time, "courtId", "homeScore", "awayScore", round, slot, "homeTeamId", "awayTeamId", "nextMatchId" from matches order by id`);
ok(JSON.stringify(before) === JSON.stringify(after), 'times, courts, scores, rounds, slots, team ids and links are untouched');
const dt = (await q(db, `select id, "playerIds" p from "drawTeams" order by id`)).map((r) => r.id + ':' + r.p.join());
ok(dt.join() === 'dt1:fajr,lauren,dt2:mm,mp', 'draw teams ' + dt.join());
const solos = (await q(db, `select "playerIds"[1] p from teams where "tournamentId"='${T}' and cardinality("playerIds")=1 order by 1`)).map((r) => r.p);
ok(solos.join() === 'divya,mahnoor', 'replaced players are single entries again, new players\' single entries used up: ' + solos.join());
const gr = (await q(db, `select player_id from group_rankings where group_id='gD' order by rank_position`)).map((r) => r.player_id);
ok(gr.includes('fajr') && !gr.includes('divya') && gr.length === 6, 'group D ranking recalculated: ' + gr.join());
ok((await q(db, `select count(*)::int n from group_rankings where group_id='gC'`))[0].n === 0, 'group C had no stored ranking: none created');

// 3. second run = nothing to do
await db.exec(script);
ok(await names('tD1') === 'fajr,lauren' && await names('tC1') === 'mm,mp', 'running twice is safe');
ok((await q(db, `select count(*)::int n from teams where "tournamentId"='${T}'`))[0].n === 7, 'no duplicate teams after the second run');

// 4. a new player already paired elsewhere -> checks fail and roll back
await db.exec(`update teams set "playerIds"='{divya,lauren}' where id='tD1'; update teams set "playerIds"='{mahnoor,fajr}' where id='tC1'; update groups set "playerIds"='{divya,lauren,a1,a2,b1,b2}' where id='gD'; update groups set "playerIds"='{mahnoor,fajr,c1,c2}' where id='gC'`);
await db.exec(`delete from teams where id in ('soloMM','soloMP'); delete from teams where "tournamentId"='${T}' and cardinality("playerIds")=1; insert into teams (id,"tournamentId","playerIds") values ('pairedMM','${T}','{mm,a1}'), ('pairedMP','${T}','{mp,b2}')`);
await throws(db.exec(script), /CHECK FAILED: 2 player\(s\) are in more than one team|CHECK FAILED: \d player/, 'a new player already paired elsewhere fails the checks');
await db.exec('rollback').catch(() => {});
ok(await names('tC1') === 'mahnoor,fajr', 'rolled back');
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
