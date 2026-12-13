// events/model.js - the Events module's rules that need no database: field definitions, validation, status changes,
// list scopes and who may do what. Pure functions, used by events/service.js and by the Node tests.
// (26br-1, phase 2 of the AI Events plan. See supabase/51_events.sql for the tables.)

export const FORMATS = ['TOURNAMENT', 'LEAGUE', 'TEAM_CHALLENGE', 'FRIENDLY', 'SOCIAL', 'CUSTOM'];
export const FORMAT_LABEL = { TOURNAMENT: 'Tournament', LEAGUE: 'League', TEAM_CHALLENGE: 'Team Challenge', FRIENDLY: 'Friendly Matches', SOCIAL: 'Social Padel Event', CUSTOM: 'Custom Event' };
export const CATEGORIES = ['LADIES', 'MEN', 'MIXED', 'OPEN'];
export const CATEGORY_LABEL = { LADIES: 'Ladies', MEN: 'Men', MIXED: 'Mixed', OPEN: 'Open / Any' };
export const STATUSES = ['DRAFT', 'PENDING_APPROVAL', 'PUBLISHED', 'ACTIVE', 'COMPLETED', 'CANCELLED'];
export const STATUS_LABEL = { DRAFT: 'Draft', PENDING_APPROVAL: 'Pending Approval', PUBLISHED: 'Published', ACTIVE: 'Active', COMPLETED: 'Completed', CANCELLED: 'Cancelled' };
export const SCOPES = ['all', 'upcoming', 'active', 'completed', 'history'];
export const SCOPE_LABEL = { all: 'All Events', upcoming: 'Upcoming Events', active: 'Active Events', completed: 'Completed Events', history: 'Event History' };

/** Dashboard tabs per format (the Custom format picks its own in settings.tabs). 26ca: the independent event dashboard. */
export const TABS = ['overview', 'groups', 'players', 'schedule', 'results', 'standings', 'final', 'history', 'settings', 'assistant', 'activity'];
export const TAB_LABEL = { overview: 'Event Overview', groups: 'Groups', players: 'Players', schedule: 'Match Schedule', results: 'Live Results', standings: 'Group Standings', final: 'Championship Final', history: 'Event History', settings: 'Settings', assistant: 'AI Assistant', activity: 'Activity Log' };
const FORMAT_TABS = {
  TOURNAMENT: TABS,
  LEAGUE: TABS,
  TEAM_CHALLENGE: TABS,
  FRIENDLY: ['overview', 'groups', 'players', 'schedule', 'results', 'standings', 'history', 'settings', 'assistant', 'activity'],
  SOCIAL: ['overview', 'groups', 'players', 'history', 'settings', 'assistant', 'activity'],
};
export function tabsFor(e) {
  if (e && e.format === 'CUSTOM') {
    const want = (e.settings && Array.isArray(e.settings.tabs) ? e.settings.tabs : []).filter((t) => TABS.includes(t));
    return ['overview'].concat(want.filter((t) => t !== 'overview' && t !== 'settings' && t !== 'activity'), ['settings', 'activity']);
  }
  return FORMAT_TABS[e && e.format] || FORMAT_TABS.TOURNAMENT;
}

