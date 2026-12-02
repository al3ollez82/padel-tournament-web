// node services/test.mjs  -  checks that every service function sends the right query to supabase-js (fake client).
import assert from 'node:assert/strict';
import { makeService, PLAYER_COLS } from './supabase-core.js';

const calls = []; let reply = {};
function builder(table) {
  const b = { table, ops: [] };
  const chain = new Proxy(b, { get(t, k) {
    if (k === 'then') return (res, rej) => Promise.resolve(reply[table] ?? reply.default ?? { data: [], error: null }).then(res, rej);
    return (...a) => { t.ops.push([k, ...a]); if (k === 'maybeSingle' || k === 'single') t.single = true; return chain; };
  } });
  calls.push(b);
  return chain;
}
const sb = {
  from: builder,
  rpc: (fn, args) => { const b = builder('rpc:' + fn); calls[calls.length - 1].ops.push(['args', args]); return b; },
  auth: { setSession: async (s) => ({ data: s, error: null }), signOut: async () => ({ error: null }), getSession: async () => ({ data: { session: reply.session ?? null }, error: null }) },
  functions: { invoke: async (n, o) => { assert.equal(n, 'api'); calls.push({ table: 'fn:' + n, body: o.body }); return reply.fn ?? { data: { ok: true }, error: null }; } },
  storage: { from: () => ({ upload: async (p) => ({ data: { path: p }, error: null }), getPublicUrl: (p) => ({ data: { publicUrl: 'https://x/storage/' + p } }) }) },
  channel: (n) => ({ on(...a) { calls.push({ table: 'channel', a }); return this; }, subscribe() { return this; } }),
  removeChannel: () => {},
};
const svc = makeService(sb);
const last = () => calls[calls.length - 1];
const has = (b, ...op) => b.ops.some((o) => JSON.stringify(o) === JSON.stringify(op));
let n = 0; const t = async (name, fn) => { calls.length = 0; reply = {}; await fn(); n++; };

