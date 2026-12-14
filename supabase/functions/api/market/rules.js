// market/rules.js - the Padel Community Marketplace's rules (26cd-1). Pure functions: no database, no network, no clock of their own.
// Used by market/service.js on the server and by the Node tests. The browser gets the labels from market/meta.
//
//   validate(input, ctx)          cleans and checks a listing form for its kind -> { fields, lf, privateDetails, errors }
//   splitEdit(cur, next)          which changed fields apply at once and which need an organizer's approval
//   phoneDigits(phone)            a phone number as WhatsApp wants it (international digits), or '' when it is not usable
//   contactMessage(kind, title)   the prepared WhatsApp text for each kind;  waLink(digits, text)  the wa.me link
//   effectiveStatus(l, now)       a published or paused listing past its expiry date is EXPIRED, whether or not the tick has run
//   ownerActions / modActions     what the owner / a moderator may do with a listing now
//   similarity(a, b)              how alike two titles are (0..1), for the duplicate warning
//   sniffImage(bytes)             the real picture type from the first bytes, and its size in pixels

export const KINDS = ['SALE', 'FREE', 'WANTED', 'LOST', 'FOUND'];
export const KIND_LABEL = { SALE: 'For sale', FREE: 'Free', WANTED: 'Looking for', LOST: 'Lost', FOUND: 'Found' };
export const CONDITIONS = ['NEW', 'LIKE_NEW', 'GOOD', 'USED', 'PARTS'];
export const CONDITION_LABEL = { NEW: 'Brand new', LIKE_NEW: 'Like new', GOOD: 'Good', USED: 'Used', PARTS: 'For parts / repair' };
export const STATUSES = ['PENDING', 'CHANGES', 'REJECTED', 'PUBLISHED', 'PAUSED', 'SUSPENDED', 'EXPIRED', 'COMPLETED', 'REMOVED'];
export const STATUS_LABEL = { PENDING: 'Pending approval', CHANGES: 'Changes requested', REJECTED: 'Rejected', PUBLISHED: 'Published', PAUSED: 'Paused',
  SUSPENDED: 'Suspended', EXPIRED: 'Expired', COMPLETED: 'Completed', REMOVED: 'Removed' };
export const OUTCOME_OF = { SALE: 'SOLD', FREE: 'GIVEN', WANTED: 'FULFILLED', LOST: 'RECOVERED', FOUND: 'RETURNED' };
export const OUTCOME_LABEL = { SOLD: 'Sold', GIVEN: 'Given away', FULFILLED: 'Fulfilled', RECOVERED: 'Recovered', RETURNED: 'Returned to owner' };
export const REPORT_REASONS = ['INAPPROPRIATE', 'MISLEADING', 'SPAM', 'SUSPICIOUS', 'OTHER'];
export const REPORT_LABEL = { INAPPROPRIATE: 'Inappropriate content', MISLEADING: 'Misleading information', SPAM: 'Spam', SUSPICIOUS: 'Suspicious advertisement', OTHER: 'Other concern' };
export const SORTS = ['NEWEST', 'OLDEST', 'PRICE_ASC', 'PRICE_DESC'];
export const SORT_LABEL = { NEWEST: 'Newest first', OLDEST: 'Oldest first', PRICE_ASC: 'Price: low to high', PRICE_DESC: 'Price: high to low' };
export const MAX_IMAGES = 4;
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
export const MAX_IMAGE_SIDE = 6000;
export const MAX_PRICE = 100000;
export const COMPLETED_DAYS = 30;            // completed listings stay in the Completed / Resolved filters this long
export const LF = (kind) => kind === 'LOST' || kind === 'FOUND';
/** Statuses where an edit becomes a revision: the listing is (or can return to being) public without another approval. */
export const LIVE = ['PUBLISHED', 'PAUSED'];
export const EDITABLE = ['PENDING', 'CHANGES', 'REJECTED', 'EXPIRED', 'PUBLISHED', 'PAUSED'];
/** The fields that change what players read: an edit to any of them on a live listing waits for approval. */
export const REVIEW_FIELDS = ['title', 'description', 'category_id', 'condition', 'event_date', 'place', 'extra', 'private_details'];
export const NOW_FIELDS = ['price', 'location_id', 'location_text', 'contact_mode', 'contact_phone'];

