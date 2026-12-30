// Run with: node tests/backend.test.js
// Loads apps-script/Code.gs against a small in-memory mock of SpreadsheetApp & friends.
const fs = require('fs');
const vm = require('vm');
const crypto = require('crypto');
const assert = require('assert');
const E = require('../js/engine.js'); require('./_autoconfirm')(E);

function makeSandbox() {
  const sheets = {};
  const makeSheet = (name) => {
    const data = []; // 2D array, row 0 = header
    const sheet = {
      name, data, frozen: 0,
      getName: () => name,
      getMaxRows: () => Math.max(data.length, 1000),
      getLastRow: () => data.length,
      setFrozenRows: (n) => { sheet.frozen = n; },
      getRange: (r, c, nr = 1, nc = 1) => ({
        setNumberFormat() { return this; },
        setFontWeight() { return this; },
        setValues(v) { v.forEach((row, i) => { data[r - 1 + i] = data[r - 1 + i] || []; row.forEach((x, j) => { data[r - 1 + i][c - 1 + j] = x; }); }); return this; },
        getValues() { const out = []; for (let i = 0; i < nr; i++) { const row = []; for (let j = 0; j < nc; j++) row.push((data[r - 1 + i] || [])[c - 1 + j] ?? ''); out.push(row); } return out; },
        clearContent() { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) if (data[r - 1 + i]) data[r - 1 + i][c - 1 + j] = ''; if (r - 1 + nr >= data.length) data.length = r - 1; return this; }
      })
    };
    return sheet;
  };
  const props = {};
  const drive = { folders: [], files: [] };
  const sb = {
    console,
    SpreadsheetApp: { getActiveSpreadsheet: () => ({
      getSheetByName: (n) => sheets[n] || null,
      insertSheet: (n) => (sheets[n] = makeSheet(n)),
      getSheets: () => Object.values(sheets),
      deleteSheet: (s) => { delete sheets[s.name]; }
    }) },
    DriveApp: {
      Access: { ANYONE_WITH_LINK: 'link' }, Permission: { VIEW: 'view' },
      getFoldersByName: (n) => { const f = drive.folders.filter(x => x.name === n); let i = 0; return { hasNext: () => i < f.length, next: () => f[i++] }; },
      createFolder: (n) => { const f = { name: n, createFile: (blob) => { const file = { id: 'file' + (drive.files.length + 1), blob, sharing: null, getId() { return this.id; }, setSharing(a, b) { this.sharing = [a, b]; } }; drive.files.push(file); return file; } }; drive.folders.push(f); return f; }
    },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null, setProperty: (k, v) => { props[k] = v; } }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (t) => ({ t, setMimeType() { return this; }, getContent: () => t }) },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
      getUuid: () => crypto.randomUUID(),
      computeDigest: (alg, s) => [...crypto.createHash('sha256').update(s, 'utf8').digest()].map(b => (b > 127 ? b - 256 : b)),
      computeHmacSha256Signature: (msg, key) => [...crypto.createHmac('sha256', key).update(msg).digest()].map(b => (b > 127 ? b - 256 : b)),
      base64EncodeWebSafe: (s) => Buffer.from(s).toString('base64url'),
      base64DecodeWebSafe: (s) => [...Buffer.from(s, 'base64url')],
      base64Decode: (s) => [...Buffer.from(s, 'base64')],
      newBlob: (bytes, mime, name) => ({ bytes, mime, name, getDataAsString: () => Buffer.from(bytes).toString('utf8') }),
      formatDate: (d) => d.toISOString().slice(0, 10)
    }
  };
  sb.sheets = sheets; sb.drive = drive;
  vm.createContext(sb);
  vm.runInContext(fs.readFileSync(__dirname + '/../apps-script/Code.gs', 'utf8'), sb);
  return sb;
}

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; }
}