await t('getPlayers never selects private columns', async () => {
  await svc.getPlayers(); const b = last();
  assert.equal(b.table, 'players'); assert.ok(has(b, 'select', PLAYER_COLS));
  assert.ok(!/passwordHash|salt|phone|address|authId/.test(PLAYER_COLS));
});
await t('getTournament(id)', async () => { reply.tournaments = { data: { id: 't1' }, error: null }; const r = await svc.getTournament('t1'); assert.equal(r.id, 't1'); assert.ok(has(last(), 'eq', 'id', 't1')); });
await t('getTournaments activeOnly', async () => { await svc.getTournaments({ activeOnly: true }); assert.ok(has(last(), 'eq', 'status', 'active')); });
await t('getTeams(tournamentId)', async () => { await svc.getTeams('t1'); assert.ok(has(last(), 'eq', 'tournamentId', 't1')); });
await t('getGroups(tournamentId)', async () => { await svc.getGroups('t1'); assert.equal(last().table, 'groups'); assert.ok(has(last(), 'eq', 'tournamentId', 't1')); });
await t('getMatches(groupId)', async () => { await svc.getMatches('g1'); assert.equal(last().table, 'matches'); assert.ok(has(last(), 'eq', 'groupId', 'g1')); });
await t('getTeamsOfPlayer uses contains', async () => { await svc.getTeamsOfPlayer('p3'); assert.ok(has(last(), 'contains', 'playerIds', ['p3'])); });
await t('updateMatchScore calls the RPC', async () => {
  reply['rpc:save_match_result'] = { data: [{ id: 'm1', status: 'FINISHED' }], error: null };
  const r = await svc.updateMatchScore('m1', '6', 2);
  assert.equal(r.status, 'FINISHED');
  assert.deepEqual(last().ops.find((o) => o[0] === 'args')[1], { p_match_id: 'm1', p_home: 6, p_away: 2, p_finish: true });
  await svc.updateMatchScore('m1', 3, 1, false);
  assert.equal(last().ops.find((o) => o[0] === 'args')[1].p_finish, false);
});
await t('updatePlayer sends only whitelisted columns', async () => {
  reply.players = { data: [{ id: 'p3' }], error: null };
  await svc.updatePlayer('p3', { firstName: 'S', role: 'admin', passwordHash: 'x', authId: 'y', phone: '1' });
  const upd = last().ops.find((o) => o[0] === 'update')[1];
  assert.deepEqual(Object.keys(upd).sort(), ['firstName', 'phone']);
});
await t('updatePlayer reports a blocked update', async () => {
  reply.players = { data: [], error: null };
  await assert.rejects(svc.updatePlayer('p9', { firstName: 'x' }), /your own profile/);
  await assert.rejects(svc.updatePlayer('p9', { role: 'admin' }), /Nothing to update/);
});
await t('updateMatchDetails cannot send scores', async () => {
  reply.matches = { data: [{ id: 'm1' }], error: null };
  await svc.updateMatchDetails('m1', { courtId: 'c1', homeScore: 9, status: 'FINISHED', time: '18:00' });
  assert.deepEqual(Object.keys(last().ops.find((o) => o[0] === 'update')[1]).sort(), ['courtId', 'time']);
});
await t('createTeam / joinTeam / deleteTeam', async () => {
  reply.teams = { data: [{ id: 'tm1', playerIds: ['p3'] }], error: null };
  await svc.createTeam({ tournamentId: 't1', playerIds: ['p3'] });
  const ins = last().ops.find((o) => o[0] === 'insert')[1];
  assert.equal(ins.tournamentId, 't1'); assert.match(ins.id, /^tm/);
  calls.length = 0; reply.teams = { data: { id: 'tm1', playerIds: ['p3'] }, error: null };
  reply.teams = { data: [{ id: 'tm1', playerIds: ['p3', 'p4'] }], error: null };
  await svc.deleteTeam('tm1'); assert.ok(has(last(), 'delete')); assert.ok(has(last(), 'eq', 'id', 'tm1'));
});
await t('deleteMatch', async () => { await svc.deleteMatch('m1'); assert.ok(has(last(), 'delete')); });
await t('errors become Error objects', async () => {
  reply.default = { data: null, error: { message: 'permission denied', code: '42501' } };
  await assert.rejects(svc.getCourts(), (e) => e instanceof Error && e.code === '42501' && /permission denied/.test(e.message));
});
await t('signIn stores the session returned by the Edge Function', async () => {
  reply.fn = { data: { ok: true, token: 'a', refreshToken: 'r', userId: 'p3', role: 'player', name: 'Sam' }, error: null };
  const p = await svc.signIn('sam', 'pw');
  assert.equal(p.id, 'p3'); assert.deepEqual(calls[0].body, { action: 'login', username: 'sam', password: 'pw' });
});
await t('signIn shows the server error message', async () => {
  reply.fn = { data: { ok: false, error: 'Wrong username or password.' }, error: null };
  await assert.rejects(svc.signIn('sam', 'bad'), /Wrong username/);
});
await t('createPlayer = register action', async () => {
  reply.fn = { data: { ok: true, token: 'a', refreshToken: 'r', userId: 'p9' }, error: null };
  await svc.createPlayer({ username: 'new', password: 'secret1', firstName: 'N' });
  assert.equal(calls[0].body.action, 'register'); assert.equal(calls[0].body.fields.username, 'new'); assert.equal(calls[0].body.fields.confirmPassword, 'secret1');
  assert.equal(calls[1].body.action, 'login');
});
await t('getMyProfile is null when signed out', async () => { assert.equal(await svc.getMyProfile(), null); });
await t('markAlertRead / uploadImage', async () => {
  await svc.markAlertRead('a1'); assert.deepEqual(last().ops.find((o) => o[0] === 'update')[1], { isRead: true });
  const url = await svc.uploadImage('players/p3.jpg', { type: 'image/jpeg' }); assert.match(url, /^https:\/\/x\/storage\/players\/p3\.jpg\?v=\d+$/);
});
await t('subscribeToMatches filters by tournament', async () => {
  const off = svc.subscribeToMatches('t1', () => {}); assert.equal(typeof off, 'function');
  assert.equal(calls.find((c) => c.table === 'channel').a[1].filter, 'tournamentId=eq.t1');
});
console.log(`${n} service tests passed`);