// ------------------------------------------------------------ text
const CTRL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F‪-‮⁦-⁩]/g;
/** One line: control characters and direction overrides out, runs of spaces made one. */
export const line = (v) => String(v == null ? '' : v).replace(CTRL, '').replace(/\s+/g, ' ').trim();
/** Several lines: as typed, without control characters, at most two empty lines in a row. */
export const block = (v) => String(v == null ? '' : v).replace(/\r\n?/g, '\n').replace(CTRL, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

/** Today in Dubai as YYYY-MM-DD. */
export const dubaiToday = (now) => new Date(now.getTime() + 4 * 3600 * 1000).toISOString().slice(0, 10);
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;

// ------------------------------------------------------------ phones and WhatsApp
/**
 * WhatsApp wants the full international number as digits only. "+971 50 118 2244", "00971501182244" and the local "050 118 2244"
 * all give 971501182244 (the same rule as the engine's whatsappDigits). A number needs 8 to 15 digits (E.164) to be used.
 */
export function phoneDigits(phone) {
  const raw = String(phone == null ? '' : phone).trim();
  if (!raw || /[a-z]/i.test(raw)) return '';
  let d = raw.replace(/\D/g, '');
  if (d.indexOf('00') === 0) d = d.slice(2);
  else if (d.charAt(0) === '0' && d.length >= 9 && d.length <= 10) d = '971' + d.slice(1);
  if (d.length < 8 || d.length > 15 || d.charAt(0) === '0') return '';
  return d;
}
export const waLink = (digits, text) => 'https://wa.me/' + digits + (text ? '?text=' + encodeURIComponent(text) : '');
/** The message the WhatsApp chat opens with, per kind (the spec's wording). */
export function contactMessage(kind, title) {
  const t = line(title);
  switch (kind) {
    case 'FREE': return `Hi! I saw your free item '${t}' on our Padel Community Marketplace. I would love to have it if still available.`;
    case 'WANTED': return `Hi! I saw your request '${t}' on our Padel Community Marketplace. I may have something that could help you.`;
    case 'LOST': return `Hi! I saw your lost item announcement '${t}'. I may have some information that could help you.`;
    case 'FOUND': return `Hi! I saw your found item announcement '${t}'. I believe this might be mine. Can we coordinate to identify and collect it?`;
    default: return `Hi! I saw your advertisement '${t}' on our Padel Community Marketplace. Is it still available?`;
  }
}

// ------------------------------------------------------------ the form
/**
 * input (from the browser, camelCase): kind, title, description, categoryId, price, condition, locationId, locationText, contactMode,
 *   contactPhone, eventDate, place, extra, privateDetails, assisted
 * ctx: { categories: Set of active ids, locations: Set of active ids, today: 'YYYY-MM-DD', assistedPhone: '' }
 * Returns { fields (snake_case listing columns), lf (market_lost_found columns or null), privateDetails (string or null), errors }.
 */
export function validate(input, ctx) {
  const x = input || {}, errors = [], err = (field, message) => errors.push({ field, message });
  const kind = String(x.kind || '').toUpperCase();
  if (!KINDS.includes(kind)) { err('kind', 'Choose what kind of listing this is.'); return { fields: null, lf: null, privateDetails: null, errors }; }
  const f = { kind };
  f.title = line(x.title);
  if (f.title.length < 3) err('title', kind === 'WANTED' ? 'Say what you are looking for (at least 3 characters).' : 'Enter a title (at least 3 characters).');
  else if (f.title.length > 80) err('title', 'Keep the title under 80 characters.');
  f.description = block(x.description);
  if (!f.description && kind !== 'FOUND') err('description', 'Enter a description.');
  else if (f.description.length > 2000) err('description', 'Keep the description under 2,000 characters.');

  const cat = line(x.categoryId);
  f.category_id = cat || null;
  if (cat && !(ctx.categories || new Set()).has(cat)) err('categoryId', 'Choose a category from the list.');
  if (!cat && kind === 'SALE') err('categoryId', 'Choose a category.');

  const priceRaw = x.price === undefined || x.price === null ? '' : String(x.price).replace(/,/g, '').trim();
  if (kind === 'FREE') f.price = 0;
  else if (kind === 'SALE' || (kind === 'WANTED' && priceRaw !== '')) {
    const n = Number(priceRaw);
    if (priceRaw === '' || !isFinite(n)) err('price', kind === 'SALE' ? 'Enter a price in AED.' : 'Enter the budget as a number, or leave it empty.');
    else if (n < 0 || n > MAX_PRICE) err('price', 'The price must be between 0 and 100,000 AED.');
    else if (Math.round(n * 100) !== n * 100) err('price', 'Use at most two decimals.');
    f.price = priceRaw === '' || !isFinite(n) ? null : Math.round(n * 100) / 100;
  } else f.price = null;

  const cond = String(x.condition || '').toUpperCase();
  f.condition = LF(kind) ? '' : cond;
  if (!LF(kind) && cond && !CONDITIONS.includes(cond)) err('condition', 'Choose a condition from the list.');

  const loc = line(x.locationId);
  f.location_id = loc || null;
  if (loc && !(ctx.locations || new Set()).has(loc)) err('locationId', 'Choose a location from the list.');
  f.location_text = line(x.locationText);
  if (f.location_text.length > 80) err('locationText', 'Keep the location under 80 characters.');

  const assisted = kind === 'FOUND' && (x.assisted === true || x.assisted === 'true');
  const mode = assisted ? 'ORGANIZER' : String(x.contactMode || 'REGISTERED').toUpperCase();
  f.contact_mode = ['REGISTERED', 'OTHER', 'ORGANIZER'].includes(mode) && (mode !== 'ORGANIZER' || assisted) ? mode : 'REGISTERED';
  f.contact_phone = '';
  if (f.contact_mode === 'OTHER') {
    const d = phoneDigits(x.contactPhone);
    if (!d) err('contactPhone', 'Enter a WhatsApp number with its country code, for example +971 50 123 4567.');
    f.contact_phone = d ? '+' + d : line(x.contactPhone).slice(0, 30);
  }
  if (assisted && !phoneDigits(ctx.assistedPhone)) err('assisted', 'Returning through an organizer is not available yet. Choose your own number instead.');

  let lf = null, privateDetails = null;
  if (LF(kind)) {
    const d = line(x.eventDate);
    lf = { event_date: d || null, place: line(x.place), extra: block(x.extra), assisted };
    if (d && !isDate(d)) err('eventDate', 'Enter the date as YYYY-MM-DD.');
    else if (d && ctx.today && d > ctx.today) err('eventDate', `The date ${kind === 'LOST' ? 'lost' : 'found'} cannot be in the future.`);
    else if (d && ctx.today && d < String(Number(ctx.today.slice(0, 4)) - 1) + ctx.today.slice(4)) err('eventDate', 'The date must be within the last year.');
    if (lf.place.length > 120) err('place', 'Keep the place under 120 characters.');
    if (lf.extra.length > 1000) err('extra', 'Keep the extra details under 1,000 characters.');
    if (kind === 'FOUND') {
      privateDetails = block(x.privateDetails);
      if (privateDetails.length > 1000) err('privateDetails', 'Keep the private details under 1,000 characters.');
    }
  }
  return { fields: f, lf, privateDetails, errors };
}

/** Flat view of a listing for comparing edits: listing columns + Lost & Found columns + private details. */
export function flat(l, lf, priv) {
  const o = {};
  ['title', 'description', 'category_id', 'condition', 'price', 'location_id', 'location_text', 'contact_mode', 'contact_phone'].forEach((k) => { o[k] = l[k] == null ? null : l[k]; });
  o.price = o.price == null ? null : Number(o.price);
  if (lf) { o.event_date = lf.event_date ? (lf.event_date instanceof Date ? lf.event_date.toISOString() : String(lf.event_date)).slice(0, 10) : null; o.place = lf.place || ''; o.extra = lf.extra || ''; }
  if (priv != null) o.private_details = priv;
  return o;
}
/** Which changed fields apply at once (price, location, contact) and which wait for approval (what players read). */
export function splitEdit(cur, next) {
  const now = {}, review = {};
  const same = (a, b) => (a == null || a === '' ? null : a) === (b == null || b === '' ? null : b);
  Object.keys(next).forEach((k) => {
    if (same(cur[k], next[k])) return;
    if (NOW_FIELDS.includes(k)) now[k] = next[k];
    else if (REVIEW_FIELDS.includes(k)) review[k] = next[k] == null ? '' : next[k];
  });
  return { now, review };
}

// ------------------------------------------------------------ status
const ms = (v) => (v ? new Date(v).getTime() : NaN);
export function effectiveStatus(l, now) {
  if (LIVE.includes(l.status) && l.expires_at && ms(l.expires_at) <= now.getTime()) return 'EXPIRED';
  return l.status;
}
export const expiryFrom = (kind, settings, from) => new Date(from.getTime() + (LF(kind) ? settings.lf_expiry_days : settings.expiry_days) * 86400000);

/** What the owner may do now (keys match market/status and market/update). */
export function ownerActions(l, now, hasRevision) {
  const s = effectiveStatus(l, now), a = [];
  if (EDITABLE.includes(s)) a.push('edit');
  if (s === 'CHANGES' || s === 'REJECTED') a.push('resubmit');
  if (s === 'PUBLISHED') a.push('pause');
  if (s === 'PAUSED') a.push('reactivate');
  if (['PUBLISHED', 'PAUSED', 'EXPIRED'].includes(s)) a.push('complete');
  if (s === 'EXPIRED') a.push('renew');
  if (hasRevision) a.push('withdrawEdit');
  if (s !== 'REMOVED') a.push('delete');
  return a;
}
/** What a moderator may do now. Nothing on their own listing. */
export function modActions(l, now, hasRevision, settings) {
  const s = effectiveStatus(l, now), a = [];
  if (s === 'PENDING') a.push('approve', 'reject', 'changes');
  if (s === 'PUBLISHED' || s === 'PAUSED') a.push('suspend');
  if (s === 'SUSPENDED') a.push('reinstate');
  if (s === 'PUBLISHED') a.push(l.featured_until && ms(l.featured_until) > now.getTime() ? 'unfeature' : 'feature');
  if (LF(l.kind) && !['COMPLETED', 'REMOVED'].includes(s)) a.push(l.priority === 'URGENT' ? 'normal' : 'urgent');
  if (['PUBLISHED', 'PAUSED', 'EXPIRED'].includes(s)) a.push('extend');
  if (LF(l.kind) && ['PUBLISHED', 'PAUSED', 'EXPIRED'].includes(s)) a.push('resolve');
  if (hasRevision) a.push('revisionApprove', 'revisionReject');
  if (s !== 'REMOVED') a.push('remove');
  return a;
}
/** Where a listing sits in My Marketplace. */
export function mineTab(l, now) {
  const s = effectiveStatus(l, now);
  if (s === 'COMPLETED') return LF(l.kind) ? 'LF_RESOLVED' : l.outcome || 'COMPLETED';
  return s;
}

// ------------------------------------------------------------ duplicates
const grams = (s) => {
  const t = ' ' + String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9؀-ۿ]+/g, ' ').trim() + ' ';
  const g = new Set(); for (let i = 0; i < t.length - 2; i++) g.add(t.slice(i, i + 3)); return g;
};
/** Dice coefficient on letter trigrams: 1 = the same words, about 0.5 and up = clearly alike. */
export function similarity(a, b) {
  const A = grams(a), B = grams(b);
  if (!A.size || !B.size) return 0;
  let n = 0; A.forEach((x) => { if (B.has(x)) n++; });
  return (2 * n) / (A.size + B.size);
}
export const DUPLICATE_AT = 0.55;

