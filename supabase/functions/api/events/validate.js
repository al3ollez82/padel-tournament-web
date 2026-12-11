// events/validate.js - the validation report and the approval rules (26bv-1, phase 6 of the AI Events plan).
// Pure functions, used by events/service.js and by the Node tests.
//
//   validate(draft, plan, opts)    every problem in an import before the event is created: names, groups, rankings, matches,
//                                  court and player clashes, dates and times, counts, event information. Never changes anything.
//   editEvent(draft, fields)       an admin's correction of the event information (same rules as the event form)
//   editMatch(draft, plan, index, change)   an admin's correction of one match: date, times, court, group, number; remove or restore it
//   approvalError(validation, acks)         why the preview cannot be approved yet ('' = it can)
//
// Levels: "error" blocks approval until it is fixed; "warning" must be ticked as checked by the person approving; "info" is shown
// only. Each issue has a stable key (the same problem keeps the same key), so the ticks are tied to the problems they answer.
// The approval itself is tied to the draft's hash: any later change to the draft makes it out of date (service.js).

import { norm, AI_FIELDS } from './importer.js';
import * as M from './model.js';

const key = (s) => norm(s).trim();
export const DEFAULT_MINUTES = 60;

export const CHECKS = ['players', 'groups', 'rankings', 'matches', 'courts', 'schedule', 'counts', 'event'];
export const CHECK_LABEL = {
  players: 'Players', groups: 'Groups', rankings: 'Rankings', matches: 'Matches', courts: 'Courts and court clashes',
  schedule: 'Player clashes, dates and times', counts: 'Totals', event: 'Event information',
};
// the fields the admin can correct before approving (the AI's fields; organizer, courts by id and picture are set on the event later)
export const EDIT_FIELDS = AI_FIELDS.slice();

function hash(s) { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return h.toString(36); }
const toMin = (t) => (M.validTime(t) ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) : null);
const hhmm = (n) => String(Math.floor(n / 60) % 24).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0');
const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');

/**
 * opts = { today: 'YYYY-MM-DD', accounts: [{ id, gender }], report: the analysis report (fieldErrors, missing) }.
 * Returns { issues, counts: { error, warning, info }, byCheck, overview, minutes, minutesKnown }.
 */
