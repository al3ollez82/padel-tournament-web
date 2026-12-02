// Tests the copy logic against a real Postgres (PGlite) holding the real Supabase schema, and an in-memory stand-in for Azure SQL.
//   cd azure-sql/tools && PGLITE=../../supabase/tests/node_modules/@electric-sql/pglite/dist/index.js node test.mjs
// It proves the transform, the load order, the arrays-to-rows rule and the verify checks. It does NOT run T-SQL: that needs a real SQL Server.
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { transform, load, verify, preflight, azTables, columnKinds } from './migrate.mjs';
import { TABLES } from './spec.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const { PGlite } = await import(process.env.PGLITE ? pathToFileURL(path.resolve(process.env.PGLITE)).href : '@electric-sql/pglite');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('  FAIL  ' + m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}: got ${JSON.stringify(a)} expected ${JSON.stringify(b)}`);

const db = new PGlite();
await db.exec(`create schema auth; create table auth.users (id uuid primary key default gen_random_uuid(), email text);`);
await db.exec(readFileSync(path.join(here, '../../supabase/01_schema.sql'), 'utf8'));
const U = 'A0000000-0000-0000-0000-000000000001';
await db.exec(`
  insert into auth.users (id) values ('${U}');
  insert into players (id, username, "firstName", "lastName", gender, level, phone, role, ranking, is_jvt_resident, allow_players_create_match, "authId", "passwordHash", salt, "joinedOn") values
    ('p1','omar','Omar','Org','MALE','C','+971500000001','organizer',null,true,true,'${U}','','','2026-01-05'),
    ('p2','sara','Sara','Resident','FEMALE','D','+971500000002','player',3,true,false,null,'H','S','2026-02-01'),
    ('p3','noor','Noor','Visitor','FEMALE','C_PLUS','+971500000003','player',1,false,false,null,'','',''),
    ('p4','li','Li','Ünïcode','MALE','BEGINNER','','player',null,true,false,null,'','','');
  insert into courts (id, name) values ('c1','Court 1'), ('c2','Court 2');
  insert into tournaments (id, name, type, capacity, stage, date, fees, "drawOption", "drawMethod", "partnerPicks", "closedAt", "isTestTournament", "leagueId") values
    ('t1','Americano Top 2','AMERICANO',16,'KNOCKOUT','2026-10-10',50.5,'BOTH','TOP2','{p1>p2,p3>p4}','2026-10-12T18:30:00.000Z',false,''),
    ('t2','Open Cup','GROUP_STAGE',8,'REGISTRATION','2026-11-01',0,'MAIN','GROUP','{}','',true,'');
  insert into teams (id, "tournamentId", "playerIds", "enrolledOn") values ('tm1','t1','{p1,p2}','2026-10-01T10:00:00.000Z'), ('tm2','t1','{p3,p4}',''), ('tm3','t2','{}', '');
  insert into groups (id, "tournamentId", name, "teamIds", "playerIds", capacity) values ('g1','t1','Group A','{tm1,tm2}','{p1,p2,p3,p4}',4);
  insert into draws (id, "tournamentId", kind, size, entries, manual, "championId", "createdAt") values ('d1','t1','MAIN',4,2,true,'dt1','2026-10-11T09:00:00.000Z');
  insert into "drawTeams" (id, "drawId", "tournamentId", "playerIds", seed) values ('dt1','d1','t1','{p1,p2}',1), ('dt2','d1','t1','{p3,p4}',2);
  insert into matches (id, "tournamentId", stage, "groupId", slot, "homeTeamId", "awayTeamId", date, time, "courtId", "homeScore", "awayScore", round, status, draw, "nextMatchId", "nextSide", "homePlayerIds", "awayPlayerIds") values
    ('m1','t1','GROUP','g1',0,'tm1','tm2','2026-10-10','16:00','c1',12,12,1,'FINISHED','','','','{p1,p2}','{p3,p4}'),
    ('m2','t1','SEMI','',0,'dt1','dt2','2026-10-11','19:30','c2',null,null,2,'NOT_STARTED','MAIN','m3','home','{p2,p1}','{p4,p3}'),
    ('m3','t1','FINAL','',0,'','','','','',null,null,3,'NOT_STARTED','MAIN','','','{}','{}');
  insert into "waitingList" (id, "tournamentId", "playerIds", at, seq) values ('w1','t2','{p4}','2026-10-20T08:00:00.000Z',1);
  insert into media (id, "tournamentId", uri, path, "uploadedAt") values ('me1','t1','https://x/y.jpg','t1/y.jpg','2026-10-12T20:00:00.000Z');
  insert into alerts (id, audience, "userId", kind, title, at, "isRead") values ('a1','PLAYER','p2','MATCH','Your match','2026-10-22T10:00:00.000Z',false);
  insert into leagues (id, code, name, gender, "startDate", weeks, weekday, "startTime", "endTime", "courtIds", "createdAt") values ('l1','LL','Ladies League','FEMALE','2026-09-01',9,2,'19:15','20:30','{c2,c1}','2026-08-30T07:00:00.000Z');
  insert into "leagueDivisions" (id, "leagueId", name, number, "courtIds", promote, demote) values ('ld1','l1','Division 1',1,'{c1}',0,2), ('ld2','l1','Division 2',2,'{}',null,null);
  insert into "leagueMembers" (id, "leagueId", "divisionId", "playerId", kind, "joinedOn", seed) values ('lm1','l1','ld1','p2','MEMBER','2026-09-01',1), ('lm2','l1','','p3','REPLACEMENT','2026-09-01',0);
  insert into "leagueWeeks" (id, "leagueId", "divisionId", "weekNo", date, status, "courtIds", "totalGames") values ('lw1','l1','ld1',1,'2026-09-08','FINISHED','{c1,c2}',5);
  insert into "leagueEntries" (id, "leagueId", "divisionId", "weekId", "playerId", confirmed, "outAt") values ('le1','l1','ld1','lw1','p2','YES','2026-09-07T12:00:00.000Z');
  insert into "leagueMatches" (id, "leagueId", "divisionId", "weekId", "weekNo", round, slot, date, time, "courtId", "homePlayerIds", "awayPlayerIds", "homeScore", "awayScore", status) values
    ('lmt1','l1','ld1','lw1',1,1,0,'2026-09-08','19:15','c1','{p2,p3}','{p4,p1}',6,3,'FINISHED');
  insert into "leagueRankings" (id, "leagueId", "divisionId", "weekId", "weekNo", "playerId", position, points, "totalPoints", kind, "out") values ('lr_lw1_p2','l1','ld1','lw1',1,'p2',1,9,9,'MEMBER',true);
  insert into "playerMatches" (id, type, date, time, "courtId", "teamA", "teamB", result, "resultBlocks", winner, "winnerId", "gamesA", "gamesB", "createdBy", "createdAt", "isLocked", "lockedAt") values
    ('pm1','TEAM','2026-10-15','20:00','c1','{p1,p2}','{guest:ab12:Sara%20K,p4}','6-4,3-6,6-2','{6-4,3-6,6-2}','A','p1,p2',15,12,'p1','2026-10-15T15:00:00.000Z',true,'2026-10-15T22:00:00.000Z');
`);
const PG_TABLES = TABLES.map((s) => s.pg);
const pgData = {};
for (const t of PG_TABLES) pgData[t] = (await db.query(`select * from public."${t}"`)).rows;