// ---- fields: API name -> column, kind, limit. Every field is optional except the name.
export const FIELDS = {
  name: ['name', 'text', 120],
  description: ['description', 'long', 4000],
  format: ['format', 'enum', FORMATS],
  category: ['category', 'enum', CATEGORIES],
  eventDate: ['event_date', 'date'],
  endDate: ['end_date', 'date'],
  startTime: ['start_time', 'time'],
  endTime: ['end_time', 'time'],
  venue: ['venue', 'text', 160],
  playersCount: ['players_count', 'int', 2000],
  maxPlayers: ['max_players', 'int', 2000],
  courtsCount: ['courts_count', 'int', 100],
  courtIds: ['court_ids', 'ids', 100],
  teamsCount: ['teams_count', 'int', 1000],
  maxTeams: ['max_teams', 'int', 1000],
  groupsCount: ['groups_count', 'int', 200],
  registrationDeadline: ['registration_deadline', 'datetime'],
  organizerId: ['organizer_id', 'id'],
  matchFormat: ['match_format', 'long', 2000],
  scoringRules: ['scoring_rules', 'long', 4000],
  rankingSystem: ['ranking_system', 'long', 2000],
  rules: ['rules', 'long', 8000],
  specialInstructions: ['special_instructions', 'long', 8000],
  notes: ['notes', 'long', 8000],
  imageUrl: ['image_url', 'url'],
  matchMinutes: ['match_minutes', 'int', 600],
  isTest: ['is_test', 'bool'],
};
export const FIELD_LABEL = {
  name: 'Event name', description: 'Event description', format: 'Event format', category: 'Event category', eventDate: 'Event date', endDate: 'End date',
  startTime: 'Start time', endTime: 'End time', venue: 'Location / venue', playersCount: 'Number of players', maxPlayers: 'Maximum players', courtsCount: 'Number of courts',
  courtIds: 'Courts', teamsCount: 'Number of teams', maxTeams: 'Maximum teams', groupsCount: 'Number of groups', registrationDeadline: 'Registration deadline', organizerId: 'Organizer',
  matchFormat: 'Match format', scoringRules: 'Scoring rules', rankingSystem: 'Ranking system', rules: 'Event rules', specialInstructions: 'Special instructions', notes: 'Notes',
  imageUrl: 'Event poster / image', matchMinutes: 'Minutes per match', isTest: 'Test event', hideRounds: 'Hide rounds from players until each round ends',
};
const COL_TO_FIELD = Object.fromEntries(Object.entries(FIELDS).map(([k, v]) => [v[0], k]));

const CTRL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const clean = (v, n) => String(v == null ? '' : v).replace(CTRL, '').replace(/\r\n?/g, '\n').trim().slice(0, n);
export function validDate(d) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d || ''));
  if (!m) return false;
  const x = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return x.getUTCFullYear() === +m[1] && x.getUTCMonth() === +m[2] - 1 && x.getUTCDate() === +m[3] && +m[1] >= 2000 && +m[1] <= 2100;
}
export function validTime(t) { return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(t || '')); }
/** '7:30 pm' / '19.30' / '1930' -> '19:30'; '' when it is not a time. */
export function normTime(t) {
  const s = String(t == null ? '' : t).trim().toLowerCase().replace(/\s+/g, '');
  if (!s) return '';
  const m = /^(\d{1,2})(?:[:.h]?(\d{2}))?(am|pm)?$/.exec(s);
  if (!m) return null;
  let h = +m[1]; const mi = m[2] ? +m[2] : 0;
  if (m[3]) { if (h < 1 || h > 12) return null; if (m[3] === 'pm' && h !== 12) h += 12; if (m[3] === 'am' && h === 12) h = 0; }
  if (h > 23 || mi > 59) return null;
  return String(h).padStart(2, '0') + ':' + String(mi).padStart(2, '0');
}

/**
 * Checks and converts what a form or a later AI step sent. Returns { row, errors } where row uses the column names.
 * partial: only the fields present are checked and returned (an edit). Otherwise the name is required (a new event).
 * current: the stored row, so an edit is checked together with the values it does not change.
 */
