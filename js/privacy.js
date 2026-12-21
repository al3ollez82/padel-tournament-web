/*
 * v26da: Privacy Center (#/privacy), for every signed-in person.
 *   tabs  data      what the app keeps about me, Download my data (JSON), ask for a correction
 *         choices   what other players can see of me (26dc: phone, email, picture, statistics, WhatsApp contact; also on Profile), club news on WhatsApp (marketing, opt-in), match messages on WhatsApp
 *         requests  my privacy requests (access, copy, correction, deletion, objection, ...), cancel an open one, delete my account
 *         history   my consent history and the current policy versions
 * Everything goes through the Supabase server (privacy/... routes in supabase/functions/api/privacy/service.js); the server
 * checks who is asking on every call. In demo and Google Sheet mode only the policy links are shown.
 */
(function () {
  'use strict';
  var UI = window.PadelUI, E = UI.E, S = UI.S, esc = UI.esc, V = UI.views, A = UI.acts, F = UI.forms, C = UI.changes;

  var TABS = [['data', 'My data'], ['choices', 'My choices'], ['requests', 'Requests'], ['history', 'Consent history']];
  var STATUS_PILL = { OPEN: 'gold', IN_PROGRESS: 'warn', COMPLETED: 'ok', REJECTED: 'bad', CANCELLED: '' };
  var STATUS_TEXT = { OPEN: 'Sent', IN_PROGRESS: 'Being handled', COMPLETED: 'Done', REJECTED: 'Declined', CANCELLED: 'Cancelled' };
  var PURPOSE_TEXT = { PRIVACY_NOTICE: 'Privacy Policy read', TERMS: 'Terms and Conditions accepted', MARKETING_WHATSAPP: 'Club news on WhatsApp' };
  var SOURCE_TEXT = { REGISTER: 'when you created your account', PRIVACY_CENTER: 'in Privacy & my data', ADMIN: 'by an admin, at your request', IMPORT: 'imported' };
  var pv = { userId: '', data: null, loading: false, error: '' };

  function when(v) {
    if (!v) return '';
    var d = new Date(v); if (isNaN(d.getTime())) return String(v);
    return d.toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  function load(force) {
    var uid = S.session ? S.session.userId : '';
    if (pv.userId !== uid) pv = { userId: uid, data: null, loading: false, error: '' };
    if (pv.loading || (pv.data && !force)) return;
    pv.loading = true;
    S.privacy('overview').then(function (r) {
      pv.loading = false;
      if (r && r.ok) { pv.data = r; pv.error = ''; } else { pv.error = (r && r.error) || 'Could not load.'; }
      if (UI.route && ['privacy', 'profile'].indexOf(UI.route.parts[0]) >= 0) UI.render(true);
    });
  }
  UI.privacyReload = function () { pv.data = null; load(true); };
  function sw(name, on, label) {
    return '<label class="row"><span class="switch"><input type="checkbox" data-change="' + name + '"' + (on ? ' checked' : '') + ' aria-label="' + esc(label) + '"><i></i></span><span class="small">' + esc(label) + '</span></label>';
  }
  function docLink(d) { return d ? '<a href="' + esc(d.url) + '" target="_blank" rel="noopener">' + esc(d.title) + '</a> <span class="muted small">version ' + esc(d.version) + '</span>' : ''; }
  function policyLinks() {
    return '<section class="card stack-s"><h3>Our policies</h3><div class="row wrap">' +
      '<a class="btn ghost small" href="/privacy-policy">Privacy Policy</a><a class="btn ghost small" href="/terms-and-conditions">Terms</a><a class="btn ghost small" href="/cookie-policy">Cookies</a>' +
      '<a class="btn ghost small" href="/data-protection">Data protection</a><a class="btn ghost small" href="/data-deletion">Data deletion</a><a class="btn ghost small" href="/contact-privacy">Contact the privacy team</a></div></section>';
  }

  // ------------------------------------------------------------ tabs
  function dataTab(r) {
    var me = r.me || {};
    var side = me.preferredSide ? (E.SIDE_LABEL && E.SIDE_LABEL[me.preferredSide]) || me.preferredSide : 'Not set';
    return '<section class="card stack-s"><h3>Your account</h3>' +
      UI.kv('Name', esc((me.firstName || '') + ' ' + (me.lastName || ''))) + UI.kv('Username', esc(me.username || '')) +
      UI.kv('Phone', esc(me.phone || '')) + UI.kv('Email', esc(me.email || '')) + UI.kv('Address', esc(me.address || '')) +
      UI.kv('Gender', esc(me.gender === 'F' ? 'Female' : me.gender === 'M' ? 'Male' : (me.gender || ''))) + UI.kv('Level', esc((E.LEVEL_LABEL && E.LEVEL_LABEL[me.level]) || me.level || '')) +
      UI.kv('Preferred side', esc(side)) + UI.kv('Picture', me.photoUrl ? 'Yes' : 'None') + UI.kv('Member since', esc(me.joinedOn ? E.shortDay(me.joinedOn) : '')) +
      UI.kv('JVT resident', me.isJvtResident ? 'Yes' : 'No') +
      '<p class="muted small">The app also keeps your tournament and league entries, match results, attendance, alerts, WhatsApp messages sent to you, marketplace listings and your privacy choices. The download below holds all of it.</p>' +
      '<div class="row wrap"><button class="btn" data-act="pv-export">Download my data</button><a class="btn ghost" href="#/profile">Change email or picture</a></div></section>' +
      '<form class="card stack-s" data-form="pvCorrection"><h3>Something is wrong?</h3><p class="muted small">Your name, phone, address, gender and level are set by the organizers. Tell us what to correct and we will change it.</p>' +
      '<label class="field"><span>What should be corrected</span><textarea class="input" name="details" rows="3" maxlength="2000" required placeholder="For example: my phone number is now +971 50 ..."></textarea></label>' +
      '<button class="btn" type="submit">Send correction request</button></form>';
  }
  /** 26dc: what other players can see of me. Everything starts private for players and on for organizers (decided on the server). */
  var VISIBLE = [
    ['showPhone', 'Mobile number', 'Shown on your player card.'],
    ['showEmail', 'Email address', 'Shown on your player card.'],
    ['showPhoto', 'Profile picture', 'Shown wherever your name appears with a picture. Off: a plain icon.'],
    ['showStats', 'Statistics', 'Your career statistics, achievements and tournaments on your player card.'],
    ['allowWhatsapp', 'WhatsApp contact', 'Players can tap "Contact on WhatsApp". The chat shows them your number.']
  ];
  function visibilityCard(p) {
    return '<section class="card stack-s" id="visibility"><h3>What other players can see</h3>' +
      '<p class="muted small">Only what you switch on is visible to other players. Organizers and admins always see your details. Your name, level, match results and rankings stay visible, because they are part of the tournaments.</p>' +
      VISIBLE.map(function (x) {
        return '<label class="row"><span class="switch"><input type="checkbox" data-change="pv-vis" data-key="' + x[0] + '"' + (p[x[0]] === true ? ' checked' : '') + ' aria-label="' + esc(x[1]) + '"><i></i></span>' +
          '<span class="grow small"><b>' + esc(x[1]) + '</b><br><span class="muted">' + esc(x[2]) + '</span></span></label>';
      }).join('') + '</section>';
  }
  /** The same card on the Profile page (js/player.js). Empty without the Supabase server. */
  UI.visibilityCard = function () {
    if (S.mode !== 'supabase') return '';
    load();
    if (pv.data) return visibilityCard(pv.data.prefs || {});
    return '<section class="card stack-s" id="visibility"><h3>What other players can see</h3>' + (pv.error ? '<div class="banner bad" role="alert">' + esc(pv.error) + '</div><button class="btn ghost small" data-act="pv-reload">Try again</button>' : '<div class="loading" role="status">Loading…</div>') + '</section>';
  };
  function choicesTab(r) {
    var p = r.prefs || {};
    return visibilityCard(p) +
      '<section class="card stack-s"><h3>Club news on WhatsApp</h3>' +
      sw('pv-marketing', !!p.marketingWhatsapp, 'Send me club news and offers on WhatsApp') +
      '<p class="muted small">Optional and off unless you switch it on. You can change it any time; we keep a record of each change.</p></section>' +
      (UI.whatsappPrefCard ? UI.whatsappPrefCard() : '') +
      '<p class="muted small">Messages about the tournaments, leagues and events you play in are separate from club news: switching club news off does not stop them.</p>';
  }
  function reqRow(q) {
    var open = q.status === 'OPEN' || q.status === 'IN_PROGRESS';
    return '<div class="pick" style="cursor:default;flex-wrap:wrap"><span class="grow"><b>' + esc(q.kindLabel || q.kind) + '</b> ' + UI.pill(STATUS_TEXT[q.status] || q.status, STATUS_PILL[q.status] || '') +
      '<br><span class="muted small">Sent ' + esc(when(q.createdAt)) + (q.closedAt ? ' · closed ' + esc(when(q.closedAt)) : '') + '</span>' +
      (q.details ? '<br><span class="small">' + esc(q.details) + '</span>' : '') +
      (q.response ? '<div class="banner small" style="margin-top:6px">' + esc(q.response) + '</div>' : '') + '</span>' +
      (open ? '<button class="btn ghost small" data-act="pv-cancel" data-id="' + esc(q.id) + '">Cancel</button>' : '') + '</div>';
  }
  function requestsTab(r) {
    var kinds = (r.kinds || []).filter(function (k) { return k.key !== 'DELETION'; }).map(function (k) { return [k.key, k.label]; });
    var hasDeletion = (r.requests || []).some(function (q) { return q.kind === 'DELETION' && (q.status === 'OPEN' || q.status === 'IN_PROGRESS'); });
    return (r.requests && r.requests.length ? '<div class="card flat">' + r.requests.map(reqRow).join('') + '</div>' : UI.banner('You have not sent a privacy request.')) +
      '<form class="card stack-s" data-form="pvRequest"><h3>Ask the privacy team</h3><p class="muted small">Use this to see or get a copy of your data, to object to or limit a use of it, or to ask a question. An admin answers here and you get an alert.</p>' +
      '<label class="field"><span>What would you like</span><select class="input" name="kind" required>' + UI.options([['', 'Choose…']].concat(kinds), '') + '</select></label>' +
      '<label class="field"><span>Details</span><textarea class="input" name="details" rows="3" maxlength="2000" placeholder="Tell us what you need"></textarea></label>' +
      '<button class="btn" type="submit">Send request</button></form>' +
      '<form class="card stack-s" data-form="pvDelete"><h3>Delete my account</h3>' +
      '<p class="muted small">An admin removes your name, contact details, picture and login, and your WhatsApp messages and alerts. Results of matches you played stay in the tournament records under "Former player", so other players\' results stay correct. If you are still in a running tournament, league or have a live marketplace listing, the admin will contact you first.</p>' +
      (hasDeletion ? UI.banner('Your deletion request has been sent. You can cancel it above while it is open.') :
        '<label class="consent-row"><input type="checkbox" name="sure" value="true" required> <span>I understand that this cannot be undone once it is done.</span></label>' +
        '<label class="field"><span>Anything we should know (optional)</span><textarea class="input" name="details" rows="2" maxlength="2000"></textarea></label>' +
        '<button class="btn danger" type="submit">Ask to delete my account</button>') + '</form>';
  }
  function historyTab(r) {
    var docs = r.documents || {};
    return '<section class="card stack-s"><h3>Current versions</h3>' +
      ['PRIVACY', 'TERMS', 'COOKIES', 'MARKETING'].map(function (k) { return docs[k] ? '<div>' + docLink(docs[k]) + '</div>' : ''; }).join('') + '</section>' +
      ((r.consents || []).length ? '<div class="card flat">' + r.consents.map(function (c) {
        return '<div class="pick" style="cursor:default"><span class="grow"><b>' + esc(PURPOSE_TEXT[c.purpose] || c.purpose) + '</b> ' + UI.pill(c.granted ? (c.purpose === 'MARKETING_WHATSAPP' ? 'Yes' : 'Given') : 'No', c.granted ? 'ok' : '') +
          '<br><span class="muted small">' + esc(when(c.at)) + (c.version ? ' · version ' + esc(c.version) : '') + ' · ' + esc(SOURCE_TEXT[c.source] || c.source || '') + '</span></span></div>';
      }).join('') + '</div>' : UI.banner('No consent recorded yet. Accounts made before this release have no record until you confirm below.'));
  }
  function ackBanner(r) {
    if (!r.needsAck || !r.needsAck.length) return '';
    var docs = r.documents || {};
    return '<section class="card stack-s consent-box" role="region" aria-label="Updated policies"><h3>Please read our updated policies</h3><p class="small">' +
      r.needsAck.map(function (k) { return docLink(docs[k]); }).join('<br>') + '</p>' +
      '<div class="row wrap"><button class="btn" data-act="pv-ack">I have read the Privacy Policy and accept the Terms</button></div></section>';
  }

  V.privacy = function () {
    var head = '<div><h1>Privacy &amp; my data</h1><p class="muted">See what JVT Padel keeps about you, download it, choose your messages, and send requests to the privacy team.</p></div>';
    if (S.mode !== 'supabase') return '<div class="stack">' + head + UI.banner('Your data requests need the Supabase server. They are not available in demo or Google Sheet mode.') + policyLinks() + '</div>';
    load();
    var tab = (UI.route && UI.route.query && UI.route.query.tab) || 'data';
    if (!TABS.some(function (t) { return t[0] === tab; })) tab = 'data';
    var r = pv.data, body;
    if (!r) body = pv.error ? '<div class="banner bad" role="alert">' + esc(pv.error) + '</div><button class="btn ghost small" data-act="pv-reload">Try again</button>' : '<div class="loading" role="status">Loading…</div>';
    else body = tab === 'choices' ? choicesTab(r) : tab === 'requests' ? requestsTab(r) : tab === 'history' ? historyTab(r) : dataTab(r);
    return '<div class="stack">' + head + (r ? ackBanner(r) : '') + UI.tabs('#/privacy', TABS, tab) + body + policyLinks() + '</div>';
  };

  // ------------------------------------------------------------ actions
  function done(r, msg, tab) {
    if (!r || !r.ok) { UI.toast((r && r.error) || 'Could not save.', true); return false; }
    if (msg) UI.toast(msg);
    UI.privacyReload();
    if (tab) UI.go('#/privacy?tab=' + tab);
    return true;
  }
  A['pv-reload'] = function () { UI.privacyReload(); UI.render(true); };
  A['pv-ack'] = function (el) { el.disabled = true; S.privacy('consent/accept', { kinds: (pv.data && pv.data.needsAck) || ['PRIVACY', 'TERMS'] }).then(function (r) { el.disabled = false; done(r, 'Thank you. Saved.'); }); };
  A['pv-export'] = function (el) {
    el.disabled = true;
    S.privacy('export').then(function (r) {
      el.disabled = false;
      if (!r || !r.ok) { UI.toast((r && r.error) || 'Could not prepare the download.', true); return; }
      UI.downloadJson(r.data, r.filename || 'my-data.json');
      UI.toast('Downloaded: ' + (r.filename || 'my-data.json'));
    });
  };
  A['pv-cancel'] = function (el) {
    if (!window.confirm('Cancel this request?')) return;
    el.disabled = true;
    S.privacy('request/cancel', { id: el.dataset.id }).then(function (r) { el.disabled = false; done(r, 'Request cancelled.'); });
  };
  C['pv-vis'] = function (el) {
    var on = el.checked, key = el.dataset.key, args = {}; args[key] = on;
    var item = VISIBLE.filter(function (x) { return x[0] === key; })[0];
    el.disabled = true;
    S.privacy('prefs/set', args).then(function (r) {
      el.disabled = false;
      if (!r || !r.ok) { el.checked = !on; UI.toast((r && r.error) || 'Could not save.', true); return; }
      if (pv.data) pv.data.prefs = r.prefs;
      UI.toast(item[1] + (on ? ': on. Other players can see or use it.' : ': off. Private.'));
    });
  };
  C['pv-marketing'] = function (el) {
    var on = el.checked;
    S.privacy('prefs/set', { marketingWhatsapp: on }).then(function (r) { if (!done(r, on ? 'You will get club news on WhatsApp.' : 'No more club news on WhatsApp.')) el.checked = !on; });
  };
  F.pvCorrection = function (form, d) { return S.privacy('request', { kind: 'CORRECTION', details: d.details }).then(function (r) { done(r, 'Correction request sent.', 'requests'); }); };
  F.pvRequest = function (form, d) { return S.privacy('request', { kind: d.kind, details: d.details }).then(function (r) { done(r, 'Request sent.', 'requests'); }); };
  F.pvDelete = function (form, d) {
    if (d.sure !== 'true') { UI.toast('Please tick the box first.', true); return; }
    if (!window.confirm('Send a request to delete your account?')) return;
    return S.privacy('request', { kind: 'DELETION', details: d.details || '' }).then(function (r) { done(r, 'Deletion request sent. An admin will handle it.', 'requests'); });
  };

  /** Saves a JSON file on the device (used by the Privacy Center and the admin page). */
  UI.downloadJson = function (data, name) {
    var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  };
})();