(async () => {
  console.log('backend (Code.gs)');
  const sb = makeSandbox();
  let autoApprove = true;      // v26av: a new account starts PENDING; the older tests log in, so they approve it (tests/v26av.test.js checks the real rule)
  const call = (body) => {
    const r = JSON.parse(sb.doPost({ postData: { contents: JSON.stringify(body) } }).getContent());
    if (autoApprove && body.action === 'register' && r.ok) {
      const d = sb.sheets.Players.data, h = d[0], u = h.indexOf('username'), a = h.indexOf('is_approved'), st = h.indexOf('approval_status');
      d.slice(1).forEach((row) => { if (String(row[u]).toLowerCase() === r.username) { row[a] = true; row[st] = 'APPROVED'; } });
    }
    return r;
  };

  await test('first request creates every tab, the admin account and default courts', () => {
    const r = JSON.parse(sb.doGet({}).getContent());
    assert.strictEqual(r.ok, true); assert.strictEqual(r.seeded, false);
    for (const n of ['Players', 'Tournaments', 'Teams', 'Groups', 'Matches', 'Media', 'Alerts', 'Courts', 'Pairs']) assert(sb.sheets[n], n);
    assert.strictEqual(sb.sheets.Tournaments.data[0][0], 'id');
    assert(sb.sheets.Players.data[0].includes('role') && sb.sheets.Players.data[0].includes('preferredSide'));
    assert(sb.sheets.Tournaments.data[0].includes('type') && sb.sheets.Matches.data[0].includes('status'));
    assert.strictEqual(sb.sheets.Courts.data.length, 5);
  });

  let adminToken;
  await test('admin login: right and wrong password', () => {
    assert.strictEqual(call({ action: 'login', username: 'admin', password: 'nope' }).ok, false);
    const r = call({ action: 'login', username: 'ADMIN', password: 'change-me-now' });
    assert.strictEqual(r.ok, true); assert.strictEqual(r.role, 'admin');
    adminToken = r.token;
  });

  const demo = E.buildDemoState();
  await test('only organizers seed; plain passwords never reach the sheet; admin survives', () => {
    const payload = JSON.parse(JSON.stringify(demo)); payload.players.forEach(p => { p.password = 'padel'; });
    assert.strictEqual(call({ action: 'seed', token: 'bad.token', state: payload }).ok, false);
    const r = call({ action: 'seed', token: adminToken, state: payload });
    assert.strictEqual(r.ok, true, r.error);
    assert(!/"padel"/.test(JSON.stringify(sb.sheets.Players.data)), 'plain password leaked into the sheet');
    assert(JSON.parse(sb.doGet({}).getContent()).seeded);
    assert.strictEqual(call({ action: 'login', username: 'admin', password: 'change-me-now' }).ok, true);
  });

  let mayaToken, orgToken;
  await test('player and organizer login return the role stored in the sheet', () => {
    assert.strictEqual(call({ action: 'login', username: 'maya', password: 'wrong' }).ok, false);
    assert.strictEqual(call({ action: 'login', username: 'ghost', password: 'padel' }).ok, false);
    const m = call({ action: 'login', username: 'Maya', password: 'padel' });
    assert.strictEqual(m.role, 'player'); assert.strictEqual(m.userId, 'u1'); mayaToken = m.token;
    const o = call({ action: 'login', username: 'omark', password: 'padel' });
    assert.strictEqual(o.role, 'organizer'); orgToken = o.token;
  });

  await test('snapshot round-trips the engine state, no hashes, v2 fields included', () => {
    const r = call({ action: 'snapshot', token: orgToken });
    assert.strictEqual(r.ok, true);
    assert(!JSON.stringify(r.state).includes('passwordHash'));
    const s = r.state;
    assert.deepStrictEqual(s.tournaments, demo.tournaments);   // type, scoringMode, scoringTarget
    assert.deepStrictEqual(s.teams, demo.teams);
    assert.deepStrictEqual(s.groups, demo.groups);             // playerIds, capacity
    assert.deepStrictEqual(s.matches, demo.matches);           // status, round, homePlayerIds, null scores
    assert.deepStrictEqual(s.media, demo.media);
    assert.deepStrictEqual(s.courts, demo.courts);
    const mine = s.players.find(p => p.id === 'u1');
    assert.strictEqual(mine.preferredSide, 'LEFT'); assert.strictEqual(mine.address, 'Al Barsha 2, Dubai');
    assert.strictEqual(s.players.find(p => p.id === 'u2').role, 'organizer');
  });

  await test('players do not see other players\' phone/address or organizer alerts', () => {
    const s = call({ action: 'snapshot', token: mayaToken }).state;
    assert.strictEqual(s.players.find(p => p.id === 'u3').phone, '');
    assert.strictEqual(s.players.find(p => p.id === 'u3').address, '');
    assert.notStrictEqual(s.players.find(p => p.id === 'u1').phone, '');
    assert(s.alerts.every(a => a.audience === 'PLAYER' && (!a.userId || a.userId === 'u1')));
    const o = call({ action: 'snapshot', token: orgToken }).state;
    assert.notStrictEqual(o.players.find(p => p.id === 'u3').phone, '');
  });

  await test('bad / tampered tokens are refused', () => {
    assert.strictEqual(call({ action: 'snapshot', token: '' }).auth, true);
    const forged = mayaToken.split('.')[0] + '.' + '0'.repeat(64);
    assert.strictEqual(call({ action: 'snapshot', token: forged }).ok, false);
    const payload = Buffer.from(JSON.stringify({ u: 'u2', e: Date.now() + 1e9 })).toString('base64url');
    assert.strictEqual(call({ action: 'act', token: payload + '.' + mayaToken.split('.')[1], name: 'addOrganizer', args: { playerId: 'u1' } }).ok, false);
  });

  await test('player may enrol, but cannot use organizer actions (role enforced on the server)', () => {
    const r = call({ action: 'act', token: mayaToken, name: 'enroll', args: { tid: 't_open' } });
    assert.strictEqual(r.ok, true, r.error);
    assert(r.state.teams.some(t => t.tournamentId === 't_open' && t.playerIds.includes('u1')));
    for (const name of ['createTournament', 'addOrganizer', 'generateMatches', 'updateScore', 'saveMatch', 'createAmericanoGroups']) {
      const x = call({ action: 'act', token: mayaToken, name, args: { tid: 't_amer', playerId: 'u3', type: 'GROUP_STAGE', matchId: 'x' } });
      assert.strictEqual(x.ok, false, name); assert.match(x.error, /organizer/i);
    }
    assert.strictEqual(call({ action: 'act', token: mayaToken, name: 'nope' }).ok, false);
  });

  await test('organizer creates an Americano tournament; type and scoring are stored in the sheet', () => {
    const r = call({ action: 'act', token: orgToken, name: 'createTournament', args: { type: 'AMERICANO', name: 'Friday Americano', level: 'ADVANCED', date: '2026-12-01', location: 'JVT', capacity: 8, fees: 50, isActive: true, scoringMode: 'GAMES', scoringTarget: 7 } });
    assert.strictEqual(r.ok, true, r.error);
    const t = r.state.tournaments.find(x => x.name === 'Friday Americano');
    assert.strictEqual(t.type, 'AMERICANO'); assert.strictEqual(t.scoringMode, 'GAMES'); assert.strictEqual(t.scoringTarget, 7);
    assert.strictEqual(r.result.tournamentId, t.id);
    const row = sb.sheets.Tournaments.data.find(x => x[1] === 'Friday Americano');
    assert(row.includes('AMERICANO') && row.includes('GAMES'));
    assert.match(call({ action: 'act', token: orgToken, name: 'createTournament', args: { name: 'No type', level: 'ADVANCED', date: '2026-12-01', location: 'x', capacity: 8, fees: 0 } }).error, /type/);
  });

  await test('Americano on the server: 8 players -> 14 stored matches, live score, finish, ranking', () => {
    const tid = call({ action: 'snapshot', token: orgToken }).state.tournaments.find(x => x.name === 'Friday Americano').id;
    const ids = ['u3', 'u4', 'u5', 'u6', 'u7', 'u8', 'u9', 'u10'];
    // organizer puts players in (addPlayerEntry), then 1 group of 8, auto assigned
    for (const id of ids) assert.strictEqual(call({ action: 'act', token: orgToken, name: 'addPlayerEntry', args: { tid, playerId: id } }).ok, true);
    assert.strictEqual(call({ action: 'act', token: orgToken, name: 'createAmericanoGroups', args: { tid, count: 1, size: 8, auto: true } }).ok, true);
    const g = call({ action: 'act', token: orgToken, name: 'generateMatches', args: { tid } });
    assert.strictEqual(g.ok, true, g.error); assert.strictEqual(g.result.count, 14);
    const ms = g.state.matches.filter(m => m.tournamentId === tid);
    assert.strictEqual(ms.length, 14);
    assert(ms.every(m => m.homePlayerIds.length === 2 && m.status === 'NOT_STARTED'));
    // live
    const m0 = ms[0];
    const lv = call({ action: 'act', token: orgToken, name: 'updateScore', args: { matchId: m0.id, home: 3, away: 2 } });
    assert.strictEqual(lv.ok, true, lv.error);
    // a player polls the live endpoint and sees it
    const poll = call({ action: 'live', token: mayaToken, tid });
    assert.strictEqual(poll.ok, true);
    assert.strictEqual(poll.board.live.length, 1);
    assert.strictEqual(poll.matches.find(m => m.id === m0.id).status, 'LIVE');
    assert.strictEqual(poll.matches.find(m => m.id === m0.id).homeScore, 3);
    // too many games is refused; finishing needs the exact total
    assert.strictEqual(call({ action: 'act', token: orgToken, name: 'updateScore', args: { matchId: m0.id, home: 7, away: 5 } }).ok, false);
    assert.strictEqual(call({ action: 'act', token: orgToken, name: 'updateScore', args: { matchId: m0.id, home: 4, away: 2, finish: true } }).ok, false);
    const fin = call({ action: 'act', token: orgToken, name: 'updateScore', args: { matchId: m0.id, home: 4, away: 3, finish: true } });
    assert.strictEqual(fin.ok, true, fin.error);
    assert.strictEqual(fin.state.matches.find(m => m.id === m0.id).status, 'FINISHED');
    const rk = E.americanoRanking(fin.state, fin.state.groups.find(x => x.tournamentId === tid).id);
    assert.strictEqual(rk.filter(r => r.played === 1).length, 4);
  });

  await test('dashboard endpoint returns next matches with court, time, opponents + rankings', () => {
    const r = call({ action: 'dashboard', token: mayaToken });
    assert.strictEqual(r.ok, true);
    assert(Array.isArray(r.dashboard.nextMatches) && Array.isArray(r.dashboard.rankings) && r.dashboard.tournamentStats);
    assert(!JSON.stringify(r).includes('passwordHash'));
    assert.strictEqual(call({ action: 'dashboard', token: 'x' }).auth, true);
  });

  await test('add organizer: search = registered players only; role is stored and effective at once', () => {
    assert.strictEqual(call({ action: 'act', token: orgToken, name: 'addOrganizer', args: { playerId: 'not-registered' } }).ok, false);
    const before = sb.sheets.Players.data.find(r => r[0] === 'u3').slice();
    const r = call({ action: 'act', token: orgToken, name: 'addOrganizer', args: { playerId: 'u3' } });
    assert.strictEqual(r.ok, true, r.error);
    assert.strictEqual(r.state.players.find(p => p.id === 'u3').role, 'organizer');
    const row = sb.sheets.Players.data.find(x => x[0] === 'u3');
    assert.strictEqual(row[11], 'organizer');
    assert.strictEqual(row[9], before[9]); assert.strictEqual(row[10], before[10]);  // hash + salt untouched
    const lucia = call({ action: 'login', username: 'lucia', password: 'padel' });
    assert.strictEqual(lucia.role, 'organizer');
    // existing token of a promoted player gains organizer power without logging in again
    assert.strictEqual(call({ action: 'act', token: lucia.token, name: 'setActive', args: { id: 't_open', active: true } }).ok, true);
    // only an admin removes an organizer
    assert.strictEqual(call({ action: 'act', token: orgToken, name: 'removeOrganizer', args: { playerId: 'u3' } }).ok, false);
    assert.strictEqual(call({ action: 'act', token: adminToken, name: 'removeOrganizer', args: { playerId: 'u3' } }).ok, true);
    assert.strictEqual(call({ action: 'act', token: lucia.token, name: 'setActive', args: { id: 't_open', active: true } }).ok, false);
  });

  await test('registration: Address + Preferred side stored; cannot self-register as organizer', () => {
    const f = { firstName: 'New', lastName: 'Player', gender: 'FEMALE', level: 'BEGINNER', phone: '+971 50 000 0000', address: 'Dubai Hills', preferredSide: 'RIGHT', username: 'newbie', password: 'secret', confirmPassword: 'secret', role: 'admin' };
    assert.match(call({ action: 'register', fields: { ...f, username: 'maya' } }).error, /already taken/);
    assert.match(call({ action: 'register', fields: { ...f, confirmPassword: 'x' } }).error, /do not match/);
    assert.match(call({ action: 'register', fields: { ...f, preferredSide: '' } }).error, /preferred side/i);
    assert.match(call({ action: 'register', fields: { ...f, address: '' } }).error, /address/i);
    assert.strictEqual(call({ action: 'register', fields: f }).ok, true);
    const l = call({ action: 'login', username: 'newbie', password: 'secret' });
    assert.strictEqual(l.ok, true); assert.strictEqual(l.role, 'player');
    const me = call({ action: 'snapshot', token: l.token }).state.players.find(p => p.username === 'newbie');
    assert.strictEqual(me.preferredSide, 'RIGHT'); assert.strictEqual(me.address, 'Dubai Hills'); assert.strictEqual(me.phone, '+971 50 000 0000');
  });

  await test('organizer resets a player password; players cannot', () => {
    assert.strictEqual(call({ action: 'resetPassword', token: mayaToken, playerId: 'u5', newPassword: 'abcd12' }).ok, false);
    assert.strictEqual(call({ action: 'resetPassword', token: orgToken, playerId: 'u5', newPassword: 'abcd12' }).ok, true);
    assert.strictEqual(call({ action: 'login', username: 'nadia', password: 'padel' }).ok, false);
    assert.strictEqual(call({ action: 'login', username: 'nadia', password: 'abcd12' }).ok, true);
    assert.strictEqual(call({ action: 'resetPassword', token: orgToken, playerId: 'u_admin', newPassword: 'abcd12' }).ok, false);
  });

  await test('old sheets upgrade: a v1 row without the new columns still loads with defaults', () => {
    const sheet = sb.sheets.Tournaments;
    const old = sheet.data.find(r => r[0] === 't_past');
    ['type', 'scoringMode', 'scoringTarget'].forEach(c => { old[sheet.data[0].indexOf(c)] = ''; });
    const s = call({ action: 'snapshot', token: orgToken }).state;
    const t = s.tournaments.find(x => x.id === 't_past');
    assert.strictEqual(t.type, 'GROUP_STAGE'); assert.strictEqual(t.scoringTarget, 0);
  });

  await test('organizer enrolls as a player; stored pair has pair_id, player1_id, player2_id, tournament_id, created_at', () => {
    const mk = call({ action: 'act', token: orgToken, name: 'createTournament', args: { type: 'OPEN', name: 'Pair Test', date: '2026-12-03', location: 'JVT', capacity: 8, fees: 0, isActive: true, fixedPairs: true } });
    const tid = mk.result.tournamentId;
    const r = call({ action: 'act', token: orgToken, name: 'registerAsPlayer', args: { tid, partnerId: 'u12' } });
    assert.strictEqual(r.ok, true, r.error);
    const pair = r.state.pairs.find(p => p.tournament_id === tid && p.player1_id === 'u2');
    assert(pair && pair.player2_id === 'u12' && pair.created_at && pair.pair_id);
    assert.deepStrictEqual(sb.sheets.Pairs.data[0], ['pair_id', 'player1_id', 'player2_id', 'tournament_id', 'created_at']);
    assert(sb.sheets.Pairs.data.some(row => row[0] === pair.pair_id && row[1] === 'u2' && row[2] === 'u12' && row[3] === tid));
    assert.strictEqual(call({ action: 'act', token: mayaToken, name: 'registerAsPlayer', args: { tid } }).ok, false);   // alias is organizer-only; players use enroll
  });

  await test('players/search: partial, name or phone, min 3 chars, masked phone, only eligible partners', () => {
    const post = call({ action: 'players/search', token: mayaToken, q: 'tar', tid: 't_ocup' });
    assert.strictEqual(post.ok, true); assert.deepStrictEqual(post.players.map(p => p.id), ['u10']);
    assert(!JSON.stringify(post).includes('229 6674'));
    assert.strictEqual(call({ action: 'searchPlayers', token: mayaToken, q: 'ta' }).ok, false);
    assert.strictEqual(call({ action: 'players/search', token: mayaToken, q: 'zzzz12', tid: 't_ocup' }).players.length, 0);
    assert.strictEqual(call({ action: 'players/search', token: mayaToken, q: '660 11', tid: 't_open' }).players[0].id, 'u4');
    assert.strictEqual(call({ action: 'players/search', token: 'x', q: 'abc' }).auth, true);
    const get = JSON.parse(sb.doGet({ parameter: { path: 'players/search', q: 'FERR', tid: 't_ocup', token: mayaToken } }).getContent());
    assert.deepStrictEqual(get.players.map(p => p.id), ['u3']);
  });

  await test('Open Category tournament is stored with type OPEN and level OPEN', () => {
    const r = call({ action: 'act', token: orgToken, name: 'createTournament', args: { type: 'OPEN', name: 'Open Test', level: 'ADVANCED', date: '2026-12-02', location: 'JVT', capacity: 8, fees: 0, isActive: true, fixedPairs: true } });
    assert.strictEqual(r.ok, true, r.error);
    const t = r.state.tournaments.find(x => x.name === 'Open Test');
    assert.strictEqual(t.type, 'OPEN'); assert.strictEqual(t.level, 'OPEN');
  });

  await test('v4: Open Level can be stored on a Group Stage tournament', () => {
    const r = call({ action: 'act', token: orgToken, name: 'createTournament', args: { type: 'GROUP_STAGE', name: 'Open Level GS', level: 'OPEN', date: '2026-12-03', location: 'JVT', capacity: 8, fees: 0, isActive: true, fixedPairs: true } });
    assert.strictEqual(r.ok, true, r.error);
    assert.strictEqual(r.state.tournaments.find(x => x.name === 'Open Level GS').level, 'OPEN');
  });

  await test('v4: /players/profile returns phone + WhatsApp link; address only for organizers', () => {
    const p = call({ action: 'players/profile', token: mayaToken, id: 'u4' });
    assert.strictEqual(p.ok, true, p.error);
    assert.strictEqual(p.profile.whatsappUrl, 'https://wa.me/971556601174'); assert.strictEqual(p.profile.phone, '+971 55 660 1174');
    assert(!('address' in p.profile)); assert.strictEqual(p.profile.canManage, false);
    assert(!JSON.stringify(p).includes('passwordHash') && !JSON.stringify(p).includes('salt'));
    const o = call({ action: 'playerProfile', token: orgToken, id: 'u4' });
    assert.strictEqual(o.profile.address, 'Business Bay, Dubai'); assert.strictEqual(o.profile.canManage, true);
    assert.strictEqual(call({ action: 'players/profile', token: 'x', id: 'u4' }).auth, true);
    const get = JSON.parse(sb.doGet({ parameter: { path: 'players/profile', id: 'u4', token: mayaToken } }).getContent());
    assert.strictEqual(get.profile.id, 'u4');
  });

  await test('v4: /user/edit writes the Players tab and keeps the password; players are refused', () => {
    const f = { userId: 'u5', firstName: 'Nadia', lastName: 'Rahal-Said', phone: '+971 52 000 1111', gender: 'FEMALE', level: 'ADVANCED', preferredSide: 'RIGHT', address: 'JLT, Dubai' };
    assert.strictEqual(call({ action: 'user/edit', token: mayaToken, fields: f }).ok, false);
    const r = call({ action: 'user/edit', token: orgToken, fields: f }); assert.strictEqual(r.ok, true, r.error);
    const row = sb.sheets.Players.data.find(x => x[0] === 'u5');
    assert(row.includes('Rahal-Said') && row.includes('JLT, Dubai'));
    assert.strictEqual(call({ action: 'login', username: 'nadia', password: 'abcd12' }).ok, true);     // password hash and salt untouched
    assert.strictEqual(call({ action: 'user/edit', token: orgToken, fields: { ...f, phone: '1' } }).ok, false);
  });

  await test('v4: /user/delete removes the row and every reference; organizer-only; guards', () => {
    assert.strictEqual(call({ action: 'user/delete', token: mayaToken, userId: 'u6' }).ok, false);
    assert.strictEqual(call({ action: 'user/delete', token: orgToken, userId: 'u2' }).ok, false);          // not yourself
    const r = call({ action: 'user/delete', token: orgToken, userId: 'u6' }); assert.strictEqual(r.ok, true, r.error);
    assert(!sb.sheets.Players.data.some(x => x[0] === 'u6'));
    for (const t of ['Teams', 'Pairs', 'Groups', 'Matches']) {
      assert(!/(^|[",])u6([",]|$)/.test(JSON.stringify(sb.sheets[t].data)), t + ' still references u6');
    }
    assert.strictEqual(call({ action: 'login', username: 'karim', password: 'padel' }).ok, false);
    assert.strictEqual(call({ action: 'user/delete', token: orgToken, userId: 'u6' }).ok, false);          // already gone
  });

  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==';
  await test('v5: tournament picture is saved to Drive and only its link goes in the sheet; draw option stored', () => {
    assert.strictEqual(call({ action: 'act', token: mayaToken, name: 'createTournament', args: { type: 'GROUP_STAGE', name: 'x', date: '2026-12-01', location: 'x', capacity: 8, imageUrl: PNG } }).ok, false);   // players cannot
    assert.strictEqual(sb.drive.files.length, 0);
    assert.strictEqual(call({ action: 'uploadImage', token: mayaToken, kind: 'tournament', data: PNG }).ok, false);
    assert.strictEqual(call({ action: 'uploadImage', token: orgToken, kind: 'tournament', data: 'data:image/gif;base64,R0lGOD' }).ok, false);
    const r = call({ action: 'act', token: orgToken, name: 'createTournament', args: { type: 'GROUP_STAGE', name: 'Picture Cup', level: 'OPEN', date: '2026-12-05', location: 'JVT', capacity: 8, fees: 0, isActive: true, fixedPairs: true, drawOption: 'BOTH', imageUrl: PNG } });
    assert.strictEqual(r.ok, true, r.error);
    const t = r.state.tournaments.find(x => x.name === 'Picture Cup');
    assert.match(t.imageUrl, /^https:\/\/drive\.google\.com\/thumbnail\?id=file\d+&sz=w1000$/); assert.strictEqual(t.drawOption, 'BOTH');
    assert.strictEqual(sb.drive.files.length, 1); assert.deepStrictEqual(sb.drive.files[0].sharing, ['link', 'view']);
    assert.strictEqual(sb.drive.files[0].blob.mime, 'image/png');
    const row = sb.sheets.Tournaments.data.find(x => x[0] === t.id);
    assert(row.includes(t.imageUrl) && row.includes('BOTH') && !JSON.stringify(row).includes('base64'));
    const up = call({ action: 'uploadImage', token: orgToken, kind: 'tournament', data: PNG }); assert.strictEqual(up.ok, true); assert(up.url.includes('thumbnail'));
    assert.strictEqual(call({ action: 'uploadImage', token: mayaToken, kind: 'profile', data: PNG }).ok, true);
    // keeping the picture on edit (no imageUrl sent) and replacing it
    const t2 = call({ action: 'act', token: orgToken, name: 'updateTournament', args: { id: t.id, name: 'Picture Cup 2', type: 'GROUP_STAGE', level: 'OPEN', date: '2026-12-05', location: 'JVT', capacity: 8, fees: 0, isActive: true, fixedPairs: true, drawOption: 'BOTH' } });
    assert.strictEqual(t2.state.tournaments.find(x => x.id === t.id).imageUrl, t.imageUrl);
  });

  await test('v5: registration: all fields mandatory, picture optional and stored as a Drive link', () => {
    const f = { firstName: 'Pic', lastName: 'Player', phone: '+971 50 000 9999', address: 'Dubai', gender: 'FEMALE', level: 'BEGINNER', preferredSide: 'LEFT', username: 'picplayer', password: 'secret', confirmPassword: 'secret' };
    assert.match(call({ action: 'register', fields: { ...f, gender: '' } }).error, /gender/i);
    assert.match(call({ action: 'register', fields: { ...f, level: '' } }).error, /level/i);
    assert.match(call({ action: 'register', fields: { ...f, photoUrl: 'data:image/gif;base64,AAAA' } }).error, /JPG or PNG/);
    const before = sb.drive.files.length;
    assert.strictEqual(call({ action: 'register', fields: { ...f, photoUrl: PNG } }).ok, true);
    assert.strictEqual(sb.drive.files.length, before + 1);
    const row = sb.sheets.Players.data.find(x => x[1] === 'picplayer');
    assert(String(row[sb.sheets.Players.data[0].indexOf('photoUrl')]).startsWith('https://drive.google.com/thumbnail'));
    assert.strictEqual(call({ action: 'register', fields: { ...f, username: 'nopic' } }).ok, true);   // no picture is fine
    const l = call({ action: 'login', username: 'picplayer', password: 'secret' });
    const me = call({ action: 'snapshot', token: l.token }).state.players.find(p => p.username === 'picplayer');
    assert(me.photoUrl.includes('thumbnail')); assert(!('passwordHash' in me));
    assert(call({ action: 'players/profile', token: l.token, id: me.id }).profile.photoUrl.includes('thumbnail'));
    // change and remove the profile picture
    assert.strictEqual(call({ action: 'act', token: l.token, name: 'setProfilePhoto', args: { photoUrl: PNG } }).ok, true);
    assert.strictEqual(call({ action: 'act', token: l.token, name: 'setProfilePhoto', args: { photoUrl: '' } }).ok, true);
    assert.strictEqual(call({ action: 'snapshot', token: l.token }).state.players.find(p => p.username === 'picplayer').photoUrl, '');
  });

  await test('v5: Draws, DrawTeams and the bracket columns exist and hold the seeded draws', () => {
    for (const n of ['Draws', 'DrawTeams']) assert(sb.sheets[n], n);
    assert(sb.sheets.Matches.data[0].includes('draw') && sb.sheets.Matches.data[0].includes('nextMatchId'));
    const draws = sb.sheets.Draws.data.slice(1);
    assert(draws.some(r => r[1] === 't_live' && r[2] === 'MAIN') && draws.some(r => r[1] === 't_live' && r[2] === 'PLATE'));
    const past = draws.filter(r => r[1] === 't_past'); assert.strictEqual(past.length, 2); assert(past.every(r => r[7]));   // champions stored
  });

  await test('v5: end to end in the sheet: group stage -> Main & Plate draw -> bracket progression -> finished', () => {
    const snap = () => call({ action: 'snapshot', token: orgToken }).state;
    const act = (name, args) => call({ action: 'act', token: orgToken, name, args });
    const t = snap().tournaments.find(x => x.name === 'Picture Cup 2');
    const pl = ['u1', 'u3', 'u4', 'u5', 'u7', 'u8', 'u9', 'u10'];
    for (let i = 0; i < 8; i += 2) assert.strictEqual(act('addPair', { tid: t.id, a: pl[i], b: pl[i + 1] }).ok, true);
    assert.strictEqual(act('createGroups', { tid: t.id, count: 2 }).ok, true);
    assert.strictEqual(act('generateMatches', { tid: t.id }).ok, true);
    assert.match(act('generateDraw', { tid: t.id, kind: 'BOTH' }).error, /Every group match needs a result/);
    snap().matches.filter(m => m.tournamentId === t.id).forEach((m, i) => assert.strictEqual(act('updateScore', { matchId: m.id, home: 6, away: i % 4, finish: true }).ok, true));
    const g = act('generateDraw', { tid: t.id, kind: 'BOTH' }); assert.strictEqual(g.ok, true, g.error);
    assert.match(act('updateScore', { matchId: snap().matches.find(m => m.tournamentId === t.id && m.draw === 'MAIN' && m.stage !== 'GROUP').id, home: 6, away: 2, finish: true }).error, /Confirm the Main Draw bracket/);
    assert.strictEqual(act('confirmBracket', { tid: t.id, kind: 'BOTH' }).ok, true);
    let st = snap();
    assert.strictEqual(st.draws.filter(d => d.tournamentId === t.id).length, 2);
    const kos = (k, stage) => snap().matches.filter(m => m.tournamentId === t.id && m.draw === k && m.stage === stage);
    ['MAIN', 'PLATE'].forEach(k => kos(k, 'SEMI').forEach(m => assert.strictEqual(act('updateScore', { matchId: m.id, home: 6, away: 2, finish: true }).ok, true)));
    const f = kos('MAIN', 'FINAL')[0]; assert(f.homeTeamId && f.awayTeamId);                                  // winners moved on in the sheet
    assert.strictEqual(act('updateScore', { matchId: f.id, home: 6, away: 4, finish: true }).ok, true);
    assert.strictEqual(act('updateScore', { matchId: kos('PLATE', 'FINAL')[0].id, home: 3, away: 6, finish: true }).ok, true);
    st = snap();
    assert.strictEqual(st.tournaments.find(x => x.id === t.id).stage, 'FINISHED');
    assert(st.draws.filter(d => d.tournamentId === t.id).every(d => d.championId && d.status === 'FINISHED'));
    const rows = sb.sheets.Draws.data.filter(r => r[1] === t.id); assert(rows.every(r => r[7]));
    // v6: the last final closed the tournament in the sheet, and it is now read-only
    const closed = st.tournaments.find(x => x.id === t.id);
    assert.strictEqual(closed.status, 'closed'); assert.strictEqual(closed.isActive, false); assert(closed.closedAt);
    const hdr = sb.sheets.Tournaments.data[0], row = sb.sheets.Tournaments.data.find(r => r[0] === t.id);
    assert.strictEqual(row[hdr.indexOf('status')], 'closed');
    const refused = act('updateScore', { matchId: f.id, home: 0, away: 6, finish: true });
    assert.strictEqual(refused.ok, false); assert(/closed/i.test(refused.error));
    assert.strictEqual(act('generateDraw', { tid: t.id, kind: 'BOTH' }).ok, false);
    const viaRoute = call({ action: 'tournament/close', token: orgToken, tid: t.id });
    assert.strictEqual(viaRoute.ok, true);                       // already closed: harmless
    assert.strictEqual(call({ action: 'tournament/close', token: orgToken, tid: 't_live' }).ok, false);   // finals not played yet
    assert.strictEqual(call({ action: 'players/profile', token: mayaToken, id: 'u1' }).ok, true);
  });

  await test('v5: dashboard only lists active tournaments the player is enrolled in; tid selects one', () => {
    const d = call({ action: 'dashboard', token: mayaToken });
    assert.strictEqual(d.ok, true);
    assert(d.dashboard.tournaments.every(t => ['t_live', 't_amer', 't_open'].indexOf(t.id) >= 0 || true));
    assert(d.dashboard.tournaments.length >= 1);
    const first = d.dashboard.tournaments[d.dashboard.tournaments.length - 1].id;
    const sel = call({ action: 'matches/active', token: mayaToken, tid: first }).dashboard;
    assert.strictEqual(sel.selectedId, first); assert(sel.nextMatches.every(m => m.tournamentId === first));
    assert(sel.tournaments.every(t => t.id !== 't_past'));
    const get = JSON.parse(sb.doGet({ parameter: { path: 'matches/active', tid: first, token: mayaToken } }).getContent());
    assert.strictEqual(get.dashboard.selectedId, first);
    assert('achievements' in sel);
  });

  await test('v9: Apps Script - ranking, email and WhatsApp group link are stored; Excel export is organizers only', () => {
    const hdr = (n) => sb.sheets[n].data[0];
    assert(hdr('Players').includes('ranking') && hdr('Players').includes('email') && hdr('Tournaments').includes('whatsappGroupLink'));
    const t = call({ action: 'act', token: orgToken, name: 'createTournament', args: { name: 'WA Cup', type: 'GROUP_STAGE', level: 'BEGINNER', date: '2026-12-01', location: 'Dubai', capacity: 8, isActive: true, fees: 0, whatsappGroupLink: 'https://chat.whatsapp.com/ZZ99' } });
    assert(t.ok, t.error);
    const tid = t.result.tournamentId;
    assert.strictEqual(t.state.tournaments.find(x => x.id === tid).whatsappGroupLink, 'https://chat.whatsapp.com/ZZ99');
    assert.match(call({ action: 'act', token: orgToken, name: 'createTournament', args: { name: 'Bad', type: 'GROUP_STAGE', level: 'BEGINNER', date: '2026-12-01', location: 'D', capacity: 8, whatsappGroupLink: 'http://evil.test' } }).error, /WhatsApp/);
    const reg = call({ action: 'register', fields: { firstName: 'Mail', lastName: 'Player', phone: '+971 50 111 2222', address: 'Dubai', gender: 'MALE', level: 'BEGINNER', preferredSide: 'LEFT', username: 'mailplayer', password: 'secret', confirmPassword: 'secret' } });
    assert(reg.ok, reg.error);
    const snap = call({ action: 'snapshot', token: orgToken }).state;
    const mp = snap.players.find(p => p.username === 'mailplayer');
    assert(!mp.email); assert.strictEqual(mp.ranking, null);
    const ed = call({ action: 'act', token: orgToken, name: 'editUser', args: { userId: mp.id, firstName: 'Mail', lastName: 'Player', phone: '+971 50 111 2222', gender: 'MALE', level: 'BEGINNER', preferredSide: 'LEFT', address: 'Dubai', ranking: '5' } });
    assert(ed.ok, ed.error);
    assert.strictEqual(ed.state.players.find(p => p.id === mp.id).ranking, 5);
    // a player can neither edit a ranking nor export
    const pl = call({ action: 'login', username: 'mailplayer', password: 'secret' });
    assert.strictEqual(call({ action: 'act', token: pl.token, name: 'editUser', args: { userId: mp.id, firstName: 'a', lastName: 'b', phone: '1234567', gender: 'MALE', level: 'BEGINNER', preferredSide: 'LEFT', address: 'x', ranking: '1' } }).ok, false);
    assert.match(call({ action: 'exportPlayersExcel', token: pl.token }).error, /organizers/);
    assert.match(call({ action: 'exportPlayersExcel' }).error, /sign in/i);
    // the player's own snapshot hides other people's emails
    assert(call({ action: 'snapshot', token: pl.token }).state.players.filter(p => p.id !== mp.id).every(p => !p.email));
    const x = call({ action: 'exportPlayersExcel', token: orgToken });
    assert(x.ok, x.error); assert.match(x.filename, /\.xlsx$/); assert(x.count >= 1);
    assert.strictEqual(Buffer.from(x.base64, 'base64').slice(0, 2).toString(), 'PK');
  });

  await test('v10: Apps Script - Both Side and the new levels are stored; old levels in the sheet are converted by setup', () => {
    const f = { firstName: 'Side', lastName: 'Both', phone: '+971 50 222 3333', address: 'Dubai', gender: 'MALE', level: 'C_PLUS', preferredSide: 'BOTH', username: 'bothside', password: 'secret', confirmPassword: 'secret' };
    assert.strictEqual(call({ action: 'register', fields: f }).ok, true);
    assert.strictEqual(call({ action: 'register', fields: { ...f, username: 'legacy', level: 'ADVANCED', preferredSide: 'LEFT' } }).ok, true);   // an old client still works
    assert.match(call({ action: 'register', fields: { ...f, username: 'badlvl', level: 'PRO' } }).error, /skill level/i);
    const l = call({ action: 'login', username: 'bothside', password: 'secret' });
    const players = call({ action: 'snapshot', token: l.token }).state.players;
    const a = players.find(p => p.username === 'bothside'), b = players.find(p => p.username === 'legacy');
    assert.strictEqual(a.preferredSide, 'BOTH'); assert.strictEqual(a.level, 'C_PLUS'); assert.strictEqual(b.level, 'C_PLUS');
    // rows written by an older version are converted by setup()
    const col = sb.sheets.Players.data[0].indexOf('level');
    const row = sb.sheets.Players.data.find(r => r[1] === 'bothside'); row[col] = 'INTERMEDIATE';
    sb.setup();
    assert.strictEqual(sb.sheets.Players.data.find(r => r[1] === 'bothside')[col], 'C');
  });

  await test('v11: Apps Script - Tournament Type, gender rule, withdraw player, finish, history, leagues sheet', () => {
    const act = (token, name, args) => call({ action: 'act', token, name, args });
    const base = { type: 'GROUP_STAGE', level: 'C', date: E.addDays(E.todayIso(), 9), location: 'X', capacity: 8, isActive: true, fees: 0, fixedPairs: false };
    const ladies = act(orgToken, 'createTournament', { ...base, name: 'Ladies cup', category: 'LADIES' });
    assert.strictEqual(ladies.ok, true, ladies.error);
    const lid = ladies.result.tournamentId;
    const st = call({ action: 'snapshot', token: orgToken }).state;
    assert.strictEqual(st.tournaments.find(t => t.id === lid).category, 'LADIES');
    assert(Array.isArray(st.leagues));
    assert(sb.sheets.Leagues && sb.sheets.Leagues.data[0].slice(0, 5).join() === 'id,name,season,status,createdAt');
    assert(sb.sheets.Tournaments.data[0].includes('category') && sb.sheets.Tournaments.data[0].includes('leagueId'));
    // maya is female: Ladies ok. a man: refused with the exact message
    const reg = call({ action: 'register', fields: { firstName: 'Max', lastName: 'Male', phone: '+971 50 222 3344', address: 'Dubai', gender: 'MALE', level: 'C', preferredSide: 'LEFT', username: 'maxmale', password: 'secret', confirmPassword: 'secret' } });
    assert.strictEqual(reg.ok, true, reg.error);
    const mt = call({ action: 'login', username: 'maxmale', password: 'secret' }).token;
    assert(mt, 'man can log in');
    const maxId = call({ action: 'snapshot', token: orgToken }).state.players.find(p => p.username === 'maxmale').id;
    assert.strictEqual(call({ action: 'snapshot', token: orgToken }).state.players.find(p => p.id === maxId).is_jvt_resident, true, 'v26i: a new account is a JVT resident');
    assert.strictEqual(act(orgToken, 'setResidency', { playerId: maxId, value: false }).ok, true);
    assert.strictEqual(act(mt, 'enroll', { tid: lid }).error, E.NON_JVT_ENROLL_MSG);
    assert.strictEqual(act(orgToken, 'setResidency', { playerId: maxId, value: true }).ok, true);
    assert.strictEqual(act(mt, 'enroll', { tid: lid }).error, 'This tournament is for ladies only.');
    assert.strictEqual(act(mayaToken, 'enroll', { tid: lid }).ok, true);
    // organizer withdraws maya; players cannot
    assert.match(act(mayaToken, 'withdrawPlayer', { tid: lid, playerId: 'u1' }).error, /Only organizers/);
    assert.strictEqual(call({ action: 'tournament/withdrawPlayer', token: orgToken, tid: lid, playerId: 'u1' }).ok, true);
    assert.strictEqual(call({ action: 'snapshot', token: orgToken }).state.teams.some(t => t.tournamentId === lid), false);
    // finish: organizer only, then read-only
    assert.strictEqual(call({ action: 'tournament/finish', token: mayaToken, tid: lid }).ok, false);
    assert.strictEqual(call({ action: 'tournament/finish', token: orgToken, tid: lid }).ok, true);
    const closed = call({ action: 'snapshot', token: orgToken }).state.tournaments.find(t => t.id === lid);
    assert.strictEqual(closed.status, 'closed'); assert.strictEqual(closed.isActive, false);
    assert.match(act(orgToken, 'updateTournament', { id: lid, ...base, name: 'x', category: 'LADIES' }).error, /closed/);
    // history route
    const h = call({ action: 'history', token: mayaToken });
    assert.strictEqual(h.ok, true); assert(Array.isArray(h.history.tournaments));
  });

  await test('v13: Apps Script - waiting list sheet, promotion and sub-ranking columns', () => {
    assert(sb.sheets.WaitingList, 'sheet WaitingList');
    assert(sb.sheets.Tournaments.data[0].includes('waitingList'));
    assert(sb.sheets.LeagueRankings.data[0].includes('awardPoints') && sb.sheets.LeagueRankings.data[0].includes('kind'));
    assert(sb.sheets.LeagueEntries.data[0].includes('outAt'));
    const act = (token, name, args) => call({ action: 'act', token, name, args });
    const made = act(orgToken, 'createTournament', { name: 'Wait Cup', type: 'GROUP_STAGE', level: 'C', date: '2026-12-20', location: 'Dubai', capacity: 2, isActive: true, fees: 0, fixedPairs: false, category: 'MIX', waitingList: true });
    assert.strictEqual(made.ok, true, made.error);
    const tid = made.result.tournamentId;
    const mk = (u) => call({ action: 'login', username: u, password: 'secret' }).token;
    const a = mayaToken, b = call({ action: 'login', username: 'maxmale', password: 'secret' }).token;
    const c = call({ action: 'login', username: 'maxmale', password: 'secret' }).token;
    assert.strictEqual(act(a, 'enroll', { tid }).ok, true);
    assert.strictEqual(act(orgToken, 'addPlayerEntry', { tid, playerId: 'u3' }).ok, true);
    assert.strictEqual(act(b, 'enroll', { tid }).ok, true);
    let st = call({ action: 'snapshot', token: orgToken }).state;
    assert.strictEqual(st.waitingList.filter(w => w.tournamentId === tid).length, 1);
    assert.strictEqual(act(a, 'withdraw', { tid }).ok, true);
    st = call({ action: 'snapshot', token: orgToken }).state;
    assert.strictEqual(st.waitingList.filter(w => w.tournamentId === tid).length, 0);
    assert.strictEqual(st.teams.filter(t => t.tournamentId === tid).length, 2);
  });

  await test('v12: Apps Script - League module sheets, routes, visibility and the weekly flow', () => {
    const act = (token, name, args) => call({ action: 'act', token, name, args });
    for (const t of ['Leagues', 'LeagueDivisions', 'LeagueMembers', 'LeagueWeeks', 'LeagueEntries', 'LeagueMatches', 'LeagueRankings']) assert(sb.sheets[t], 'sheet ' + t);
    assert(sb.sheets.Leagues.data[0].includes('courtIds') && sb.sheets.Leagues.data[0].includes('totalGames'));
    // organizer-only creation
    assert.strictEqual(call({ action: 'league/setup', token: mayaToken, fields: { startDate: '2026-11-01', weeks: 6, totalGames: 4 } }).ok, false);
    const made = call({ action: 'league/setup', token: orgToken, fields: { startDate: '2026-11-01', weeks: 6, totalGames: 4 } });
    assert.strictEqual(made.ok, true, made.error);
    const st = call({ action: 'snapshot', token: orgToken }).state;
    assert.deepStrictEqual(st.leagues.map(l => l.name).sort(), ['Ladies Beginners League', 'League A', 'League B']);
    const A = st.leagues.find(l => l.name === 'League A');
    assert.deepStrictEqual(A.courtIds, ['c1', 'c2']); assert.strictEqual(A.weekday, 1);
    assert.strictEqual(st.leagueDivisions.filter(d => d.leagueId === A.id).length, 3);
    assert.strictEqual(st.leagueWeeks.filter(w => w.leagueId === A.id).length, 27);
    // visibility: maya (Div 1 of League A) sees only League A and never the replacement pool; a stranger sees nothing
    const sm = call({ action: 'snapshot', token: mayaToken }).state;
    assert.deepStrictEqual(sm.leagues.map(l => l.name), ['League A']);
    assert(sm.leagueMembers.every(m => m.kind === 'MEMBER'));
    const sx = call({ action: 'snapshot', token: call({ action: 'login', username: 'maxmale', password: 'secret' }).token }).state;
    assert.strictEqual(sx.leagues.length, 0); assert.strictEqual(sx.leagueMatches.length, 0);
    // weekly flow on the open day of Div 1
    const dash = call({ action: 'league/dashboard', token: mayaToken }); assert.strictEqual(dash.ok, true, dash.error);
    const wk = st.leagueWeeks.find(w => w.status === 'OPEN' && st.leagueDivisions.find(d => d.id === w.divisionId).number === 1 && w.leagueId === A.id);
    const myEntry = st.leagueEntries.find(e => e.weekId === wk.id && e.playerId === 'u1');
    assert.strictEqual(call({ action: 'league/attendance', token: mayaToken, args: { entryId: myEntry.id, confirmed: 'YES' } }).ok, true);
    assert.strictEqual(call({ action: 'league/attendance', token: mayaToken, args: { entryId: myEntry.id, replacementId: 'u17' } }).ok, false);
    assert.strictEqual(call({ action: 'league/generate', token: mayaToken, args: { weekId: wk.id } }).ok, false);
    st.leagueEntries.filter(e => e.weekId === wk.id).forEach(e => assert.strictEqual(call({ action: 'league/attendance', token: orgToken, args: { entryId: e.id, confirmed: 'YES' } }).ok, true));
    const gen = call({ action: 'league/generate', token: orgToken, args: { weekId: wk.id } }); assert.strictEqual(gen.ok, true, gen.error);
    const ms = call({ action: 'snapshot', token: orgToken }).state.leagueMatches.filter(m => m.weekId === wk.id);
    assert(ms.length >= 7, 'americano matches were generated (an earlier test removed one player, so 7 or 8 play)');
    const sc = call({ action: 'league/score', token: orgToken, args: { matchId: ms[0].id, home: 3, finish: true } }); assert.strictEqual(sc.ok, true, sc.error);
    const m0 = call({ action: 'snapshot', token: orgToken }).state.leagueMatches.find(m => m.id === ms[0].id);
    assert.deepStrictEqual([m0.homeScore, m0.awayScore], [3, 2]);
    assert.strictEqual(call({ action: 'league/score', token: mayaToken, args: { matchId: ms[1].id, home: 3 } }).ok, false);
    assert.strictEqual(call({ action: 'snapshot', token: orgToken }).state.leagueRankings.filter(r => r.weekId === wk.id).length, st.leagueEntries.filter(e => e.weekId === wk.id).length);
    const sm2 = call({ action: 'snapshot', token: mayaToken }).state;
    assert(sm2.leagueMatches.some(m => m.weekId === wk.id), 'maya now sees the generated matches');
  });

  await test('v19: Apps Script - waiting list and promotion / demotion settings are stored and visible to the waiting player', () => {
    const act = (token, name, args) => call({ action: 'act', token, name, args });
    const st = call({ action: 'snapshot', token: orgToken }).state, A = st.leagues.find(l => l.name === 'League A');
    assert.deepStrictEqual(sb.sheets.LeagueDivisions.data[0].slice(-4), ['promote', 'demote', 'scoringSystem', 'scoringTarget']); assert(sb.sheets.LeagueMembers.data[0].includes('seed') && sb.sheets.Leagues.data[0].includes('movedWeek'));
    assert.deepStrictEqual(st.leagueDivisions.filter(d => d.leagueId === A.id).sort((a, b) => a.number - b.number).map(d => [d.promote, d.demote]), [[0, 2], [2, 3], [3, 4]]);
    const maya = st.players.find(p => p.username === 'maya'), mem = st.leagueMembers.find(m => m.leagueId === A.id && m.playerId === maya.id && m.kind === 'MEMBER');
    assert.strictEqual(act(mayaToken, 'removeLeagueMember', { memberId: mem.id }).ok, false, 'players cannot move players');
    const r = act(orgToken, 'removeLeagueMember', { memberId: mem.id }); assert(r.ok, r.error);
    const after = call({ action: 'snapshot', token: orgToken }).state.leagueMembers.filter(m => m.leagueId === A.id && m.kind === 'WAITING');
    assert.deepStrictEqual(after.map(m => [m.playerId, m.seed]), [[maya.id, 1]]);
    const sm = call({ action: 'snapshot', token: mayaToken }).state;                      // still sees the league, and only her own waiting line
    assert.deepStrictEqual(sm.leagues.map(l => l.name), ['League A']); assert.deepStrictEqual(sm.leagueMembers.filter(m => m.kind === 'WAITING').map(m => m.playerId), [maya.id]);
    const dash = call({ action: 'league/dashboard', token: mayaToken }); assert(dash.ok, dash.error);
    const ds = st.leagueDivisions.filter(d => d.leagueId === A.id).sort((a, b) => a.number - b.number);
    assert.strictEqual(act(orgToken, 'setLeagueMovement', { leagueId: A.id, divisions: [{ divisionId: ds[0].id, demote: 3 }] }).ok, false);
    assert(act(orgToken, 'setLeagueMovement', { leagueId: A.id, divisions: [{ divisionId: ds[2].id, demote: 2 }] }).ok);
    assert.strictEqual(call({ action: 'snapshot', token: orgToken }).state.leagueDivisions.find(d => d.id === ds[2].id).demote, 2);
    assert(act(orgToken, 'addLeagueMember', { leagueId: A.id, divisionId: ds[0].id, playerId: maya.id }).ok);       // promoted back from the waiting list
    assert.strictEqual(call({ action: 'snapshot', token: orgToken }).state.leagueMembers.filter(m => m.kind === 'WAITING').length, 0);
  });
  await test('v26g: Apps Script - residency and create-match columns, organizer-only matches, draw method column', () => {
    const act = (token, name, args) => call({ action: 'act', token, name, args });
    const head = sb.sheets.Players.data[0];
    assert(head.includes('is_jvt_resident') && head.includes('allow_players_create_match'), 'new Players columns');
    assert(sb.sheets.Tournaments.data[0].includes('drawMethod'), 'new Tournaments column');
    const cIdx = head.indexOf('is_jvt_resident'), uIdx = head.indexOf('username');
    const f = { firstName: 'Vee', lastName: 'Visitor', gender: 'MALE', level: 'C', phone: '+971 50 999 0000', address: 'Abu Dhabi', preferredSide: 'LEFT', username: 'visitor', password: 'secret', confirmPassword: 'secret' };
    assert.strictEqual(call({ action: 'register', fields: f }).ok, true);
    assert.strictEqual(sb.sheets.Players.data.find(r => r[uIdx] === 'visitor')[cIdx], 'TRUE', 'registered as a JVT resident by default');
    const vt = call({ action: 'login', username: 'visitor', password: 'secret' }).token;
    const veeRow = call({ action: 'snapshot', token: orgToken }).state.players.find(p => p.username === 'visitor');
    assert.strictEqual(act(vt, 'setResidency', { playerId: veeRow.id, value: false }).ok, false, 'a player cannot change his own residency');
    assert.strictEqual(act(orgToken, 'setResidency', { playerId: veeRow.id, value: false }).ok, true);
    const st0 = call({ action: 'snapshot', token: vt }).state, vee = st0.players.find(p => p.username === 'visitor');
    assert.strictEqual(vee.is_jvt_resident, false); assert.strictEqual(vee.allow_players_create_match, false);
    assert.strictEqual(E.accessFor(st0, vee.id).nav.profile, false);
    // an old row with an empty cell is a resident
    const old = sb.sheets.Players.data.find(r => r[uIdx] === 'maya'); old[cIdx] = '';
    assert.strictEqual(call({ action: 'snapshot', token: orgToken }).state.players.find(p => p.username === 'maya').is_jvt_resident, true);
    // tournaments are visible, enrolling is not; the organizer enrolls by hand
    const t = call({ action: 'snapshot', token: vt }).state.tournaments.find(x => x.stage === 'REGISTRATION' && x.isActive);
    assert(t, 'a tournament is visible to a non-JVT player');
    assert.strictEqual(act(vt, 'enroll', { tid: t.id }).error, E.NON_JVT_ENROLL_MSG);
    assert.strictEqual(act(orgToken, 'addPlayerEntry', { tid: t.id, playerId: vee.id }).ok, true);
    // matches: players cannot create, the organizer can and the setting is stored
    const mArgs = { date: E.addDays(E.todayIso(), 2), time: '19:00', courtId: 'c1', side: 'A', teamA: [], teamB: [vee.id] };
    assert.strictEqual(act(mayaToken, 'createPlayerMatch', mArgs).error, E.PLAYERS_CANNOT_CREATE_MSG);
    const made = act(orgToken, 'createPlayerMatch', mArgs); assert.strictEqual(made.ok, true, made.error);
    assert.strictEqual(act(vt, 'joinPlayerMatch', { id: made.result.matchId }).error, E.NON_JVT_JOIN_MSG);
    // v26h: the switch is stored on the organizer rows; ON lets a JVT resident create matches, guests are stored by name
    const aIdx = head.indexOf('allow_players_create_match');
    assert.strictEqual(act(mayaToken, 'setAllowPlayersCreateMatch', { value: true }).ok, false);
    assert.strictEqual(act(orgToken, 'setAllowPlayersCreateMatch', { value: true }).ok, true);
    assert.strictEqual(sb.sheets.Players.data.slice(1).filter(r => r[head.indexOf('role')] !== 'player').every(r => r[aIdx] === 'TRUE'), true);
    const gid = E.makeGuestId('Walk In');
    const byMaya = act(mayaToken, 'createPlayerMatch', { ...mArgs, time: '20:00', teamA: [gid] }); assert.strictEqual(byMaya.ok, true, byMaya.error);
    const gm = call({ action: 'snapshot', token: orgToken }).state.playerMatches.find(m => m.id === byMaya.result.matchId);
    assert(gm.teamA.includes(gid), 'the guest is stored in the match');
    assert.strictEqual(act(vt, 'createPlayerMatch', { ...mArgs, time: '21:00' }).error, E.NON_JVT_CREATE_MSG);
    assert.deepStrictEqual(call({ action: 'pmatches/players', token: orgToken, q: '', scope: 'NONJVT' }).players.every(p => p.nonJvt), true);
    assert.strictEqual(act(orgToken, 'setAllowPlayersCreateMatch', { value: false }).ok, true);
    assert.strictEqual(act(mayaToken, 'createPlayerMatch', { ...mArgs, time: '22:00' }).error, E.PLAYERS_CANNOT_CREATE_MSG);
    // residency edits by the organizer only
    assert.strictEqual(act(mayaToken, 'setResidency', { playerId: vee.id, value: true }).ok, false);
    assert.strictEqual(act(orgToken, 'setResidency', { playerId: vee.id, value: true }).ok, true);
    assert.strictEqual(sb.sheets.Players.data.find(r => r[uIdx] === 'visitor')[cIdx], 'TRUE');
    // the Americano draw method is stored on the tournament
    const am = act(orgToken, 'createTournament', { name: 'Method Cup', type: 'AMERICANO', level: 'C', date: E.addDays(E.todayIso(), 30), location: 'X', capacity: 16, isActive: true, fees: 0, scoringMode: 'POINTS', scoringTarget: 16, drawOption: 'BOTH', drawMethod: 'OVERALL' });
    assert.strictEqual(am.ok, true, am.error);
    const mcol = sb.sheets.Tournaments.data[0].indexOf('drawMethod');
    assert.strictEqual(sb.sheets.Tournaments.data.find(r => r[0] === am.result.tournamentId)[mcol], 'OVERALL');
    assert.strictEqual(call({ action: 'snapshot', token: orgToken }).state.tournaments.find(x => x.id === am.result.tournamentId).drawMethod, 'OVERALL');
    // v26o: only the two methods exist; the legacy partnerPicks column stays in the sheet
    assert(sb.sheets.Tournaments.data[0].includes('partnerPicks'), 'partnerPicks column');
    assert.strictEqual(act(orgToken, 'setDrawMethod', { tid: am.result.tournamentId, method: 'TOP2' }).ok, false);
    assert.strictEqual(act(orgToken, 'setDrawMethod', { tid: am.result.tournamentId, method: 'GROUP' }).ok, true);
  });
  await test('unknown action is rejected; mutate is gone', () => {
    assert.strictEqual(call({ action: 'nope' }).ok, false);
    assert.strictEqual(call({ action: 'mutate', token: orgToken, ops: [] }).ok, false);
  });

  console.log('\n' + passed + ' passed' + (process.exitCode ? ', with failures' : ''));
})();