// ------------------------------------------------------------ pictures
/** The real type from the first bytes (the file name and the browser's word are not trusted), plus width and height where readable. */
export function sniffImage(b) {
  const u = (i) => b[i], be16 = (i) => (b[i] << 8) | b[i + 1], le16 = (i) => b[i] | (b[i + 1] << 8), le24 = (i) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
  if (!b || b.length < 16) return { mime: '' };
  if (u(0) === 0x89 && u(1) === 0x50 && u(2) === 0x4e && u(3) === 0x47 && u(4) === 0x0d && u(5) === 0x0a && u(6) === 0x1a && u(7) === 0x0a) {
    return { mime: 'image/png', width: b.length >= 24 ? (be16(16) << 16) + be16(18) : 0, height: b.length >= 24 ? (be16(20) << 16) + be16(22) : 0 };
  }
  if (u(0) === 0xff && u(1) === 0xd8 && u(2) === 0xff) {
    let i = 2, width = 0, height = 0;
    while (i + 9 < b.length) {
      if (u(i) !== 0xff) { i++; continue; }
      const m = u(i + 1);
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) { height = be16(i + 5); width = be16(i + 7); break; }
      i += 2 + be16(i + 2);
    }
    return { mime: 'image/jpeg', width, height };
  }
  if (u(0) === 0x52 && u(1) === 0x49 && u(2) === 0x46 && u(3) === 0x46 && u(8) === 0x57 && u(9) === 0x45 && u(10) === 0x42 && u(11) === 0x50) {
    const fourcc = String.fromCharCode(u(12), u(13), u(14), u(15));
    let width = 0, height = 0;
    if (fourcc === 'VP8X' && b.length >= 30) { width = le24(24) + 1; height = le24(27) + 1; }
    else if (fourcc === 'VP8 ' && b.length >= 30) { width = le16(26) & 0x3fff; height = le16(28) & 0x3fff; }
    else if (fourcc === 'VP8L' && b.length >= 25) { const v = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24); width = (v & 0x3fff) + 1; height = ((v >>> 14) & 0x3fff) + 1; }
    return { mime: 'image/webp', width, height };
  }
  return { mime: '' };
}
export const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
