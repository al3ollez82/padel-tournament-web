// Copy logic: Postgres rows -> Azure SQL rows (transform), load, verify. No database drivers in here: cli.mjs plugs them in,
// test.mjs plugs in PGlite and an in-memory fake, so this file can be tested without any server.
import { TABLES, ORPHANS } from './spec.mjs';

const kindOf = (k) => String(k).replace('?', '');
const nullable = (k) => String(k).endsWith('?');
const isoDate = /^\d{4}-\d{2}-\d{2}$/, isoTime = /^\d{2}:\d{2}$/;

export function convert(kind, v, def, at, problems) {
  const k = kindOf(kind), nul = nullable(kind);
  const bad = (msg) => problems.push({ ...at, value: v, msg });
  switch (k) {
    case 's': return v == null ? (def ?? '') : String(v);
    case 'n': { if (v == null || v === '') return nul ? null : (def ?? 0); const x = Number(v); if (!Number.isInteger(x)) { bad('not a whole number'); return null; } return x; }
    case 'b': return v == null ? (def ?? false) : !!v;
    case 'dec': return Math.round(Number(v ?? 0) * 100) / 100;
    case 'd': { const s = v == null ? '' : String(v); if (s !== '' && !isoDate.test(s)) bad('date is not YYYY-MM-DD'); return s; }
    case 't': { const s = v == null ? '' : String(v); if (s !== '' && !isoTime.test(s)) bad('time is not HH:MM'); return s; }
    case 'ts': { if (v == null || v === '') return nul ? null : new Date(); const d = v instanceof Date ? v : new Date(v); if (isNaN(d)) { bad('not a valid timestamp'); return null; } return d; }
    case 'g': return v == null || v === '' ? null : String(v).toLowerCase();
    default: throw new Error('unknown kind ' + kind);
  }
}

/** Postgres tables (arrays of row objects) -> { azTable: [rows] } for every Azure table, plus a list of problems found. */
export function transform(pgData) {
  const out = {}, problems = [];
  const put = (t, r) => (out[t] || (out[t] = [])).push(r);
  for (const spec of TABLES) {
    out[spec.az] = out[spec.az] || [];
    for (const src of pgData[spec.pg] || []) {
      const at = { table: spec.pg, id: src.id };
      const row = {};
      for (const [pg, az, kind, def] of spec.cols) row[az] = convert(kind, src[pg], def, { ...at, col: pg }, problems);
      put(spec.az, row);
      for (const c of spec.children || []) {
        out[c.az] = out[c.az] || [];
        const arr = Array.isArray(src[c.pg]) ? src[c.pg] : [];
        arr.forEach((val, pos) => {
          const r = { [c.owner]: String(src.id) };
          if (c.side) r.side = c.side;
          r.pos = pos;
          if (c.split) { const parts = String(val).split(c.split); if (parts.length !== 2 || !parts[0] || !parts[1]) problems.push({ ...at, col: c.pg, value: val, msg: `expected "a${c.split}b"` }); c.vals.forEach((v, i) => { r[v] = parts[i] || ''; }); }
          else r[c.vals[0]] = String(val);
          put(c.az, r);
        });
      }
    }
  }
  return { rows: out, problems };
}

// column kinds of every Azure table, used for typing parameters and for comparing values
export function columnKinds() {
  const m = {};
  for (const spec of TABLES) {
    m[spec.az] = Object.fromEntries(spec.cols.map(([, az, kind]) => [az, kind]));
    for (const c of spec.children || []) {
      const k = (m[c.az] = m[c.az] || {});
      k[c.owner] = 's'; if (c.side) k.side = 's'; k.pos = 'n'; for (const v of c.vals) k[v] = 's';
    }
  }
  return m;
}
export const azTables = () => { const seen = []; for (const s of TABLES) { seen.push(s.az); for (const c of s.children || []) if (!seen.includes(c.az)) seen.push(c.az); } return seen; };

/** Things that would make the load fail, found before writing anything: unknown columns, text longer than its column, bad dates. */
export function preflight(rows, problems, describe) {
  const errs = problems.map((p) => `${p.table} ${p.id}${p.col ? ' / ' + p.col : ''}: ${p.msg} (value: ${JSON.stringify(p.value)})`);
  if (describe) {
    for (const [t, list] of Object.entries(rows)) {
      const cols = describe[t];
      if (!cols) { errs.push(`Azure table dbo.${t} does not exist. Run azure-sql/01_schema.sql first.`); continue; }
      const sample = list[0] ? Object.keys(list[0]) : [];
      for (const c of sample) if (!cols[c]) errs.push(`dbo.${t}.${c} does not exist in the Azure schema.`);
      for (const r of list) for (const [c, v] of Object.entries(r)) {
        const meta = cols[c]; if (!meta || typeof v !== 'string' || !meta.maxLen || meta.maxLen < 0) continue;
        if (v.length > meta.maxLen) errs.push(`${t} ${r.id || r[Object.keys(r)[0]]} / ${c}: ${v.length} characters, the column holds ${meta.maxLen}`);
      }
    }
  }
  return errs;
}

