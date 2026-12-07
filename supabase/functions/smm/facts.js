// Social Media Manager (26bi-1, phase 4): the fact sheet and the fact check.
// The AI never decides who played, who won, a score, a date or a ranking. Those come from here: the app's own tables, read
// (never written), passed through the same rules engine the rest of the app uses (tournamentResult, leagueResult, fullName).
// Anything the app does not know is a question for the organizer; the organizer's answers are kept on the campaign
// (organizer_facts) and are labelled as such. Test players and guests are never named.
// checkFacts() is a plain code check run on every AI text before anyone sees it: names, scores, dates, winner and ranking
// words that the fact sheet cannot back are reported as issues, and the draft is blocked until they are fixed.

const PAGE = 1000;
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

/** Reads every row of a table where col = val (paged, like the api function's readAll). */
async function readWhere(db, must, table, col, val) {
  const out = [];
  for (let from = 0; ; from += PAGE) {
    let q = db.from(table).select('*');
    if (col) q = q.eq(col, val);
    const rows = must(await q.order('id').range(from, from + PAGE - 1));
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}

const parseJson = (v, d) => { try { const x = JSON.parse(v || ''); return x && typeof x === 'object' ? x : d; } catch (_e) { return d; } };

/**
 * Builds the fact sheet of a campaign row (smm_campaigns). Returns
 *   { kind, title, date, facts: [{ key, label, value, source }], names: [...], people: [{ id, name }], scores: [...], dates: [...],
 *     hasResult, hasRanking, questions: [...], organizerFacts: {...} }
 * source is 'app' (read from the app's records) or 'organizer' (typed by an organizer on the campaign page).
 */
export async function factSheet({ db, must, engine: E, campaign: c }) {
  const facts = [], people = new Map(), scores = new Set(), dates = new Set(), questions = [];
  const add = (key, label, value, source = 'app') => { if (value !== '' && value != null) facts.push({ key, label, value: String(value), source }); };
  const players = must(await db.from('players').select('id,firstName,lastName,is_test_player,role'));
  const P = new Map(players.map((p) => [p.id, p]));
  const person = (id) => {
    const p = P.get(id);
    if (!p || p.is_test_player === true || String(p.is_test_player).toUpperCase() === 'TRUE' || (E.isGuestId && E.isGuestId(id))) return '';
    const n = E.fullName(p); if (n) people.set(id, n); return n;
  };
  let hasResult = false, hasRanking = false;
  if (c.event_date) dates.add(c.event_date);

  if (c.kind === 'TOURNAMENT' && c.tournament_id) {
    const s = E.emptyState();
    s.players = players.map((p) => Object.assign({}, p));
    const t = must(await db.from('tournaments').select('*').eq('id', c.tournament_id).maybeSingle());
    if (t) {
      s.tournaments = [t];
      for (const key of ['teams', 'groups', 'draws', 'drawTeams', 'matches']) s[key] = await readWhere(db, must, key, 'tournamentId', t.id);
      E.normalise(s);
      const tt = s.tournaments[0];
      add('event', 'Tournament', tt.name); add('date', 'Date', tt.date); add('location', 'Location', tt.location);
      add('category', 'Category', E.categoryLabel ? E.categoryLabel(tt) : tt.category); add('format', 'Format', E.typeLabel ? E.typeLabel(tt) : tt.type);
      if (tt.date) dates.add(tt.date);
      const closed = E.isClosed(tt), cancelled = tt.status === 'cancelled';
      add('status', 'Status', cancelled ? 'Cancelled' : closed ? 'Finished' : 'Not finished yet');
      const ids = new Set();
      s.teams.forEach((x) => (x.playerIds || []).forEach((id) => ids.add(id)));
      const names = [...ids].map(person).filter(Boolean).sort();
      add('players', 'Players (' + names.length + ')', names.join(', '));
      const played = s.matches.filter((m) => E.matchStatus(m) === 'FINISHED');
      add('matches', 'Matches played', played.length);
      played.forEach((m) => { if (m.homeScore !== '' && m.homeScore != null) { scores.add(`${m.homeScore}-${m.awayScore}`); scores.add(`${m.awayScore}-${m.homeScore}`); } });
      if (closed && !cancelled) {
        const r = E.tournamentResult(s, tt);
        for (const d of r.draws) {
          const champ = teamNames(s, d.championTeamId, person), run = d.runnerUpTeamId ? teamNames(s, d.runnerUpTeamId, person) : '';
          if (!champ) continue;
          hasResult = true;
          add('champion_' + d.kind, (d.label || d.kind) + ' winners', champ);
          if (run) add('runnerup_' + d.kind, (d.label || d.kind) + ' runners-up', run);
          const f = s.matches.filter((m) => m.stage === 'FINAL' && (m.draw || 'MAIN') === d.kind)[0];
          if (f && f.homeScore !== '' && f.homeScore != null) add('final_' + d.kind, (d.label || d.kind) + ' final score', (f.setScores ? String(f.setScores) : `${f.homeScore}-${f.awayScore}`));
        }
        if (!hasResult) questions.push('The app has no final result for this tournament. Who won, if anyone?');
      } else if (!cancelled) questions.push('The tournament is not finished in the app, so no winners can be named yet. Is this a preview or announcement?');
    } else questions.push('The linked tournament no longer exists. What should the post say about it?');
  } else if ((c.kind === 'LEAGUE' || c.kind === 'LEAGUE_DAY') && c.league_id) {
    const s = E.emptyState();
    s.players = players.map((p) => Object.assign({}, p));
    const l = must(await db.from('leagues').select('*').eq('id', c.league_id).maybeSingle());
    if (l) {
      s.leagues = [l];
      for (const key of ['leagueDivisions', 'leagueMembers', 'leagueWeeks', 'leagueEntries', 'leagueMatches', 'leagueRankings']) s[key] = await readWhere(db, must, key, 'leagueId', l.id);
      E.normalise(s);
      const ll = s.leagues[0];
      add('event', 'League', ll.name); add('season', 'Season', ll.season); add('start', 'Start date', ll.startDate);
      if (ll.startDate) dates.add(ll.startDate);
      s.leagueWeeks.forEach((w) => { if (w.date) dates.add(w.date); });
      const divs = s.leagueDivisions.slice().sort((a, b) => a.number - b.number);
      add('divisions', 'Divisions', divs.map((d) => d.name).join(', '));
      if (c.kind === 'LEAGUE') {
        const ids = new Set(s.leagueMembers.map((m) => m.playerId)), names = [...ids].map(person).filter(Boolean).sort();
        add('players', 'Players (' + names.length + ')', names.join(', '));
        const ended = E.leaguePhase(s, ll) === 'closed' && ll.status !== 'cancelled';
        add('status', 'Status', ll.status === 'cancelled' ? 'Cancelled' : ended ? 'Finished' : 'Not finished yet');
        if (ended) {
          const r = E.leagueResult(s, ll), pod = [r.championIds[0], r.runnerUpIds[0], r.thirdIds[0]].map((id) => (id ? person(id) : ''));
          if (pod[0]) { hasResult = true; hasRanking = true; add('champion', 'League champion', pod[0]); }
          if (pod[1]) add('second', 'Second place', pod[1]);
          if (pod[2]) add('third', 'Third place', pod[2]);
        } else questions.push('The league is not finished in the app, so no champion can be named yet. What is the post for?');
      } else {
        const ws = s.leagueWeeks.filter((w) => w.date === c.event_date), wids = new Set(ws.map((w) => w.id));
        add('day', 'League day', c.event_date + (ws[0] ? ' (week ' + ws[0].weekNo + ')' : ''));
        const done = ws.length > 0 && ws.every((w) => w.status === 'FINISHED');
        add('status', 'Day status', done ? 'Finished' : 'Not finished yet');
        const ids = new Set(s.leagueEntries.filter((e) => wids.has(e.weekId) && e.confirmed !== false && String(e.confirmed).toUpperCase() !== 'FALSE').map((e) => e.playerId));
        const names = [...ids].map(person).filter(Boolean).sort();
        if (names.length) add('players', 'Players on the day (' + names.length + ')', names.join(', '));
        s.leagueMatches.filter((m) => wids.has(m.weekId) && m.homeScore !== '' && m.homeScore != null && m.awayScore !== '' && m.awayScore != null)
          .forEach((m) => { scores.add(`${m.homeScore}-${m.awayScore}`); scores.add(`${m.awayScore}-${m.homeScore}`); });
        if (done) {
          for (const d of divs) {
            const top = s.leagueRankings.filter((r) => wids.has(r.weekId) && r.divisionId === d.id && Number(r.dayPosition) > 0 && !r.out)
              .sort((a, b) => a.dayPosition - b.dayPosition).slice(0, 3).map((r) => person(r.playerId)).filter(Boolean);
            if (top.length) { hasRanking = true; add('top_' + d.id, d.name + ': top of the day', top.map((n, i) => `${i + 1}. ${n}`).join(', ')); }
          }
        } else questions.push('This league day is not finished in the app, so there are no results yet. Is this a preview?');
      }
    } else questions.push('The linked league no longer exists. What should the post say about it?');
  } else {
    add('event', c.kind === 'TRAINING' ? 'Training session' : 'Community event', c.title);
    add('date', 'Date', c.event_date);
    if (c.notes) add('notes', 'Campaign notes', c.notes, 'organizer');
    questions.push('The app has no records for this event. Who took part, and what happened, that the post may mention?');
  }
  if (c.kind !== 'TRAINING' && c.kind !== 'COMMUNITY' && c.notes) add('notes', 'Campaign notes', c.notes, 'organizer');

  const organizerFacts = parseJson(c.organizer_facts, {});
  Object.keys(organizerFacts).forEach((q, i) => { const a = String(organizerFacts[q] || '').trim(); if (a) add('answer_' + i, q, a, 'organizer'); });
  // An answered question is not asked again.
  const answered = new Set(Object.keys(organizerFacts).filter((q) => String(organizerFacts[q] || '').trim()));
  const open = questions.filter((q) => !answered.has(q));
  // Organizer answers may name people and give scores and dates: those are allowed in the text too.
  const extraText = facts.filter((f) => f.source === 'organizer').map((f) => f.value).join(' ');
  extractScores(extraText).forEach((x) => { scores.add(x); scores.add(x.split('-').reverse().join('-')); });
  extractDates(extraText, c.event_date).forEach((d) => dates.add(d));
  return {
    kind: c.kind, title: c.title, date: c.event_date || '', facts,
    names: [...new Set(people.values())].sort(), people: [...people.entries()].map(([id, name]) => ({ id, name })),
    scores: [...scores], dates: [...dates].sort(), hasResult, hasRanking, questions: open, organizerFacts, organizerText: extraText,
  };
}

function teamNames(s, teamId, person) {
  const t = s.teams.find((x) => x.id === teamId) || s.drawTeams.find((x) => x.id === teamId);
  if (!t) return '';
  const names = (t.playerIds || []).map(person).filter(Boolean);
  return names.length ? names.join(' & ') : '';
}

/** The fact sheet as plain text for the AI prompt. */
export function factText(sheet) {
  const lines = sheet.facts.map((f) => `- ${f.label}: ${f.value}${f.source === 'organizer' ? '   [told by the organizer]' : ''}`);
  return `Campaign: ${sheet.title} (${sheet.kind})\n` + (lines.length ? lines.join('\n') : '- (no facts recorded)') +
    `\nNames that may be used: ${sheet.names.length ? sheet.names.join(', ') : 'none'}` +
    `\nResults known: ${sheet.hasResult ? 'yes' : 'no'}. Rankings known: ${sheet.hasRanking ? 'yes' : 'no'}.` +
    (sheet.questions.length ? `\nStill unknown (ask, do not guess): ${sheet.questions.join(' | ')}` : '');
}

function extractScores(text) {
  const out = [];
  const re = /(^|[^\d:/.\-–])(\d{1,2})\s*[-–]\s*(\d{1,2})(?![\d:/.\-–])/g;      // 6-3, 21–15; not times (10:30) or dates (2026-12-20)
  let m;
  while ((m = re.exec(String(text || '')))) out.push(`${Number(m[2])}-${Number(m[3])}`);
  return out;
}
function extractDates(text, refDate) {
  const out = [], t = String(text || ''), year = /^\d{4}/.test(refDate || '') ? refDate.slice(0, 4) : String(new Date().getUTCFullYear());
  const iso = /\b(\d{4})-(\d{2})-(\d{2})\b/g; let m;
  while ((m = iso.exec(t))) out.push(`${m[1]}-${m[2]}-${m[3]}`);
  const mon = MONTHS.join('|'), pad = (n) => String(n).padStart(2, '0');
  const a = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${mon})\\b(?:,?\\s+(\\d{4}))?`, 'gi');
  while ((m = a.exec(t))) out.push(`${m[3] || year}-${pad(MONTHS.indexOf(m[2].toLowerCase()) + 1)}-${pad(m[1])}`);
  const b = new RegExp(`\\b(${mon})\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(\\d{4}))?`, 'gi');
  while ((m = b.exec(t))) out.push(`${m[3] || year}-${pad(MONTHS.indexOf(m[1].toLowerCase()) + 1)}-${pad(m[2])}`);
  return out;
}

const WIN_WORDS = /\b(champions?|championship\s+winners?|winners?|won|wins|victor(y|ious)|crowned|title\s+holders?|lifted\s+the\s+(trophy|title|cup)|runners?-?up|finalists?)\b|🏆|🥇|🥈/i;
const RANK_WORDS = /\b(1st|2nd|3rd|[4-9]th|first|second|third)\s+(place|position)\b|\branked\s+(#|no\.?\s*)?\d+|\b(top\s+(of\s+the\s+)?(table|standings|ranking|leaderboard))\b|\bleaders?\s+of\s+the\b|🥉/i;

/**
 * Code fact check of an AI text against the fact sheet.
 * knownNames: every real player's full name in the app, so a player who is not part of this event can be spotted.
 * Returns a list of issues: [{ kind: 'name' | 'score' | 'date' | 'result' | 'ranking', text, message }]. Empty = nothing found.
 */
export function checkFacts(text, sheet, knownNames) {
  const issues = [], t = String(text || ''), low = t.toLowerCase();
  const allowed = new Set(sheet.names.map((n) => n.toLowerCase()));
  const extra = String(sheet.organizerText || '').toLowerCase();
  for (const n of knownNames || []) {
    const k = String(n || '').trim().toLowerCase();
    if (!k || k.indexOf(' ') < 0 || allowed.has(k) || extra.indexOf(k) >= 0) continue;
    if (new RegExp(`(^|[^a-z])${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z]|$)`).test(low)) issues.push({ kind: 'name', text: n, message: `${n} is not part of this event in the app's records.` });
  }
  const sc = new Set(sheet.scores);
  for (const x of extractScores(t)) if (!sc.has(x)) issues.push({ kind: 'score', text: x, message: `The score ${x} is not in the app's results for this event.` });
  const ds = new Set(sheet.dates);
  for (const d of extractDates(t, sheet.date)) if (!ds.has(d)) issues.push({ kind: 'date', text: d, message: `The date ${d} does not match this event.` });
  const w = WIN_WORDS.exec(t);
  if (w && !sheet.hasResult && !/\b(who\s+will|will\s+be\s+crowned|could\s+win|to\s+win|be\s+the\s+winner|future\s+champions?)\b/i.test(t) && !/won|winner|champion/i.test(extra)) {
    issues.push({ kind: 'result', text: w[0], message: `"${w[0]}": the app has no result for this event, so nobody can be called a winner or champion.` });
  }
  const r = RANK_WORDS.exec(t);
  if (r && !sheet.hasRanking && !sheet.hasResult) issues.push({ kind: 'ranking', text: r[0], message: `"${r[0]}": the app has no ranking for this event.` });
  const seen = new Set();
  return issues.filter((i) => { const k = i.kind + ':' + i.text.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
}

export const _test = { extractScores, extractDates };
