/**
 * JVT Padel Community - test data generator.
 *
 * Adds 60 realistic sample players to the "Players" sheet so you can test tournaments, groups and brackets.
 *
 * HOW TO USE
 *   1. Open your Google Sheet, choose Extensions > Apps Script.
 *   2. Add a new script file (File > New > Script), paste this whole file and save.
 *      (If you use it as your only Code.gs in a separate test project that is fine too.)
 *   3. Pick the function  seedPlayers  in the toolbar and press Run. Approve the permissions the first time.
 *   4. Look at View > Logs (or Execution log) for the summary.
 *
 * Safe to run again: players whose full name already exists in the sheet are skipped, so no duplicate full names appear
 * (running twice does not add the same 60 people again - it adds the next unused names until 60 new ones exist, if enough names are left).
 * To remove the test players again run  removeSeededPlayers  (deletes only rows whose id starts with "seed_").
 *
 * Every test player gets: username (firstname.lastname), password "padel", role player, a gender, a level and a JVT-resident flag.
 */
var SEED_COUNT = 60;
var SEED_PASSWORD = 'padel';
var SEED_SHEET = 'Players';
var SEED_HEADERS = ['id', 'username', 'firstName', 'lastName', 'gender', 'level', 'phone', 'address', 'joinedOn', 'passwordHash', 'salt',
  'role', 'preferredSide', 'photoUrl', 'ranking', 'email', 'preferredTheme', 'is_jvt_resident', 'allow_players_create_match', 'blocked'];

var MALE_FIRST = ['Omar', 'Khalid', 'Yousef', 'Hamad', 'Rashid', 'Saeed', 'Ahmed', 'Mohammed', 'Ali', 'Hassan', 'Tariq', 'Faisal', 'Karim', 'Nasser', 'Jamal',
  'Adam', 'Daniel', 'James', 'Lucas', 'Mateo', 'Rafael', 'Andre', 'Pablo', 'Marco', 'Luca', 'Viktor', 'Ivan', 'Arjun', 'Rohan', 'Ethan'];
var FEMALE_FIRST = ['Fatima', 'Mariam', 'Aisha', 'Noura', 'Layla', 'Hessa', 'Salma', 'Reem', 'Dana', 'Lina', 'Sara', 'Emma', 'Sofia', 'Isabella', 'Olivia',
  'Elena', 'Marta', 'Chloe', 'Anna', 'Maya', 'Priya', 'Anika', 'Nadia', 'Yasmin', 'Julia', 'Camila', 'Alicia', 'Hannah', 'Mia', 'Zara'];
var LAST_NAMES = ['Al Mansoori', 'Al Hashimi', 'Al Suwaidi', 'Al Nuaimi', 'Al Kaabi', 'Haddad', 'Nasser', 'Khoury', 'Mansour', 'Farouk', 'Rahman', 'Siddiqui',
  'Sharma', 'Patel', 'Mehta', 'Singh', 'Smith', 'Johnson', 'Brown', 'Taylor', 'Wilson', 'Garcia', 'Martinez', 'Lopez', 'Fernandez', 'Silva', 'Costa', 'Rossi',
  'Ricci', 'Bianchi', 'Novak', 'Petrov', 'Ivanov', 'Kowalski', 'Muller', 'Schmidt', 'Dubois', 'Laurent', 'Andersson', 'Jensen'];
var LEVELS_ = ['BEGINNER', 'D', 'C', 'C_PLUS'];
var SIDES_ = ['LEFT', 'RIGHT', 'BOTH'];