export function validate(draft, plan, opts = {}) {
  const d = draft || {}, ev = d.event || {}, people = Array.isArray(d.people) ? d.people : [], issues = [];
  const add = (level, check, item, message, fix) => {
    const k = check + ':' + key(item) + ':' + hash(message);
    if (!issues.some((x) => x.key === k)) issues.push({ level, check, item: item || '', message, key: k, fix: fix || null });
  };
  const byRef = new Map(people.map((p) => [p.id, p]));
  const account = (p) => (p && (p.status === 'MATCHED' || p.status === 'DUPLICATE') ? p.playerId : '');
  const who = (refId) => { const p = byRef.get(refId); return p ? (account(p) ? 'a:' + account(p) : 'r:' + p.id) : 'x:' + refId; };
  const nameOf = (refId) => (byRef.get(refId) || {}).name || '?';
  const matchFix = (m) => ({ kind: 'match', index: m.index });
  const matchByLabel = new Map(plan.matches.map((m) => [m.label, m]));

  // ---- what the structure step found (phase 5), sorted into the checks
  for (const x of plan.issues || []) {
    const m = matchByLabel.get(x.item);
    const check = m ? (/court/i.test(x.message) ? 'courts' : /time|date/i.test(x.message) ? 'schedule' : 'matches')
      : /^Event (name|date)$|^Scoring$/.test(x.item) ? 'event' : /court/i.test(x.message) ? 'courts' : x.item === 'Groups' || /no group|in it\.$/.test(x.message) ? 'groups' : 'players';
    add(x.level, check, x.item, x.message, m ? matchFix(m) : check === 'courts' ? { kind: 'courts' } : check === 'players' ? { kind: 'players' } : check === 'event' ? { kind: 'event' } : null);
  }

  // ---- players: names that still need a decision, names left without an account, repeats, the event's category
  const gender = new Map((opts.accounts || []).map((a) => [a.id, String(a.gender || '').toUpperCase()]));
  for (const p of people) {
    if (p.status === 'POSSIBLE') add('error', 'players', p.name, 'Could be ' + plural((p.candidates || []).length, 'account') + '. Choose the right one, or leave the name unassigned.', { kind: 'players' });
    else if (p.status === 'NOT_FOUND' && p.decided !== 'ADMIN') add('warning', 'players', p.name, 'No account found. The name stays on the event\'s unresolved list and is not enrolled.', { kind: 'players' });
    else if (p.status === 'NOT_FOUND') add('info', 'players', p.name, 'Left unassigned by you: kept on the unresolved list, not enrolled.');
    else if (p.status === 'DUPLICATE') add('info', 'players', p.name, 'Appears more than once in the document (the same account as "' + nameOf(p.duplicateOf) + '"); enrolled once.');
    if (ev.category === 'LADIES' && account(p) && p.status === 'MATCHED' && gender.get(account(p)) === 'MALE') add('warning', 'players', p.name, 'This is a Ladies event, but the matched account is a man\'s. Check the match.', { kind: 'players' });
  }

  // ---- groups: one player or team in two groups; players listed in one group who play in another
  const groupsOf = new Map();
  const inGroup = (k, g, label) => { if (!groupsOf.has(k)) groupsOf.set(k, { label, groups: new Set() }); groupsOf.get(k).groups.add(g); };
  const teamByKey = new Map(plan.teams.map((t) => [t.key, t]));
  for (const g of plan.groups) for (const e of g.entries) {
    if (e.teamKey) { const t = teamByKey.get(e.teamKey); (t ? t.refIds : []).forEach((r) => inGroup(who(r), g.name, nameOf(r))); }
    else inGroup(who(e.refId), g.name, e.name);
  }
  for (const { label, groups } of groupsOf.values()) if (groups.size > 1) add('error', 'groups', label, 'Is in more than one group (' + [...groups].join(', ') + '). A player belongs to one group.');
  const listedGroup = new Map();
  for (const p of d.players || []) if (p.group) { const r = people.find((x) => (x.spellings || [x.name]).some((n) => key(n) === key(p.name))); if (r) listedGroup.set(who(r.id), { name: p.name, group: p.group }); }
  for (const m of plan.matches) {
    if (!m.group) continue;
    for (const r of m.home.refs.concat(m.away.refs)) { const l = listedGroup.get(who(r)); if (l && key(l.group) !== key(m.group)) add('warning', 'groups', m.label, l.name + ' is listed in ' + l.group + ' but plays this ' + m.group + ' match.', matchFix(m)); }
    const tg = [m.home.team, m.away.team].map((t) => (t ? (teamByKey.get(t.key) || t).group : '')).filter(Boolean);
    if (tg.length === 2 && key(tg[0]) !== key(tg[1])) add('warning', 'groups', m.label, 'The two teams are in different groups (' + tg.join(' and ') + ').', matchFix(m));
  }

  // ---- rankings: some ranked and some not in one group; the same ranking twice; a ranking system but no rankings
  let anyRank = false;
  for (const g of plan.groups) {
    const ranked = g.entries.filter((e) => e.ranking), un = g.entries.filter((e) => !e.ranking);
    if (ranked.length) anyRank = true;
    if (ranked.length && un.length) add('warning', 'rankings', g.name, 'No ranking for ' + un.map((e) => e.name).join(', ') + ' (the others in the group have one).');
    const seen = new Map();
    for (const e of ranked) { const r = key(e.ranking); if (seen.has(r)) add('warning', 'rankings', g.name, seen.get(r) + ' and ' + e.name + ' have the same ranking (' + e.ranking + ').'); else seen.set(r, e.name); }
  }
  if (!anyRank && ev.rankingSystem && plan.groups.length) add('warning', 'rankings', 'Rankings', 'The document describes a ranking system, but gives no player rankings.');

  // ---- matches: empty sides, a player twice in one match, the same match twice, the same match number twice
  const sideKey = (s) => s.refs.map(who).sort().join('+');
  const seenMatch = new Map(), seenNo = new Map();
  for (const m of plan.matches) {
    if (!m.home.refs.length || !m.away.refs.length) add('error', 'matches', m.label, 'A side has nobody in it.', matchFix(m));
    const all = m.home.refs.concat(m.away.refs).map(who);
    if (new Set(all).size !== all.length) add('error', 'matches', m.label, 'The same player is in this match twice.', matchFix(m));
    const k = [sideKey(m.home), sideKey(m.away)].sort().join(' v ');
    const prev = seenMatch.get(k);
    if (prev && prev.date === m.date && prev.time === m.time && key(prev.round) === key(m.round)) add('error', 'matches', m.label, 'Repeats ' + prev.label + ' (same players, date and time). Remove the extra entry.', matchFix(m));
    else if (prev && key(prev.group) === key(m.group) && !m.round && !prev.round) add('warning', 'matches', m.label, 'The same sides already play in ' + prev.label + '. Check that the document means two matches.', matchFix(m));
    if (!prev) seenMatch.set(k, m);
    if (m.number) { const n = key(m.number); if (seenNo.has(n)) add('warning', 'matches', m.label, 'Match number ' + m.number + ' is used twice.', matchFix(m)); else seenNo.set(n, m); }
  }

  // ---- times: invalid ranges, dates outside the event, clashes on a court and for a player
  const mins = Number(ev.matchMinutes) >= 10 && Number(ev.matchMinutes) <= 300 ? Number(ev.matchMinutes) : 0;
  const slots = [];
  for (const m of plan.matches) {
    const s = toMin(m.time), e = toMin(m.endTime);
    if (s != null && e != null && e <= s) add('error', 'schedule', m.label, 'Ends (' + m.endTime + ') before it starts (' + m.time + ').', matchFix(m));
    if (m.date && !M.validDate(m.date)) add('error', 'schedule', m.label, 'The date ' + m.date + ' is not a real date.', matchFix(m));
    if (m.date && ev.eventDate && m.date < ev.eventDate) add('warning', 'schedule', m.label, 'Is on ' + m.date + ', before the event date (' + ev.eventDate + ').', matchFix(m));
    const last = ev.endDate || (ev.format === 'LEAGUE' ? '' : ev.eventDate);
    if (m.date && last && m.date > last) add('warning', 'schedule', m.label, 'Is on ' + m.date + ', after the event ends (' + last + ').', matchFix(m));
    if (s != null && m.date && (!ev.eventDate || m.date === ev.eventDate)) {
      const es = toMin(ev.startTime), ee = toMin(ev.endTime);
      if (es != null && s < es) add('warning', 'schedule', m.label, 'Starts at ' + m.time + ', before the event starts (' + ev.startTime + ').', matchFix(m));
      if (ee != null && ee > (es || 0) && (e != null ? e : s) > ee) add('warning', 'schedule', m.label, 'Runs past the event\'s end time (' + ev.endTime + ').', matchFix(m));
    }
    if (s != null && m.date) slots.push({ m, s, e: e != null && e > s ? e : s + (mins || DEFAULT_MINUTES), known: e != null || !!mins });
  }
  // overlapping slots that share a key (a court, or a player), each pair once, with every name that shares it
  const clash = (groupKey, label, check) => {
    const by = new Map(), hits = new Map();
    for (const x of slots) for (const k of groupKey(x)) { if (!by.has(k)) by.set(k, []); by.get(k).push(x); }
    for (const [k, list] of by) {
      list.sort((a, b) => a.s - b.s);
      for (let i = 1; i < list.length; i++) for (let j = i - 1; j >= 0; j--) {
        const a = list[j], b = list[i];
        if (a.e <= b.s || a.m === b.m) continue;
        const id = a.m.key + '|' + b.m.key;
        if (!hits.has(id)) hits.set(id, { a, b, names: [] });
        const nm = label(k); if (!hits.get(id).names.includes(nm)) hits.get(id).names.push(nm);
      }
    }
    for (const { a, b, names } of hits.values()) {
      const same = a.s === b.s, sure = same || (a.known && b.known);
      add(sure ? 'error' : 'warning', check, b.m.label, names.join(' and ') + ': overlaps ' + a.m.label + ' (' + hhmm(a.s) + (same ? ', same start' : '–' + hhmm(a.e)) + ' on ' + a.m.date + ')' +
        (sure ? '.' : '. The match length is not known; ' + DEFAULT_MINUTES + ' minutes was assumed. Set the match length in the event information if it is shorter.'), matchFix(b.m));
    }
  };
  const courtName = new Map(plan.courts.map((c) => [c.courtId || 'n:' + c.key, c.courtName || c.name]));
  clash((x) => (x.m.courtId ? [x.m.date + '|' + x.m.courtId] : x.m.court ? [x.m.date + '|n:' + key(x.m.court)] : []), (k) => courtName.get(k.split('|')[1]) || 'The court', 'courts');
  const label = new Map();
  clash((x) => x.m.home.refs.concat(x.m.away.refs).map((r) => { const w = who(r); label.set(w, nameOf(r)); return x.m.date + '|' + w; }), (k) => label.get(k.split('|')[1]) || 'A player', 'schedule');

  // ---- event information
  const today = opts.today || '';
  if (!ev.name && !plan.tournament) add('error', 'event', 'Event name', 'The event needs a name.', { kind: 'event', field: 'name' });
  if (!ev.eventDate) { if (!plan.tournament) add('warning', 'event', 'Event date', 'The document gives no date.', { kind: 'event', field: 'eventDate' }); }
  else if (today && ev.eventDate < today) add('warning', 'event', 'Event date', 'The date (' + ev.eventDate + ') is in the past.', { kind: 'event', field: 'eventDate' });
  if (!ev.venue) add('warning', 'event', 'Location / Venue', 'The document gives no location.', { kind: 'event', field: 'venue' });
  if (!ev.startTime) add('warning', 'event', 'Start time', 'The document gives no start time.', { kind: 'event', field: 'startTime' });
  if (!ev.format) add('warning', 'event', 'Event format', 'The format is not set.', { kind: 'event', field: 'format' });
  if (!ev.category) add('warning', 'event', 'Event category', 'The category is not set.', { kind: 'event', field: 'category' });
  const { errors } = M.cleanEventFields(ev, { partial: true });
  for (const e of errors) add('error', 'event', M.FIELD_LABEL[e.field] || e.field, e.message, { kind: 'event', field: e.field });
  if (ev.format === 'SOCIAL' && plan.matches.length) add('warning', 'event', 'Event format', 'A Social event, but the document lists ' + plural(plan.matches.length, 'match') + '. They are kept.', { kind: 'event', field: 'format' });
  if (['TOURNAMENT', 'LEAGUE', 'TEAM_CHALLENGE'].includes(ev.format) && plan.kind === 'NONE') add('warning', 'event', 'Event format', 'A ' + M.FORMAT_LABEL[ev.format] + ', but the document lists no groups or matches.', { kind: 'event', field: 'format' });
  if (ev.format === 'TEAM_CHALLENGE' && !plan.squads.length) add('warning', 'event', 'Event format', 'A Team Challenge, but the document names no squads.', { kind: 'event', field: 'format' });
  for (const e of (opts.report && opts.report.fieldErrors) || []) if (!(e.field in ev)) add('warning', 'event', M.FIELD_LABEL[e.field] || e.field, 'The document\'s value was not usable (' + e.message + ') Set it here if it is needed.', { kind: 'event', field: e.field });

  // ---- totals the document states, compared with what will be created
  const enrol = plan.players.length, cmp = [['playersCount', enrol, 'players'], ['groupsCount', plan.groups.length, 'groups'], ['teamsCount', plan.teams.length, 'teams'], ['courtsCount', plan.courts.length, 'courts']];
  for (const [f, n, w] of cmp) if (ev[f] != null && ev[f] !== '' && Number(ev[f]) !== n && (n || f !== 'courtsCount')) add('warning', 'counts', M.FIELD_LABEL[f], 'The document says ' + ev[f] + ', but ' + plural(n, w.replace(/s$/, '')) + ' ' + (n === 1 ? 'is' : 'are') + ' in this import.', { kind: 'event', field: f });
  if (Number(ev.maxPlayers) > 0 && enrol > Number(ev.maxPlayers)) add('warning', 'counts', M.FIELD_LABEL.maxPlayers, plural(enrol, 'player') + ' is more than the maximum of ' + ev.maxPlayers + '.', { kind: 'event', field: 'maxPlayers' });
  if (Number(ev.maxTeams) > 0 && plan.teams.length > Number(ev.maxTeams)) add('warning', 'counts', M.FIELD_LABEL.maxTeams, plural(plan.teams.length, 'team') + ' is more than the maximum of ' + ev.maxTeams + '.', { kind: 'event', field: 'maxTeams' });
  for (const x of (opts.report && opts.report.missing) || []) if (x.by === 'AI') add('info', 'event', x.what, 'The AI noted this is missing or unclear' + (x.detail ? ': ' + x.detail : '.'));

  const order = { error: 0, warning: 1, info: 2 };
  issues.sort((a, b) => CHECKS.indexOf(a.check) - CHECKS.indexOf(b.check) || order[a.level] - order[b.level]);
  const counts = { error: 0, warning: 0, info: 0 };
  issues.forEach((x) => { counts[x.level]++; });
  const byCheck = CHECKS.map((c) => ({ check: c, label: CHECK_LABEL[c], error: issues.filter((x) => x.check === c && x.level === 'error').length, warning: issues.filter((x) => x.check === c && x.level === 'warning').length }));
  const overview = {
    name: ev.name || '', eventDate: ev.eventDate || '', endDate: ev.endDate || '', startTime: ev.startTime || '', endTime: ev.endTime || '', venue: ev.venue || '',
    category: ev.category || '', categoryLabel: M.CATEGORY_LABEL[ev.category] || '', format: ev.format || '', formatLabel: M.FORMAT_LABEL[ev.format] || '',
    players: enrol, enrolled: plan.players.filter((p) => p.status === 'ENROLLED').length, unresolved: plan.players.filter((p) => p.status !== 'ENROLLED').length,
    groups: plan.groups.length, teams: plan.teams.length, squads: plan.squads.length, matches: plan.matches.length, courts: plan.courts.length, kind: plan.kind, kindLabel: plan.kindLabel,
  };
  return { issues, counts, byCheck, overview, minutes: mins || DEFAULT_MINUTES, minutesKnown: !!mins };
}