// ---- transform
const { rows, problems } = transform(pgData);
eq(problems, [], 'clean data has no problems');
eq(rows.players.length, 4, 'players copied'); eq(rows.players.find((p) => p.id === 'p3').is_jvt_resident, false, 'non-JVT stays non-JVT');
eq(rows.players.find((p) => p.id === 'p1').allow_players_create_match, true, 'organizer switch kept');
eq(rows.players.find((p) => p.id === 'p1').auth_id, U.toLowerCase(), 'authId kept (lower case)');
eq(rows.players.find((p) => p.id === 'p2').legacy_password_hash, 'H', 'legacy hash kept');
eq(rows.players.find((p) => p.id === 'p4').first_name, 'Li', 'plain text');
eq(rows.players.find((p) => p.id === 'p4').last_name, 'Ünïcode', 'unicode kept');
eq(rows.players.find((p) => p.id === 'p1').ranking, null, 'null ranking stays null');
eq(rows.team_players.filter((r) => r.team_id === 'tm1').map((r) => [r.pos, r.player_id]), [[0, 'p1'], [1, 'p2']], 'team players keep order');
eq(rows.team_players.filter((r) => r.team_id === 'tm3').length, 0, 'empty array = no rows');
eq(rows.tournament_partner_picks.map((r) => [r.pos, r.seed_id, r.partner_id]), [[0, 'p1', 'p2'], [1, 'p3', 'p4']], 'partner picks split');
eq(rows.tournaments.find((t) => t.id === 't1').fees, 50.5, 'fees decimal'); eq(rows.tournaments.find((t) => t.id === 't1').draw_method, 'TOP2', 'draw method');
ok(rows.tournaments.find((t) => t.id === 't1').closed_at instanceof Date, 'closedAt becomes a Date'); eq(rows.tournaments.find((t) => t.id === 't2').closed_at, null, "'' timestamp becomes NULL");
eq(rows.teams.find((t) => t.id === 'tm2').enrolled_on, null, 'empty enrolledOn is NULL');
eq(rows.match_players.filter((r) => r.match_id === 'm2').map((r) => r.side + r.pos + r.player_id), ['H0p2', 'H1p1', 'A0p4', 'A1p3'], 'home/away order kept (not sorted)');
eq(rows.matches.find((m) => m.id === 'm2').home_score, null, 'no score stays NULL'); eq(rows.matches.find((m) => m.id === 'm1').home_score, 12, 'score kept');
eq(rows.matches.find((m) => m.id === 'm3').home_team_id, '', "soft reference '' stays ''");
eq(rows.player_match_players.filter((r) => r.side === 'B').map((r) => r.player_id), ['guest:ab12:Sara%20K', 'p4'], 'guest id kept as typed');
eq(rows.player_match_sets.map((r) => r.score), ['6-4', '3-6', '6-2'], 'result blocks become sets');
eq(rows.league_courts.map((r) => r.court_id), ['c2', 'c1'], 'league courts keep order'); eq(rows.division_courts.length, 1, 'division courts'); eq(rows.week_courts.length, 2, 'week courts');
eq(rows.league_divisions.find((d) => d.id === 'ld2').promote, null, 'null promote stays null');
eq(rows.league_rankings[0].is_out, true, '"out" becomes is_out');
eq(rows.league_members.find((m) => m.id === 'lm2').division_id, '', 'replacement pool division is empty string');
eq(rows.waiting_list_players.length, 1, 'waiting list players');
eq(rows.league_match_players.filter((r) => r.side === 'A').map((r) => r.player_id), ['p4', 'p1'], 'league match away side');
ok(rows.alerts[0].at instanceof Date, 'alert time is a Date');
eq(Object.keys(rows).length, azTables().length, 'every Azure table has an entry');