/** az = { begin, commit, rollback, count(table), deleteAll(table), insertRows(table, kinds, rows) } */
export async function load(az, rows, { replace = false, log = () => {} } = {}) {
  const tables = azTables();
  if (!replace) for (const t of tables) { const n = await az.count(t); if (n > 0) throw new Error(`dbo.${t} already has ${n} rows. Use --replace to wipe the data tables and load again.`); }
  const kinds = columnKinds();
  await az.begin();
  try {
    if (replace) { for (const t of [...tables].reverse()) await az.deleteAll(t); log('old data removed'); }
    for (const spec of TABLES) {
      for (const t of [spec.az, ...(spec.children || []).map((c) => c.az).filter((x, i, a) => a.indexOf(x) === i)]) {
        const list = rows[t] || [];
        if (list.length) await az.insertRows(t, kinds[t], list);
        log(`${t}: ${list.length} rows`);
      }
    }
    await az.commit();
  } catch (e) { await az.rollback(); throw e; }
}

// ---- verify ---------------------------------------------------------------------------------------------------------
const norm = (kind, v) => {
  if (v == null) return null;
  const k = kindOf(kind);
  if (k === 'ts') return new Date(v).toISOString();
  if (k === 'g') return String(v).toLowerCase();
  if (k === 'dec' || k === 'n') return Number(v);
  if (k === 'b') return !!v;
  return String(v);
};
/** az = { selectAll(table), scalar(sql) }. Returns { ok, lines } */
export async function verify(az, pgData, { log = () => {} } = {}) {
  const { rows: want } = transform(pgData);
  const kinds = columnKinds();
  const lines = []; let ok = true;
  const fail = (m) => { ok = false; lines.push('  FAIL  ' + m); };
  for (const t of azTables()) {
    const have = await az.selectAll(t);
    const spec = TABLES.find((s) => s.az === t);
    const k = kinds[t];
    const idOf = (r) => spec ? spec.key.map((c) => r[c]).join('|') : [r[Object.keys(k)[0]], r.side ?? '', r.pos].join('|');
    const wantMap = new Map(want[t].map((r) => [idOf(r), r])), haveMap = new Map(have.map((r) => [idOf(r), r]));
    let diffs = 0; const examples = [];
    for (const [id, w] of wantMap) {
      const h = haveMap.get(id);
      if (!h) { diffs++; if (examples.length < 3) examples.push(`missing in Azure: ${id}`); continue; }
      for (const c of Object.keys(k)) if (JSON.stringify(norm(k[c], w[c])) !== JSON.stringify(norm(k[c], h[c]))) { diffs++; if (examples.length < 3) examples.push(`${id}.${c}: Postgres ${JSON.stringify(norm(k[c], w[c]))} vs Azure ${JSON.stringify(norm(k[c], h[c]))}`); break; }
    }
    for (const id of haveMap.keys()) if (!wantMap.has(id)) { diffs++; if (examples.length < 3) examples.push(`extra in Azure: ${id}`); }
    if (wantMap.size !== have.length || diffs) fail(`${t}: Postgres ${wantMap.size} rows, Azure ${have.length} rows, ${diffs} differences ${examples.join('; ')}`);
    else lines.push(`  ok    ${t}: ${have.length} rows identical`);
  }
  // independent check: rebuild every array from the child rows and compare with the original Postgres array (order included)
  for (const spec of TABLES) for (const c of spec.children || []) {
    const kids = await az.selectAll(c.az);
    const byOwner = new Map();
    for (const r of kids) { if (c.side && r.side !== c.side) continue; const key = r[c.owner]; (byOwner.get(key) || byOwner.set(key, []).get(key)).push(r); }
    let bad = 0;
    for (const src of pgData[spec.pg] || []) {
      const got = (byOwner.get(String(src.id)) || []).sort((a, b) => a.pos - b.pos).map((r) => c.split ? r[c.vals[0]] + c.split + r[c.vals[1]] : r[c.vals[0]]);
      const exp = Array.isArray(src[c.pg]) ? src[c.pg].map(String) : [];
      if (JSON.stringify(got) !== JSON.stringify(exp)) { bad++; if (bad <= 2) lines.push(`        ${spec.pg}.${c.pg} of ${src.id}: Postgres ${JSON.stringify(exp)} vs Azure ${JSON.stringify(got)}`); }
    }
    if (bad) fail(`${spec.pg}.${c.pg} (${c.az}${c.side ? ' side ' + c.side : ''}): ${bad} arrays differ`); else lines.push(`  ok    ${spec.pg}.${c.pg}: arrays rebuilt in the same order`);
  }
  // residency spot check
  const players = pgData.players || [];
  const res = (list) => list.filter((p) => p.is_jvt_resident !== false).length;
  const azP = await az.selectAll('players');
  if (res(players) !== azP.filter((p) => p.is_jvt_resident === true || p.is_jvt_resident === 1).length) fail('residency: JVT resident counts differ');
  else lines.push(`  ok    residency: ${res(players)} JVT residents, ${players.length - res(players)} Non-JVT`);
  // orphans (warnings: the Postgres arrays had no foreign keys, so old data may already contain them)
  if (az.scalar) for (const [label, q] of ORPHANS) { const n = await az.scalar(q); lines.push(n ? `  warn  ${n} rows: ${label}` : `  ok    no rows: ${label}`); }
  return { ok, lines };
}

export const PG_TABLES = TABLES.map((s) => s.pg);
