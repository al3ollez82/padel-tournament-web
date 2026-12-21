// templates.js - the text of every WhatsApp message, in one place. Pure functions: (data, ctx) -> string.
// Data is prepared by events.js (names, formatted dates); nothing here knows about the database or the provider.
// ctx: { brand, appUrl, name }  (name = the recipient's first name)

export const EVENTS = ['registration', 'partner_invitation', 'partner_accepted', 'draw_released', 'match_reminder', 'attendance', 'results', 'winner', 'event_update', 'market_update', 'promotion'];
// 26da: marketing messages. Sent only to players who opted in (privacy_preferences.marketing_whatsapp); every other event is operational.
export const MARKETING_EVENTS = ['promotion'];
export const EVENT_LABEL = {
  registration: 'Registration confirmation',
  partner_invitation: 'Partner invitation',
  partner_accepted: 'Partner accepted',
  draw_released: 'Draw released',
  match_reminder: 'Match reminder',
  attendance: 'Attendance confirmation',
  results: 'Results',
  winner: 'Winner',
  event_update: 'Events: published, changes and announcements',
  market_update: 'Marketplace: listing approved, rejected, changes requested, expiring',
  promotion: 'Club news and offers (marketing: only players who opted in)',
  test: 'Test message',
};

const clean = (v) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
const hi = (ctx) => (ctx.name ? `Hi ${clean(ctx.name)}` : 'Hi');
const foot = (ctx) => `\n\n${clean(ctx.brand) || 'JVT Padel Community'}${ctx.appUrl ? '\n' + clean(ctx.appUrl) : ''}`;
const when = (d) => [d.dateLabel, d.time].filter(Boolean).map(clean).join(' at ');
const MEDAL = { 1: '🥇', 2: '🥈', 3: '🥉' };
const PLACE = { 1: 'champions', 2: 'runners-up', 3: 'in third place' };

