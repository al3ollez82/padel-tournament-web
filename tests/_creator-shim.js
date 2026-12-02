// Since Update 26g only organizers create matches. The older Create Match tests (26c to 26f) exercise the match mechanics (sides, links,
// results, statistics) with ordinary players as creators, so for the ONE createPlayerMatch call the creator is treated as an organizer.
// The new rule itself is tested in v26g.test.js, which does not use this shim.
module.exports = function (E) {
  const run = E.runAction;
  E.runAction = function (s, who, name, args) {
    if (name !== 'createPlayerMatch') return run.call(E, s, who, name, args);
    const p = s.players.find((x) => x.id === who.userId), was = p && p.role;
    if (p && p.role === 'player') p.role = 'organizer';
    try { return run.call(E, s, Object.assign({}, who, { role: p && p.role === 'organizer' ? 'organizer' : who.role }), name, args); }
    finally { if (p) p.role = was; }
  };
};
