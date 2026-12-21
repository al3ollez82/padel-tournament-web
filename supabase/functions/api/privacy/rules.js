// privacy/rules.js - pure rules of the data protection module (26da-1). No database, no network: tested in tests/v26da.test.js.
//   KINDS / STATUSES / PURPOSES          the allowed values (mirror the check constraints in supabase/60_data_protection.sql)
//   FALLBACK_DOCS                        the document versions shipped with this release (used when the table is not there yet)
//   checkRequest(f)                      a new privacy request from a player: { kind, details } or { error }
//   checkStatusChange(from, to)          an admin moving a request along
//   checkIncident(f)                     a security incident record
//   checkRetention(f)                    a retention setting (period in days or empty = not decided)
//   accepted(v)                          a checkbox value from a form or JSON (true / 'true' / 'on' / 'yes' / '1')
//   photoPath(url)                       the storage path of a profile picture link, or ''
//   exportFileName(username, date)       jvt-padel-my-data-<username>-<date>.json

export const KINDS = ['ACCESS', 'EXPORT', 'CORRECTION', 'DELETION', 'OBJECTION', 'RESTRICTION', 'QUESTION', 'OTHER'];
export const KIND_LABEL = {
  ACCESS: 'Access to my data', EXPORT: 'A copy of my data', CORRECTION: 'Correct my data', DELETION: 'Delete my account',
  OBJECTION: 'Object to a use of my data', RESTRICTION: 'Limit a use of my data', QUESTION: 'A question about privacy', OTHER: 'Something else',
};
export const STATUSES = ['OPEN', 'IN_PROGRESS', 'COMPLETED', 'REJECTED', 'CANCELLED'];
export const OPEN_STATUSES = ['OPEN', 'IN_PROGRESS'];
export const PURPOSES = ['PRIVACY_NOTICE', 'TERMS', 'MARKETING_WHATSAPP'];
export const DOC_KINDS = ['PRIVACY', 'TERMS', 'COOKIES', 'MARKETING'];
export const PURPOSE_DOC = { PRIVACY_NOTICE: 'PRIVACY', TERMS: 'TERMS', MARKETING_WHATSAPP: 'MARKETING' };
export const FALLBACK_DOCS = {
  PRIVACY: { id: 'privacy-2.0', kind: 'PRIVACY', version: '2.0', title: 'Privacy Policy', url: '/privacy-policy' },
  TERMS: { id: 'terms-1.0', kind: 'TERMS', version: '1.0', title: 'Terms and Conditions', url: '/terms-and-conditions' },
  COOKIES: { id: 'cookies-1.0', kind: 'COOKIES', version: '1.0', title: 'Cookie Policy', url: '/cookie-policy' },
  MARKETING: { id: 'marketing-1.0', kind: 'MARKETING', version: '1.0', title: 'Club news on WhatsApp', url: '/privacy-policy#marketing' },
};
export const SEVERITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
export const INCIDENT_STATUSES = ['OPEN', 'CONTAINED', 'RESOLVED', 'CLOSED'];
export const RETENTION_ACTIONS = ['REDACT', 'ANONYMIZE', 'REVIEW', 'KEEP'];
export const MAX_OPEN_REQUESTS = 5;
export const ANON_PREFIX = 'deleted-';

const line = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, n);

export function accepted(v) { return v === true || ['true', 'on', 'yes', '1'].includes(String(v == null ? '' : v).toLowerCase()); }

export function checkRequest(f) {
  f = f || {};
  const kind = String(f.kind || '').toUpperCase();
  if (!KINDS.includes(kind)) return { error: 'Choose what you would like us to do.' };
  const details = line(f.details, 2000);
  if (['CORRECTION', 'OBJECTION', 'RESTRICTION', 'QUESTION', 'OTHER'].includes(kind) && details.length < 5) return { error: 'Tell us a little more, so we can help.' };
  return { kind, details };
}

