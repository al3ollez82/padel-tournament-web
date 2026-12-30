// Older tests predate "Confirm Bracket" (v26ag). This shim confirms a bracket right before its first result/live score so they keep exercising play.
module.exports = function (E) {
  function confirmFor(s, matchId) {
    try { const m = (s.matches || []).find(x => x.id === matchId); if (m && m.draw) E.confirmBracket(s, m.tournamentId, m.draw); } catch (e) {}
  }
  ['recordResult', 'updateLiveScore'].forEach(n => {
    const f = E[n]; if (!f) return;
    E[n] = function (s, matchId) { confirmFor(s, matchId); return f.apply(this, arguments); };
  });
  const ra = E.runAction;
  E.runAction = function (s, ctx, name, args) {
    if (args && args.matchId && !/^(reassign|swap|regenerate)/.test(name)) confirmFor(s, args.matchId);
    // 26dh: opening a league day that moves players needs the key of the reviewed plan; older tests predate that review
    if (/^(openLeagueWeek|rebuildLeagueDay)$/.test(name) && args && !args.planKey && !args.noAutoReview) {
      const w = args.weekId && (s.leagueWeeks || []).find(x => x.id === args.weekId), pv = E.leagueCyclePreview(s, w ? w.leagueId : args.leagueId, w ? w.weekNo : args.weekNo);
      if (pv) args = Object.assign({}, args, { planKey: pv.key });
    }
    return ra.call(this, s, ctx, name, args);
  };
  return E;
};