const T = {
  registration(d, ctx) {
    if (d.kind === 'account') return `${hi(ctx)}, your JVT Padel account is approved. You can now sign in and join tournaments and leagues. 🎾` + foot(ctx);
    if (d.kind === 'waiting') return `${hi(ctx)}, you are on the waiting list for *${clean(d.eventName)}*${d.dateLabel ? ' (' + clean(d.dateLabel) + ')' : ''}. We will message you if a place opens up.` + foot(ctx);
    if (d.kind === 'league') return `${hi(ctx)}, you are registered in the league *${clean(d.eventName)}*${d.division ? ', ' + clean(d.division) : ''}. See you on court! 🎾` + foot(ctx);
    return `${hi(ctx)}, your registration for *${clean(d.eventName)}*${d.dateLabel ? ' on ' + clean(d.dateLabel) : ''} is confirmed${d.partner ? ' (with ' + clean(d.partner) + ')' : ''}. 🎾` + foot(ctx);
  },
  partner_invitation(d, ctx) {
    return `${hi(ctx)}, *${clean(d.fromName)}* invited you to be their partner in *${clean(d.eventName)}*${d.dateLabel ? ' (' + clean(d.dateLabel) + ')' : ''}. Open the app to accept or decline.` + foot(ctx);
  },
  partner_accepted(d, ctx) {
    return `${hi(ctx)}, *${clean(d.partnerName)}* accepted your partner request for *${clean(d.eventName)}*. Your team is confirmed. 🤝` + foot(ctx);
  },
  draw_released(d, ctx) {
    if (d.kind === 'league') return `${hi(ctx)}, the matches for *${clean(d.eventName)}*${d.division ? ', ' + clean(d.division) : ''} are out${when(d) ? ' for ' + when(d) : ''}.${d.court ? ' Court: ' + clean(d.court) + '.' : ''} Open the app for your schedule.` + foot(ctx);
    if (d.kind === 'knockout') return `${hi(ctx)}, the knockout draw for *${clean(d.eventName)}* is out.${d.round ? ' You play in the ' + clean(d.round) + '.' : ''}${when(d) ? ' First match: ' + when(d) + '.' : ''} Good luck! 🎾` + foot(ctx);
    return `${hi(ctx)}, the draw for *${clean(d.eventName)}* is out.${d.group ? ' You are in *' + clean(d.group) + '*.' : ''}${d.court ? ' Court: ' + clean(d.court) + '.' : ''}${when(d) ? ' First match: ' + when(d) + '.' : ''} Open the app for the full schedule.` + foot(ctx);
  },
  match_reminder(d, ctx) {
    return `⏰ ${hi(ctx)}, reminder: your match in *${clean(d.eventName)}* starts ${when(d) ? clean(when(d)) : 'soon'}${d.court ? ' on ' + clean(d.court) : ''}.${d.opponents ? ' Opponents: ' + clean(d.opponents) + '.' : ''}` + foot(ctx);
  },
  attendance(d, ctx) {
    if (d.mode === 'request') return `${hi(ctx)}, *${clean(d.eventName)}*${d.division ? ', ' + clean(d.division) : ''}${d.dateLabel ? ' on ' + clean(d.dateLabel) : ''} is open. Please confirm in the app whether you will play.` + foot(ctx);
    return d.answer === 'YES'
      ? `${hi(ctx)}, your attendance for *${clean(d.eventName)}*${d.dateLabel ? ' on ' + clean(d.dateLabel) : ''} is confirmed. ✅` + foot(ctx)
      : `${hi(ctx)}, we noted that you will not play in *${clean(d.eventName)}*${d.dateLabel ? ' on ' + clean(d.dateLabel) : ''}.${d.replacement ? ' Your replacement: ' + clean(d.replacement) + '.' : ''}` + foot(ctx);
  },
  results(d, ctx) {
    const outcome = d.won === true ? 'You won! 🎉' : d.won === false ? 'Better luck next time.' : 'It was a draw.';
    return `${hi(ctx)}, result in *${clean(d.eventName)}*: ${clean(d.us)} *${clean(d.scoreUs)}-${clean(d.scoreThem)}* ${clean(d.them)}. ${outcome}` + foot(ctx);
  },
  winner(d, ctx) {
    const place = Number(d.place) || 1;
    if (d.kind === 'PLATE') return `🏆 ${hi(ctx)}, congratulations! You won the *Plate* of *${clean(d.eventName)}*.` + foot(ctx);
    return `${MEDAL[place] || '🏆'} ${hi(ctx)}, congratulations! You finished ${PLACE[place] || 'on the podium'} in *${clean(d.eventName)}*.` + foot(ctx);
  },
  // v26bz: the Events module. kind: published | changed | announcement
  event_update(d, ctx) {
    const ev = `*${clean(d.eventName)}*`;
    if (d.kind === 'announcement') return `📣 ${hi(ctx)}, news from ${ev}: *${clean(d.title)}*${clean(d.body) ? '\n' + String(d.body).trim().slice(0, 1500) : ''}` + foot(ctx);
    if (d.kind === 'changed') {
      const lines = (d.lines || []).map(clean).filter(Boolean).slice(0, 12);
      return `${hi(ctx)}, ${ev} has changed:${lines.length ? '\n' + lines.map((l) => '• ' + l).join('\n') : ' see the app for details.'}\nOpen the app for your full schedule.` + foot(ctx);
    }
    const bits = [d.group ? 'You are in *' + clean(d.group) + '*.' : '', d.partner ? 'Partner: ' + clean(d.partner) + '.' : '', d.first ? 'First match: ' + clean(d.first) + '.' : ''].filter(Boolean).join(' ');
    return `🎾 ${hi(ctx)}, you are in ${ev}${d.dateLabel ? ' on ' + clean(d.dateLabel) : ''}${d.venue ? ' at ' + clean(d.venue) : ''}. ${bits ? bits + ' ' : ''}See it under My Events in the app.` + foot(ctx);
  },
  // 26cd: the Padel Community Marketplace. kind: approved | rejected | changes | expiring
  market_update(d, ctx) {
    const t = `*${clean(d.title || d.eventName)}*`, why = String(d.reason || '').trim().slice(0, 500);
    if (d.kind === 'rejected') return `${hi(ctx)}, your marketplace listing ${t} was not approved.${why ? '\nReason: ' + why : ''}\nYou can edit it and submit it again in My Marketplace.` + foot(ctx);
    if (d.kind === 'changes') return `${hi(ctx)}, an organizer asked for changes to your marketplace listing ${t}:${why ? '\n' + why : ''}\nEdit it in My Marketplace and submit it again.` + foot(ctx);
    if (d.kind === 'expiring') return `⏰ ${hi(ctx)}, your marketplace listing ${t} expires${d.dateLabel ? ' on ' + clean(d.dateLabel) : ' soon'}. Renew it in My Marketplace if it is still current.` + foot(ctx);
    return `✅ ${hi(ctx)}, your listing ${t} is approved and now published in the Padel Community Marketplace.` + foot(ctx);
  },
  promotion(d, ctx) {
    return `${hi(ctx)}, ` + [d.eventName ? '*' + clean(d.eventName) + '*' : '', clean(d.body)].filter(Boolean).join('\n') + foot(ctx) + '\n\nYou get club news because you chose it. Switch it off any time in Privacy & Data Protection.';
  },
  test(d, ctx) { return clean(d.body) ? String(d.body).slice(0, 4000) : `✅ Test message from ${clean(ctx.brand) || 'JVT Padel Community'}. WhatsApp notifications are working.`; },
};

/** The text for one event. Unknown events throw, so a typo shows up in tests rather than as an empty message. */
export function render(event, data, ctx = {}) {
  const fn = T[event];
  if (!fn) throw new Error('Unknown notification event: ' + event);
  return fn(data || {}, ctx).slice(0, 4000);
}