/** Why the preview cannot be approved ('' = it can). acks = the keys of the warnings the person ticked. */
export function approvalError(v, acks) {
  if (v.counts.error) return 'Fix the ' + plural(v.counts.error, 'problem') + ' marked "To fix" first.';
  const ticked = new Set(Array.isArray(acks) ? acks.map(String) : []);
  const open = v.issues.filter((x) => x.level === 'warning' && !ticked.has(x.key));
  if (open.length) return 'Tick each warning as checked first (' + open.length + ' left).';
  return '';
}

/** The event fields an admin corrected. Returns { event, changes, errors }; the draft is not changed. */
export function editEvent(draft, fields) {
  const cur = Object.assign({}, (draft && draft.event) || {}), src = fields && typeof fields === 'object' ? fields : {};
  const given = {};
  for (const f of EDIT_FIELDS) if (f in src) given[f] = src[f];
  if (!Object.keys(given).length) return { errors: [{ field: '', message: 'Nothing to change.' }] };
  const current = {};
  for (const [f, v] of Object.entries(cur)) if (M.FIELDS[f]) current[M.FIELDS[f][0]] = v;
  const { row, errors } = M.cleanEventFields(given, { partial: true, current });
  if (errors.length) return { errors };
  const changes = {};
  for (const f of Object.keys(given)) {
    const v = row[M.FIELDS[f][0]], empty = v === '' || v == null;
    const before = f in cur ? cur[f] : '';
    if ((empty ? '' : v) === before) continue;
    changes[f] = { from: before, to: empty ? '' : v };
    if (empty) delete cur[f]; else cur[f] = v;
  }
  return { event: cur, changes, errors: [] };
}