export function cleanEventFields(input, { partial = false, current = null } = {}) {
  const src = input && typeof input === 'object' ? input : {}, row = {}, errors = [];
  const bad = (f, msg) => errors.push({ field: f, message: msg });
  for (const [f, [col, kind, lim]] of Object.entries(FIELDS)) {
    if (!(f in src)) { if (!partial && f === 'name') bad(f, 'Give the event a name.'); continue; }
    const v = src[f];
    if (kind === 'text' || kind === 'long') { row[col] = clean(v, lim); if (f === 'name' && !row[col]) bad(f, 'Give the event a name.'); if (kind === 'text') row[col] = row[col].replace(/\s+/g, ' '); }
    else if (kind === 'enum') { const x = String(v || '').toUpperCase().trim(); if (!lim.includes(x)) bad(f, FIELD_LABEL[f] + ' is not one of the allowed values.'); else row[col] = x; }
    else if (kind === 'date') { const x = String(v || '').trim(); if (x && !validDate(x)) bad(f, FIELD_LABEL[f] + ' must be a date (YYYY-MM-DD).'); else row[col] = x; }
    else if (kind === 'datetime') {
      const x = String(v || '').trim();
      if (x && !(validDate(x) || (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(x) && validDate(x.slice(0, 10)) && validTime(x.slice(11))))) bad(f, FIELD_LABEL[f] + ' must be a date, with an optional time.');
      else row[col] = x;
    }
    else if (kind === 'time') { const x = normTime(v); if (x === null) bad(f, FIELD_LABEL[f] + ' must be a time such as 19:30.'); else row[col] = x; }
    else if (kind === 'int') {
      if (v === '' || v == null) { row[col] = null; continue; }
      const n = Number(v);
      if (!Number.isInteger(n) || n < 0 || n > lim) bad(f, FIELD_LABEL[f] + ' must be a whole number from 0 to ' + lim + '.'); else row[col] = n;
    }
    else if (kind === 'ids') {
      const list = Array.isArray(v) ? v : String(v || '').split(',');
      const ids = [...new Set(list.map((x) => clean(x, 60)).filter(Boolean))];
      if (ids.length > lim) bad(f, 'Too many ' + FIELD_LABEL[f].toLowerCase() + '.'); else row[col] = ids;
    }
    else if (kind === 'id') row[col] = clean(v, 60);
    else if (kind === 'bool') row[col] = v === true || String(v).toLowerCase() === 'true' || v === 'on' || v === 1 || v === '1';
    else if (kind === 'url') {
      const x = String(v || '').trim();
      if (x && !/^data:image\//.test(x) && !/^https:\/\/[^\s"'<>]{1,1500}$/.test(x)) bad(f, 'The poster must be an uploaded picture or an https:// address.');
      else row[col] = x;
    }
  }
  // checks across fields, on the values after this change
  const v = (col) => (col in row ? row[col] : current ? current[col] : undefined);
  const date = v('event_date'), end = v('end_date'), st = v('start_time'), et = v('end_time'), dl = v('registration_deadline');
  if (end && date && end < date) bad('endDate', 'The end date is before the event date.');
  if (st && et && et <= st && (!end || end === date)) bad('endTime', 'The end time must be after the start time (use an end date for events that run past midnight).');
  if (dl && date && dl.slice(0, 10) > date) bad('registrationDeadline', 'The registration deadline is after the event date.');
  const pc = v('players_count'), mp = v('max_players'), tc = v('teams_count'), mt = v('max_teams');
  if (pc != null && mp != null && mp > 0 && pc > mp) bad('playersCount', 'The number of players is higher than the maximum.');
  if (tc != null && mt != null && mt > 0 && tc > mt) bad('teamsCount', 'The number of teams is higher than the maximum.');
  return { row, errors };
}

/** Stored row -> what the browser gets (API field names). */
export function eventOut(e) {
  if (!e) return null;
  const o = { id: e.id, code: e.code, status: e.status, statusLabel: STATUS_LABEL[e.status] || e.status, formatLabel: FORMAT_LABEL[e.format] || e.format, categoryLabel: CATEGORY_LABEL[e.category] || e.category,
    tournamentId: e.tournament_id || '', sourceImportId: e.source_import_id || '', settings: e.settings || {}, version: e.version,
    createdBy: e.created_by, createdAt: e.created_at, updatedBy: e.updated_by, updatedAt: e.updated_at, submittedAt: e.submitted_at || null, publishedBy: e.published_by || '', publishedAt: e.published_at || null,
    completedAt: e.completed_at || null, cancelledAt: e.cancelled_at || null, cancelReason: e.cancel_reason || '',
    model: e.model || 'GROUPS', legacy: e.model === 'LEGACY', championGroupId: e.champion_group_id || '', championAt: e.champion_at || null };
  for (const [col, f] of Object.entries(COL_TO_FIELD)) o[f] = e[col] == null ? (FIELDS[f][1] === 'int' ? null : FIELDS[f][1] === 'ids' ? [] : FIELDS[f][1] === 'bool' ? false : '') : e[col];
  o.tabs = tabsFor(e);
  return o;
}

/** Which list an event belongs to today (Dubai date). */
export function phaseOf(e, today) {
  if (e.status === 'CANCELLED') return 'cancelled';
  if (e.status === 'COMPLETED') return 'completed';
  if (e.status === 'ACTIVE') return 'active';
  const start = e.event_date || '', end = e.end_date || start;
  if (e.status === 'PUBLISHED' && start && start <= today && today <= end) return 'active';
  if (start && end < today) return 'past';      // the day has gone by but nobody marked it completed
  return 'upcoming';
}
export function inScope(e, scope, today) {
  const ph = phaseOf(e, today);
  if (scope === 'upcoming') return ph === 'upcoming';
  if (scope === 'active') return ph === 'active';
  if (scope === 'completed') return ph === 'completed';
  if (scope === 'history') return ph === 'completed' || ph === 'cancelled' || ph === 'past';
  return true;
}

// ---- who may do what. role: 'admin' | 'organizer' | 'player'. manages: this organizer is the event's organizer, creator or staff.
export function canUseModule(role, accessEnabled) { return role === 'admin' || (role === 'organizer' && accessEnabled !== false); }
export function canManage(role, accessEnabled, manages) { return role === 'admin' || (role === 'organizer' && accessEnabled !== false && !!manages); }

/** Status changes: [from list, to, who may] (ADMIN = admins only, MANAGER = admins and the event's organizers). */
export const TRANSITIONS = {
  submit:   { from: ['DRAFT'], to: 'PENDING_APPROVAL', who: 'MANAGER', label: 'Send for approval', audit: 'EVENT_SUBMITTED' },
  return:   { from: ['PENDING_APPROVAL'], to: 'DRAFT', who: 'ADMIN', label: 'Send back to draft', audit: 'EVENT_RETURNED' },
  publish:  { from: ['DRAFT', 'PENDING_APPROVAL'], to: 'PUBLISHED', who: 'ADMIN', label: 'Approve and publish', audit: 'EVENT_PUBLISHED' },
  start:    { from: ['PUBLISHED'], to: 'ACTIVE', who: 'MANAGER', label: 'Mark as active', audit: 'EVENT_STARTED' },
  complete: { from: ['PUBLISHED', 'ACTIVE'], to: 'COMPLETED', who: 'MANAGER', label: 'Mark as completed', audit: 'EVENT_COMPLETED' },
  cancel:   { from: ['DRAFT', 'PENDING_APPROVAL', 'PUBLISHED', 'ACTIVE'], to: 'CANCELLED', who: 'ADMIN', label: 'Cancel event', audit: 'EVENT_CANCELLED' },
};
export function transitionError(name, e, role, accessEnabled, manages) {
  const t = TRANSITIONS[name];
  if (!t) return 'Unknown change.';
  if (t.who === 'ADMIN' ? role !== 'admin' : !canManage(role, accessEnabled, manages)) return t.who === 'ADMIN' ? 'Only an admin can do this.' : 'You do not manage this event.';
  if (!t.from.includes(e.status)) return 'An event that is ' + (STATUS_LABEL[e.status] || e.status).toLowerCase() + ' cannot be changed this way.';
  if (name === 'publish' && !e.event_date) return 'Set the event date before publishing.';
  return '';
}
/** The status buttons this person may use on this event. */
export function allowedTransitions(e, role, accessEnabled, manages) {
  return Object.keys(TRANSITIONS).filter((n) => !transitionError(n, e, role, accessEnabled, manages));
}
export function editable(e) { return !['COMPLETED', 'CANCELLED'].includes(e.status); }
export function deletable(e) { return ['DRAFT', 'CANCELLED'].includes(e.status); }

/** Field-by-field difference for the audit log (old -> new), long texts shortened. */
export function diffRow(before, row) {
  const out = {};
  for (const [col, val] of Object.entries(row)) {
    const a = before[col], b = val;
    if (JSON.stringify(a == null ? null : a) === JSON.stringify(b == null ? null : b)) continue;
    const cut = (x) => (typeof x === 'string' && x.length > 200 ? x.slice(0, 200) + '…' : x);
    out[COL_TO_FIELD[col] || col] = { from: cut(a == null ? null : a), to: cut(b) };
  }
  return out;
}

/** Today in Dubai (the app's time zone), YYYY-MM-DD. */
export function dubaiToday(now = new Date()) { return new Date(now.getTime() + 4 * 3600000).toISOString().slice(0, 10); }
