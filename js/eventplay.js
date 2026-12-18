/* js/eventplay.js - 26ca-1: the event's own play, independent of tournaments.
 *
 * The event dashboard sections (js/events.js calls UI.evPlay.tab):
 *   groups      the groups, their members and captains (a player is in one group of an event)
 *   players     every player of the event and their group; names from the document without an account
 *   schedule    the courts, a round robin of the groups (group against group, pairs from each group) and every match
 *   results     Live Results: enter, confirm, correct or clear a score (only confirmed results count)
 *   standings   the ranking table: ONE ROW PER GROUP, gold / silver / bronze; groups level on everything are ordered by the organizer
 *   final       the Championship Final: 1st against 2nd, each captain picks one pair, the winning pair makes its group champion
 *   history     every result ever entered, confirmed, corrected or cleared (append-only on the server)
 * and the player's view of an event (UI.evPlay.playerView, #/myevents/<id>): their group, their matches, all results, the group
 * standings, the final (the captain picks the pair there) and the announcements.
 *
 * There is no individual ranking anywhere here: a result adds to the two groups whose pairs played, never to a player, and the
 * players' tournament ranking is not read or changed. The server checks every rule again (events/play.js, 53_event_groups.sql).
 */
(function () {
  'use strict';
  var UI = window.PadelUI, E = UI.E, S = UI.S, esc = UI.esc, A = UI.acts, F = UI.forms, C = UI.changes;
  var BASE = '#/coach/events';
  var st = { edit: null, gen: {}, hist: {}, loadingHist: {} };      // the match being edited ({ eventId, id, draft }), schedule previews, result histories

  function call(action, args) { return S.events(action, args); }
  function host() { return UI.evHost; }
  function loading() { return '<div class="loading" role="status">Loading…</div>'; }
  function day(d) { return d ? E.longDay(d) : 'Date not set'; }
  function tm(t) { return t ? E.timeLabel(t) : ''; }
  function td(v) { return '<td>' + esc(v == null ? '' : v) + '</td>'; }
  function table(head, rows, cls) { return '<div class="table-wrap"><table class="table ev-table' + (cls ? ' ' + cls : '') + '"><thead><tr>' + head.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' + rows.join('') + '</tbody></table></div>'; }
  function field(label, html, hint) { return '<label class="field"><span>' + esc(label) + '</span>' + html + (hint ? '<small class="muted">' + esc(hint) + '</small>' : '') + '</label>'; }
  function opts(list, sel) { return UI.options(list, sel); }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }

  var MEDAL = { GOLD: ['🥇', 'Gold'], SILVER: ['🥈', 'Silver'], BRONZE: ['🥉', 'Bronze'] };
  function medalHtml(m) { return MEDAL[m] ? '<span class="ev-medal ' + m.toLowerCase() + '" title="' + MEDAL[m][1] + '" aria-label="' + MEDAL[m][1] + '">' + MEDAL[m][0] + '</span>' : ''; }
  function dot(g) { return g && g.color ? '<i class="ev-dot" style="background:' + esc(/^#[0-9a-f]{3,8}$/i.test(g.color) ? g.color : 'transparent') + '"></i>' : ''; }
  function pairText(p) { return p && p.length ? p.map(function (x) { return x.name; }).join(' & ') : 'Pair to be set'; }
  var STATUS_CLS = { SCHEDULED: '', LIVE: 'gold', PLAYED: 'warn', CONFIRMED: 'ok', CANCELLED: 'bad' };
  function statusPill(m) { return UI.pill(m.statusLabel || m.status, STATUS_CLS[m.status] || ''); }
  function matchLabel(m) { return m.stage === 'FINAL' ? 'Championship Final' : m.stage === 'KNOCKOUT' ? [m.bracket, m.koRound].filter(Boolean).join(' ') + (m.bracket || m.koRound ? ' · ' : '') + 'Match ' + m.no : 'Match ' + m.no; }
  function usesSets(m, play) { return m.stage === 'KNOCKOUT' || !!m.flight || (setMode(play) && m.stage !== 'FINAL'); }      // 26ct: these results are entered as set scores (26cw: every match when groups score per set)
  function setMode(play) { return !!(play && play.scoring && play.scoring.mode === 'SETS'); }
  function whenText(m) { return [m.date ? day(m.date) : 'Date to be set', m.start ? tm(m.start) + (m.end ? '–' + tm(m.end) : '') : 'time to be set', m.court || 'court to be set'].join(' · '); }
  function scoreText(m) { return m.scoreA == null ? '' : m.setScores ? m.setScores.replace(/-/g, '–') : m.scoreA + '–' + m.scoreB; }
  function byTime(a, b) { return String(a.date || '9999').localeCompare(String(b.date || '9999')) || String(a.start || '99').localeCompare(String(b.start || '99')) || a.no - b.no; }
  function groupLink(base, g) { return '<a href="' + esc(base + (base.indexOf('?') >= 0 ? '&' : '?') + 'g=' + encodeURIComponent(g.id)) + '">' + dot(g) + esc(g.name) + '</a>'; }
  function groupOf(play, id) { return play.groups.filter(function (g) { return g.id === id; })[0] || null; }

  /** One match as a card: groups, pairs, time and court, score. */
  function matchCard(m, play, extra, mine, noVs) {
    if (m.hidden) return hiddenCard(m);
    var win = m.winner;
    var side = function (g, pair, w, slot) {
      var gg = groupOf(play, g.id) || g;
      if (m.stage === 'KNOCKOUT' && pair.length !== 2) return '<div class="ev-side"><b>' + (g.name ? dot(gg) + esc(g.name) : '<span class="muted">To be decided</span>') + '</b><span class="small muted">' + esc(slot || 'Pair to be set') + '</span></div>';
      return '<div class="ev-side' + (w ? ' won' : '') + '"><b>' + dot(gg) + esc(g.name) + '</b><span class="small">' + esc(pairText(pair)) + '</span>' + (m.stage === 'KNOCKOUT' && slot ? '<span class="small muted">' + esc(slot) + '</span>' : '') + '</div>';
    };
    return '<section class="card ev-match' + (m.stage === 'FINAL' ? ' ev-final-match' : '') + (mine ? ' ev-mine-match' : '') + '"><div class="row between wrap"><span class="small muted">' + esc(matchLabel(m) + (m.round && m.stage === 'GROUP' ? ' · ' + m.round : '') + (m.flight ? ' · ' + m.flight : '') + ' · ' + whenText(m)) + '</span>' + statusPill(m) + '</div>' +
      (noVs ? '' : '<div class="ev-vs">' + side(m.groupA, m.pairA, win === 'A', m.slotA) + '<div class="ev-score">' + (m.scoreA != null ? esc(scoreText(m)) : '<span class="muted">v</span>') + '</div>' + side(m.groupB, m.pairB, win === 'B', m.slotB) + '</div>') + (m.notes ? '<p class="muted small">' + esc(m.notes) + '</p>' : '') + (extra || '') + '</section>';
  }

  /** 26cb: a match of a round that is still hidden from players: blurred, with only its time and court. */
  function hiddenCard(m) {
    return '<section class="card ev-match ev-hidden" aria-label="' + esc('Match ' + m.no + ', hidden until ' + (m.round || 'the round') + ' ends') + '"><div class="row between wrap"><span class="small muted">' + esc('Match ' + m.no + (m.round ? ' · ' + m.round : '') + ' · ' + whenText(m)) + '</span>' + UI.pill('🔒 Hidden', '') + '</div>' +
      '<div class="ev-vs ev-blur" aria-hidden="true"><div class="ev-side"><b>Group ●●●●</b><span class="small">●●●● & ●●●●</span></div><div class="ev-score"><span class="muted">v</span></div><div class="ev-side"><b>Group ●●●●</b><span class="small">●●●● & ●●●●</span></div></div>' +
      '<p class="muted small">Shown when ' + esc(m.round || 'this round') + ' ends.</p></section>';
  }
  /** 26cb: the switch that hides each round from players until it ends (managers, Match Schedule tab). */
  function visibilityCard(d) {
    var e = d.event, can = d.can || {}, on = !!(d.play && d.play.hideRounds);
    if (!(can.play || can.results)) return on ? '<div class="banner">Players see each round\'s matches and results only when the round ends.</div>' : '';
    return '<section class="card stack-s"><h3>Player visibility</h3><p class="muted small">' + (on ? 'On: players see a round\'s matches and results only when every match of that round is confirmed. Until then the round is blurred for them. You always see everything.' : 'Off: players see every match and result as soon as the event is published.') + '</p>' +
      '<div><button class="btn ' + (on ? 'ghost' : 'gold') + ' small" data-act="ev-hide-rounds" data-id="' + esc(e.id) + '" data-hide="' + (on ? 'false' : 'true') + '">' + (on ? 'Show all rounds to players' : 'Hide rounds until each one ends') + '</button></div></section>';
  }

  // ------------------------------------------------------------ writing: every change sends the event's version
  function run(id, action, args, done) {
    var d = host().get(id);
    if (!d) return Promise.resolve();
    var a = Object.assign({ id: id, version: d.event.version }, args || {});
    return call(action, a).then(function (r) {
      if (!r || !r.ok) {
        if (r && r.conflict) host().reload(id);
        UI.toast((r && r.error) || 'Not saved.', true);
        return r;
      }
      host().patch(id, r);
      if (done) done(r);
      host().rerender();
      return r;
    });
  }

  // ------------------------------------------------------------ the standings: one row per group
  // 26cw: points per set won, per round
  function roundName(r) { return r.key ? r.label : 'Matches with no round'; }
  function setsNote(play) {
    return 'Points per set won: ' + play.scoring.rounds.map(function (r) { return roundName(r) + ' ' + r.perSet; }).join(', ') + ' (a match tie-break counts as a set). Group and knockout matches count.';
  }
  function scoringCard(d) {
    var e = d.event, play = d.play, can = d.can || {}, sm = setMode(play);
    if (!can.play || !play.scoring) return '';
    return '<section class="card stack-s"><h3>How the groups score</h3><form class="stack-s" data-form="evScoring" data-id="' + esc(e.id) + '">' +
      '<label class="row"><input type="radio" name="mode" value="MATCHES"' + (sm ? '' : ' checked') + '> <span>Per match: win ' + esc(play.points.WIN) + ', tie ' + esc(play.points.TIE) + ', loss ' + esc(play.points.LOSS) + ' (group matches only)</span></label>' +
      '<label class="row"><input type="radio" name="mode" value="SETS"' + (sm ? ' checked' : '') + '> <span>Per set won, with points for each round (group and knockout matches; results as set scores)</span></label>' +
      '<div class="ev-race-grid">' + play.scoring.rounds.map(function (r) { return '<div class="ev-race-row"><b>' + esc(roundName(r)) + '</b>' + field('Points per set', '<input class="input" type="number" min="0" max="9" inputmode="numeric" name="r_' + esc(r.key) + '" data-key="' + esc(r.key) + '" value="' + esc(r.perSet) + '">') +
        field('Race to (games)', '<input class="input" type="number" min="1" max="9" inputmode="numeric" placeholder="—" name="race_' + esc(r.key) + '" data-race="' + esc(r.key) + '" value="' + esc(r.raceTo || '') + '">') + '</div>'; }).join('') + '</div>' +
      '<p class="muted small">' + (play.scoring.nextRound ? 'To start ' + esc(play.scoring.nextRound) + ', add a match in Match Schedule and pick “' + esc(play.scoring.nextRound) + ' (new round)” as its round. ' : '') + 'Changing this counts every confirmed result again.</p>' +
      '<div><button class="btn small" type="submit">Save</button></div></form></section>';
  }
  function standingsTable(play, base, opts2) {
    var o = opts2 || {}, rows = play.standings;
    if (!rows.length) return UI.empty('No groups yet', 'Add groups to see the standings.');
    var myG = play.me && play.me.groupId;
    var sm = setMode(play);
    return table(['', 'Group', 'P', 'W', 'T', 'L', 'Pts'].concat(sm ? ['Sets'] : []).concat(['Games', '+/−']), rows.map(function (r) {
      var g = groupOf(play, r.groupId) || { id: r.groupId, name: r.name };
      return '<tr class="' + (r.medal ? 'ev-podium ' + r.medal.toLowerCase() : '') + (myG === r.groupId ? ' ev-mine' : '') + '"><td class="ev-rank">' + (medalHtml(r.medal) || esc(r.rank || '')) + '</td>' +
        '<td>' + (base ? groupLink(base, g) : dot(g) + esc(r.name)) + (r.pool ? ' <span class="muted small">' + esc(r.pool) + '</span>' : '') + (r.tieFlag ? ' ' + UI.pill('Level', 'warn') : '') + (play.champion && play.champion.groupId === r.groupId ? ' ' + UI.pill('Champion', 'gold') : '') + '</td>' +
        td(r.played) + td(r.won) + td(r.tied) + td(r.lost) + '<td><b>' + esc(r.points) + '</b></td>' + (sm ? td((r.setsWon || 0) + '–' + (r.setsLost || 0)) : '') + td(r.gamesWon + '–' + r.gamesLost) + td(r.diff > 0 ? '+' + r.diff : r.diff) + '</tr>';
    }), 'ev-standings') + (o.noNote ? '' : sm ? '<p class="muted small">' + esc(setsNote(play)) + ' Order: points, matches won, set difference, game difference, fewest games conceded. Only confirmed results count.</p>' : '<p class="muted small">Win ' + esc(play.points.WIN) + ' points, tie ' + esc(play.points.TIE) + ', loss ' + esc(play.points.LOSS) + ', for the group whose pair played. Order: points, games won, game difference. Only confirmed results count. Players are not ranked.</p>');
  }
  /** A group's page: members, captain, its row in the table, its matches. */
  function groupDetail(play, gid, back) {
    var g = groupOf(play, gid);
    if (!g) return '<div class="banner bad">This group is no longer in the event.</div>';
    var r = g.standing || {};
    var ms = play.matches.filter(function (m) { return m.groupA.id === gid || m.groupB.id === gid; }).sort(byTime);
    return '<div class="stack"><a class="muted small" href="' + esc(back) + '">← All groups</a><div class="row between wrap"><h2>' + dot(g) + esc(g.name) + '</h2>' + (r.medal ? '<span class="ev-medal-big">' + medalHtml(r.medal) + '</span>' : '') + '</div>' +
      (g.pool ? '<p class="muted small">' + esc(g.pool) + '</p>' : '') +
      '<section class="card stack-s">' + UI.kv('Position', r.rank ? esc('#' + r.rank) + (r.tieFlag ? ' (level, the organizer decides)' : '') : '—') + UI.kv('Points', esc(r.points || 0)) + UI.kv('Played', esc((r.played || 0) + ' (won ' + (r.won || 0) + ', tied ' + (r.tied || 0) + ', lost ' + (r.lost || 0) + ')')) +
      UI.kv('Games', esc((r.gamesWon || 0) + ' won, ' + (r.gamesLost || 0) + ' lost (' + ((r.diff || 0) > 0 ? '+' : '') + (r.diff || 0) + ')')) + UI.kv('Captain', esc(g.captainName || 'Not chosen')) + '</section>' +
      '<section class="card stack-s"><h3>Members <span class="badge">' + esc(g.members.length) + '</span></h3>' + (g.members.length ? '<ul class="ev-list">' + g.members.map(function (m) { return '<li>' + esc(m.name) + (m.captain ? ' ' + UI.pill('Captain', 'gold') : '') + '</li>'; }).join('') + '</ul>' : '<p class="muted small">Nobody yet.</p>') +
      '<p class="muted small">Every pair that plays for ' + esc(g.name) + ' adds to its points and games.</p></section>' +
      UI.sectionHead('Matches', ms.length ? UI.pill(String(ms.length)) : '') + (ms.length ? '<div class="stack-s">' + ms.map(function (m) { return matchCard(m, play); }).join('') + '</div>' : UI.banner('No matches for this group yet.')) + '</div>';
  }

  // ------------------------------------------------------------ dashboard tabs (managers)
  function eligiblePlayers(d) {
    var taken = {}; d.play.groups.forEach(function (g) { g.members.forEach(function (m) { taken[m.playerId] = g.id; }); });
    var test = !!d.event.isTest;
    var all = (S.state && S.state.players) || [];
    return all.filter(function (p) { return !E.isBlocked(p) && E.isApprovedPlayer(p) && E.isTestPlayer(p) === test && p.role !== 'guest'; })
      .map(function (p) { return { id: p.id, name: E.fullName(p), group: taken[p.id] || '' }; })
      .sort(function (a, b) { return a.name.localeCompare(b.name); });
  }
  var COLORS = [['', 'No colour'], ['#d4af5f', 'Gold'], ['#c0c0c0', 'Silver'], ['#cd7f32', 'Bronze'], ['#e0464b', 'Red'], ['#3b82f6', 'Blue'], ['#22a06b', 'Green'], ['#8b5cf6', 'Purple'], ['#f08a24', 'Orange'], ['#14b8a6', 'Teal'], ['#ec4899', 'Pink']];
  function groupsTab(d) {
    var e = d.event, play = d.play, can = d.can || {}, base = BASE + '/' + encodeURIComponent(e.id) + '?tab=groups';
    var gq = UI.route.query.g;
    if (gq) return groupDetail(play, gq, base);
    var free = can.play ? eligiblePlayers(d) : [];
    var addForm = can.play ? '<section class="card stack-s"><h3>New group</h3><form class="row wrap" data-form="evgSave" data-id="' + esc(e.id) + '">' +
      field('Name', '<input class="input" name="name" maxlength="60" required placeholder="Six on Fire">') + field('Colour', '<select class="input" name="color">' + opts(COLORS, '') + '</select>') +
      field('Label (optional)', '<input class="input" name="pool" maxlength="60" placeholder="Pool A">') + '<button class="btn small" type="submit">Add group</button></form>' +
      '<p class="muted small">Groups are ranked, never players. Every player is in one group of the event; pairs that play for a group come from its members.</p></section>' : '';
    var cards = play.groups.map(function (g) {
      var others = play.groups.filter(function (o) { return o.id !== g.id; });
      var mem = g.members.map(function (m) {
        var ops2 = can.play ? '<span class="row ev-ops-inline">' + (others.length ? '<select class="input small" data-change="evg-move" data-id="' + esc(e.id) + '" data-player="' + esc(m.playerId) + '" aria-label="Move ' + esc(m.name) + ' to another group"><option value="">Move to…</option>' + opts(others.map(function (o) { return [o.id, o.name]; }), '') + '</select>' : '') +
          '<button class="btn ghost small danger" data-act="evg-remove" data-id="' + esc(e.id) + '" data-group="' + esc(g.id) + '" data-player="' + esc(m.playerId) + '" aria-label="Remove ' + esc(m.name) + ' from ' + esc(g.name) + '">Remove</button></span>' : '';
        return '<li class="ev-member"><span class="grow">' + esc(m.name) + (m.captain ? ' ' + UI.pill('Captain', 'gold') : '') + '</span>' + ops2 + '</li>';
      }).join('');
      var cands = free.filter(function (p) { return p.group !== g.id; });
      var manage = can.play ? '<details class="ev-section"><summary class="small"><b>Manage</b></summary><div class="stack-s">' +
        '<form class="row wrap" data-form="evgAdd" data-id="' + esc(e.id) + '" data-group="' + esc(g.id) + '">' + field('Add a player', '<select class="input" name="pid" required><option value="">Choose a player</option>' +
          opts(cands.map(function (p) { return [p.id, p.name + (p.group ? ' (in ' + ((groupOf(play, p.group) || {}).name || 'another group') + ')' : '')]; }), '') + '</select>', 'Approved, active ' + (e.isTest ? 'test ' : '') + 'players. A player in another group is moved.') +
          '<button class="btn small" type="submit">Add</button></form>' +
        (g.members.length ? '<label class="field"><span>Captain</span><select class="input" data-change="evg-captain" data-id="' + esc(e.id) + '" data-group="' + esc(g.id) + '"><option value="">No captain</option>' + opts(g.members.map(function (m) { return [m.playerId, m.name]; }), g.captainId) + '</select><small class="muted">The captain picks the pair for the final.</small></label>' : '') +
        '<form class="row wrap" data-form="evgSave" data-id="' + esc(e.id) + '" data-group="' + esc(g.id) + '">' + field('Name', '<input class="input" name="name" maxlength="60" required value="' + esc(g.name) + '">') +
          field('Colour', '<select class="input" name="color">' + opts(COLORS, g.color) + '</select>') + field('Label', '<input class="input" name="pool" maxlength="60" value="' + esc(g.pool) + '">') + '<button class="btn ghost small" type="submit">Save</button></form>' +
        '<div><button class="btn ghost small danger" data-act="evg-delete" data-id="' + esc(e.id) + '" data-group="' + esc(g.id) + '">Delete group</button></div></div></details>' : '';
      var r = g.standing || {};
      return '<section class="card stack-s ev-group"><div class="row between wrap"><h3>' + groupLink(base, g) + '</h3><span class="row">' + medalHtml(r.medal) + UI.pill(plural(g.members.length, 'player')) + (r.points != null && r.played ? UI.pill(r.points + ' pts', 'gold') : '') + '</span></div>' +
        (g.pool ? '<p class="muted small">' + esc(g.pool) + '</p>' : '') + (g.members.length ? '<ul class="ev-members">' + mem + '</ul>' : '<p class="muted small">No players yet.</p>') + manage + '</section>';
    }).join('');
    return addForm + (play.groups.length ? '<div class="grid ev-grid">' + cards + '</div>' : UI.empty('No groups yet', can.play ? 'Add the first group above, or create the event from a document.' : 'This event has no groups.'));
  }

  function playersTab(d) {
    var play = d.play, e = d.event, base = BASE + '/' + encodeURIComponent(e.id) + '?tab=groups';
    var rows = [];
    play.groups.forEach(function (g) { g.members.forEach(function (m) { rows.push({ name: m.name, captain: m.captain, g: g }); }); });
    rows.sort(function (a, b) { return a.name.localeCompare(b.name); });
    var src = {}; d.players.forEach(function (p) { if (p.playerId) src[p.playerId] = p.sourceName; });
    var unresolved = d.players.filter(function (p) { return p.status === 'UNRESOLVED'; }), removed = d.players.filter(function (p) { return p.status === 'REMOVED'; });
    var noGroup = d.players.filter(function (p) { return p.status === 'ENROLLED' && p.playerId && !play.groups.some(function (g) { return g.members.some(function (m) { return m.playerId === p.playerId; }); }); });
    return '<section class="card stack-s"><h3>Players <span class="badge">' + esc(rows.length) + '</span></h3>' + (rows.length ? table(['Player', 'Group', ''], rows.map(function (x) {
      return '<tr><td>' + esc(x.name) + '</td><td>' + groupLink(base, x.g) + '</td><td>' + (x.captain ? UI.pill('Captain', 'gold') : '') + '</td></tr>';
    })) : '<p class="muted small">Nobody is in a group yet. Add players under Groups.</p>') + '<p class="muted small">Players are never ranked in an event; their results count for their group. Tournament rankings are not affected.</p></section>' +
      (noGroup.length ? '<section class="card stack-s"><h3>Enrolled, in no group <span class="badge">' + esc(noGroup.length) + '</span></h3><ul class="ev-list">' + noGroup.map(function (p) { return '<li>' + esc(p.name || p.sourceName) + '</li>'; }).join('') + '</ul></section>' : '') +
      (unresolved.length ? '<section class="card stack-s"><h3>Names without an account <span class="badge">' + esc(unresolved.length) + '</span></h3><p class="muted small">From the document. They play once an admin adds the right account to a group (Groups).</p><ul class="ev-list">' + unresolved.map(function (p) { return '<li>' + esc(p.sourceName) + (p.group ? ' <span class="muted small">' + esc(p.group) + '</span>' : '') + '</li>'; }).join('') + '</ul></section>' : '') +
      (removed.length ? '<details class="card ev-section"><summary><b>Removed</b> <span class="badge">' + esc(removed.length) + '</span></summary><ul class="ev-list">' + removed.map(function (p) { return '<li>' + esc(p.name || p.sourceName) + '</li>'; }).join('') + '</ul></details>' : '');
  }

  function matchForm(d, m) {
    var e = d.event, play = d.play, dr = st.edit.draft;
    var gA = groupOf(play, dr.groupA), gB = groupOf(play, dr.groupB), fin = m && (m.stage === 'FINAL' || m.stage === 'KNOCKOUT');      // 26ct: a knockout match's groups and pairs are filled by the app
    var mem = function (g) { return g ? g.members.map(function (x) { return [x.playerId, x.name]; }) : []; };
    var pairSel = function (side, g, i) { var cur = (side === 'A' ? dr.pairA : dr.pairB)[i] || ''; return '<select class="input" name="pair' + side + i + '"' + (fin ? ' disabled' : '') + ' aria-label="' + (g ? esc(g.name) : 'Side ' + side) + ' player ' + (i + 1) + '"><option value="">' + (g ? 'Player ' + (i + 1) : 'Choose the group first') + '</option>' + opts(mem(g), cur) + '</select>'; };
    var groupSel = function (side, val) { return '<select class="input" name="group' + side + '" data-change="evm-group" data-side="' + side + '"' + (fin ? ' disabled' : '') + ' required><option value="">Choose a group</option>' + opts(play.groups.map(function (g) { return [g.id, g.name]; }), val) + '</select>'; };
    var courts = (play.courts.length ? play.courts.map(function (c) { return [c.courtId, c.name]; }) : d.appCourts.map(function (c) { return [c.id, c.name]; }));
    return '<form class="card stack-s ev-edit" data-form="evmSave" data-id="' + esc(e.id) + '"><h3>' + (m ? 'Edit ' + esc(matchLabel(m)) : 'New match') + '</h3>' +
      '<div class="grid ev-form-grid">' + field('Group A', groupSel('A', dr.groupA)) + field('Group B', groupSel('B', dr.groupB)) +
      field((gA ? gA.name : 'Group A') + ' pair', '<div class="row">' + pairSel('A', gA, 0) + pairSel('A', gA, 1) + '</div>', fin ? 'The captain picks the final pair (Championship Final).' : 'From the group\'s members. Can be left open.') +
      field((gB ? gB.name : 'Group B') + ' pair', '<div class="row">' + pairSel('B', gB, 0) + pairSel('B', gB, 1) + '</div>') +
      field('Date', '<input class="input" type="date" name="date" value="' + esc(dr.date) + '">') + field('Start', '<input class="input" type="time" name="start" value="' + esc(dr.start) + '">') + field('End', '<input class="input" type="time" name="end" value="' + esc(dr.end) + '">') +
      field('Court', '<select class="input" name="court"><option value="">No court yet</option>' + opts(courts, dr.court) + '</select>') + field('Round', '<select class="input" name="roundId"><option value="">No round</option>' + opts(play.rounds.filter(function (r) { return r.stage === (fin ? 'FINAL' : 'GROUP'); }).map(function (r) { return [r.id, r.name]; }).concat(!fin && play.scoring && play.scoring.nextRound && !play.rounds.some(function (r) { return r.stage === 'GROUP' && r.name.toLowerCase() === play.scoring.nextRound.toLowerCase(); }) ? [['new', play.scoring.nextRound + ' (new round)']] : []), dr.roundId) + '</select>') + '</div>' +
      field('Notes', '<input class="input" name="notes" maxlength="500" value="' + esc(dr.notes) + '">') +
      '<div class="row wrap"><button class="btn" type="submit">Save match</button><button class="btn ghost" type="button" data-act="evm-cancel">Cancel</button>' + (m && m.pairA.concat(m.pairB).length ? '<span class="muted small">The players of this match get a WhatsApp message when its time, court or pairs change (published events).</span>' : '') + '</div></form>';
  }
  function scheduleTab(d) {
    var e = d.event, play = d.play, can = d.can || {};
    var sel = {}; play.courts.forEach(function (c) { sel[c.courtId] = true; });
    var courts = '<section class="card stack-s"><h3>Courts <span class="badge">' + esc(play.courts.length) + '</span></h3>' + (can.play ? '<form class="stack-s" data-form="evCourts" data-id="' + esc(e.id) + '"><div class="row wrap">' +
      d.appCourts.map(function (c) { return '<label class="choice"><input type="checkbox" name="court" value="' + esc(c.id) + '"' + (sel[c.id] ? ' checked' : '') + '><span>' + esc(c.name) + '</span></label>'; }).join('') + '</div><div><button class="btn ghost small" type="submit">Save courts</button></div></form>' :
      '<p>' + esc(play.courts.map(function (c) { return c.name; }).join(', ') || 'None chosen') + '</p>') + '</section>';
    var gen = '';
    if (can.play) {
      var g = st.gen[e.id] || {}, p = g.preview;
      var has = play.matches.some(function (m) { return m.stage === 'GROUP'; });
      gen = '<section class="card stack-s"><h3>Make the schedule</h3><p class="muted small">Every group meets every other group (round robin). Each meeting has the number of matches you choose; each match is one pair of a group against one pair of the other. Courts and times follow the courts above.</p>' +
        '<form class="stack-s" data-form="evGen" data-id="' + esc(e.id) + '"><div class="grid ev-form-grid">' +
        field('Matches per meeting', '<input class="input" type="number" name="perFixture" min="1" max="12" value="' + esc(g.perFixture || 1) + '">', 'e.g. 3 = three pairs of each group play') +
        field('Each pair of groups meets', '<select class="input" name="legs">' + opts([['1', 'Once'], ['2', 'Twice']], g.legs || '1') + '</select>') +
        field('First date', '<input class="input" type="date" name="date" value="' + esc(g.date || e.eventDate || '') + '">') + field('First start', '<input class="input" type="time" name="start" value="' + esc(g.start || e.startTime || '') + '">') +
        field('Minutes per match', '<input class="input" type="number" name="minutes" min="5" max="240" value="' + esc(g.minutes || e.matchMinutes || 30) + '">') + field('Break between slots (min)', '<input class="input" type="number" name="gap" min="0" max="120" value="' + esc(g.gap || 0) + '">') + '</div>' +
        '<label class="choice"><input type="checkbox" name="autoPairs" value="1"' + (g.autoPairs === false ? '' : ' checked') + '><span>Fill in pairs from each group\'s members (1st and 2nd, 3rd and 4th, …). Change any pair afterwards.</span></label>' +
        '<div class="row wrap"><button class="btn ghost" type="submit" value="preview">Preview</button><button class="btn" type="submit" value="create">' + (has ? 'Replace the schedule' : 'Create the schedule') + '</button>' + (has ? '<span class="muted small">Replaces every group match without a result. Matches with results stop this.</span>' : '') + '</div></form>' +
        (p ? '<div class="card flat stack-s"><b>Preview: ' + esc(plural(p.totals.matches, 'match', 'matches')) + ' in ' + esc(plural(p.totals.rounds, 'round')) + ', ' + esc(p.totals.paired) + ' with both pairs set</b>' +
          (p.warnings.length ? '<ul class="ev-list">' + p.warnings.map(function (w) { return '<li class="ev-warn">' + esc(w) + '</li>'; }).join('') + '</ul>' : '') +
          table(['#', 'Round', 'Groups', 'Date', 'Time', 'Pairs'], p.matches.map(function (m) { return '<tr>' + td(m.no) + td(m.round) + td(m.groupA + ' v ' + m.groupB) + td(m.date ? day(m.date) : '') + td(m.start ? tm(m.start) + (m.end ? '–' + tm(m.end) : '') : '') + td(m.paired ? 'Set' : 'Open') + '</tr>'; })) + '</div>' : '') + '</section>';
    }
    var edit = st.edit && st.edit.eventId === e.id ? matchForm(d, st.edit.id ? play.matches.filter(function (m) { return m.id === st.edit.id; })[0] : null) : '';
    var rounds = {}, order = [];
    play.matches.slice().sort(byTime).forEach(function (m) { var k = m.stage === 'KNOCKOUT' ? (m.bracket || 'Knockout') : m.round || (m.stage === 'FINAL' ? 'Final' : 'Matches'); if (!rounds[k]) { rounds[k] = []; order.push(k); } rounds[k].push(m); });
    var list = order.map(function (k) {
      return UI.sectionHead(k, UI.pill(String(rounds[k].length))) + '<div class="stack-s">' + rounds[k].map(function (m) {
        var done = m.status === 'PLAYED' || m.status === 'CONFIRMED';
        var ops2 = can.play && !done ? '<div class="row wrap">' + '<button class="btn ghost small" data-act="evm-edit" data-id="' + esc(e.id) + '" data-match="' + esc(m.id) + '">Edit</button>' +
          (m.status !== 'LIVE' && m.status !== 'CANCELLED' && m.pairA.length === 2 && m.pairB.length === 2 ? '<button class="btn ghost small" data-act="evm-status" data-id="' + esc(e.id) + '" data-match="' + esc(m.id) + '" data-status="LIVE">Mark live</button>' : '') +
          (m.status === 'LIVE' || m.status === 'CANCELLED' ? '<button class="btn ghost small" data-act="evm-status" data-id="' + esc(e.id) + '" data-match="' + esc(m.id) + '" data-status="SCHEDULED">Back to scheduled</button>' : '') +
          (m.stage !== 'FINAL' && m.status !== 'CANCELLED' ? '<button class="btn ghost small" data-act="evm-status" data-id="' + esc(e.id) + '" data-match="' + esc(m.id) + '" data-status="CANCELLED">Cancel</button>' : '') +
          (m.stage === 'GROUP' ? '<button class="btn ghost small danger" data-act="evm-delete" data-id="' + esc(e.id) + '" data-match="' + esc(m.id) + '">Delete</button>' : '') + '</div>' : '';
        return matchCard(m, play, ops2);
      }).join('') + '</div>';
    }).join('');
    var add = can.play && play.groups.length >= 2 && !edit ? '<div><button class="btn ghost" data-act="evm-new" data-id="' + esc(e.id) + '">Add a match</button></div>' : '';
    return courts + visibilityCard(d) + gen + edit + add + (play.matches.length ? list : UI.empty('No matches yet', can.play ? 'Make the schedule above, or add matches one by one.' : 'The schedule is not ready yet.'));
  }

  // 26cz: set scores entered set by set: pair | sets | pair; the third set (match tie-break) shows once the sets are one each
  function raceFor(m, play) {
    var lab = String(m.koRound || m.round || '').toLowerCase().replace(/\s+/g, ' ').trim();
    var r = play.scoring && play.scoring.rounds.filter(function (x) { return x.key === lab; })[0];
    return r && r.raceTo ? r.raceTo : 0;
  }
  function setsGrid(m, play) {
    var prev = String(m.setScores || '').split(/\s+/).filter(Boolean).map(function (x) { return x.split('-'); });
    var race = raceFor(m, play);
    var row = function (n) {
      var v = prev[n - 1] || ['', ''], third = n === 3;
      var hide = third && !(prev.length >= 3);
      var inp = function (side, val) { return '<input class="input ev-set-n" type="number" min="0" max="' + (third ? 30 : 9) + '" inputmode="numeric" name="s' + n + side + '" data-input="evs-set" aria-label="' + esc((side === 'a' ? m.groupA.name : m.groupB.name) + ', ' + (third ? 'match tie-break' : 'set ' + n)) + '" value="' + esc(v[side === 'a' ? 0 : 1] || '') + '">'; };
      return '<div class="ev-set-row' + (third ? ' ev-set-3' : '') + '"' + (hide ? ' hidden' : '') + '>' + inp('a') + '<span class="small muted">' + (third ? 'TB' : 'Set ' + n) + '</span>' + inp('b') + '</div>';
    };
    var pairCol = function (g, pair) { return '<div class="ev-set-pair"><b>' + esc(g.name) + '</b><span class="small">' + esc(pairText(pair)) + '</span></div>'; };
    return '<div class="ev-set-grid">' + pairCol(m.groupA, m.pairA) + '<div class="ev-set-mid"><span class="small muted">Sets' + (race ? ' · race to ' + race : '') + '</span>' + row(1) + row(2) + row(3) + '</div>' + pairCol(m.groupB, m.pairB) + '</div>';
  }
  UI.inputs['evs-set'] = function (el) {
    var f = el.form; if (!f) return;
    var v = function (n) { return f.elements[n] && f.elements[n].value !== '' ? Number(f.elements[n].value) : null; };
    var w1 = v('s1a') != null && v('s1b') != null ? Math.sign(v('s1a') - v('s1b')) : 0, w2 = v('s2a') != null && v('s2b') != null ? Math.sign(v('s2a') - v('s2b')) : 0;
    var r3 = f.querySelector('.ev-set-3'); if (r3) r3.hidden = !(w1 && w2 && w1 !== w2);
  };
  A['evr-slot'] = function (el) { st.slot = el.dataset.slot; host().rerender(); };

  function resultsTab(d) {
    var e = d.event, play = d.play, can = d.can || {}, c = play.counts;
    var head = '<section class="card stack-s"><div class="row wrap ev-counts">' + [['Matches', c.matches], ['Live', c.live], ['To confirm', c.entered], ['Confirmed', c.confirmed]].map(function (k) { return '<div><b>' + esc(k[1]) + '</b><span class="muted small">' + esc(k[0]) + '</span></div>'; }).join('') + '</div>' +
      (can.results ? '<p class="muted small">Enter the games each pair won' + (play.matches.some(function (m) { return usesSets(m, play); }) ? ', or the set scores (for example 5-3 4-5 10-8) where a match asks for them; knockout pairs fill in by themselves once the matches before them are confirmed' : '') + '. A result counts for the two groups once it is confirmed. Changing or clearing a confirmed result needs a reason and is kept in Event History.</p>' :
        '<div class="banner">' + (e.status === 'COMPLETED' ? 'This event is completed. Only an admin can change its results.' : 'Results can be entered once the event is published.') + '</div>') + '</section>';
    var live = play.matches.filter(function (m) { return m.status !== 'CANCELLED'; }).sort(function (a, b) {
      var w = { LIVE: 0, PLAYED: 1, SCHEDULED: 2, CONFIRMED: 3 };
      return (w[a.status] - w[b.status]) || byTime(a, b);
    });
    // 26cb: say up front why some matches take no result (a missing pair, usually a name without an account)
    var unpaired = can.results ? live.filter(function (m) { return m.stage !== 'KNOCKOUT' && !(m.pairA.length === 2 && m.pairB.length === 2); }).length : 0;
    if (unpaired) head += '<div class="banner">' + esc(plural(unpaired, 'match', 'matches')) + ' cannot take a result yet because a pair is not set. This usually means a name from the document is not linked to a player account: see Players, “Names without an account”, add the right accounts to their groups, then set the pairs in Match Schedule.</div>';
    // 26cz: one button per time slot (date + start); the slot picked shows its matches. Default: the first slot not all confirmed.
    var slotKey = function (m) { return (m.date || '') + '|' + (m.start || ''); };
    var slots = [];
    live.slice().sort(byTime).forEach(function (m) { var k = slotKey(m); if (!slots.some(function (x) { return x.k === k; })) slots.push({ k: k, m: m }); });
    if (slots.length > 1) {
      var curSlot = slots.filter(function (x) { return x.k === st.slot; })[0] || slots.filter(function (x) { return live.some(function (m) { return slotKey(m) === x.k && m.status !== 'CONFIRMED'; }); })[0] || slots[slots.length - 1];
      var days = {}; slots.forEach(function (x) { days[x.m.date || ''] = 1; });
      head += '<div class="seg ev-slot-tabs" role="tablist">' + slots.map(function (x) {
        var ms = live.filter(function (m) { return slotKey(m) === x.k; }), done = ms.every(function (m) { return m.status === 'CONFIRMED'; });
        var label = (Object.keys(days).length > 1 && x.m.date ? day(x.m.date) + ' ' : '') + (x.m.start ? tm(x.m.start) : 'No time');
        return '<button type="button" role="tab" data-act="evr-slot" data-slot="' + esc(x.k) + '" aria-selected="' + (x === curSlot ? 'true' : 'false') + '">' + esc(label) + (done ? ' ✓' : ' · ' + ms.filter(function (m) { return m.status !== 'CONFIRMED'; }).length) + '</button>';
      }).join('') + '</div>';
      live = live.filter(function (m) { return slotKey(m) === curSlot.k; }).sort(byTime);
    }
    var cards = live.map(function (m) {
      if (!can.results) return matchCard(m, play);
      var ready = m.pairA.length === 2 && m.pairB.length === 2, sets = usesSets(m, play), f = 'data-id="' + esc(e.id) + '" data-match="' + esc(m.id) + '" data-version="' + esc(m.version) + '"' + (sets ? ' data-sets="1"' : '');
      var form;
      if (!ready) form = '<p class="muted small">' + (m.stage === 'KNOCKOUT' ? 'The pairs are filled in by the app once the flight or the earlier match is confirmed.' : 'Set both pairs first (Match Schedule' + (m.stage === 'FINAL' ? ', or the captains in Championship Final' : '') + ').') + '</p>';
      else if (m.status === 'CONFIRMED') form = '<div class="row wrap"><button class="btn ghost small" data-act="evr-edit" ' + f + '>Correct the result</button><button class="btn ghost small danger" data-act="evr-clear" ' + f + '>Clear the result</button></div>';
      else if (sets) form = '<form class="stack-s ev-score-form" data-form="evResult" ' + f + ' data-status="' + esc(m.status) + '" data-race="' + esc(raceFor(m, play) || '') + '">' + setsGrid(m, play) +
        '<div class="row wrap"><button class="btn small" type="submit" value="confirm">Save and confirm</button><button class="btn ghost small" type="submit" value="enter">' + (m.status === 'PLAYED' ? 'Save' : 'Save, confirm later') + '</button>' +
        (m.status === 'PLAYED' ? '<button class="btn ghost small" type="button" data-act="evr-confirm" ' + f + '>Confirm ' + esc(scoreText(m)) + '</button><button class="btn ghost small danger" type="button" data-act="evr-clear" ' + f + '>Clear</button>' : '') + '</div></form>';
      else form = '<form class="row wrap ev-score-form" data-form="evResult" ' + f + ' data-status="' + esc(m.status) + '">' +
        '<label class="ev-score-in"><span class="small">' + esc(m.groupA.name) + '</span><input class="input" type="number" name="a" min="0" max="99" inputmode="numeric" required value="' + esc(m.scoreA == null ? '' : m.scoreA) + '"></label>' +
        '<label class="ev-score-in"><span class="small">' + esc(m.groupB.name) + '</span><input class="input" type="number" name="b" min="0" max="99" inputmode="numeric" required value="' + esc(m.scoreB == null ? '' : m.scoreB) + '"></label>' +
        '<button class="btn small" type="submit" value="confirm">Save and confirm</button><button class="btn ghost small" type="submit" value="enter">' + (m.status === 'PLAYED' ? 'Save' : 'Save, confirm later') + '</button>' +
        (m.status === 'PLAYED' ? '<button class="btn ghost small" type="button" data-act="evr-confirm" ' + f + '>Confirm ' + esc(scoreText(m)) + '</button><button class="btn ghost small danger" type="button" data-act="evr-clear" ' + f + '>Clear</button>' : '') + '</form>';
      return matchCard(m, play, form, false, ready && sets && m.status !== 'CONFIRMED');      // 26cz: the set grid shows the pairs
    }).join('');
    return head + (cards ? '<div class="stack-s">' + cards + '</div>' : UI.empty('No matches yet', 'Make the schedule first.'));
  }

  // 26ct: inside each flight, the pairs of each group in order: set points, matches won, set difference, game difference, fewest games conceded.
  // 26cx: Player ranking inside each flight (Ali's ask): one button per flight, then each squad's pairs as rows (rank, names,
  // points, matches won, set and game difference). The pairs keep their partner, so a pair's place is its two players' place.
  function flightsHtml(play, manageId) {
    var fl = play.flights || [];
    if (!fl.length) return '';
    var ko = play.counts && play.counts.knockouts;
    var cur = fl.filter(function (f) { return f.flight === st.flight; })[0] || fl.filter(function (f) { return !f.done && f.confirmed; })[0] || fl[0];
    var sign = function (n) { return (n > 0 ? '+' : '') + n; };
    var buttons = '<div class="seg ev-flight-tabs" role="tablist">' + fl.map(function (f) {
      return '<button type="button" role="tab" data-act="evk-flight" data-flight="' + esc(f.flight) + '" aria-selected="' + (f === cur ? 'true' : 'false') + '">' + esc(f.flight) + (f.done ? ' ✓' : '') + '</button>';
    }).join('') + '</div>';
    var squads = cur.groups.map(function (g) {
      return '<div class="ev-pr-squad"><div class="ev-pr-head"><b>' + esc(g.name) + '</b></div>' + g.pairs.map(function (p) {
        return '<div class="ev-pr-row' + (p.rank === 1 && p.played ? ' top' : '') + '"><span class="ev-pr-rank">' + esc(p.rank) + (p.level ? '=' : '') + '</span>' +
          '<span class="ev-pr-names">' + esc(p.names.join(' & ')) + '<small class="muted">' + esc(p.played + ' played · ' + p.won + ' won · sets ' + sign(p.setDiff) + ' · games ' + sign(p.gameDiff) + ' · conceded ' + p.gamesLost) + '</small></span>' +
          '<span class="ev-pr-pts"><b>' + esc(p.points) + '</b><small class="muted">pts</small></span></div>';
      }).join('') + (g.pairs.some(function (p) { return p.level; }) ? '<p class="muted small">"=" level on everything: listed in schedule order.</p>' : '') + '</div>';
    }).join('');
    return '<section class="card stack-s"><div class="row between wrap"><h3>Player ranking</h3>' + (manageId && ko ? '<button class="btn ghost small" data-act="evk-fill" data-id="' + esc(manageId) + '">Fill the knockout pairs again</button>' : '') + '</div>' +
      buttons +
      '<div class="row between wrap"><b>' + esc(cur.flight) + '</b>' + UI.pill(cur.done ? 'Finished' : cur.confirmed + ' of ' + cur.matches + ' confirmed', cur.done ? 'ok' : '') + '</div>' +
      '<div class="ev-pr-grid">' + squads + '</div>' +
      '<p class="muted small">Players are ranked as the pair they play in, inside their squad in this flight: 1 point per set won (the match tie-break counts as a set), then matches won, set difference, game difference and fewest games conceded. Only confirmed results count.' + (ko ? ' When every match of a flight is confirmed, its places go into the next matches.' : '') + '</p></section>';
  }
  A['evk-flight'] = function (el) { st.flight = el.dataset.flight; host().rerender(); };

  function standingsTab(d) {
    var e = d.event, play = d.play, can = d.can || {}, base = BASE + '/' + encodeURIComponent(e.id) + '?tab=standings';
    if (UI.route.query.g) return groupDetail(play, UI.route.query.g, base);
    var level = play.standings.filter(function (r) { return r.tieFlag; }), clusters = [];
    var sm = setMode(play);
    level.forEach(function (r) { var k = sm ? [r.points, r.won, r.setDiff, r.diff, r.gamesLost].join('|') : r.points + '|' + r.gamesWon + '|' + r.diff, c = clusters.filter(function (x) { return x.k === k; })[0]; if (!c) { c = { k: k, rows: [] }; clusters.push(c); } c.rows.push(r); });
    var ties = clusters.filter(function (c) { return c.rows.length > 1; }).map(function (c) {
      var canSet = can.results || can.play;
      return '<section class="card stack-s ev-tie"><h3>Level: ' + esc(c.rows.map(function (r) { return r.name; }).join(', ')) + '</h3><p class="muted small">' + (sm ? 'Same points (' + esc(c.rows[0].points) + '), matches won, set difference, game difference and games conceded.' : 'Same points (' + esc(c.rows[0].points) + '), games won (' + esc(c.rows[0].gamesWon) + ') and difference (' + esc(c.rows[0].diff) + ').') + ' The organizer decides their order.</p>' +
        (canSet ? '<form class="row wrap" data-form="evTie" data-id="' + esc(e.id) + '">' + c.rows.map(function (r, i) { return field(r.name, '<select class="input" name="pos_' + esc(r.groupId) + '">' + opts(c.rows.map(function (x, j) { return [String(j + 1), String(j + 1)]; }), String(i + 1)) + '</select>'); }).join('') +
          '<button class="btn small" type="submit">Save the order</button></form>' : '') + '</section>';
    }).join('');
    return '<section class="card stack-s"><h3>Group standings</h3>' + standingsTable(play, base) + '</section>' + ties + scoringCard(d) + flightsHtml(play, can.results || can.play ? e.id : '') + (play.champion ? '<div class="banner gold ev-champion">🏆 Champion: <b>' + esc(play.champion.name) + '</b></div>' : '');
  }

  function finalTab(d) {
    var e = d.event, play = d.play, can = d.can || {}, f = play.final;
    var champ = play.champion ? '<div class="banner gold ev-champion">🏆 <b>' + esc(play.champion.name) + '</b> are the champions.</div>' : '';
    var rules = '<p class="muted small">The 1st and 2nd groups of the standings play the final. Each captain picks one pair from their group. The pair that wins makes its whole group champion. No points go to single players.</p>';
    if (!f) {
      var top = play.standings.slice(0, 2), groupLeft = play.matches.filter(function (m) { return m.stage === 'GROUP' && m.status !== 'CONFIRMED' && m.status !== 'CANCELLED'; }).length;
      return '<section class="card stack-s"><h3>Championship Final</h3>' + rules +
        (groupLeft ? '<div class="banner">' + esc(plural(groupLeft, 'group match', 'group matches')) + ' still to be confirmed. The final is set up once every group match is confirmed or cancelled.</div>' : '') +
        (top.length === 2 && top[0].played ? '<p>Today: <b>' + esc(top[0].name) + '</b> v <b>' + esc(top[1].name) + '</b></p>' : '') +
        (can.play && !groupLeft ? '<div><button class="btn gold" data-act="evf-open" data-id="' + esc(e.id) + '">Set up the final</button></div>' : '') + '</section>' + champ;
    }
    var fm = play.matches.filter(function (m) { return m.id === f.matchId; })[0];
    var played = f.status === 'PLAYED';
    var side = function (s) {
      var gref = s === 'A' ? f.groupA : f.groupB, g = groupOf(play, gref.id) || { members: [], name: gref.name }, pair = s === 'A' ? f.pairA : f.pairB;
      var picker = !played && (can.play || (play.me && play.me.finalSide === s)) && g.members.length >= 2 ? '<form class="stack-s" data-form="evfPick" data-id="' + esc(e.id) + '" data-side="' + s + '">' +
        [0, 1].map(function (i) { return '<select class="input" name="p' + i + '" required aria-label="' + esc(g.name) + ' final player ' + (i + 1) + '"><option value="">Player ' + (i + 1) + '</option>' + opts(g.members.map(function (m) { return [m.playerId, m.name]; }), pair[i] ? pair[i].playerId : '') + '</select>'; }).join('') +
        '<button class="btn small" type="submit">' + (pair.length ? 'Change the pair' : 'Pick the pair') + '</button></form>' : '';
      return '<div class="card flat stack-s ev-final-side' + (f.winnerGroupId === gref.id ? ' won' : '') + '"><h3>' + dot(g) + esc(gref.name) + '</h3><p class="muted small">Captain: ' + esc(g.captainName || 'not chosen') + '</p>' +
        '<p><b>' + esc(pair.length === 2 ? pairText(pair) : 'Pair not picked yet') + '</b></p>' + picker + '</div>';
    };
    return '<section class="card stack-s"><div class="row between wrap"><h3>Championship Final</h3>' + UI.pill(played ? 'Played' : f.status === 'READY' ? 'Both pairs picked' : 'Waiting for the captains', played ? 'ok' : 'gold') + '</div>' + rules +
      '<div class="grid ev-final">' + side('A') + side('B') + '</div>' + (fm ? matchCard(fm, play, can.play && !played ? '<div class="row wrap"><button class="btn ghost small" data-act="evm-edit" data-id="' + esc(e.id) + '" data-match="' + esc(fm.id) + '" data-tab="schedule">Set the time and court</button><a class="btn ghost small" href="' + esc(BASE + '/' + encodeURIComponent(e.id) + '?tab=results') + '">Enter the result</a></div>' : '') : '') +
      (can.play && !played ? '<div><button class="btn ghost small danger" data-act="evf-reset" data-id="' + esc(e.id) + '">Reset the final</button></div>' : '') + '</section>' + champ;
  }

  function loadHistory(id, force) {
    if ((st.hist[id] && !force) || st.loadingHist[id]) return st.hist[id];
    st.loadingHist[id] = true;
    call('events/history', { id: id }).then(function (r) { st.loadingHist[id] = false; st.hist[id] = r && r.ok ? r : { error: (r && r.error) || 'Could not load the history.' }; host().rerender(); });
    return st.hist[id];
  }
  function historyTab(d) {
    var e = d.event, r = loadHistory(e.id);
    if (!r) return loading();
    if (r.error) return '<div class="banner bad">' + esc(r.error) + '</div>';
    var champ = d.play.champion ? '<div class="banner gold ev-champion">🏆 Champion: <b>' + esc(d.play.champion.name) + '</b>' + (d.play.champion.at ? ' <span class="muted small">' + esc(new Date(d.play.champion.at).toLocaleString()) + '</span>' : '') + '</div>' : '';
    return champ + '<section class="card stack-s"><div class="row between wrap"><h3>Results history</h3><button class="btn ghost small" data-act="evh-refresh" data-id="' + esc(e.id) + '">Refresh</button></div>' +
      '<p class="muted small">Every result entered, confirmed, corrected or cleared. Nothing here can be changed or deleted. Other changes are in the Activity Log.</p>' +
      (r.results.length ? table(['When', 'Match', 'What', 'Score', 'By', 'Reason'], r.results.map(function (x) {
        return '<tr>' + td(new Date(x.at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })) + td(x.stage === 'FINAL' ? 'Final' : x.matchNo ? 'Match ' + x.matchNo : '—') + td(x.actionLabel || x.action) +
          td(x.scoreA == null ? '—' : x.scoreA + '–' + x.scoreB) + td(x.by) + td(x.reason || '') + '</tr>';
      })) : '<p class="muted small">No results yet.</p>') + '</section>';
  }

  /** The overview's summary of play (events.js puts it on the Overview tab). */
  function overviewPlay(d) {
    var play = d.play, e = d.event, c = play.counts;
    var base = BASE + '/' + encodeURIComponent(e.id) + '?tab=';
    var podium = play.standings.filter(function (r) { return r.medal; });
    return (play.champion ? '<div class="banner gold ev-champion">🏆 Champion: <b>' + esc(play.champion.name) + '</b></div>' : '') +
      '<section class="card stack-s"><div class="row wrap ev-counts">' + [['Groups', c.groups], ['Players', c.members], ['Matches', c.matches], ['Confirmed', c.confirmed], ['Live', c.live]].map(function (k) { return '<div><b>' + esc(k[1]) + '</b><span class="muted small">' + esc(k[0]) + '</span></div>'; }).join('') + '</div>' +
      (podium.length ? '<div class="row wrap ev-podium-row">' + podium.map(function (r) { return '<a class="ev-podium-chip ' + r.medal.toLowerCase() + '" href="' + esc(base + 'standings&g=' + encodeURIComponent(r.groupId)) + '">' + medalHtml(r.medal) + ' <b>' + esc(r.name) + '</b> <span class="muted small">' + esc(r.points) + ' pts</span></a>'; }).join('') + '</div>' : '') +
      (c.ties ? '<div class="banner warn">' + esc(plural(c.ties, 'group is', 'groups are')) + ' level on everything. <a href="' + esc(base + 'standings') + '">Decide the order</a>.</div>' : '') + '</section>';
  }

  // ------------------------------------------------------------ the player's view of an event
  function playerView(r, ctx) {
    var e = r.event, play = r.play, me = r.me || {}, base = '#/myevents/' + encodeURIComponent(e.id);
    var gq = UI.route.query.g;
    if (gq) return groupDetail(play, gq, base);
    var myG = me.groupId ? groupOf(play, me.groupId) : null;
    var mine = play.matches.filter(function (m) { return (me.matchIds || []).indexOf(m.id) >= 0; }).sort(byTime);
    var you = myG ? '<section class="card stack-s ev-you"><div class="row between wrap"><h3>Your group: ' + groupLink(base, myG) + '</h3>' + (myG.standing && myG.standing.medal ? medalHtml(myG.standing.medal) : '') + '</div>' +
      (myG.pool ? '<p class="muted small">' + esc(myG.pool) + '</p>' : '') + (me.captain ? '<p>' + UI.pill('You are the captain', 'gold') + '</p>' : myG.captainName ? '<p class="small">Captain: ' + esc(myG.captainName) + '</p>' : '') +
      '<p class="small">' + esc(myG.members.map(function (m) { return m.name; }).join(', ')) + '</p>' + (myG.standing && myG.standing.played ? UI.kv('Position', esc('#' + myG.standing.rank) + ' · ' + esc(myG.standing.points) + ' pts') : '') +
      '<p class="muted small">Your matches count for ' + esc(myG.name) + '. There is no individual ranking in an event, and your tournament ranking does not change.</p></section>' : '';
    var pick = '';
    var f = play.final;
    if (f && me.finalSide && f.status !== 'PLAYED' && myG) {
      var pair = me.finalSide === 'A' ? f.pairA : f.pairB;
      pick = '<section class="card stack-s ev-pick"><h3>Pick the pair for the final</h3><p class="muted small">' + esc(myG.name) + ' plays ' + esc(me.finalSide === 'A' ? f.groupB.name : f.groupA.name) + ' in the Championship Final. As captain, you choose the pair that plays for your group.</p>' +
        '<form class="stack-s" data-form="evfPickMine" data-id="' + esc(e.id) + '" data-side="' + esc(me.finalSide) + '"><div class="row wrap">' + [0, 1].map(function (i) { return '<select class="input" name="p' + i + '" required aria-label="Final player ' + (i + 1) + '"><option value="">Player ' + (i + 1) + '</option>' + opts(myG.members.map(function (m) { return [m.playerId, m.name]; }), pair[i] ? pair[i].playerId : '') + '</select>'; }).join('') + '</div>' +
        '<div><button class="btn gold" type="submit">' + (pair.length ? 'Change the pair' : 'Pick this pair') + '</button></div></form></section>';
    }
    var finalCard = f ? '<section class="card stack-s"><h3>Championship Final</h3>' + (play.matches.filter(function (m) { return m.id === f.matchId; }).map(function (m) { return matchCard(m, play); }).join('')) + '</section>' : '';
    // 26ct: the knockout matches by bracket; a side shows its position until the app fills its pair
    var kos = play.matches.filter(function (m) { return m.stage === 'KNOCKOUT' && m.status !== 'CANCELLED'; }).sort(byTime), brk = {}, border = [];
    kos.forEach(function (m) { var k = m.bracket || 'Knockout'; if (!brk[k]) { brk[k] = []; border.push(k); } brk[k].push(m); });
    finalCard += border.map(function (k) { return '<details class="card ev-section"><summary><b>' + esc(k) + '</b> <span class="badge">' + esc(brk[k].length) + '</span></summary><div class="stack-s">' + brk[k].map(function (m) { return matchCard(m, play, '', (me.matchIds || []).indexOf(m.id) >= 0); }).join('') + '</div></details>'; }).join('');
    var rounds = {}, order = [];
    play.matches.filter(function (m) { return m.stage === 'GROUP' && m.status !== 'CANCELLED'; }).sort(byTime).forEach(function (m) { var k = m.round || 'Matches'; if (!rounds[k]) { rounds[k] = []; order.push(k); } rounds[k].push(m); });
    var roundsHtml = order.map(function (k) { return '<h4>' + esc(k) + '</h4>' + rounds[k].map(function (m) { return matchCard(m, play, '', (me.matchIds || []).indexOf(m.id) >= 0); }).join(''); }).join('');
    var hiddenLeft = play.matches.some(function (m) { return m.hidden; });
    // 26cb: when rounds are hidden, the rounds are shown open (finished ones in full, the others blurred)
    var all = !order.length ? '' : play.hideRounds ? UI.sectionHead('Rounds') + (hiddenLeft ? '<div class="banner">🔒 Each round\'s matches and results appear here when the round ends. The standings count finished rounds only.</div>' : '') + '<div class="stack-s">' + roundsHtml + '</div>'
      : '<details class="card ev-section"><summary><b>All matches</b> <span class="badge">' + esc(play.counts.matches) + '</span></summary><div class="stack-s">' + roundsHtml + '</div></details>';
    return (play.champion ? '<div class="banner gold ev-champion">🏆 Champion: <b>' + esc(play.champion.name) + '</b>' + (myG && play.champion.groupId === myG.id ? ' Congratulations!' : '') + '</div>' : '') + you + pick +
      UI.sectionHead('Your matches', mine.length ? UI.pill(String(mine.length)) : '') + (mine.length ? '<div class="stack-s">' + mine.map(function (m) { return matchCard(m, play, '', true); }).join('') + '</div>' : UI.banner(hiddenLeft ? 'Your matches appear round by round, when each round ends.' : myG ? 'No match is set for you yet. Your captain or the organizer sets the pairs.' : 'You are not in a group of this event.')) +
      UI.sectionHead('Group standings') + '<section class="card">' + standingsTable(play, base) + '</section>' + flightsHtml(play, '') + finalCard + all;
  }

  UI.evPlay = { tab: function (name, d) {
    if (!d.play) return '<div class="banner">This event was made before 26ca and is read only here.</div>';
    switch (name) {
      case 'groups': return groupsTab(d);
      case 'players': return playersTab(d);
      case 'schedule': return scheduleTab(d);
      case 'results': return resultsTab(d);
      case 'standings': return standingsTab(d);
      case 'final': return finalTab(d);
      case 'history': return historyTab(d);
      default: return '';
    }
  }, overview: overviewPlay, playerView: playerView, standingsTable: standingsTable, setsText: setsText, reset: function () { st = { edit: null, gen: {}, hist: {}, loadingHist: {}, flight: '', slot: '' }; } };

  // ------------------------------------------------------------ handlers
  F.evgSave = function (form, data) {
    var id = form.dataset.id, gid = form.dataset.group || '';
    return run(id, 'events/groups/save', { groupId: gid, name: data.name, color: data.color, pool: data.pool }, function () { UI.toast(gid ? 'Group saved.' : 'Group added.'); if (!gid) form.reset(); });
  };
  A['evg-delete'] = function (el) {
    if (!window.confirm('Delete this group? Its members leave the event\'s groups. A group with matches cannot be deleted.')) return;
    run(el.dataset.id, 'events/groups/delete', { groupId: el.dataset.group }, function () { UI.toast('Group deleted.'); });
  };
  F.evgAdd = function (form, data) {
    var id = form.dataset.id;
    if (!data.pid) { UI.toast('Choose a player.', true); return; }
    return run(id, 'events/members/add', { groupId: form.dataset.group, playerIds: [data.pid], move: true }, function () { UI.toast('Player added.'); });
  };
  C['evg-move'] = function (el) {
    if (!el.value) return;
    var to = el.value; el.disabled = true;
    run(el.dataset.id, 'events/members/add', { groupId: to, playerIds: [el.dataset.player], move: true }, function () { UI.toast('Player moved.'); }).then(function () { el.disabled = false; });
  };
  A['evg-remove'] = function (el) {
    if (!window.confirm('Remove this player from the group? They are taken out of any match without a result.')) return;
    run(el.dataset.id, 'events/members/remove', { groupId: el.dataset.group, playerId: el.dataset.player }, function () { UI.toast('Player removed.'); });
  };
  C['evg-captain'] = function (el) { run(el.dataset.id, 'events/captain', { groupId: el.dataset.group, playerId: el.value }, function () { UI.toast(el.value ? 'Captain saved.' : 'Captain removed.'); }); };
  F.evCourts = function (form) {
    var ids = Array.prototype.map.call(form.querySelectorAll('input[name=court]:checked'), function (x) { return x.value; });
    return run(form.dataset.id, 'events/courts/set', { courtIds: ids }, function () { UI.toast('Courts saved.'); });
  };
  F.evGen = function (form, data) {
    var id = form.dataset.id, preview = data._submitter === 'preview';
    var g = st.gen[id] = { perFixture: data.perFixture, legs: data.legs, date: data.date, start: data.start, minutes: data.minutes, gap: data.gap, autoPairs: !!form.querySelector('input[name=autoPairs]:checked') };
    var args = { perFixture: Number(g.perFixture) || 1, legs: Number(g.legs) || 1, date: g.date, start: g.start, minutes: Number(g.minutes) || 30, gap: Number(g.gap) || 0, autoPairs: g.autoPairs };
    if (preview) {
      var d = host().get(id);
      return call('events/schedule/generate', Object.assign({ id: id, version: d.event.version, preview: true }, args)).then(function (r) {
        if (!r || !r.ok) return UI.toast((r && r.error) || 'No preview.', true);
        g.preview = r; host().rerender();
      });
    }
    var cur = host().get(id), has = cur && cur.play.matches.some(function (m) { return m.stage === 'GROUP'; });
    if (has && !window.confirm('Replace every group match of this event with the new schedule?')) return;
    return run(id, 'events/schedule/generate', args, function (r) { g.preview = null; UI.toast('Schedule made: ' + plural(r.totals.matches, 'match', 'matches') + '.' + (r.warnings && r.warnings.length ? ' ' + r.warnings[0] : '')); });
  };
  function draftOf(m) {
    return m ? { groupA: m.groupA.id, groupB: m.groupB.id, pairA: m.pairA.map(function (p) { return p.playerId; }), pairB: m.pairB.map(function (p) { return p.playerId; }), date: m.date, start: m.start, end: m.end, court: m.courtId, roundId: m.roundId, notes: m.notes }
      : { groupA: '', groupB: '', pairA: [], pairB: [], date: '', start: '', end: '', court: '', roundId: '', notes: '' };
  }
  function readForm(form) {
    var dr = st.edit.draft, v = function (n) { var el = form.querySelector('[name=' + n + ']'); return el ? el.value : ''; };
    dr.groupA = v('groupA') || dr.groupA; dr.groupB = v('groupB') || dr.groupB; dr.date = v('date'); dr.start = v('start'); dr.end = v('end'); dr.court = v('court'); dr.roundId = v('roundId'); dr.notes = v('notes');
    dr.pairA = [v('pairA0'), v('pairA1')].filter(Boolean); dr.pairB = [v('pairB0'), v('pairB1')].filter(Boolean);
  }
  A['evm-new'] = function (el) {
    var d = host().get(el.dataset.id); if (!d) return;
    st.edit = { eventId: el.dataset.id, id: '', draft: draftOf(null) }; st.edit.draft.date = d.event.eventDate || ''; host().rerender();
  };
  A['evm-edit'] = function (el) {
    var d = host().get(el.dataset.id); if (!d) return;
    var m = d.play.matches.filter(function (x) { return x.id === el.dataset.match; })[0]; if (!m) return;
    st.edit = { eventId: el.dataset.id, id: m.id, draft: draftOf(m) };
    if (el.dataset.tab) UI.go(BASE + '/' + encodeURIComponent(el.dataset.id) + '?tab=' + el.dataset.tab); else host().rerender();
    setTimeout(function () { var f = document.querySelector('.ev-edit'); if (f && f.scrollIntoView) f.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 50);
  };
  A['evm-cancel'] = function () { st.edit = null; host().rerender(); };
  C['evm-group'] = function (el) {
    if (!st.edit) return;
    readForm(el.form);
    if (el.dataset.side === 'A') { st.edit.draft.groupA = el.value; st.edit.draft.pairA = []; } else { st.edit.draft.groupB = el.value; st.edit.draft.pairB = []; }
    host().rerender();
  };
  F.evmSave = function (form) {
    if (!st.edit) return;
    readForm(form);
    var dr = st.edit.draft;
    var m = { id: st.edit.id, groupA: dr.groupA, groupB: dr.groupB, pairA: dr.pairA, pairB: dr.pairB, date: dr.date, start: dr.start, end: dr.end, court: dr.court, roundId: dr.roundId, notes: dr.notes };
    return run(form.dataset.id, 'events/match/save', { match: m }, function (r) { st.edit = null; UI.toast('Match saved.' + (r.notified && r.notified.queued ? ' ' + plural(r.notified.queued, 'player') + ' messaged.' : '')); });
  };
  A['evm-status'] = function (el) {
    var s = el.dataset.status;
    if (s === 'CANCELLED' && !window.confirm('Cancel this match? It no longer counts and can be put back later.')) return;
    run(el.dataset.id, 'events/match/status', { matchId: el.dataset.match, status: s }, function () { UI.toast(s === 'LIVE' ? 'Match is live.' : s === 'CANCELLED' ? 'Match cancelled.' : 'Match is scheduled.'); });
  };
  A['evm-delete'] = function (el) {
    if (!window.confirm('Delete this match?')) return;
    run(el.dataset.id, 'events/match/delete', { matchId: el.dataset.match }, function () { UI.toast('Match deleted.'); });
  };
  function result(el, step, extra) {
    var id = el.dataset.id;
    return call('events/result', Object.assign({ id: id, matchId: el.dataset.match, version: Number(el.dataset.version), step: step }, extra || {})).then(function (r) {
      if (!r || !r.ok) { if (r && r.conflict) host().reload(id); UI.toast((r && r.error) || 'Not saved.', true); return; }
      host().patch(id, r); delete st.hist[id];
      UI.toast((step === 'CLEAR' ? 'Result cleared.' : step === 'CONFIRM' || (extra && extra.confirm) ? 'Result confirmed. The standings are updated.' : 'Result saved. Confirm it to count.') + (r.filled ? ' Knockout pairs filled in.' : ''));
      host().rerender();
    });
  }
  /** 26cz: the set boxes as "5-4 3-5 10-4", checked against the round's race (a set is won at the race, a tie-break set at race-1 all). */
  function setsText(form, data, race) {
    var num = function (k) { return data[k] === '' || data[k] == null ? null : Number(data[k]); };
    var sets = [], third = form.querySelector('.ev-set-3');
    for (var n = 1; n <= 3; n++) {
      var a = num('s' + n + 'a'), b = num('s' + n + 'b');
      if (n === 3 && third && third.hidden) break;
      if (a == null && b == null && n === 3) break;
      if (a == null || b == null) return { error: 'Enter both scores of ' + (n === 3 ? 'the match tie-break.' : 'set ' + n + '.') };
      if (a === b) return { error: (n === 3 ? 'The match tie-break' : 'Set ' + n) + ' cannot end level.' };
      var hi = Math.max(a, b), lo = Math.min(a, b);
      if (n < 3 && race && !(hi === race && lo <= race - 1)) return { error: 'Set ' + n + ' (' + a + '-' + b + '): this round is a race to ' + race + ', so the set ends ' + race + '-' + (race - 1) + ' at most.' };
      if (n === 3 && (hi < 10 || hi - lo < 2 || (hi > 10 && hi - lo !== 2))) return { error: 'The match tie-break goes to 10, by 2 clear points (for example 10-4 or 11-9).' };
      sets.push(a + '-' + b);
    }
    var won = function (k) { return sets.filter(function (x) { var p = x.split('-').map(Number); return k === 'a' ? p[0] > p[1] : p[1] > p[0]; }).length; };
    if (sets.length === 2 && won('a') === 1) return { error: 'The sets are one each: enter the match tie-break.' };
    if (sets.length === 3 && (won('a') === 3 || won('b') === 3 || Math.abs(won('a') - won('b')) !== 1)) return { error: 'A match tie-break is only played at one set each.' };
    return { text: sets.join(' ') };
  }
  F.evResult = function (form, data) {
    if (form.dataset.sets === '1') {
      var txt = setsText(form, data, Number(form.dataset.race) || 0);
      if (txt.error) { UI.toast(txt.error, true); return; }
      return result(form, form.dataset.status === 'PLAYED' ? 'EDIT' : 'ENTER', { setScores: txt.text, confirm: data._submitter === 'confirm' });
    }
    var a = data.a, b = data.b;
    if (a === '' || b === '') { UI.toast('Enter both scores.', true); return; }
    var confirm2 = data._submitter === 'confirm';
    return result(form, form.dataset.status === 'PLAYED' ? 'EDIT' : 'ENTER', { scoreA: Number(a), scoreB: Number(b), confirm: confirm2 });
  };
  A['evr-confirm'] = function (el) { result(el, 'CONFIRM'); };
  A['evr-edit'] = function (el) {
    if (el.dataset.sets === '1') {
      var t = window.prompt('The new set scores, first group first (for example 5-3 4-5 10-8):'); if (!t) return;
      var why = window.prompt('Why is the confirmed result changed? This is kept in Event History.'); if (!why) return;
      return result(el, 'EDIT', { setScores: t, confirm: true, reason: why });
    }
    var s = window.prompt('The new score, as games of the first group then the second (for example 6-4):'); if (!s) return;
    var m = String(s).match(/^\s*(\d{1,2})\s*[-–:\s]\s*(\d{1,2})\s*$/); if (!m) { UI.toast('Write the score like 6-4.', true); return; }
    var reason = window.prompt('Why is the confirmed result changed? This is kept in Event History.'); if (!reason) return;
    result(el, 'EDIT', { scoreA: Number(m[1]), scoreB: Number(m[2]), confirm: true, reason: reason });
  };
  A['evr-clear'] = function (el) {
    var reason = window.prompt('Why is the result cleared? This is kept in Event History.'); if (!reason) return;
    result(el, 'CLEAR', { reason: reason });
  };
  F.evScoring = function (form) {
    var mode = (form.querySelector('input[name="mode"]:checked') || {}).value || 'MATCHES', perRound = {}, bad = false;
    Array.prototype.forEach.call(form.querySelectorAll('input[data-key]'), function (i) { var n = Number(i.value); if (!(n >= 0 && n <= 9 && Math.floor(n) === n)) bad = true; perRound[i.dataset.key] = n; });
    if (bad) { UI.toast('Points per set are whole numbers from 0 to 9.', true); return; }
    var raceTo = {};
    Array.prototype.forEach.call(form.querySelectorAll('input[data-race]'), function (i) { if (String(i.value).trim() === '') return; var n = Number(i.value); if (!(n >= 1 && n <= 9 && Math.floor(n) === n)) bad = true; raceTo[i.dataset.race] = n; });
    if (bad) { UI.toast('Race to is a whole number of games from 1 to 9.', true); return; }
    return run(form.dataset.id, 'events/scoring/save', { mode: mode, perRound: perRound, raceTo: raceTo }, function () { UI.toast('Scoring saved. The standings are counted again.'); });
  };
  F.evTie = function (form) {
    var rows = Array.prototype.map.call(form.querySelectorAll('select'), function (s) { return { gid: s.name.replace(/^pos_/, ''), pos: Number(s.value) }; });
    var seen = {}; if (rows.some(function (r) { if (seen[r.pos]) return true; seen[r.pos] = 1; return false; })) { UI.toast('Give each group a different position.', true); return; }
    rows.sort(function (a, b) { return a.pos - b.pos; });
    return run(form.dataset.id, 'events/tie/set', { order: rows.map(function (r) { return r.gid; }) }, function () { UI.toast('Order saved.'); });
  };
  A['evf-open'] = function (el) { run(el.dataset.id, 'events/final/open', {}, function () { UI.toast('The final is set up. The captains can pick their pairs.'); }); };
  A['evf-reset'] = function (el) { if (!window.confirm('Reset the final? The picked pairs are cleared.')) return; run(el.dataset.id, 'events/final/reset', {}, function () { UI.toast('Final reset.'); }); };
  function pick(form, mine) {
    var id = form.dataset.id, ids = [form.querySelector('[name=p0]').value, form.querySelector('[name=p1]').value];
    if (!ids[0] || !ids[1] || ids[0] === ids[1]) { UI.toast('Choose two different players.', true); return; }
    return call('events/final/pick', { id: id, side: form.dataset.side, playerIds: ids }).then(function (r) {
      if (!r || !r.ok) { UI.toast((r && r.error) || 'Not saved.', true); return; }
      if (mine) UI.evMyPatch(id, r); else host().patch(id, r);
      UI.toast('Pair picked for the final.'); if (mine) UI.render(true); else host().rerender();
    });
  }
  F.evfPick = function (form) { return pick(form, false); };
  F.evfPickMine = function (form) { return pick(form, true); };
  A['evk-fill'] = function (el) { run(el.dataset.id, 'events/knockout/fill', {}, function (r) { UI.toast(r && r.filled ? 'Knockout pairs updated.' : 'The knockout pairs are already up to date.'); }); };
  A['evh-refresh'] = function (el) { loadHistory(el.dataset.id, true); };
  A['ev-hide-rounds'] = function (el) { var on = el.dataset.hide === 'true'; run(el.dataset.id, 'events/rounds/hide', { hide: on }, function () { UI.toast(on ? 'Rounds are now hidden from players until each one ends.' : 'Players now see every round.'); }); };
})();