/** Run this one: appends 60 sample players to the Players sheet. */
function seedPlayers() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Open this script from your Google Sheet (Extensions > Apps Script).');
  var sheet = ss.getSheetByName(SEED_SHEET) || ss.insertSheet(SEED_SHEET);
  if (sheet.getLastRow() === 0) { sheet.getRange(1, 1, 1, SEED_HEADERS.length).setValues([SEED_HEADERS]); sheet.setFrozenRows(1); }
  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim(); });
  ['firstName', 'lastName'].forEach(function (h) { if (headers.indexOf(h) < 0) throw new Error('The Players sheet has no "' + h + '" column in row 1.'); });

  // names and usernames already in the sheet (full names are compared without case or extra spaces)
  var existing = {}, usernames = {};
  var last = sheet.getLastRow();
  if (last > 1) {
    sheet.getRange(2, 1, last - 1, headers.length).getValues().forEach(function (row) {
      var o = rowObject_(headers, row);
      existing[fullKey_(o.firstName, o.lastName)] = true;
      if (o.username) usernames[String(o.username).toLowerCase()] = true;
    });
  }

  // every first/last combination, shuffled with a fixed seed so results look random but repeat the same way
  var pool = [];
  MALE_FIRST.forEach(function (f) { pool.push({ first: f, gender: 'MALE' }); });
  FEMALE_FIRST.forEach(function (f) { pool.push({ first: f, gender: 'FEMALE' }); });
  var rnd = seeded_(20261122);
  var picks = [], usedFull = {};
  for (var attempts = 0; picks.length < SEED_COUNT && attempts < 20000; attempts++) {
    var p = pool[Math.floor(rnd() * pool.length)], l = LAST_NAMES[Math.floor(rnd() * LAST_NAMES.length)], key = fullKey_(p.first, l);
    if (existing[key] || usedFull[key]) continue;
    usedFull[key] = true;
    picks.push({ first: p.first, last: l, gender: p.gender });
  }
  if (picks.length < SEED_COUNT) Logger.log('Only ' + picks.length + ' unused names were left; add more names to the lists at the top to get ' + SEED_COUNT + '.');

  var today = Utilities.formatDate(new Date(), 'UTC', 'yyyy-MM-dd');
  var rows = picks.map(function (p, i) {
    var base = (p.first + '.' + p.last).toLowerCase().replace(/[^a-z.]/g, ''), username = base, n = 2;
    while (usernames[username]) username = base + n++;
    usernames[username] = true;
    var salt = Utilities.getUuid();
    var rec = {
      id: 'seed_' + Utilities.getUuid().slice(0, 8), username: username, firstName: p.first, lastName: p.last, gender: p.gender,
      level: LEVELS_[Math.floor(rnd() * LEVELS_.length)], phone: '+9715' + String(10000000 + Math.floor(rnd() * 89999999)),
      address: 'Jumeirah Village Triangle, Dubai', joinedOn: today, passwordHash: hash_(salt, SEED_PASSWORD), salt: salt, role: 'player',
      preferredSide: SIDES_[Math.floor(rnd() * SIDES_.length)], photoUrl: '', ranking: '', email: username.replace(/\./g, '') + '@example.com', preferredTheme: '',
      is_jvt_resident: true, allow_players_create_match: false, blocked: false
    };
    return headers.map(function (h) { return rec[h] !== undefined ? rec[h] : ''; });
  });
  if (!rows.length) { Logger.log('Nothing added.'); return; }
  sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, headers.length).setValues(rows);      // one write for all rows
  Logger.log('Added ' + rows.length + ' players to "' + SEED_SHEET + '". Login: any username (for example ' + rows[0][headers.indexOf('username')] + ') with password "' + SEED_PASSWORD + '".');
}

/** Removes only the players this script added (their id starts with "seed_"). */
function removeSeededPlayers() {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SEED_SHEET);
  if (!sheet || sheet.getLastRow() < 2) { Logger.log('Nothing to remove.'); return; }
  var idCol = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(String).indexOf('id') + 1;
  if (!idCol) throw new Error('The Players sheet has no "id" column.');
  var ids = sheet.getRange(2, idCol, sheet.getLastRow() - 1, 1).getValues(), removed = 0;
  for (var r = ids.length - 1; r >= 0; r--) if (String(ids[r][0]).indexOf('seed_') === 0) { sheet.deleteRow(r + 2); removed++; }
  Logger.log('Removed ' + removed + ' seeded players.');
}

function rowObject_(headers, row) { var o = {}; headers.forEach(function (h, i) { o[h] = row[i]; }); return o; }
function fullKey_(f, l) { return (String(f || '') + ' ' + String(l || '')).toLowerCase().replace(/\s+/g, ' ').trim(); }
function seeded_(seed) { var x = seed; return function () { x = (x * 1664525 + 1013904223) % 4294967296; return x / 4294967296; }; }
function hash_(salt, password) {            // same SHA-256 "salt|password" scheme the app uses, so these players can log in
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(salt) + '|' + String(password), Utilities.Charset.UTF_8);
  return bytes.map(function (b) { var v = (b < 0 ? b + 256 : b).toString(16); return v.length === 1 ? '0' + v : v; }).join('');
}