const NEXT = { OPEN: ['IN_PROGRESS', 'COMPLETED', 'REJECTED', 'CANCELLED'], IN_PROGRESS: ['OPEN', 'COMPLETED', 'REJECTED', 'CANCELLED'], COMPLETED: [], REJECTED: [], CANCELLED: [] };
export function checkStatusChange(from, to) {
  if (!STATUSES.includes(to)) return 'Unknown status.';
  if (from === to) return '';
  return (NEXT[from] || []).includes(to) ? '' : 'A ' + String(from).toLowerCase().replace('_', ' ') + ' request cannot become ' + String(to).toLowerCase().replace('_', ' ') + '.';
}

const dateOrNull = (v) => { const s = String(v == null ? '' : v).trim(); if (!s) return null; const d = new Date(s); return isNaN(d.getTime()) ? undefined : d.toISOString(); };
export function checkIncident(f) {
  f = f || {};
  const out = {
    title: line(f.title, 200), severity: String(f.severity || 'MEDIUM').toUpperCase(), status: String(f.status || 'OPEN').toUpperCase(),
    description: line(f.description, 4000), data_categories: line(f.dataCategories, 500), actions: line(f.actions, 4000),
    affected_count: f.affectedCount === '' || f.affectedCount == null ? null : Number(f.affectedCount),
    detected_at: dateOrNull(f.detectedAt), regulator_notified_at: dateOrNull(f.regulatorNotifiedAt), people_notified_at: dateOrNull(f.peopleNotifiedAt),
  };
  if (!out.title) return { error: 'Give the incident a short title.' };
  if (!SEVERITIES.includes(out.severity)) return { error: 'Choose a severity.' };
  if (!INCIDENT_STATUSES.includes(out.status)) return { error: 'Choose a status.' };
  if (out.affected_count !== null && !(Number.isInteger(out.affected_count) && out.affected_count >= 0)) return { error: 'The number of people affected must be a whole number.' };
  for (const k of ['detected_at', 'regulator_notified_at', 'people_notified_at']) if (out[k] === undefined) return { error: 'One of the dates is not valid.' };
  return { fields: out };
}

export function checkRetention(f) {
  f = f || {};
  const raw = f.retentionDays;
  const days = raw === '' || raw == null ? null : Number(raw);
  if (days !== null && !(Number.isInteger(days) && days >= 1 && days <= 36500)) return { error: 'The period is a whole number of days (1 to 36500), or empty while it is not decided.' };
  const enabled = accepted(f.enabled);
  if (enabled && days === null) return { error: 'Set a period before switching this category on.' };
  return { fields: { retention_days: days, enabled } };
}

export function photoPath(url) {
  const m = /\/images\/(players\/[A-Za-z0-9._-]+\.(?:jpe?g|png|webp))(?:[?#]|$)/.exec(String(url || ''));
  return m ? m[1] : '';
}

export function exportFileName(username, date) {
  return 'jvt-padel-my-data-' + String(username || 'account').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').slice(0, 40) + '-' + String(date || '').slice(0, 10) + '.json';
}

// ------------------------------------------------------------ 26dc: what other players may see of a person
/** key in the app -> column of privacy_preferences, and the words of the audit line. */
export const VISIBILITY = [
  ['showPhone', 'show_phone', 'Mobile number'],
  ['showEmail', 'show_email', 'E-mail address'],
  ['showPhoto', 'show_photo', 'Profile picture'],
  ['showStats', 'show_stats', 'Statistics'],
  ['allowWhatsapp', 'allow_whatsapp', 'WhatsApp contact'],
];
/**
 * The five switches of one person as true / false. row = their privacy_preferences row (or nothing), role = players.role.
 * Not chosen (null) = private for players, visible for organizers and admins. A row read before migration 61 has no show_photo
 * column: its show_phone was only a default, so only a "hidden" counts. An anonymised account shows nothing.
 */
export function visibilityOf(row, role) {
  const staff = role === 'organizer' || role === 'admin', old = !!row && !('show_photo' in row), out = {};
  VISIBILITY.forEach(([key, col]) => {
    const v = row ? row[col] : null;
    out[key] = row && row.anonymized_at ? false : v === false ? false : v === true && !old ? true : staff;
  });
  return out;
}
