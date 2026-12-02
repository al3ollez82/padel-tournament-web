#!/usr/bin/env node
// Copies the JVT data from Supabase Postgres to Azure SQL.
//   node cli.mjs check              read Postgres only, show what would be copied and any bad data (no Azure needed)
//   node cli.mjs load               copy into EMPTY Azure tables, all in one transaction
//   node cli.mjs load --replace     wipe the Azure data tables first, then copy again (use for the re-sync before cutover)
//   node cli.mjs verify             compare Postgres and Azure, row by row, and list orphan rows
// Settings come from environment variables so no password is ever written in a file or typed into a chat:
//   PG_URL                   Supabase > Project Settings > Database > Connection string (URI)
//   AZURE_SQL_CONNECTION     Server=tcp:<server>.database.windows.net,1433;Database=<db>;User ID=<user>;Password=<pw>;Encrypt=true;
import pg from 'pg';
import sql from 'mssql';
import { transform, load, verify, preflight, azTables, PG_TABLES } from './migrate.mjs';

const [cmd = 'check', ...flags] = process.argv.slice(2);
const log = (m) => console.log(m);
const need = (k) => { if (!process.env[k]) { console.error(`Set ${k} first (see the top of cli.mjs).`); process.exit(2); } return process.env[k]; };

async function readPostgres() {
  const client = new pg.Client({ connectionString: need('PG_URL'), ssl: process.env.PG_SSL === 'off' ? false : { rejectUnauthorized: false } });
  await client.connect();
  const data = {};
  try { for (const t of PG_TABLES) { try { data[t] = (await client.query(`select * from public."${t}"`)).rows; } catch (e) { if (/does not exist/.test(e.message)) { data[t] = []; log(`  note  public."${t}" does not exist, treated as empty`); } else throw e; } } }
  finally { await client.end(); }
  return data;
}

const TYPES = { s: sql.NVarChar, n: sql.Int, b: sql.Bit, dec: sql.Decimal(10, 2), d: sql.NVarChar, t: sql.NVarChar, ts: sql.DateTime2(3), g: sql.UniqueIdentifier };
async function azure() {
  const pool = await sql.connect(need('AZURE_SQL_CONNECTION'));
  let tx = null;
  const req = () => (tx ? new sql.Request(tx) : pool.request());
  return {
    pool,
    async describe() {
      const r = await pool.request().query(`SELECT TABLE_NAME t, COLUMN_NAME c, CHARACTER_MAXIMUM_LENGTH l FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = 'dbo'`);
      const m = {}; for (const x of r.recordset) (m[x.t] || (m[x.t] = {}))[x.c] = { maxLen: x.l }; return m;
    },
    async begin() { tx = new sql.Transaction(pool); await tx.begin(); },
    async commit() { await tx.commit(); tx = null; },
    async rollback() { try { await tx.rollback(); } catch (_) { /* already rolled back */ } tx = null; },
    async count(t) { return (await req().query(`SELECT COUNT(*) n FROM dbo.[${t}]`)).recordset[0].n; },
    async deleteAll(t) { await req().query(`DELETE FROM dbo.[${t}]`); },
    async selectAll(t) { return (await req().query(`SELECT * FROM dbo.[${t}]`)).recordset; },
    async scalar(q) { const r = await req().query(q); return Object.values(r.recordset[0])[0]; },
    async insertRows(t, kinds, rows) {
      const cols = Object.keys(rows[0]);
      const per = Math.max(1, Math.min(1000, Math.floor(2000 / cols.length)));      // SQL Server allows 2100 parameters and 1000 rows per INSERT
      for (let i = 0; i < rows.length; i += per) {
        const part = rows.slice(i, i + per), r = req();
        const values = part.map((row, j) => '(' + cols.map((c, k) => { const name = `p${j}_${k}`; r.input(name, TYPES[String(kinds[c]).replace('?', '')], row[c]); return '@' + name; }).join(',') + ')').join(',');
        await r.query(`INSERT INTO dbo.[${t}] (${cols.map((c) => `[${c}]`).join(',')}) VALUES ${values}`);
      }
    },
  };
}

try {
  log('Reading Postgres ...');
  const data = await readPostgres();
  const { rows, problems } = transform(data);
  if (cmd === 'check' || cmd === 'load') {
    log('\nRows to copy:'); for (const t of azTables()) log(`  ${t.padEnd(26)} ${String(rows[t].length).padStart(6)}`);
  }
  if (cmd === 'check') {
    const errs = preflight(rows, problems, null);
    log(errs.length ? '\nProblems found:\n  ' + errs.join('\n  ') : '\nNo problems found. Safe to run: node cli.mjs load');
    process.exit(errs.length ? 1 : 0);
  }
  const az = await azure();
  if (cmd === 'load') {
    const errs = preflight(rows, problems, await az.describe());
    if (errs.length) { console.error('\nNothing was written. Fix these first:\n  ' + errs.join('\n  ')); process.exit(1); }
    await load(az, rows, { replace: flags.includes('--replace'), log });
    log('\nLoaded. Now run: node cli.mjs verify');
  } else if (cmd === 'verify') {
    const { ok, lines } = await verify(az, data);
    log('\n' + lines.join('\n')); log(ok ? '\nAll checks passed.' : '\nSome checks FAILED. Do not cut over.');
    process.exit(ok ? 0 : 1);
  } else { console.error('Unknown command. Use check, load or verify.'); process.exit(2); }
  await az.pool.close();
} catch (e) { console.error('\nStopped: ' + e.message); process.exit(1); }
