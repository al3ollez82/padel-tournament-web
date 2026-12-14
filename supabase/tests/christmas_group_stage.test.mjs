// One-off script test for 54_christmas_squad_battle_group_stage.sql: cd supabase/tests && node christmas_group_stage.test.mjs
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const R = new URL('../../', import.meta.url).pathname;
const require = createRequire(R + 'supabase/tests/x.js');
const { PGlite } = require('@electric-sql/pglite');
const E = require(R + 'js/engine.js');
const run = readFileSync(R + 'supabase/tests/run.mjs', 'utf8');
const MOCK = run.match(/const MOCK = `([\s\S]*?)`;/)[1];
const FILES = eval(run.match(/const FILES = (\[[^\]]*\]);/)[1]);
const SCRIPT = readFileSync(R + 'supabase/54_christmas_squad_battle_group_stage.sql', 'utf8');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };

async function fresh(opts = {}) {
  const db = new PGlite(); await db.exec(MOCK);
  for (const f of FILES) await db.exec(readFileSync(R + 'supabase/' + f, 'utf8'));
  const s = E.emptyState();
  for (let i = 1; i <= 12; i++) { s.players.push({ id: 'p' + i, gender: 'M' }); await db.query(`insert into players (id, username, "firstName", "lastName", phone, address, role, "passwordHash", salt) values ($1,$1,'F','L','+97150000000'||$2,'x','player','h','s')`, ['p' + i, String(i).padStart(2,'0')]); }
  const r = E.createTournament(s, { name: opts.name || 'Men’s Christmas Squad Battle', type: 'MINI', location: 'JVT', date: '2026-12-20', capacity: 8, fees: 0, category: 'MEN', isActive: true });
  const t = r.tournament;
  for (let i = 0; i < 6; i++) s.teams.push({ id: 'tm' + i, tournamentId: t.id, playerIds: ['p' + (2*i+1), 'p' + (2*i+2)], enrolledOn: '2026-12-01' });
  const ap = E.miniAutoPlace(s, t.id); if (!ap.ok) throw new Error(ap.error);
  if (opts.score) { const m = s.matches.find(m => m.homeTeamId && m.awayTeamId); m.homeScore = 6; m.awayScore = 3; m.status = 'FINISHED'; }
  const ins = async (table, row, cols) => { const c = cols.filter(k => row[k] !== undefined); await db.query(`insert into public."${table}" (${c.map(k => '"' + k + '"').join(',')}) values (${c.map((_, i) => '$' + (i + 1)).join(',')})`, c.map(k => row[k])); };
  await ins('tournaments', t, ['id','name','level','date','location','fixedPairs','capacity','isActive','fees','stage','type','drawOption','category','enrollmentType','bracketConfirmed','knockoutSize','status']);
  if (opts.twin) await ins('tournaments', Object.assign({}, t, { id: 'twin' }), ['id','name','type','status']);
  for (const tm of s.teams) await ins('teams', tm, ['id','tournamentId','playerIds','enrolledOn']);
  await ins('waitingList', { id: 'w1', tournamentId: t.id, playerIds: ['p12'], at: 'x', seq: 1 }, ['id','tournamentId','playerIds','at','seq']);
  for (const d of s.draws) await ins('draws', d, ['id','tournamentId','kind','size','entries','manual','status','championId','createdAt']);
  for (const m of s.matches) await ins('matches', m, ['id','tournamentId','stage','groupId','slot','homeTeamId','awayTeamId','homeScore','awayScore','round','status','draw','nextMatchId','nextSide']);
  return { db, tid: t.id, s };
}
const one = async (db, q) => (await db.query(q)).rows[0];
const counts = async (db, tid) => one(db, `select (select count(*)::int from teams where "tournamentId"='${tid}') teams, (select count(*)::int from matches where "tournamentId"='${tid}') matches, (select count(*)::int from draws where "tournamentId"='${tid}') draws, (select count(*)::int from "waitingList" where "tournamentId"='${tid}') wl, (select type from tournaments where id='${tid}') type, (select stage from tournaments where id='${tid}') stage`);

{ const { db, tid, s } = await fresh();
  const b = await counts(db, tid); ok(b.matches > 0 && b.draws === 1 && b.teams === 6 && b.type === 'MINI', 'setup ' + JSON.stringify(b));
  ok(s.matches.some(m => E.isBye(m)), 'setup has byes');
  await db.exec(SCRIPT);
  const a = await counts(db, tid);
  ok(a.type === 'GROUP_STAGE' && a.stage === 'REGISTRATION' && a.matches === 0 && a.draws === 0 && a.teams === 6 && a.wl === 1, 'converted ' + JSON.stringify(a));
  const t = await one(db, `select * from tournaments where id='${tid}'`);
  ok(t.enrollmentType === 'TEAM' && t.fixedPairs === true && t.capacity === 8 && t.category === 'MEN', 'kept settings');
  await db.exec(SCRIPT);   // idempotent
  ok(JSON.stringify(await counts(db, tid)) === JSON.stringify(a), 'second run no change');
  // engine: the type now allows groups
  const st = E.emptyState(); st.players = s.players; st.teams = s.teams; st.tournaments = [Object.assign({}, s.tournaments[0], { type: 'GROUP_STAGE', stage: 'REGISTRATION', bracketConfirmed: '' })];
  const g = E.runAction(st, { role: 'organizer', userId: 'p1' }, 'createGroups', { tid: tid, count: 2 });
  ok(g.ok, 'engine createGroups ' + g.error); const u = E.runAction(st, { role: 'organizer', userId: 'p1' }, 'createGroups', { tid: tid, count: 2 }); ok(st.groups.length === 2 && st.groups.reduce((n, x) => n + x.teamIds.length, 0) === 6, 'groups hold all 6 teams');
}
{ const { db, tid } = await fresh({ score: true });
  let err = ''; try { await db.exec(SCRIPT); } catch (e) { err = e.message; await db.exec("rollback"); }
  ok(/score/.test(err), 'refuses with a score: ' + err);
  ok((await counts(db, tid)).type === 'MINI', 'unchanged after refusal'); }
{ const { db } = await fresh({ twin: true });
  let err = ''; try { await db.exec(SCRIPT); } catch (e) { err = e.message; await db.exec("rollback"); } ok(/More than one/.test(err), 'twin: ' + err); }
{ const { db } = await fresh({ name: 'Other Cup' });
  let err = ''; try { await db.exec(SCRIPT); } catch (e) { err = e.message; await db.exec("rollback"); } ok(/No tournament/.test(err), 'missing: ' + err); }
console.log(pass + ' passed, ' + fail + ' failed');
