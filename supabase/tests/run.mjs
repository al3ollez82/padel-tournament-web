// Runs the Supabase SQL files against a real Postgres (PGlite = Postgres compiled to WASM) and checks them.
//   cd supabase/tests && npm i @electric-sql/pglite && node run.mjs
// It mocks only what Supabase provides itself: the auth schema, the roles, storage tables and the realtime publication.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const { PGlite } = await import(process.env.PGLITE || '@electric-sql/pglite');
const sql = (f) => readFileSync(path.join(here, '..', f), 'utf8');

let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.log('  FAIL  ' + msg); } };
async function throws(p, re, msg) {
  try { await p; fail++; console.log('  FAIL  (no error) ' + msg); }
  catch (e) { if (re.test(e.message)) pass++; else { fail++; console.log('  FAIL  ' + msg + ' -> got: ' + e.message); } }
}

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
const FILES = ['01_schema.sql', '03_functions.sql', '04_rls.sql', '05_indexes.sql', '06_storage_realtime.sql', '07_league_admin.sql', '11_americano_rounds.sql', '12_league_round_save.sql', '13_group_schedule.sql', '14_group_courts_theme.sql', '15_top2_draw.sql', '16_group_reset_load_rank.sql', '17_plate_select_partner.sql', '18_ranking_enrollment.sql', '19_email_partner.sql', '20_partner_views.sql', '21_waiting_requests_theme.sql', '22_autoenroll_uae_v2.sql', '23_history_visibility.sql', '24_cancelled_events.sql', '25_block_players.sql', '26_league_close_knockout.sql', '27_bracket_map.sql', '28_knockout_recorders.sql', '29_ranking_points_margin_games.sql', '30_knockout_formats.sql', '31_special_format.sql', '34_ranking_points_margin_avg.sql', '35_rank_overrides.sql', '37_test_players_approval.sql', '39_americano_ranking_matches_engine.sql', '40_theme_black_gold.sql', '41_theme_default_dark_light.sql', '42_whatsapp_notifications.sql', '43_social_media.sql', '44_social_campaigns.sql', '45_social_media_assets.sql', '46_social_posts_reels.sql', '47_social_stories.sql', '48_social_approvals.sql', '49_social_instagram.sql', '50_social_publish_render_audit.sql', '51_events.sql', '52_events_apply.sql', '53_event_groups.sql', '55_marketplace.sql', '56_theme_baseline.sql', '58_event_knockouts.sql', '59_event_set_points.sql', '60_data_protection.sql', '61_player_privacy_defaults.sql', '62_organizer_privacy_defaults.sql', '63_league_divisions_guests.sql'];

const U = { admin: '00000000-0000-0000-0000-0000000000a1', org: '00000000-0000-0000-0000-0000000000a2',
            p3: '00000000-0000-0000-0000-000000000003', p4: '00000000-0000-0000-0000-000000000004', p5: '00000000-0000-0000-0000-000000000005' };