// ---- bad data is reported, not loaded
const bad = JSON.parse(JSON.stringify(pgData)); bad.matches[0].date = '10/10/2026'; bad.tournaments[0].closedAt = 'yesterday'; bad.tournaments[0].partnerPicks = ['broken'];
const t2 = transform(bad); ok(t2.problems.length === 3, 'three problems found: ' + t2.problems.length);
ok(preflight(t2.rows, t2.problems, null).length === 3, 'preflight lists them');
const tooLong = JSON.parse(JSON.stringify(pgData)); tooLong.players[0].firstName = 'x'.repeat(300);
const describe = {}; for (const t of azTables()) { describe[t] = Object.fromEntries(Object.keys(columnKinds()[t]).map((c) => [c, { maxLen: 200 }])); }
ok(preflight(transform(tooLong).rows, [], describe).some((e) => /first_name/.test(e)), 'preflight catches text longer than the column');
delete describe.team_players; ok(preflight(rows, [], describe).some((e) => /team_players does not exist/.test(e)), 'preflight catches a missing table');

// ---- load + verify against an in-memory Azure
function fakeAzure() {
  const store = Object.fromEntries(azTables().map((t) => [t, []])); let snap = null; const calls = [];
  return {
    store, calls,
    async begin() { snap = JSON.stringify(store); }, async commit() { snap = null; }, async rollback() { const o = JSON.parse(snap); for (const t of Object.keys(store)) store[t] = o[t]; calls.push('rollback'); },
    async count(t) { return store[t].length; }, async deleteAll(t) { store[t] = []; },
    async insertRows(t, kinds, list) { if (this.failOn === t) throw new Error('boom'); calls.push(t); for (const r of list) { const c = { ...r }; for (const [k, kind] of Object.entries(kinds)) { if (kind === 'g?' && c[k]) c[k] = c[k].toUpperCase(); } store[t].push(c); } },   // mssql returns uuid in upper case
    async selectAll(t) { return store[t].map((r) => ({ ...r })); }, async scalar() { return 0; },
  };
}
const az = fakeAzure();
await load(az, rows);
ok(az.calls.indexOf('tournaments') < az.calls.indexOf('teams') && az.calls.indexOf('teams') < az.calls.indexOf('team_players'), 'parents load before children');
ok(az.calls.indexOf('league_divisions') < az.calls.indexOf('league_weeks') && az.calls.indexOf('league_weeks') < az.calls.indexOf('league_rankings'), 'league chain order');
let r = await verify(az, pgData); ok(r.ok, 'verify passes on a faithful copy: ' + r.lines.filter((l) => /FAIL/.test(l)).join(' | '));
ok(r.lines.some((l) => /arrays rebuilt/.test(l)), 'verify rebuilds arrays');
let threw = ''; try { await load(az, rows); } catch (e) { threw = e.message; } ok(/already has/.test(threw), 'second load without --replace is refused');
await load(az, rows, { replace: true }); r = await verify(az, pgData); ok(r.ok && az.store.players.length === 4, '--replace wipes and reloads without duplicates');
// verify must notice damage
az.store.team_players.find((x) => x.team_id === 'tm1' && x.pos === 0).player_id = 'p9'; r = await verify(az, pgData); ok(!r.ok, 'verify notices a changed player id'); ok(r.lines.some((l) => /teams.playerIds/.test(l) && /FAIL/.test(l)), 'and says which array');
await load(az, rows, { replace: true });
[az.store.team_players[0], az.store.team_players[1]] = [{ ...az.store.team_players[1], pos: 0 }, { ...az.store.team_players[0], pos: 1 }]; r = await verify(az, pgData); ok(!r.ok, 'verify notices swapped order');
await load(az, rows, { replace: true }); az.store.matches.pop(); r = await verify(az, pgData); ok(!r.ok, 'verify notices a missing row');
await load(az, rows, { replace: true }); az.store.players[0].is_jvt_resident = !az.store.players[0].is_jvt_resident; r = await verify(az, pgData); ok(!r.ok, 'verify notices a residency change');
// a failure in the middle rolls everything back
const az2 = fakeAzure(); az2.failOn = 'matches'; threw = ''; try { await load(az2, rows); } catch (e) { threw = e.message; }
ok(threw === 'boom' && az2.calls.includes('rollback') && az2.store.players.length === 0, 'a failed load is rolled back completely');

console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
