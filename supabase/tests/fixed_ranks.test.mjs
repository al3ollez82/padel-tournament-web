import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const here = path.dirname(fileURLToPath(import.meta.url));
const { PGlite } = await import(process.env.PGLITE || '@electric-sql/pglite');
const sql = (f) => readFileSync(path.join('/home/claude/padel-tournament-web/supabase', f), 'utf8');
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


const db = new PGlite(); await db.exec(MOCK);
for (const f of FILES) await db.exec(sql(f)); await db.exec(sql('35_rank_overrides.sql'));
let pl = '', tm = '', gt = '';
const names = [['Gaurav','Bhatt'],['Liam','Kane'],['Ahmed','Saleh'],['Namit','Gupta']];
for (let i = 1; i <= 36; i++) { const f = i <= 4 ? names[i-1][0] : 'F' + i, l = i <= 4 ? names[i-1][1] : 'L' + i; pl += `('x${i}','x${i}','${f}','${l}','player','H','S'),`; }
await db.exec(`insert into players (id,username,"firstName","lastName",role,"passwordHash",salt) values ${pl.slice(0,-1)}`);
await db.exec(`insert into tournaments (id,name,type,capacity,stage,"drawOption") values ('t1','Men 28 Nov','GROUP_STAGE',32,'GROUP','MAIN'),('t2','Other','GROUP_STAGE',32,'GROUP','MAIN')`);
for (let i = 0; i < 18; i++) tm += `('m${i}','t1','{x${2*i+1},x${2*i+2}}'),`;
await db.exec(`insert into teams (id,"tournamentId","playerIds") values ${tm.slice(0,-1)}`);
await db.exec(`insert into groups (id,"tournamentId",name,"teamIds") values ('g1','t1','A','{m0,m1,m2,m3,m4,m5,m6,m7,m8,m9,m10,m11,m12,m13,m14,m15,m16,m17}')`);
const script = sql('36_fixed_ranks_gaurav_ahmed.sql');
await db.exec(script);
const r = JSON.parse((await q(db, `select "rankOverrides" r from tournaments where id='t1'`))[0].r);
ok(r.m0 === 13 && r.m1 === 14 && Object.keys(r).length === 2, 'both teams fixed: ' + JSON.stringify(r));
ok((await q(db, `select "rankOverrides" r from tournaments where id='t2'`))[0].r === '', 'other tournament untouched');
await db.exec(script); ok(JSON.stringify(JSON.parse((await q(db, `select "rankOverrides" r from tournaments where id='t1'`))[0].r)) === JSON.stringify(r), 'safe to run twice');
// the same teams in a second tournament -> must ask for the name
await db.exec(`insert into teams (id,"tournamentId","playerIds") values ('z0','t2','{x1,x2}'),('z1','t2','{x3,x4}')`);
await throws(db.exec(script), /More than one tournament/, 'ambiguous tournament is refused');
await db.exec('rollback').catch(() => {});
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