async function as(db, who, fn) {            // run fn(db) as anon / a signed-in user, then go back to superuser
  await db.exec(who === 'anon' ? 'set role anon' : `select set_config('request.jwt.claim.sub', '${U[who]}', false); set role authenticated`);
  try { return await fn(db); } finally { await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false)`); }
}
const q = (db, s, p) => db.query(s, p).then((r) => r.rows);
/** 26dc: search_players is server-only since migration 61, so its rules are tested as the server, keeping the signed-in user's claim */
async function asServer(db, fn) { await db.exec('reset role'); try { return await fn(); } finally { await db.exec('set role authenticated'); } }

/** the 37 migration makes NEW accounts pending; the fixtures below are existing accounts, so they default to approved */
async function legacyDefaults(db) { await db.exec(`alter table public.players alter column is_approved set default true; alter table public.players alter column approval_status set default 'APPROVED'`); }

async function seed(db) {
  await db.exec(`
    insert into auth.users (id, email) values ('${U.admin}', 'admin@x'), ('${U.org}', 'org@x'), ('${U.p3}', 'p3@x'), ('${U.p4}', 'p4@x'), ('${U.p5}', 'p5@x');
    insert into players (id, username, "firstName", "lastName", phone, address, role, "passwordHash", salt, "authId") values
      ('p1', 'admin', 'Ada', 'Admin', '+971500000001', 'Dubai', 'admin', 'HASH1', 'S1', '${U.admin}'),
      ('p2', 'org',   'Omar', 'Organizer', '+971500000002', 'Dubai', 'organizer', 'HASH2', 'S2', '${U.org}'),
      ('p3', 'sam',   'Sam', 'Smith', '+971500000003', 'Marina', 'player', 'HASH3', 'S3', '${U.p3}'),
      ('p4', 'lee',   'Lee', 'Jones', '+971500000004', 'JLT', 'player', 'HASH4', 'S4', '${U.p4}'),
      ('p5', 'kim',   'Kim', 'Brown', '+971500000005', 'Downtown', 'player', 'HASH5', 'S5', '${U.p5}');
    insert into tournaments (id, name, type, capacity, stage, "drawOption") values
      ('t1', 'Open Cup', 'GROUP_STAGE', 1, 'REGISTRATION', 'MAIN'),
      ('t2', 'Americano Night', 'AMERICANO', 8, 'GROUP', 'MAIN'),
      ('t3', 'Knockout Cup', 'GROUP_STAGE', 8, 'KNOCKOUT', 'MAIN');
    update tournaments set "scoringMode" = 'POINTS', "scoringTarget" = 24 where id = 't2';
    insert into courts (id, name) values ('c1', 'Court 1');
    insert into teams (id, "tournamentId", "playerIds") values ('tm1', 't3', '{p3,p4}'), ('tm2', 't3', '{p5,p2}'), ('tmA', 't3', '{p1,p3}'), ('tmB', 't3', '{p4,p5}');
    insert into draws (id, "tournamentId", kind) values ('d1', 't3', 'MAIN');
    insert into matches (id, "tournamentId", stage, slot, "homeTeamId", "awayTeamId", draw, "nextMatchId", "nextSide") values
      ('sf1', 't3', 'SEMI', 0, 'tm1', 'tm2', 'MAIN', 'fin', 'home'),
      ('sf2', 't3', 'SEMI', 1, 'tmA', 'tmB', 'MAIN', 'fin', 'away'),
      ('fin', 't3', 'FINAL', 0, '', '', 'MAIN', '', '');
    insert into matches (id, "tournamentId", stage, "groupId", round, "homeTeamId", "awayTeamId") values ('am1', 't2', 'GROUP', '', 1, 'x', 'y');
    insert into alerts (id, audience, "userId", title) values
      ('a1', 'PLAYER', 'p3', 'for sam'), ('a2', 'PLAYER', 'p4', 'for lee'), ('a3', 'PLAYER', '', 'broadcast'), ('a4', 'ADMIN', '', 'admin only');
  `);
}

async function checks(db) {
  // ---- anon: public read of the competition, nothing private
  await as(db, 'anon', async () => {
    ok((await q(db, 'select id from tournaments')).length === 3, 'anon reads tournaments');
    ok((await q(db, 'select id from matches')).length === 4, 'anon reads matches');
    ok((await q(db, 'select id from groups')).length === 0 && (await q(db, 'select id from courts')).length === 1, 'anon reads groups + courts');
    await throws(db.query('select id from players'), /permission denied/, 'anon cannot read players');
    await throws(db.query('select * from alerts'), /permission denied/, 'anon cannot read alerts');
    await throws(db.query(`insert into courts (id, name) values ('cx', 'x')`), /permission denied/, 'anon cannot write');
  });

  // ---- v26av: pending, rejected and test players are hidden from other players; organizers and the owner see them
  await db.exec(`insert into players (id, username, "firstName", is_approved, approval_status, is_test_player) values ('px', 'pending1', 'Pending', false, 'PENDING', false), ('pt', 'tester', 'Tester', true, 'APPROVED', true)`);
  await as(db, 'p3', async () => {
    const names = (await q(db, 'select "firstName" from players')).map((r) => r.firstName);
    ok(!names.includes('Pending') && !names.includes('Tester') && names.length === 5, 'a player does not see pending or test players');
  });
  await as(db, 'org', async () => {
    const names = (await q(db, 'select "firstName" from players')).map((r) => r.firstName);
    ok(names.includes('Pending') && names.includes('Tester'), 'an organizer sees pending and test players');
    ok((await q(db, 'select count(*)::int c from "approvalLog"'))[0].c === 0, 'an organizer can read the approval log');
  });
  await db.exec(`insert into "approvalLog" (id, action, "playerId") values ('ap_t', 'APPROVED', 'p3')`);
  await as(db, 'p3', async () => { ok((await q(db, 'select * from "approvalLog"')).length === 0, 'a player sees no approval log rows'); });
  await db.exec(`delete from "approvalLog" where id = 'ap_t'`);
  // ---- v26bf: WhatsApp tables are server-only (the api function uses the service role); nobody reads them from a browser
  await db.exec(`insert into notification_queue (id, event, player_id, recipient, body) values ('nq_t', 'test', 'p3', '971500000003', 'x') on conflict (id) do nothing`);
  for (const who of ['anon', 'p3', 'admin']) {
    await as(db, who, async () => {
      for (const t of ['notification_queue', 'notification_audit', 'notification_prefs', 'notification_settings']) await throws(db.query(`select * from ${t}`), /permission denied/, who + ' cannot read ' + t);
      await throws(db.query(`insert into notification_prefs (player_id, whatsapp_enabled) values ('p3', false)`), /permission denied/, who + ' cannot write preferences directly');
    });
  }
  ok((await q(db, `select value from notification_settings where id = 'whatsapp'`))[0].value === '{"enabled":false}', 'WhatsApp sending starts switched off');
  await throws(db.query(`update notification_queue set status = 'LOST' where id = 'nq_t'`), /check/, 'queue status is checked');
  await db.exec(`insert into notification_audit (id, action) values ('na_t', 'SENT')`);
  await throws(db.query(`update notification_audit set action = 'X' where id = 'na_t'`), /append-only/, 'the audit trail cannot be edited');
  await db.exec(`delete from notification_audit where id = 'na_t'; delete from notification_queue where id = 'nq_t'`);
  await db.exec(`delete from players where id in ('px', 'pt')`);
  // ---- v26bl: Social Media Manager approvals: append-only, bound to the content fingerprint, closed to browsers
  await db.exec(`insert into smm_campaigns (id, kind, title) values ('cmp_t', 'COMMUNITY', 'T');
    insert into smm_posts (id, campaign_id, kind, content_hash) values ('pst_t', 'cmp_t', 'POST', 'h1')`);
  await throws(db.query(`update smm_posts set status = 'LIVE' where id = 'pst_t'`), /check/, 'post status is checked');
  await throws(db.query(`update smm_posts set status = 'PUBLISHING' where id = 'pst_t'`), /not approved/, 'nothing is published without an approval');
  await db.exec(`insert into smm_approvals (id, post_id, content_hash, decision) values ('apr_1', 'pst_t', 'h1', 'SUBMITTED'), ('apr_2', 'pst_t', 'h1', 'APPROVED')`);
  await throws(db.query(`update smm_approvals set decision = 'REJECTED' where id = 'apr_1'`), /append-only/, 'approval history cannot be edited');
  await throws(db.query(`delete from smm_approvals where id = 'apr_1'`), /append-only/, 'approval history cannot be deleted');
  await throws(db.query(`insert into smm_approvals (id, post_id, content_hash, decision) values ('apr_x', 'pst_t', 'h1', 'MAYBE')`), /check/, 'decisions are checked');
  await db.exec(`update smm_posts set content_hash = 'h2' where id = 'pst_t'`);
  await throws(db.query(`update smm_posts set status = 'PUBLISHING' where id = 'pst_t'`), /not approved/, 'content changed after approval cannot be published');
  await db.exec(`update smm_posts set content_hash = 'h1' where id = 'pst_t'`);
  ok((await db.query(`update smm_posts set status = 'PUBLISHING' where id = 'pst_t'`)).affectedRows === 1, 'approved content of the same fingerprint can move to publishing');
  await db.exec(`insert into smm_approvals (id, post_id, content_hash, decision) values ('apr_3', 'pst_t', 'h1', 'INVALIDATED')`);
  await throws(db.query(`update smm_posts set status = 'PUBLISHED' where id = 'pst_t'`), /not approved/, 'a later invalidation wins over an older approval');
  for (const who of ['anon', 'p3', 'admin']) await as(db, who, async () => { await throws(db.query('select * from smm_approvals'), /permission denied/, who + ' cannot read approvals'); });
  ok((await q(db, `select value from smm_settings where id = 'approval'`))[0].value === '{"selfApprove":true}', 'approving your own submission starts allowed');
  // ---- v26bm: Instagram account, sign-in states and the publish log are server-only; one account row
  for (const who of ['anon', 'p3', 'admin']) await as(db, who, async () => {
    for (const t of ['smm_instagram_account', 'smm_oauth_states', 'smm_publish_log']) await throws(db.query(`select * from ${t}`), /permission denied/, who + ' cannot read ' + t);
  });
  await throws(db.query(`insert into smm_instagram_account (id) values ('second')`), /check/, 'only one connected account');
  await throws(db.query(`insert into smm_publish_log (id, post_id, content_hash, kind, status) values ('pub_t', 'pst_t', 'h1', 'POST', 'MAYBE')`), /check/, 'publish status is checked');
  // ---- a player
  await as(db, 'p3', async () => {
    ok((await q(db, 'select "firstName" from players')).length === 5, 'player reads the player list');
    await throws(db.query('select "passwordHash" from players'), /permission denied/, 'passwordHash is hidden');
    await throws(db.query('select salt from players'), /permission denied/, 'salt is hidden');
    await throws(db.query('select phone from players'), /permission denied/, 'phone is hidden from other players');
    await throws(db.query('select * from players'), /permission denied/, 'select * is refused (list columns explicitly)');
    const mine = await q(db, 'select * from get_my_profile()');
    ok(mine.length === 1 && mine[0].id === 'p3' && mine[0].phone === '+971500000003', 'get_my_profile returns own full profile');
    ok((await q(db, 'select * from players_with_contact()')).length === 0, 'players_with_contact is empty for a player');
    ok((await db.query(`update players set email = 'sam@x.test' where id = 'p3'`)).affectedRows === 1, 'player updates own e-mail');
    ok((await db.query(`update players set email = 'hack@x.test' where id = 'p4'`)).affectedRows === 0, 'player cannot update someone else');
    // 26da (60_data_protection.sql A2): name, phone, address, gender, level and side are organizer-only, as in the app
    for (const col of ['"firstName"', '"lastName"', 'phone', 'address', 'gender', 'level', '"preferredSide"']) {
      await throws(db.query(`update players set ${col} = 'x' where id = 'p3'`), /permission denied/, 'player cannot change own ' + col + ' directly');
    }
    await throws(db.query(`update players set role = 'admin' where id = 'p3'`), /permission denied/, 'player cannot make themselves admin');
    await throws(db.query(`update players set "passwordHash" = 'x' where id = 'p3'`), /permission denied/, 'player cannot write passwordHash');
    await throws(db.query(`update players set "authId" = null where id = 'p3'`), /permission denied/, 'player cannot re-link authId');
    await throws(db.query(`select set_player_role('p3', 'admin')`), /Only an admin/, 'set_player_role refused for a player');
    const al = (await q(db, 'select id from alerts order by id')).map((r) => r.id);
    ok(al.join() === 'a1,a3', 'player sees own + broadcast alerts only, got ' + al.join());
    ok((await db.query(`update alerts set "isRead" = true where id = 'a2'`)).affectedRows === 0, 'player cannot touch someone else\'s alert');
    ok((await db.query(`update alerts set "isRead" = true where id = 'a1'`)).affectedRows === 1, 'player marks own alert read');
    await throws(db.query(`update alerts set title = 'x' where id = 'a1'`), /permission denied/, 'player cannot edit alert text');
    await throws(db.query(`insert into courts (id, name) values ('cx', 'x')`), /row-level security/, 'player cannot create courts');
    ok((await db.query(`update tournaments set name = 'x' where id = 't1'`)).affectedRows === 0, 'player cannot edit tournaments');
    await throws(db.query(`update matches set "homeScore" = 6 where id = 'sf1'`), /permission denied/, 'player cannot write scores directly');
    await throws(db.query(`select save_match_result('sf1', 6, 2)`), /Only organizers/, 'player cannot call save_match_result');
    await throws(db.query(`select * from search_players('sam')`), /permission denied/, '26dc: players cannot call search_players directly (it matches phone numbers)');
    await throws(db.query('select "photoUrl" from players'), /permission denied/, '26dc: picture links are hidden from direct reads');
    const s = await asServer(db, () => q(db, `select * from search_players('sam')`));
    ok(s.every((r) => r.id !== 'p3'), 'search skips the caller');
    await throws(asServer(db, () => db.query(`select * from search_players('ab')`)), /at least 3/, 'search needs 3 characters');
    const s2 = await asServer(db, () => q(db, `select * from search_players('lee')`));
    ok(s2.length === 1 && s2[0].id === 'p4' && s2[0].phone === '••• 004', 'search masks the phone: ' + JSON.stringify(s2[0]));
    ok(!('address' in s2[0]), 'search never returns the address');
    // storage
    ok((await db.query(`insert into storage.objects (bucket_id, name) values ('images', 'players/p3.jpg')`)).affectedRows === 1, 'player uploads own picture');
    await throws(db.query(`insert into storage.objects (bucket_id, name) values ('images', 'players/p4.jpg')`), /row-level security/, 'player cannot upload another player\'s picture');
    await throws(db.query(`insert into storage.objects (bucket_id, name) values ('images', 'tournaments/t1.jpg')`), /row-level security/, 'player cannot upload tournament pictures');
  });

  // ---- registration rules
  await as(db, 'p3', async () => {
    await db.query(`insert into teams (id, "tournamentId", "playerIds") values ('e1', 't1', '{p3}')`);
    ok((await q(db, `select "enrolledOn" from teams where id = 'e1'`))[0].enrolledOn !== '', 'enrolledOn is filled in by the trigger');
    await throws(db.query(`insert into teams (id, "tournamentId", "playerIds") values ('e2', 't1', '{p4}')`), /only enter yourself|row-level/, 'player cannot enter someone else');
    await throws(db.query(`insert into teams (id, "tournamentId", "playerIds") values ('e3', 't1', '{p3,p4}')`), /already entered/, 'a player cannot be in two teams');
    await throws(db.query(`insert into teams (id, "tournamentId", "playerIds") values ('e4', 't3', '{p3}')`), /row-level security|closed/, 'no entries after registration');
  });
  await as(db, 'p4', async () => {
    ok((await db.query(`update teams set "playerIds" = '{p3,p4}' where id = 'e1'`)).affectedRows === 1, 'a partner joins a waiting team');
  });
  await as(db, 'p5', async () => {
    await throws(db.query(`insert into teams (id, "tournamentId", "playerIds") values ('e5', 't1', '{p5,p2}')`), /full/, 'capacity is enforced');
    ok((await db.query(`delete from teams where id = 'e1'`)).affectedRows === 0, 'a stranger cannot delete a team');
  });
  await as(db, 'p3', async () => {
    ok((await db.query(`delete from teams where id = 'e1'`)).affectedRows === 1, 'a member can leave during registration');
  });

  // ---- v11: Tournament Type (Men / Ladies / Mix Double) and the gender rule
  {
    const cols = await q(db, `select column_name from information_schema.columns where table_name = 'tournaments' and column_name in ('category', 'leagueId')`);
    ok(cols.length === 2, 'tournaments have category and leagueId');
    ok((await q(db, `select category, "leagueId" from tournaments where id = 't1'`))[0].category === 'MIX', 'existing/default tournaments are Mix Double');
    await throws(db.query(`insert into tournaments (id, name, category) values ('tbad', 'Bad', 'KIDS')`), /category_chk|check/, 'category must be MEN, LADIES or MIX');
    ok((await q(db, `select count(*)::int as n from leagues`))[0].n === 0, 'the leagues table exists and is empty');
    await db.exec(`update players set gender = 'FEMALE' where id = 'p3'; update players set gender = 'MALE' where id = 'p4';
      insert into tournaments (id, name, type, capacity, stage, category) values ('gm', 'Men Cup', 'AMERICANO', 8, 'REGISTRATION', 'MEN'), ('gl', 'Ladies Cup', 'AMERICANO', 8, 'REGISTRATION', 'LADIES'), ('gx', 'Mix Cup', 'AMERICANO', 8, 'REGISTRATION', 'MIX');`);
    const MSG = /Depends on your gender you can't enroll in this tournament\. Please enroll in your category tournament\./;
    await as(db, 'p3', async () => {
      await throws(db.query(`insert into teams (id, "tournamentId", "playerIds") values ('g1', 'gm', '{p3}')`), MSG, 'a woman cannot enter a Men tournament (exact message)');
      ok((await db.query(`insert into teams (id, "tournamentId", "playerIds") values ('g2', 'gl', '{p3}')`)).affectedRows === 1, 'a woman can enter Ladies');
      ok((await db.query(`insert into teams (id, "tournamentId", "playerIds") values ('g3', 'gx', '{p3}')`)).affectedRows === 1, 'a woman can enter Mix Double');
      ok((await asServer(db, () => q(db, `select id from search_players('Lee', 'gl')`))).length === 0, 'partner search hides players who do not fit the category');
      ok((await asServer(db, () => q(db, `select id from search_players('Lee', 'gx')`))).length === 1, 'partner search still lists them for Mix Double');
    });
    await as(db, 'p4', async () => {
      await throws(db.query(`insert into teams (id, "tournamentId", "playerIds") values ('g4', 'gl', '{p4}')`), MSG, 'a man cannot enter a Ladies tournament (exact message)');
      ok((await db.query(`insert into teams (id, "tournamentId", "playerIds") values ('g5', 'gm', '{p4}')`)).affectedRows === 1, 'a man can enter Men');
      ok((await db.query(`insert into teams (id, "tournamentId", "playerIds") values ('g6', 'gx', '{p4}')`)).affectedRows === 1, 'a man can enter Mix Double');
    });
    await as(db, 'org', async () => {
      ok((await db.query(`insert into teams (id, "tournamentId", "playerIds") values ('g7', 'gl', '{p4}')`)).affectedRows === 1, 'an organizer may still place any player');
      ok((await db.query(`update tournaments set category = 'MIX', "leagueId" = 'lg' where id = 'gl'`)).affectedRows === 1, 'organizers edit the Tournament Type');
      await throws(db.query(`insert into leagues (id, name, season) values ('lg', 'Winter League', '2026')`), /row-level security|permission/, 'leagues are written by the api only, not from the browser, even by organizers');
    });
    // the api (service role) writes league data
    await db.exec(`insert into leagues (id, name, season) values ('lg', 'Winter League', '2026')`);
    await as(db, 'p3', async () => {
      ok((await q(db, `select id from leagues`)).length === 0, 'players cannot read league tables directly (the api applies the visibility rules)');
      await throws(db.query(`insert into leagues (id, name) values ('lx', 'Mine')`), /row-level security|permission/, 'players cannot create leagues');
      ok((await db.query(`update tournaments set category = 'MEN' where id = 'gx'`)).affectedRows === 0, 'players cannot change the Tournament Type');
    });
    await as(db, 'org', async () => { ok((await q(db, `select id from leagues`)).length === 1, 'organizers read leagues'); });
    // ---- v12: League module tables
    {
      const t = await q(db, `select table_name from information_schema.tables where table_schema = 'public' and table_name like 'league%' order by 1`);
      ok(t.map((r) => r.table_name).join() === 'leagueAudit,leagueDivisions,leagueEntries,leagueGuests,leagueMatches,leagueMembers,leagueRankings,leagueWeeks,leagues', 'all league tables exist');
      await db.exec(`update leagues set gender = 'FEMALE', "startDate" = '2026-10-05', weeks = 9, "totalGames" = 5, weekday = 1, "startTime" = '18:00', "endTime" = '22:30', "courtIds" = '{c1,c2}' where id = 'lg';
        insert into "leagueDivisions" (id, "leagueId", name, number, "startTime", "endTime") values ('ld1', 'lg', 'Div 1', 1, '21:00', '22:30');
        insert into "leagueWeeks" (id, "leagueId", "divisionId", "weekNo", date, status, "totalGames") values ('lw1', 'lg', 'ld1', 1, '2026-10-05', 'OPEN', 5);
        insert into "leagueMembers" (id, "leagueId", "divisionId", "playerId", kind) values ('lm1', 'lg', 'ld1', 'p3', 'MEMBER'), ('lm2', 'lg', '', 'p4', 'REPLACEMENT');
        insert into "leagueEntries" (id, "leagueId", "divisionId", "weekId", "playerId", confirmed, "replacementId") values ('le1', 'lg', 'ld1', 'lw1', 'p3', 'NO', 'p4');
        insert into "leagueMatches" (id, "leagueId", "divisionId", "weekId", "weekNo", round, slot, "courtId", "homePlayerIds", "awayPlayerIds", "homeScore", "awayScore") values ('lmt1', 'lg', 'ld1', 'lw1', 1, 1, 0, 'c1', '{p3,p4}', '{p1,p2}', 3, 2);
        insert into "leagueRankings" (id, "leagueId", "divisionId", "weekId", "weekNo", "playerId", position, "weekPosition", played, wins) values ('lr_lw1_p3', 'lg', 'ld1', 'lw1', 1, 'p3', 1, 1, 1, 1);`);
      await throws(db.query(`insert into "leagueEntries" (id, "leagueId", "divisionId", "weekId", "playerId", confirmed) values ('lex', 'lg', 'ld1', 'lw1', 'p1', 'MAYBE')`), /check/, 'confirmed is Yes, No or empty');
      await throws(db.query(`update "leagueWeeks" set status = 'DONE' where id = 'lw1'`), /check/, 'week status is validated');
      await throws(db.query(`update leagues set gender = 'ALL' where id = 'lg'`), /check/, 'league gender is MIXED or FEMALE');
      await as(db, 'org', async () => { for (const tb of ['"leagueDivisions"', '"leagueMembers"', '"leagueWeeks"', '"leagueEntries"', '"leagueMatches"', '"leagueRankings"']) ok((await q(db, `select id from ${tb}`)).length >= 1, 'organizers read ' + tb); });
      await as(db, 'p3', async () => {
        for (const tb of ['"leagueDivisions"', '"leagueMembers"', '"leagueWeeks"', '"leagueEntries"', '"leagueMatches"', '"leagueRankings"']) {
          ok((await q(db, `select id from ${tb}`)).length === 0, 'a player cannot read ' + tb + ' directly');
          await throws(db.query(`delete from ${tb}`), /permission|row-level/, 'a player cannot write ' + tb);
        }
      });
      await db.exec(`delete from leagues where id = 'lg'`);
      ok((await q(db, `select count(*)::int as n from "leagueMatches"`))[0].n === 0, 'deleting a league removes its divisions, weeks, entries, matches and rankings');
      await db.exec(`insert into leagues (id, name, season) values ('lg', 'Winter League', '2026')`);
    }
    await db.exec(`delete from teams where "tournamentId" in ('gm','gl','gx'); delete from tournaments where id in ('gm','gl','gx'); delete from leagues; update players set gender = '' where id in ('p3','p4');`);
  }

  // ---- organizer
  await as(db, 'org', async () => {
    ok((await q(db, 'select * from players_with_contact()')).length === 5, 'organizer reads contact list');
    ok((await q(db, 'select id from alerts where audience = \'ADMIN\'')).length === 1, 'organizer sees ADMIN alerts');
    await db.query(`insert into courts (id, name) values ('c2', 'Court 2')`);
    await db.query(`update matches set "courtId" = 'c1', date = '2026-10-12', time = '18:00' where id = 'sf1'`);
    await throws(db.query(`update matches set status = 'FINISHED' where id = 'sf1'`), /permission denied/, 'organizer cannot bypass the result RPC');
    await throws(db.query(`select set_player_role('p3', 'organizer')`), /Only an admin/, 'organizer cannot change roles');
    ok((await db.query(`delete from players where id = 'p5'`)).affectedRows === 0, 'organizer cannot delete players');
    // match results
    await throws(db.query(`select save_match_result('fin', 6, 3)`), /Both sides must be known/, 'final needs both teams');
    await throws(db.query(`select save_match_result('sf1', 4, 4)`), /needs a winner/, 'knockout tie refused');
    await throws(db.query(`select save_match_result('sf1', -1, 4)`), /negative/, 'negative score refused');
    await throws(db.query(`select save_match_result('nope', 1, 0)`), /not found/, 'unknown match');
    let r = (await q(db, `select * from save_match_result('sf1', 3, 1, false)`))[0];
    ok(r.status === 'LIVE' && r.homeScore === 3, 'live score saved');
    r = (await q(db, `select * from save_match_result('sf1', 6, 2)`))[0];
    ok(r.status === 'FINISHED' && r.homeScore === 6 && r.awayScore === 2, 'result saved');
    ok((await q(db, `select "homeTeamId" from matches where id = 'fin'`))[0].homeTeamId === 'tm1', 'winner advanced to the final (home side)');
    await throws(db.query(`select save_match_result('sf1', 6, 2, false)`), /finished/, 'cannot send a live score to a finished match');
    await db.query(`select save_match_result('sf1', 2, 6)`);
    ok((await q(db, `select "homeTeamId" from matches where id = 'fin'`))[0].homeTeamId === 'tm2', 'a corrected result moves the other winner up');
    await db.query(`select save_match_result('sf2', 6, 1)`);
    ok((await q(db, `select "awayTeamId" from matches where id = 'fin'`))[0].awayTeamId === 'tmA', 'second winner takes the away side');
    await db.query(`select save_match_result('fin', 1, 0, false)`);
    await throws(db.query(`select save_match_result('sf2', 1, 6)`), /next round has already started/, 'result locked once the next round started');
    ok((await q(db, `select stage, status from tournaments where id = 't3'`))[0].stage === 'KNOCKOUT', 'not closed before the final ends');
    await db.query(`select save_match_result('fin', 6, 4)`);
    const t = (await q(db, `select * from tournaments where id = 't3'`))[0];
    ok(t.stage === 'FINISHED' && t.status === 'closed' && t.isActive === false && t.closedAt !== '', 'tournament auto-closed after the final');
    const d = (await q(db, `select * from draws where id = 'd1'`))[0];
    ok(d.championId === 'tm2' && d.status === 'FINISHED', 'draw champion stored: ' + d.championId);
    await throws(db.query(`select save_match_result('fin', 0, 6)`), /closed/, 'closed tournament is read-only (RPC)');
    ok((await db.query(`update tournaments set name = 'Changed' where id = 't3'`)).affectedRows === 0, 'organizer cannot edit a closed tournament');
    ok((await db.query(`update matches set time = '10:00' where id = 'fin'`)).affectedRows === 0, 'organizer cannot edit closed matches');
    ok((await db.query(`delete from teams where id = 'tm1'`)).affectedRows === 0, 'organizer cannot delete closed teams');
    // americano
    await throws(db.query(`select save_match_result('am1', 20, 10)`), /more than 24 points/, 'americano: too many points');
    await throws(db.query(`select save_match_result('am1', 14, 8)`), /24 points in total/, 'americano: must add up to the target');
    const a = (await q(db, `select * from save_match_result('am1', 14, 10)`))[0];
    ok(a.status === 'FINISHED', 'americano result saved');
    ok((await q(db, `select stage from tournaments where id = 't2'`))[0].stage === 'GROUP', 'americano stays open (draws come later)');
  });

  // ---- admin
  await as(db, 'admin', async () => {
    ok((await db.query(`update tournaments set name = 'Fixed by admin' where id = 't3'`)).affectedRows === 1, 'admin may still edit a closed tournament');
    await db.query(`select set_player_role('p3', 'organizer')`);
    ok((await q(db, `select role from players where id = 'p3'`))[0].role === 'organizer', 'admin changes a role');
    await db.query(`select set_player_role('p3', 'player')`);
    await throws(db.query(`select set_player_role('p1', 'player')`), /at least one admin/, 'the last admin cannot be demoted');
    await throws(db.query(`select set_player_role('p3', 'boss')`), /Unknown role/, 'unknown role');
    ok((await db.query(`update players set email = 'p4@x.test' where id = 'p4'`)).affectedRows === 1, 'admin updates any player e-mail directly');
    await throws(db.query(`update players set "lastName" = 'Renamed' where id = 'p4'`), /permission denied/, '26da: names change only through the api (user/edit), also for admins');
    await throws(db.query(`update players set role = 'admin' where id = 'p4'`), /permission denied/, 'role is only changed through the RPC');
    await throws(db.query(`insert into players (id, username, "firstName") values ('p9', 'walkin', 'Walk')`), /permission denied/, '26da: accounts are created by the api only');
    await db.exec(`reset role`); await db.query(`insert into players (id, username, "firstName") values ('p9', 'walkin', 'Walk')`);
    await db.exec(`set role authenticated`);
    ok((await db.query(`delete from players where id = 'p9'`)).affectedRows === 1, 'admin deletes players');
  });

  // ---- indexes, realtime, view
  const idx = (await q(db, `select indexname from pg_indexes where schemaname = 'public'`)).map((r) => r.indexname);
  for (const n of ['teams_tournament_idx', 'groups_tournament_idx', 'matches_tournament_idx', 'matches_group_idx', 'teams_players_gin', 'groups_teams_gin', 'groups_players_gin', 'alerts_match_idx', 'matches_home_team_idx'])
    ok(idx.includes(n), 'index exists: ' + n);
  const pub = (await q(db, `select tablename from pg_publication_tables where pubname = 'supabase_realtime'`)).map((r) => r.tablename);
  ok(['matches', 'alerts', 'tournaments'].every((t) => pub.includes(t)), 'realtime publication has matches, alerts, tournaments');
  ok((await q(db, `select count(*)::int c from pairs`))[0].c === 4, 'pairs view lists 2-player teams');
  // GIN index is used for array containment
  await db.exec('set enable_seqscan = off');
  const plan = (await q(db, `explain select * from teams where "playerIds" @> array['p3']`)).map((r) => Object.values(r)[0]).join('\n');
  ok(/teams_players_gin/.test(plan), 'GIN index serves playerIds @> lookups');
  await db.exec('reset enable_seqscan');
  // re-running everything is harmless
  for (const f of FILES.filter((x) => x !== '01_schema.sql')) await db.exec(sql(f)); await legacyDefaults(db);
  ok(true, 'files re-run without errors');
}

console.log('== fresh install (01 -> 03 -> 04 -> 05 -> 06)');
{
  const db = new PGlite();
  await db.exec(MOCK);
  for (const f of FILES) await db.exec(sql(f)); await legacyDefaults(db);
  await seed(db);
  await checks(db);
}

console.log('== upgrade of hand-made, all-text tables (02 -> 01 -> 03 -> 04 -> 05 -> 06)');
{
  const db = new PGlite();
  await db.exec(MOCK);
  const T = (name, cols) => `create table public."${name}" (${cols.map((c) => `"${c}" text`).join(', ')});`;
  await db.exec([
    T('Players', 'id username firstName lastName gender level phone address joinedOn passwordHash salt role preferredSide'.split(' ')),
    T('Tournaments', 'id name level date location fixedPairs capacity isActive fees stage type scoringMode scoringTarget'.split(' ')),
    T('Teams', 'id tournamentId playerIds enrolledOn'.split(' ')),
    T('Groups', 'id tournamentId name teamIds playerIds capacity'.split(' ')),
    T('Matches', 'id tournamentId stage groupId slot homeTeamId awayTeamId date time courtId homeScore awayScore round homePlayerIds awayPlayerIds status'.split(' ')),
    T('Courts', 'id name surface isActive'.split(' ')),
    T('Media', 'id tournamentId uri caption stage date courtId uploadedAt'.split(' ')),
    T('Alerts', 'id audience userId kind title body at isRead tournamentId matchId'.split(' ')),
    `insert into "Players" (id, username, "firstName", role) values ('p1', 'ada', 'Ada', 'admin'), ('p3', 'sam', 'Sam', 'player');
     insert into "Tournaments" (id, name, "fixedPairs", capacity, "isActive", fees, stage, type, "scoringTarget") values
       ('t1', 'Cup', 'FALSE', '16', 'TRUE', '150', 'REGISTRATION', 'GROUP_STAGE', ''), ('t9', 'Old', 'false', '8', 'false', '0', 'FINISHED', 'GROUP_STAGE', '');
     insert into "Teams" (id, "tournamentId", "playerIds", "enrolledOn") values ('tm1', 't1', 'p1,p3', '2026-01-01');
     insert into "Groups" (id, "tournamentId", name, "teamIds", "playerIds", capacity) values ('g1', 't1', 'Group A', 'tm1', 'p1, p3', '4');
     insert into "Matches" (id, "tournamentId", stage, "groupId", slot, "homeScore", "awayScore", round, "homePlayerIds", status) values ('m1', 't1', 'GROUP', 'g1', '0', '', '', '1', 'p1,p3', 'NOT_STARTED');
     insert into "Courts" (id, name, "isActive") values ('c1', 'Court 1', 'TRUE');
     insert into "Alerts" (id, audience, "isRead") values ('a1', 'PLAYER', 'FALSE');`,
  ].join('\n'));
  await db.exec(sql('02_upgrade_existing.sql'));
  await db.exec(sql('02_upgrade_existing.sql'));            // idempotent
  for (const f of FILES) await db.exec(sql(f)); await legacyDefaults(db);
  const r = (s) => q(db, s);
  ok((await r(`select "playerIds" from teams`))[0].playerIds.join() === 'p1,p3', 'CSV list became text[]');
  ok((await r(`select "playerIds" from groups`))[0].playerIds.join() === 'p1,p3', 'CSV list with spaces became text[]');
  const t = (await r(`select * from tournaments where id = 't1'`))[0];
  ok(t.fixedPairs === false && t.isActive === true && t.capacity === 16 && Number(t.fees) === 150 && t.scoringTarget === 0, 'tournament types converted');
  const m = (await r(`select * from matches`))[0];
  ok(m.homeScore === null && m.round === 1 && m.slot === 0 && m.draw === '' && m.nextMatchId === '', 'match: empty score -> null, defaults filled');
  ok((await r(`select status, "isActive" from tournaments where id = 't9'`))[0].status === 'closed', 'finished tournaments are marked closed');
  ok((await r(`select "isRead" from alerts`))[0].isRead === false, 'alert boolean converted');
  ok((await r(`select address from players where id = 'p1'`))[0].address === '', 'NULL text became empty string');
  ok((await r(`select count(*)::int c from information_schema.tables where table_schema = 'public' and table_name in ('Players','Tournaments')`))[0].c === 0, 'tables were renamed to lower case');
  ok((await r(`select relrowsecurity from pg_class where relname = 'players'`))[0].relrowsecurity === true, 'RLS enabled after upgrade');
  await db.exec(`insert into auth.users (id, email) values ('${U.p3}', 'x'); update players set "authId" = '${U.p3}' where id = 'p3'`);
  await as(db, 'p3', async () => { ok((await q(db, 'select * from get_my_profile()'))[0].id === 'p3', 'RLS works on upgraded tables'); });
}

console.log('== upgrade of tables that ALREADY have real types (integer, boolean, bigint ids, varchar)');
{
  const db = new PGlite();
  await db.exec(MOCK);
  await db.exec(`
    create table "Players" (id varchar primary key, username varchar, "firstName" varchar, "lastName" varchar, gender varchar, level varchar, phone varchar, address varchar, "joinedOn" varchar, "passwordHash" varchar, salt varchar, role varchar, "preferredSide" varchar);
    create table "Tournaments" (id bigint generated always as identity primary key, name varchar, level varchar, date date, location varchar, "fixedPairs" boolean, capacity integer, "isActive" boolean, fees double precision, stage varchar, type varchar, "scoringMode" varchar, "scoringTarget" integer);
    create table "Teams" (id bigint primary key, "tournamentId" bigint references "Tournaments"(id), "playerIds" varchar, "enrolledOn" varchar);
    create table "Groups" (id bigint primary key, "tournamentId" bigint, name varchar, "teamIds" text[], "playerIds" text[], capacity smallint);
    create table "Matches" (id bigint primary key, "tournamentId" bigint, stage varchar, "groupId" bigint, slot integer, "homeTeamId" bigint, "awayTeamId" bigint, date varchar, time varchar, "courtId" bigint, "homeScore" bigint, "awayScore" bigint, round integer, "homePlayerIds" varchar, "awayPlayerIds" varchar, status varchar);
    create table "Courts" (id bigint primary key, name varchar, surface varchar, "isActive" boolean);
    create table "Media" (id bigint primary key, "tournamentId" bigint, uri varchar, caption varchar, stage varchar, date varchar, "courtId" bigint, "uploadedAt" varchar);
    create table "Alerts" (id bigint primary key, audience varchar, "userId" varchar, kind varchar, title varchar, body varchar, at varchar, "isRead" boolean, "tournamentId" bigint, "matchId" bigint);
    insert into "Players" (id, username, "firstName", role) values ('p1', 'ada', 'Ada', 'admin');
    insert into "Tournaments" (name, "fixedPairs", capacity, "isActive", fees, stage, type, "scoringTarget") overriding system value values ('Cup', false, 16, true, 150.5, 'REGISTRATION', 'GROUP_STAGE', 0);
    insert into "Teams" (id, "tournamentId", "playerIds") values (7, 1, 'p1,p3');
    insert into "Matches" (id, "tournamentId", stage, "groupId", slot, "homeScore", round, "homePlayerIds", status) values (9, 1, 'GROUP', 4, 0, 5, 1, 'p1,p3', 'LIVE');
    insert into "Alerts" (id, audience, "isRead", "matchId") values (1, 'PLAYER', false, 9);
  `);
  await db.exec(sql('02_upgrade_existing.sql'));
  await db.exec(sql('02_upgrade_existing.sql'));
  for (const f of FILES) await db.exec(sql(f)); await legacyDefaults(db);
  const r = (s) => q(db, s);
  ok((await r(`select id, "playerIds" from teams`))[0].id === '7', 'bigint id became text');
  ok((await r(`select "tournamentId" from teams`))[0].tournamentId === '1', 'bigint foreign key became text');
  ok((await r(`select "playerIds" from teams`))[0].playerIds.join() === 'p1,p3', 'varchar list became text[]');
  const m = (await r(`select * from matches`))[0];
  ok(m.homeScore === 5 && m.awayScore === null && m.groupId === '4' && m.homePlayerIds.join() === 'p1,p3', 'bigint scores and ids converted');
  const t = (await r(`select * from tournaments`))[0];
  ok(t.capacity === 16 && Number(t.fees) === 150.5 && t.fixedPairs === false, 'typed tournament columns kept');
  ok((await r(`select count(*)::int c from pg_constraint where conname = 'teams_tournament_fk'`))[0].c === 1, 'our foreign key replaced yours');
  ok(typeof t.date === 'string' || t.date === '', 'a real date column became text');
  ok((await r(`select "isRead", "matchId" from alerts`))[0].matchId === '9', 'alert ids converted');
}

// ---- v26y: partner views
{
  const db = new PGlite();
  await db.exec(MOCK);
  for (const f of FILES) await db.exec(sql(f)); await legacyDefaults(db);
  await q(db, `insert into tournaments (id, name, type) values ('t1', 'T', 'GROUP_STAGE')`);
  await q(db, `update tournaments set "partnerRequests" = array['p1>p2>PENDING>2026-11-08T10:00:00Z','p3>p2>APPROVED>2026-11-08T11:00:00.000Z','bad'] where id = 't1'`);
  await q(db, `insert into teams (id, "tournamentId", "playerIds") values ('tm1', 't1', array['p3','p2']), ('tm2', 't1', array['p1'])`);
  const rq = await q(db, `select * from partner_requests order by sender_id`);
  ok(rq.length === 2 && rq[0].sender_id === 'p1' && rq[0].receiver_id === 'p2' && rq[0].status === 'pending' && rq[1].status === 'approved', 'partner_requests view: columns and lower-case status, bad entries ignored');
  ok(rq[0].timestamp instanceof Date || typeof rq[0].timestamp === 'string', 'partner_requests view: timestamp');
  const ps = await q(db, `select player_id, partner_status, partner_id from player_partner_status order by player_id`);
  ok(ps.length === 3 && ps.find((x) => x.player_id === 'p1').partner_status === 'none' && ps.find((x) => x.player_id === 'p2').partner_status === 'confirmed' && ps.find((x) => x.player_id === 'p2').partner_id === 'p3', 'player_partner_status view: none vs confirmed');
}


// ---- 26br: Events module core (51_events.sql)
{
  const db = new PGlite();
  await db.exec(MOCK);
  for (const f of FILES) await db.exec(sql(f)); await legacyDefaults(db);
  await db.exec(sql('51_events.sql'));      // safe to run twice
  await seed(db);
  const r = (s, p) => q(db, s, p);
  const cols = (await r(`select column_name from information_schema.columns where table_name = 'tournaments' and column_name in ('eventId', 'isDraft')`)).map((x) => x.column_name).sort();
  ok(cols.join() === 'eventId,isDraft', 'tournaments gain eventId and isDraft');
  ok((await r(`select count(*)::int n from tournaments where "isDraft"`))[0].n === 0, 'existing tournaments are not drafts');
  const tables = ['events', 'event_players', 'event_squads', 'event_match_meta', 'event_imports', 'event_staff', 'event_access', 'event_updates', 'event_audit'];
  for (const t of tables) await throws(as(db, 'p3', (d) => d.query(`select * from ${t}`)), /permission denied/, t + ': players cannot read it');
  await throws(as(db, 'admin', (d) => d.query(`select * from events`)), /permission denied/, 'events: even an admin browser session cannot read it (server only)');

  const P = (o) => JSON.stringify(Object.assign({ commitKey: 'ck1', actorId: 'u_admin', actorRole: 'admin',
    event: { id: 'ev1', name: 'Friday Night Padel', format: 'TOURNAMENT', category: 'MIXED', event_date: '2027-01-08', start_time: '19:00', venue: 'JVT' },
    tournament: { id: 'tev1', name: 'Friday Night Padel', type: 'GROUP_STAGE', date: '2027-01-08', category: 'MIX', fixedPairs: true, enrollmentType: 'TEAM' },
    teams: [{ id: 'etm1', playerIds: ['p3', 'p4'] }, { id: 'etm2', playerIds: ['p5', 'p1'] }],
    groups: [{ id: 'eg1', name: 'Group A', teamIds: ['etm1', 'etm2'] }],
    matches: [{ id: 'em1', stage: 'GROUP', groupId: 'eg1', homeTeamId: 'etm1', awayTeamId: 'etm2', date: '2027-01-08', time: '19:30', courtId: 'c1', homePlayerIds: [], awayPlayerIds: [] }],
    matchMeta: [{ match_id: 'em1', match_no: '1', end_time: '20:15' }],
    players: [{ id: 'ep1', player_id: 'p3', source_name: 'Sara A.', match_kind: 'MATCHED', group_name: 'Group A', team_id: 'etm1', ranking: '1' },
              { id: 'ep2', player_id: null, source_name: 'Unknown Guy', status: 'UNRESOLVED' }],
    audit: [{ action: 'EVENT_CREATED', detail: { via: 'test' } }] }, o || {}));
  const res = (await r(`select public.events_commit($1::jsonb) j`, [P()]))[0].j;
  ok(res.ok && !res.duplicate && res.eventId === 'ev1', 'events_commit creates the event');
  const ev = (await r(`select * from events where id = 'ev1'`))[0];
  ok(ev.status === 'DRAFT' && /^EV-\d{4}$/.test(ev.code) && ev.tournament_id === 'tev1' && ev.created_by === 'u_admin', 'event: DRAFT, Event ID generated, linked to its tournament');
  const t = (await r(`select * from tournaments where id = 'tev1'`))[0];
  ok(t.isDraft === true && t.eventId === 'ev1', 'backing tournament starts as a hidden draft that points back');
  ok((await r(`select "playerIds" from teams where id = 'etm1'`))[0].playerIds.join() === 'p3,p4', 'teams written with their players');
  ok((await r(`select "teamIds" from groups where id = 'eg1'`))[0].teamIds.length === 2 && (await r(`select "courtId", time from matches where id = 'em1'`))[0].time === '19:30', 'groups and matches written');
  ok((await r(`select count(*)::int n from event_players where event_id = 'ev1'`))[0].n === 2 && (await r(`select status from event_players where id = 'ep2'`))[0].status === 'UNRESOLVED', 'enrolment and unresolved names written');
  ok((await r(`select action from event_audit where event_id = 'ev1'`))[0].action === 'EVENT_CREATED', 'audit row written');
  const again = (await r(`select public.events_commit($1::jsonb) j`, [P({ event: { id: 'ev1b', name: 'X' } })]))[0].j;
  ok(again.ok && again.duplicate && again.eventId === 'ev1' && (await r(`select count(*)::int n from events`))[0].n === 1, 'the same commitKey twice creates nothing new');
  await throws(r(`select public.events_commit($1::jsonb)`, [P({ commitKey: 'ck2', event: { id: 'ev2', name: 'Bad' }, tournament: { id: 'tev2', name: 'Bad' }, matches: [{ id: 'em1', groupId: 'x' }], teams: [], groups: [], matchMeta: [], players: [] })]), /duplicate key/, 'a failing row rolls the whole event back');
  ok((await r(`select count(*)::int n from events where id = 'ev2'`))[0].n === 0 && (await r(`select count(*)::int n from tournaments where id = 'tev2'`))[0].n === 0, 'nothing of the failed event is left');
  await throws(r(`select public.events_commit($1::jsonb)`, [P({ commitKey: 'ck3', event: { id: 'ev3', name: 'Dup', status: 'PUBLISHED' }, tournament: null, players: [{ id: 'ep3', player_id: 'p3' }, { id: 'ep4', player_id: 'p3' }] })]), /duplicate key/, 'the same player twice in one event is refused');

  // imports: only a READY import with an unchanged draft can be applied, and only once
  await r(`insert into event_imports (id, draft_hash) values ('im1', 'h1')`);
  await throws(r(`select public.events_commit($1::jsonb)`, [P({ commitKey: 'ck4', importId: 'im1', draftHash: 'old', event: { id: 'ev4', name: 'I' }, tournament: null, players: [], matchMeta: [] })]), /preview changed/, 'a changed draft is refused');
  const ri = (await r(`select public.events_commit($1::jsonb) j`, [P({ commitKey: 'ck5', importId: 'im1', draftHash: 'h1', event: { id: 'ev5', name: 'I' }, tournament: null, players: [], matchMeta: [] })]))[0].j;
  const im = (await r(`select status, event_id from event_imports where id = 'im1'`))[0];
  ok(ri.ok && im.status === 'APPLIED' && im.event_id === 'ev5', 'import applied and linked');
  await throws(r(`select public.events_commit($1::jsonb)`, [P({ commitKey: 'ck6', importId: 'im1', draftHash: 'h1', event: { id: 'ev6', name: 'I' }, tournament: null, players: [], matchMeta: [] })]), /already applied/, 'an applied import cannot be applied again');

  // audit is append-only
  await throws(r(`update event_audit set action = 'X'`), /append-only/, 'audit rows cannot be changed');
  await throws(r(`delete from event_audit`), /append-only/, 'audit rows cannot be deleted');
  await throws(r(`select public._events_insert_row('players', '{"id":"x"}'::jsonb)`), /not allowed/, 'the insert helper only writes event tables');

  // draft visibility through the public read policies
  const seen = async (who) => (await as(db, who, (d) => d.query(`select (select count(*)::int from tournaments where id = 'tev1') t, (select count(*)::int from teams where "tournamentId" = 'tev1') tm, (select count(*)::int from groups where "tournamentId" = 'tev1') g, (select count(*)::int from matches where "tournamentId" = 'tev1') m`))).rows[0];
  const pl = await seen('p3'), an = await seen('anon'), og = await seen('org');
  ok(pl.t + pl.tm + pl.g + pl.m === 0 && an.t + an.tm + an.g + an.m === 0, 'a draft tournament and its rows are invisible to players and anon');
  ok(og.t === 1 && og.tm === 2 && og.g === 1 && og.m === 1, 'organizers see the draft');
  ok((await as(db, 'p3', (d) => d.query(`select count(*)::int n from tournaments`))).rows[0].n === (await r(`select count(*)::int n from tournaments where not "isDraft"`))[0].n, 'every other tournament stays visible');
  await r(`update tournaments set "isDraft" = false where id = 'tev1'`);
  ok((await seen('p3')).m === 1, 'published: players see it');
  await r(`update tournaments set "isDraft" = true where id = 'tev1'`);

  // delete
  await throws(r(`select public.events_delete('ev1', 'u_admin', 'admin')`).then(async () => { await r(`update events set status = 'PUBLISHED' where id = 'ev5'`); return r(`select public.events_delete('ev5', 'u_admin', 'admin')`); }), /only a draft or cancelled/, 'a published event cannot be deleted');
  ok((await r(`select count(*)::int n from events where id = 'ev1'`))[0].n === 0 && (await r(`select count(*)::int n from tournaments where id = 'tev1'`))[0].n === 0 && (await r(`select count(*)::int n from matches where id = 'em1'`))[0].n === 0, 'deleting a draft removes its draft tournament, teams and matches');
  ok((await r(`select count(*)::int n from event_audit where event_id = 'ev1'`))[0].n === 2, 'the audit history of a deleted event is kept');
}

// ---- 26da: data protection (60_data_protection.sql)
console.log('== 26da data protection');
{
  const db = new PGlite();
  await db.exec(MOCK + `alter default privileges in schema public grant all on functions to anon, authenticated, service_role;`);      // as on Supabase
  for (const f of FILES) await db.exec(sql(f)); await legacyDefaults(db);
  await db.exec(sql('60_data_protection.sql'));      // safe to run twice
  await seed(db);
  const r = (s, p) => q(db, s, p);
  // A1: blocked / pending / rejected accounts are nobody to the policies
  await r(`update players set blocked = true where id = 'p4'`);
  ok((await as(db, 'p4', (d) => q(d, 'select public.current_player_id() id')))[0].id === null, 'a blocked player is nobody to RLS');
  await r(`update players set blocked = false, approval_status = 'PENDING', is_approved = false where id = 'p4'`);
  ok((await as(db, 'p4', (d) => q(d, 'select public.current_player_id() id')))[0].id === null, 'a pending account is nobody to RLS');
  await throws(as(db, 'p4', (d) => d.query(`insert into teams (id, "tournamentId", "playerIds") values ('x1', 't1', '{p4}')`)), /row-level|only enter yourself/, 'a pending account cannot enter a tournament directly');
  await r(`update players set approval_status = 'APPROVED', is_approved = true where id = 'p4'`);
  ok((await as(db, 'p4', (d) => q(d, 'select public.current_player_id() id')))[0].id === 'p4', 'an approved player is themselves again');
  await r(`update players set blocked = true where id = 'p2'`);
  ok((await as(db, 'org', (d) => q(d, 'select public.is_organizer() o')))[0].o === true, 'organizers are never blocked out (same rule as the app)');
  await r(`update players set blocked = false where id = 'p2'`);
  // A3 + A4: functions
  for (const who of ['anon', 'p3']) await throws(as(db, who, (d) => d.query(`select public.league_sync_week_status('w1')`)), /permission denied/, who + ' cannot call league_sync_week_status');
  for (const f of ['americano_save_round(text, integer, jsonb)', 'reset_group_matches(text, boolean)', 'set_default_theme(text)', 'league_save_round(text, integer, jsonb)', 'find_group_id(text, text, text)', 'expire_group_organizers()']) {
    const x = await r(`select has_function_privilege('anon', 'public.${f}', 'execute') a, has_function_privilege('authenticated', 'public.${f}', 'execute') u`);
    ok(x[0].a === false && x[0].u === true, f + ': not for anon, still for signed-in users (it checks the role inside)');
  }
  ok((await r(`select has_function_privilege('anon', 'public.tournament_is_draft(text)', 'execute') a`))[0].a === true, 'helpers used by the read policies stay callable');
  // A5: no anonymous listing of profile pictures
  await r(`insert into storage.objects (bucket_id, name) values ('images', 'players/player-1.jpg')`);
  ok((await as(db, 'anon', (d) => q(d, `select name from storage.objects where bucket_id = 'images'`))).length === 0, 'anon cannot list profile pictures');
  ok((await as(db, 'p3', (d) => q(d, `select name from storage.objects where bucket_id = 'images'`))).length === 0, 'players cannot list profile pictures');
  ok((await as(db, 'org', (d) => q(d, `select name from storage.objects where bucket_id = 'images'`))).length === 1, 'organizers still can');
  // A6
  await throws(as(db, 'anon', (d) => d.query(`insert into themes (key) values ('x')`)), /permission denied/, 'anon cannot write themes');
  await throws(as(db, 'org', (d) => d.query(`insert into "approvalLog" (id) values ('x')`)), /permission denied/, 'approvalLog is written by the api only');
  // B: privacy tables are server-only
  for (const t of ['privacy_documents', 'privacy_consents', 'privacy_preferences', 'privacy_requests', 'privacy_audit', 'data_retention_policies', 'security_incidents']) {
    for (const who of ['anon', 'p3', 'admin']) await throws(as(db, who, (d) => d.query(`select * from ${t}`)), /permission denied/, who + ' cannot read ' + t + ' directly');
  }
  ok((await r(`select count(*)::int n from privacy_documents where status = 'CURRENT'`))[0].n === 4, 'one current version of each document');
  await throws(r(`insert into privacy_documents (id, kind, version, status) values ('privacy-9', 'PRIVACY', '9', 'CURRENT')`), /one_current|duplicate/, 'only one current privacy policy');
  ok((await r(`select count(*)::int n from data_retention_policies where retention_days is not null or enabled`))[0].n === 0, 'no retention period is pre-filled and nothing runs by default');
  await r(`insert into privacy_consents (id, player_id, purpose, granted) values ('c1', 'p3', 'PRIVACY_NOTICE', true)`);
  await throws(r(`update privacy_consents set granted = false`), /append-only/, 'consents cannot be edited');
  await throws(r(`delete from privacy_consents`), /append-only/, 'consents cannot be deleted');
  await throws(r(`delete from privacy_audit`).then(() => r(`insert into privacy_audit (id, action) values ('a1', 'X')`)).then(() => r(`update privacy_audit set action = 'Y'`)), /append-only/, 'the privacy audit is append-only');
  // C: anonymisation
  for (const who of ['anon', 'p3', 'admin']) await throws(as(db, who, (d) => d.query(`select public.privacy_anonymize_player('{}'::jsonb)`)), /permission denied/, who + ' cannot anonymise directly');
  await r(`update tournaments set status = 'closed' where id = 't3'`);
  await r(`insert into tournaments (id, name, type, capacity, stage) values ('t9', 'Running Cup', 'GROUP_STAGE', 8, 'REGISTRATION')`);
  await r(`insert into teams (id, "tournamentId", "playerIds") values ('tm9', 't9', '{p5}')`);
  const b = (await r(`select public.privacy_anonymize_player('{"playerId":"p5","actorId":"p1"}'::jsonb) j`))[0].j;
  ok(!b.ok && b.blockers.length === 1 && b.blockers[0].id === 't9', 'refused while the person is in a running tournament');
  await r(`delete from teams where id = 'tm9'`);
  await r(`insert into notification_queue (id, event, player_id, recipient, body) values ('nq1', 'results', 'p5', '971500000005', 'Hi Kim')`);
  const a = (await r(`select public.privacy_anonymize_player('{"playerId":"p5","actorId":"p1","requestId":"pr1"}'::jsonb) j`))[0].j;
  ok(a.ok && a.authId === U.p5, 'anonymised; the api gets the login id to delete');
  const p5 = (await r(`select "firstName", "lastName", username, phone, address, email, "photoUrl", "authId" from players where id = 'p5'`))[0];
  ok(p5.firstName === 'Former' && p5.lastName === 'player' && p5.username === 'deleted-p5' && !p5.phone && !p5.address && !p5.email && p5.authId === null, 'identity and contact data removed, login unlinked');
  ok((await r(`select count(*)::int n from matches where "homeTeamId" in ('tm2','tmB') or "awayTeamId" in ('tm2','tmB')`))[0].n === 2, 'matches stay (the sporting record is kept)');
  ok((await r(`select recipient, body from notification_queue where id = 'nq1'`))[0].recipient === '', 'WhatsApp history is redacted');
  ok((await r(`select action from privacy_audit where player_id = 'p5'`)).map((x) => x.action).join() === 'ANONYMIZED', 'audited');
  ok(!(await r(`select public.privacy_anonymize_player('{"playerId":"p5"}'::jsonb) j`))[0].j.ok, 'not twice');
  ok(!(await r(`select public.privacy_anonymize_player('{"playerId":"p1"}'::jsonb) j`))[0].j.ok, 'never an admin');
}

// ---- 26dc: private player profiles (61: players private, 62: organizers on)
console.log('== 26dc profile visibility');
{
  const db = new PGlite();
  await db.exec(MOCK);
  for (const f of FILES.filter((x) => !/^6[12]_/.test(x))) await db.exec(sql(f)); await legacyDefaults(db);
  await seed(db);
  const r = (s, p) => q(db, s, p), COLS = 'show_phone, show_email, show_photo, show_stats, allow_whatsapp';
  const of = async (id) => Object.values((await r(`select ${COLS} from privacy_preferences where player_id = $1`, [id]))[0] || {}).join();
  // the state after 26da: true was only the default; p4 and the organizer hid their number
  await r(`insert into privacy_preferences (player_id, marketing_whatsapp, show_phone) values ('p3', true, true), ('p4', false, false), ('p2', false, false)`);
  await db.exec(sql('61_player_privacy_defaults.sql'));
  ok((await of('p3')) === ',,,,' && (await r(`select marketing_whatsapp m from privacy_preferences where player_id = 'p3'`))[0].m === true, 'script 1: a player starts from "not chosen"; club news is untouched');
  ok((await of('p4')) === 'false,,,,', 'script 1: a number somebody hid stays hidden');
  await r(`update privacy_preferences set show_photo = true, show_phone = true where player_id = 'p3'`);
  await db.exec(sql('61_player_privacy_defaults.sql'));
  ok((await of('p3')) === 'true,,true,,', 'script 1 run again never undoes a choice');
  await db.exec(sql('62_organizer_privacy_defaults.sql'));
  ok((await of('p2')) === 'false,true,true,true,true', 'script 2: everything on for the organizer, except the number they had hidden');
  ok((await of('p1')) === 'true,true,true,true,true', 'script 2: the admin had no row and gets one');
  ok((await of('p3')) === 'true,,true,,' && (await of('p5')) === '', 'script 2 does not touch players');
  await r(`update privacy_preferences set show_stats = false where player_id = 'p1'`);
  await db.exec(sql('62_organizer_privacy_defaults.sql'));
  ok((await of('p1')) === 'true,true,true,false,true', 'script 2 run again never undoes a "switched off"');
  await r(`update players set role = 'player' where id = 'p2'`);
  ok((await of('p2')) === ',,,,', 'an organizer who becomes a player again is private again');
  ok((await r(`select phone from players where id = 'p3'`))[0].phone !== '', 'no contact data is deleted');
}

// ---- 26cd: Padel Community Marketplace (55_marketplace.sql)
console.log('== 26cd marketplace');
{
  const db = new PGlite();
  await db.exec(MOCK);
  for (const f of FILES) await db.exec(sql(f)); await legacyDefaults(db);
  await db.exec(sql('55_marketplace.sql'));      // safe to run twice
  await seed(db);
  const r = (s, p) => q(db, s, p);
  const W = (p) => r(`select public.market_write($1::jsonb) j`, [JSON.stringify(p)]).then((x) => x[0].j);
  ok((await r(`select count(*)::int n from market_categories`))[0].n === 7 && (await r(`select count(*)::int n from market_settings`))[0].n === 1, 'categories and settings seeded once');
  ok((await r(`select public from storage.buckets where id = 'marketplace'`))[0].public === false, 'the picture bucket is private');
  await r(`insert into market_listings (id, player_id, kind, title, description, category_id, price) values ('ml_a', 'p3', 'SALE', 'Racket', 'Good', 'rackets', 100)`);
  await throws(r(`insert into market_listings (id, player_id, kind, title, price, category_id) values ('ml_b', 'p3', 'FREE', 'Bag', 5, 'bags')`), /price_chk/, 'a free item costs 0');
  await throws(r(`insert into market_listings (id, player_id, kind, title, price) values ('ml_c', 'p3', 'SALE', 'Bag', 5)`), /sale_cat_chk/, 'a sale needs a category');
  await throws(r(`insert into market_listings (id, player_id, kind, title, status) values ('ml_d', 'p3', 'WANTED', 'Shoes', 'PUBLISHED')`), /starts as PENDING/, 'a new listing starts as PENDING');
  await throws(r(`insert into market_lost_found (listing_id) values ('ml_a')`), /LOST or FOUND/, 'Lost & Found details only for LOST / FOUND');
  await throws(r(`update market_listings set status = 'COMPLETED' where id = 'ml_a'`), /cannot go from PENDING to COMPLETED/, 'no status jumps');
  await throws(r(`update market_listings set status = 'PUBLISHED' where id = 'ml_a'`), /only after approval/, 'published only after approval');
  await throws(W({ id: 'ml_a', to: 'PUBLISHED', action: 'APPROVE', actor_id: 'p3', set: { approved_at: new Date().toISOString(), approved_by: 'p3' } }), /own listing/, 'nobody approves their own listing');
  await throws(W({ id: 'ml_a', version: 9, to: 'PUBLISHED' }), /changed by someone else/, 'version check');
  await throws(W({ id: 'ml_a', to: 'PUBLISHED', from: ['CHANGES'] }), /while the listing is pending/, 'from check');
  await throws(W({ id: 'ml_a', set: { title: 'x' } }), /unknown field/, 'market_write sets only its own columns');
  const j = await W({ id: 'ml_a', version: 1, to: 'PUBLISHED', from: ['PENDING'], action: 'APPROVE', actor_id: 'p2', actor_role: 'organizer',
    set: { approved_at: new Date().toISOString(), approved_by: 'p2', published_at: new Date().toISOString(), expires_at: new Date(Date.now() + 86400000).toISOString() } });
  ok(j.status === 'PUBLISHED' && j.version === 2, 'approved through market_write');
  ok((await r(`select action, from_status, to_status from market_moderation where listing_id = 'ml_a'`)).map((x) => [x.action, x.from_status, x.to_status].join()).join() === 'APPROVE,PENDING,PUBLISHED', 'audited');
  await throws(r(`update market_moderation set reason = 'x'`), /cannot be changed/, 'history is append-only');
  for (let i = 0; i < 4; i++) await r(`insert into market_images (id, listing_id, path, mime, bytes, state) values ($1, 'ml_a', $2, 'image/png', 10, $3)`, ['mi' + i, 'ml_a/' + i, i === 3 ? 'PENDING' : 'LIVE']);
  await throws(r(`insert into market_images (id, listing_id, path, mime, bytes) values ('mi9', 'ml_a', 'ml_a/9', 'image/png', 10)`), /at most 4/, 'four pictures at most');
  await r(`update market_images set state = 'REMOVING' where id = 'mi0'`);
  await r(`insert into market_images (id, listing_id, path, mime, bytes, state) values ('mi9', 'ml_a', 'ml_a/9', 'image/png', 10, 'PENDING')`);
  await throws(r(`insert into market_images (id, listing_id, path, mime, bytes, state) values ('mi8', 'ml_a', 'ml_a/8', 'image/png', 10, 'PENDING')`), /at most 4/, 'a waiting edit cannot pass four either');
  await throws(r(`insert into market_images (id, listing_id, path, mime, bytes) values ('mi7', 'ml_a', 'ml_a/7', 'image/gif', 10)`), /mime_chk|at most 4/, 'gif refused');
  await r(`insert into market_revisions (id, listing_id, payload) values ('mr1', 'ml_a', '{"title":"Racket v2"}')`);
  await throws(r(`insert into market_revisions (id, listing_id) values ('mr2', 'ml_a')`), /one_pending|duplicate/, 'one waiting edit at a time');
  await W({ id: 'ml_a', action: 'EDIT_APPROVED', actor_id: 'p2', revision: { id: 'mr1', decision: 'APPROVE' } });
  const after = (await r(`select title from market_listings where id = 'ml_a'`))[0].title, imgs = await r(`select id, state from market_images where listing_id = 'ml_a' order by id`);
  ok(after === 'Racket v2' && imgs.map((x) => x.id + x.state).join() === 'mi1LIVE,mi2LIVE,mi3LIVE,mi9LIVE', 'an approved edit swaps in its text and pictures');
  const s = await r(`select public.market_search('{"q":"racket"}'::jsonb) j`); ok(s[0].j.total === 1 && s[0].j.ids[0] === 'ml_a' && s[0].j.counts.SALE === 1, 'search finds the published listing');
  ok((await r(`select public.market_search('{"q":"racket","test":true}'::jsonb) j`))[0].j.total === 0, 'test players do not see it');
  ok((await r(`select public.market_search('{"q":"r%"}'::jsonb) j`))[0].j.total === 0, '% is text in a search');
  await r(`update market_listings set expires_at = now() - interval '1 minute' where id = 'ml_a'`);
  ok((await r(`select public.market_search('{}'::jsonb) j`))[0].j.total === 0, 'expired listings are not listed');
  for (const t of ['market_listings', 'market_private_details', 'market_images', 'market_moderation']) {
    await throws(as(db, 'p3', (d) => d.query(`select * from ${t}`)), /permission denied/, 'players cannot read ' + t + ' directly');
  }
  await throws(as(db, 'p3', (d) => d.query(`select public.market_search('{}'::jsonb)`)), /permission denied/, 'players cannot call market_search directly');
  await throws(as(db, 'anon', (d) => d.query(`select public.market_write('{}'::jsonb)`)), /permission denied/, 'anon cannot call market_write');
}

// ---- 26dh: league divisions, guests and the audit history (63)
console.log('== 26dh league divisions and guests');
{
  const db = new PGlite();
  await db.exec(MOCK);
  for (const f of FILES.filter((x) => !/^63_/.test(x))) await db.exec(sql(f)); await legacyDefaults(db);
  await seed(db);
  const r = (s, p) => q(db, s, p);
  // a league with results from before 26dh
  await r(`insert into leagues (id, name, "totalGames", weeks) values ('L1', 'League A', 5, 9)`);
  for (let i = 1; i <= 3; i++) { await r(`insert into "leagueDivisions" (id, "leagueId", name, number) values ($1, 'L1', $2, $3)`, ['D' + i, 'Div ' + i, i]); await r(`insert into "leagueWeeks" (id, "leagueId", "divisionId", "weekNo", status, "totalGames") values ($1, 'L1', $2, 1, 'FINISHED', 5)`, ['W' + i, 'D' + i]); }
  await r(`insert into "leagueMembers" (id, "leagueId", "divisionId", "playerId", kind) values ('m1', 'L1', 'D1', 'p3', 'MEMBER')`);
  await r(`insert into "leagueRankings" (id, "leagueId", "divisionId", "weekId", "weekNo", "playerId", kind, "awardPoints") values ('r1', 'L1', 'D1', 'W1', 1, 'p3', 'MEMBER', 48)`);
  await r(`insert into "leagueMatches" (id, "leagueId", "divisionId", "weekId", "weekNo", "homeScore", "awayScore", status) values ('x1', 'L1', 'D1', 'W1', 1, 3, 2, 'FINISHED')`);
  const shot = async () => JSON.stringify([await r('select id, name, "totalGames", weeks from leagues'), await r('select id, name, number, promote, demote, size from "leagueDivisions" order by id'), await r('select id, status, "totalGames" from "leagueWeeks" order by id'),
    await r('select * from "leagueMembers"'), await r('select * from "leagueRankings"'), await r('select * from "leagueMatches"'), await r('select * from tournaments order by id'), await r('select * from players order by id')]);
  const before = await shot();
  await db.exec(sql('63_league_divisions_guests.sql')); await db.exec(sql('63_league_divisions_guests.sql'));
  ok(before === await shot(), 'the migration changes no league, division, day, result, ranking, tournament or player; safe to run twice');
  ok(Object.values((await r(`select "scoringSystem", "scoringTarget" from "leagueDivisions" where id = 'D1'`))[0]).join() === 'GAMES,0', 'old divisions keep following the league');
  await throws(r(`update "leagueDivisions" set "scoringSystem" = 'POINTS' where id = 'D1'`), /scoring_chk/, 'points need a target');
  await throws(r(`update "leagueDivisions" set "scoringSystem" = 'SETS' where id = 'D1'`), /scoring_chk/, 'only games or points');
  await r(`update "leagueDivisions" set "scoringSystem" = 'POINTS', "scoringTarget" = 21 where id = 'D1'`);
  await r(`select public.league_rebuild_ranking_internal('W3')`); ok(true, 'the SQL-editor ranking still works on a day without guests');
  for (let i = 4; i <= 12; i++) await r(`insert into "leagueDivisions" (id, "leagueId", name, number) values ($1, 'L1', $2, $3)`, ['D' + i, 'Div ' + i, i]);
  await throws(r(`insert into "leagueDivisions" (id, "leagueId", name, number) values ('D13', 'L1', 'Div 13', 13)`), /at most 12/, 'the database refuses a 13th division');
  await throws(r(`select public.league_rebuild_ranking_internal('W1')`), /Recalculate rankings/, 'the SQL-editor ranking refuses what it cannot calculate');
  const G = `insert into "leagueGuests" (id, "leagueId", "divisionId", "weekId", "weekNo", "playerId", "homeLeagueId", "homeDivisionId") values `;
  await r(G + `('g1', 'L1', 'D2', 'W2', 1, 'p3', 'L1', 'D1')`);
  await throws(r(G + `('g2', 'L1', 'D2', 'W2', 1, 'p3', 'L1', 'D1')`), /league_guests_once/, 'a player is a guest once per league day');
  await throws(r(G + `('g3', 'L1', 'D1', 'W1', 1, 'p3', 'L1', 'D1')`), /not_home/, 'nobody is a guest at home');
  await throws(r(G + `('g4', 'L1', 'D3', 'W3', 1, 'nobody', 'L1', 'D1')`), /foreign key/, 'a guest is a registered player');
  await r(`insert into "leagueAudit" (id, "leagueId", at, action) values ('a1', 'L1', '2026-12-30T10:00:00', 'GUEST_ADDED')`);
  await throws(r(`update "leagueAudit" set detail = 'x'`), /append-only/, 'the history cannot be changed');
  await throws(r(`delete from "leagueAudit"`), /append-only/, 'the history cannot be deleted');
  await db.exec('set role service_role');
  await r(`insert into "leagueAudit" (id, "leagueId", at, action) values ('a2', 'L1', '2026-12-30T10:00:01', 'X') on conflict (id) do update set action = excluded.action`).then(() => ok(true, 'the server can add a line'), (e) => ok(false, 'the server can add a line: ' + e.message));
  await db.exec('reset role');
  for (const t of ['"leagueGuests"', '"leagueAudit"']) {
    ok((await as(db, 'p3', (d) => d.query(`select * from ${t}`))).rows.length === 0, 'a player reads nothing from ' + t);
    ok((await as(db, 'org', (d) => d.query(`select * from ${t}`))).rows.length > 0, 'an organizer reads ' + t);
    await throws(as(db, 'org', (d) => d.query(`insert into ${t} (id) values ('z')`)), /permission denied/, 'no direct writes to ' + t);
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
