/*
 * v26bf: WhatsApp notifications in the app.
 *   #/coach/whatsapp      admin page: Connection status, Send test message, Notification logs, Failed messages, Audit log, switches
 *   UI.whatsappPrefCard() the player's own on/off switch (Profile page)
 * Messages are sent only by the Supabase server (supabase/functions/api/notifications). The UltraMsg Instance ID and
 * Token are server secrets: nothing here ever sees them.
 */
(function () {
  'use strict';
  var UI = window.PadelUI, E = UI.E, S = UI.S, esc = UI.esc, V = UI.views, A = UI.acts, F = UI.forms, C = UI.changes;

  var TABS = [['status', 'Connection'], ['test', 'Send test'], ['logs', 'Notification logs'], ['failed', 'Failed messages'], ['audit', 'Audit log']];
  var STATUS_PILL = { SENT: 'ok', FAILED: 'bad', RETRY: 'warn', QUEUED: 'gold', SENDING: 'gold', SKIPPED: '' };
  var wa = { data: {}, loading: {}, error: {}, filter: '', testResult: null };

  function isAdmin() { return S.role && S.role() === 'admin'; }
  function when(v) {
    if (!v) return '';
    var d = new Date(v); if (isNaN(d.getTime())) return String(v);
    return d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  }
  function load(tab, force) {
    if (!force && (wa.data[tab] || wa.loading[tab])) return;
    wa.loading[tab] = true;
    var call = tab === 'status' ? S.whatsapp('status')
      : tab === 'logs' ? S.whatsapp('logs', { status: wa.filter, limit: 100 })
      : tab === 'failed' ? S.whatsapp('failed', { limit: 100 })
      : tab === 'audit' ? S.whatsapp('audit', { limit: 150 }) : null;
    if (!call) { wa.loading[tab] = false; return; }
    call.then(function (r) {
      wa.loading[tab] = false;
      if (r && r.ok) { wa.data[tab] = r; wa.error[tab] = ''; } else { wa.data[tab] = null; wa.error[tab] = (r && r.error) || 'Could not load.'; }
      if (UI.route && UI.route.parts[1] === 'whatsapp') UI.render(true);
    });
  }
  function reload(tab) { delete wa.data[tab]; load(tab, true); }
  function errorBox(tab) { return wa.error[tab] ? '<div class="banner bad" role="alert">' + esc(wa.error[tab]) + '</div>' : ''; }
  function loading() { return '<div class="loading" role="status">Loading…</div>'; }
  function sw(name, on, label, extra) {
    return '<label class="row"><span class="switch"><input type="checkbox" data-change="' + name + '"' + (extra || '') + (on ? ' checked' : '') + ' aria-label="' + esc(label) + '"><i></i></span><span class="small">' + esc(label) + '</span></label>';
  }
  function tile(label, value) { return '<div class="stat"><b>' + esc(value) + '</b><span>' + esc(label) + '</span></div>'; }

  // ------------------------------------------------------------ tabs
  function statusTab() {
    var r = wa.data.status;
    if (!r) return errorBox('status') || loading();
    var c = r.connection || {}, st = r.settings || {}, n = r.counts || {};
    var conn = c.connected ? UI.pill('Connected', 'ok') : r.configured ? UI.pill('Not connected', 'bad') : UI.pill('Not configured', 'bad');
    return '<section class="card stack-s"><h3>Connection status</h3>' +
      UI.kv('Provider', esc(r.provider === 'ultramsg' ? 'UltraMsg' : r.provider === 'meta' ? 'Meta WhatsApp Cloud API' : r.provider === 'mock' ? 'Mock (dry run, nothing is sent)' : 'None')) +
      UI.kv('Status', conn + (c.state ? ' <span class="muted small">' + esc(c.state) + '</span>' : '')) +
      (c.detail ? UI.kv('Details', esc(c.detail)) : '') +
      (r.configured ? '' : '<p class="muted small">Set the UltraMsg Instance ID and Token as Supabase secrets (ULTRAMSG_INSTANCE_ID, ULTRAMSG_TOKEN), then redeploy the api function. See docs/WHATSAPP.md.</p>') +
      '<div class="row wrap"><button class="btn ghost small" data-act="wa-refresh" data-tab="status">Check again</button></div></section>' +
      '<div class="stats">' + [tile('Sent', n.SENT || 0), tile('Waiting', (n.QUEUED || 0) + (n.SENDING || 0)), tile('Retrying', n.RETRY || 0), tile('Failed', n.FAILED || 0), tile('Skipped', n.SKIPPED || 0)].join('') + '</div>' +
      '<section class="card stack-s"><h3>Sending</h3>' +
      sw('wa-enabled', st.enabled, 'Send WhatsApp notifications automatically') +
      '<p class="muted small">Off: nothing is queued. Test messages always work. Players can still switch their own messages off in their Profile.</p>' +
      '<h4>Events</h4><div class="stack-s">' + (r.events || []).map(function (e) { return sw('wa-event', (st.events || {})[e.key] !== false, e.label, ' data-key="' + esc(e.key) + '"'); }).join('') + '</div>' +
      '<label class="field"><span>Match reminder, minutes before the start</span><select class="input" data-change="wa-reminder">' + UI.options([[30, '30 minutes'], [60, '1 hour'], [90, '1.5 hours'], [120, '2 hours'], [180, '3 hours'], [360, '6 hours'], [720, '12 hours'], [1440, '24 hours']], st.reminderMinutes || 120) + '</select></label>' +
      '<div class="row wrap"><button class="btn ghost small" data-act="wa-process">Send waiting messages now</button><button class="btn ghost small" data-act="wa-tick">Check reminders now</button></div></section>';
  }
  function testTab() {
    var me = S.me && S.me();
    var res = wa.testResult ? (wa.testResult.ok ? '<div class="banner ok" role="status">Sent. Provider message id: ' + esc(wa.testResult.providerMessageId || 'n/a') + '</div>' : '<div class="banner bad" role="alert">Not sent: ' + esc(wa.testResult.error || 'unknown error') + '</div>') : '';
    return '<form class="card stack-s" data-form="waTest"><h3>Send a test message</h3><p class="muted small">Sends one WhatsApp message straight away, even while automatic sending is off. It is logged like every other message.</p>' +
      '<label class="field"><span>Phone number (international format)</span><input class="input" name="to" type="tel" inputmode="tel" required placeholder="+971 50 123 4567" value="' + esc((me && me.phone) || '') + '"></label>' +
      '<label class="field"><span>Message (optional)</span><textarea class="input" name="message" rows="3" maxlength="1000" placeholder="Leave empty for the standard test text"></textarea></label>' +
      '<button class="btn" type="submit">Send test message</button></form>' + res;
  }
  function logRow(m, retry) {
    return '<div class="pick wa-log" style="cursor:default;flex-wrap:wrap"><span class="grow"><b>' + esc(m.label || m.event) + '</b> ' + UI.pill(m.status, STATUS_PILL[m.status] || '') +
      '<br><span class="muted small">' + esc(when(m.created_at)) + ' · ' + esc(m.recipient || 'no number') + ' · attempt ' + esc(m.attempts || 0) + '/' + esc(m.max_attempts || 0) + (m.sent_at ? ' · sent ' + esc(when(m.sent_at)) : '') + (m.status === 'RETRY' ? ' · next try ' + esc(when(m.next_attempt_at)) : '') + '</span>' +
      (m.last_error ? '<br><span class="small" style="color:var(--bad)">' + esc(m.last_error) + '</span>' : '') +
      '<details class="small"><summary>Message</summary><pre style="white-space:pre-wrap;margin:6px 0 0">' + esc(m.body || '') + '</pre></details></span>' +
      (retry ? '<button class="btn small" data-act="wa-retry" data-id="' + esc(m.id) + '">Retry</button>' : '') + '</div>';
  }
  function logsTab() {
    var r = wa.data.logs;
    var filter = '<div class="row wrap gap-s" role="group" aria-label="Filter by status">' + [['', 'All'], ['SENT', 'Sent'], ['QUEUED,SENDING', 'Waiting'], ['RETRY', 'Retrying'], ['FAILED', 'Failed'], ['SKIPPED', 'Skipped']].map(function (x) {
      return '<button type="button" class="btn small ' + (wa.filter === x[0] ? 'gold' : 'ghost') + '" data-act="wa-filter" data-v="' + esc(x[0]) + '" aria-pressed="' + (wa.filter === x[0]) + '">' + esc(x[1]) + '</button>';
    }).join('') + '<button class="btn ghost small" data-act="wa-refresh" data-tab="logs">Refresh</button></div>';
    if (!r) return filter + (errorBox('logs') || loading());
    return filter + (r.items.length ? '<div class="card flat">' + r.items.map(function (m) { return logRow(m, m.status === 'FAILED'); }).join('') + '</div>' : UI.banner('No messages yet.')) + (r.more ? '<p class="muted small">Showing the latest 100.</p>' : '');
  }
  function failedTab() {
    var r = wa.data.failed;
    if (!r) return errorBox('failed') || loading();
    return '<div class="row wrap"><button class="btn small" data-act="wa-retry-all"' + (r.items.length ? '' : ' disabled') + '>Retry all failed</button><button class="btn ghost small" data-act="wa-refresh" data-tab="failed">Refresh</button></div>' +
      (r.items.length ? '<div class="card flat">' + r.items.map(function (m) { return logRow(m, true); }).join('') + '</div>' : UI.banner('No failed messages.'));
  }
  function auditTab() {
    var r = wa.data.audit;
    if (!r) return errorBox('audit') || loading();
    return '<div class="row wrap"><button class="btn ghost small" data-act="wa-refresh" data-tab="audit">Refresh</button></div>' +
      (r.items.length ? '<div class="card flat">' + r.items.map(function (a) {
        var who = a.actor_id ? E.playerById(S.state, a.actor_id) : null, to = a.player_id ? E.playerById(S.state, a.player_id) : null;
        return '<div class="pick" style="cursor:default"><span class="grow"><b>' + esc(a.action) + '</b> <span class="muted small">' + esc(a.event || '') + '</span><br><span class="muted small">' + esc(when(a.at)) +
          (to ? ' · to ' + esc(E.fullName(to)) : '') + (a.recipient ? ' ' + esc(a.recipient) : '') + (who ? ' · by ' + esc(E.fullName(who)) : '') + (a.attempt ? ' · attempt ' + esc(a.attempt) : '') + (a.provider_message_id ? ' · id ' + esc(a.provider_message_id) : '') + '</span>' +
          (a.detail ? '<br><span class="small">' + esc(a.detail) + '</span>' : '') + '</span></div>';
      }).join('') + '</div>' : UI.banner('Nothing logged yet.'));
  }

  V.coach_whatsapp = function () {
    if (!isAdmin()) return UI.empty('Admins only', 'Only an admin can manage WhatsApp notifications.', '<a class="btn" href="#/coach">Dashboard</a>');
    if (S.mode !== 'supabase') return '<div class="stack"><h1>WhatsApp</h1>' + UI.banner('WhatsApp notifications need the Supabase server. They are not available in demo or Google Sheet mode.') + '</div>';
    var tab = (UI.route && UI.route.query && UI.route.query.tab) || 'status';
    if (!TABS.some(function (t) { return t[0] === tab; })) tab = 'status';
    load(tab);
    var body = tab === 'test' ? testTab() : tab === 'logs' ? logsTab() : tab === 'failed' ? failedTab() : tab === 'audit' ? auditTab() : statusTab();
    return '<div class="stack"><div><h1>WhatsApp</h1><p class="muted">Automatic WhatsApp messages for registrations, partners, draws, reminders, attendance, results and winners.</p></div>' +
      UI.tabs('#/coach/whatsapp', TABS, tab) + body + '</div>';
  };

  function saved(r, msg) { if (!r || !r.ok) { UI.toast((r && r.error) || 'Could not save.', true); } else if (msg) UI.toast(msg); reload('status'); }
  C['wa-enabled'] = function (el) { var on = el.checked; S.whatsapp('settings', { enabled: on }).then(function (r) { saved(r, on ? 'WhatsApp notifications are on.' : 'WhatsApp notifications are off.'); }); };
  C['wa-event'] = function (el) { var ev = {}; ev[el.dataset.key] = el.checked; S.whatsapp('settings', { events: ev }).then(function (r) { saved(r, 'Saved.'); }); };
  C['wa-reminder'] = function (el) { S.whatsapp('settings', { reminderMinutes: Number(el.value) }).then(function (r) { saved(r, 'Saved.'); }); };
  A['wa-refresh'] = function (el) { reload(el.dataset.tab); UI.render(true); };
  A['wa-filter'] = function (el) { wa.filter = el.dataset.v || ''; reload('logs'); UI.render(true); };
  A['wa-process'] = function (el) {
    el.disabled = true;
    S.whatsapp('process').then(function (r) { el.disabled = false; if (!r.ok) { UI.toast(r.error, true); return; } var p = r.processed || {}; UI.toast('Sent ' + (p.sent || 0) + ', retrying ' + (p.retry || 0) + ', failed ' + (p.failed || 0) + '.'); reload('status'); });
  };
  A['wa-tick'] = function (el) {
    el.disabled = true;
    S.whatsapp('tick').then(function (r) { el.disabled = false; if (!r.ok) { UI.toast(r.error, true); return; } UI.toast('Reminders queued: ' + ((r.reminders || {}).queued || 0) + '. Sent: ' + ((r.processed || {}).sent || 0) + '.'); reload('status'); });
  };
  function retried(r) {
    if (!r.ok) { UI.toast(r.error, true); return; }
    UI.toast(r.requeued ? r.requeued + ' message' + (r.requeued === 1 ? '' : 's') + ' back in the queue.' : 'Nothing to retry.');
    S.whatsapp('process').then(function () { reload('failed'); reload('logs'); reload('status'); });
  }
  A['wa-retry'] = function (el) { el.disabled = true; S.whatsapp('retry', { id: el.dataset.id }).then(retried); };
  A['wa-retry-all'] = function (el) { if (!window.confirm('Put every failed message back in the queue?')) return; el.disabled = true; S.whatsapp('retry', { all: true }).then(retried); };
  F.waTest = function (form, d) {
    return S.whatsapp('test', { to: d.to, message: d.message || '' }).then(function (r) {
      wa.testResult = r || { ok: false };
      UI.toast(r && r.ok ? 'Test message sent.' : (r && r.error) || 'Not sent.', !(r && r.ok));
      reload('status'); delete wa.data.logs; delete wa.data.audit; UI.render(true);
    });
  };

  // ------------------------------------------------------------ the player's own switch (Profile)
  var pref = { userId: '', loading: false, loaded: false, on: true, error: '' };
  UI.whatsappPrefCard = function () {
    var uid = S.session ? S.session.userId : '';
    var head = '<section class="card stack-s"><h3>WhatsApp notifications</h3><p class="muted small">Messages on WhatsApp about your registrations, partner requests, draws, match reminders, league attendance, results and wins.</p>';
    if (S.mode !== 'supabase') return head + '<p class="muted small">Available when the app is connected to the server.</p></section>';
    if (pref.userId !== uid) { pref = { userId: uid, loading: false, loaded: false, on: true, error: '' }; }
    if (!pref.loaded && !pref.loading && S.whatsappPref) {
      pref.loading = true;
      S.whatsappPref().then(function (r) {
        pref.loading = false; pref.loaded = true;
        if (r && r.ok) { pref.on = r.whatsappEnabled !== false; pref.error = ''; } else pref.error = (r && r.error) || 'Could not load.';
        if (UI.route && ['profile', 'privacy'].indexOf(UI.route.parts[0]) >= 0) UI.render(true);
      });
    }
    if (!pref.loaded) return head + '<p class="muted small">Loading…</p></section>';
    if (pref.error) return head + '<p class="small" style="color:var(--bad)">' + esc(pref.error) + '</p></section>';
    var me = S.me && S.me();
    return head + sw('wa-pref', pref.on, 'Send me WhatsApp notifications') +
      (me && !E.whatsappDigits(me.phone) ? '<p class="small" style="color:var(--bad)">Your phone number cannot receive WhatsApp messages. Ask an organizer to correct it (international format, for example +971 50 123 4567).</p>' : '') + '</section>';
  };
  C['wa-pref'] = function (el) {
    var on = el.checked;
    S.setWhatsappPref(on).then(function (r) {
      if (!r || !r.ok) { el.checked = !on; UI.toast((r && r.error) || 'Could not save.', true); return; }
      pref.on = r.whatsappEnabled !== false;
      UI.toast(pref.on ? 'WhatsApp notifications are on.' : 'WhatsApp notifications are off.');
    });
  };
})();