/**
 * One match corrected by an admin. change = { remove: true } | { restore: true } | { date, start, end, court, group, number }.
 * courtNames = the court names the admin may pick (the document's and the app's). Returns { match, changes, error }.
 */
export function editMatch(draft, plan, index, change, courtNames) {
  const list = (draft && draft.matches) || [], i = Number(index);
  if (!Number.isInteger(i) || i < 0 || i >= list.length) return { error: 'That match is not in this import.' };
  const m = Object.assign({}, list[i]), c = change && typeof change === 'object' ? change : {};
  if (c.remove || c.restore) {
    if (!!m.removed === !!c.remove) return { error: c.remove ? 'This match is already removed.' : 'This match is not removed.' };
    if (c.remove) m.removed = true; else delete m.removed;
    return { match: m, changes: { removed: { from: !c.remove, to: !!c.remove } } };
  }
  const changes = {};
  const set = (k, v) => { const before = m[k] || ''; if (v !== before) { changes[k] = { from: before, to: v }; m[k] = v; } };
  if ('date' in c) { const v = String(c.date || '').trim(); if (v && !M.validDate(v)) return { error: 'The date must be a real date (YYYY-MM-DD).' }; set('date', v); }
  for (const k of ['start', 'end']) if (k in c) { const v = M.normTime(c[k]); if (v === null) return { error: 'The ' + k + ' time must be a time such as 19:30.' }; set(k, v); }
  if ('court' in c) {
    const v = String(c.court || '').trim().slice(0, 80);
    if (v && !(courtNames || []).some((n) => key(n) === key(v))) return { error: 'Choose one of the courts.' };
    set('court', v);
  }
  if ('group' in c) {
    const v = String(c.group || '').trim().slice(0, 80);
    if (v && !plan.groups.some((g) => key(g.name) === key(v))) return { error: 'Choose one of the event\'s groups.' };
    set('group', v);
  }
  if ('number' in c) set('number', String(c.number || '').trim().slice(0, 10));
  const s = toMin(m.start), e = toMin(m.end);
  if (s != null && e != null && e <= s) return { error: 'The end time must be after the start time.' };
  if (!Object.keys(changes).length) return { error: 'Nothing to change.' };
  m.edited = true;
  return { match: m, changes };
}
