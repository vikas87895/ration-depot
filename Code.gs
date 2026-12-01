/**
 * ============================================================
 *  RATION DEPOT TOKEN & QUEUE MANAGER  —  Code.gs
 *  Google Apps Script Web App API  (100% FREE)
 *  Serving by Vikas, S/o Kamlesh Kumar
 * ============================================================
 *  Setup (short):
 *   1. Google Sheet kholo -> Extensions -> Apps Script -> is file ko paste karo
 *   2. Function "setup" ko ek baar Run karo (sheets + default data ban jayega)
 *   3. Deploy -> New deployment -> Web app
 *        Execute as: Me     |   Who has access: Anyone
 *   4. Web app URL ko app.js ke API_URL mein daalo
 *  Poori detail README.md mein hai.
 * ============================================================
 */

var SHEET_CONFIG = 'Config';
var SHEET_TOKENS = 'Tokens';
var SHEET_LOGS   = 'Logs';
var TZ = 'Asia/Kolkata';
var BUFFERS = [5, 10, 15, 20, 30];
var TOKEN_HEADERS = ['TokenId', 'Session', 'TokenNo', 'Name', 'Last4', 'ForWhom', 'BufferMin',
                     'Status', 'Carryover', 'BookedAt', 'CalledAt', 'DoneAt', 'Note'];
var DEALER_ACTIONS = ['login', 'state', 'next', 'skip', 'recall', 'setStatus', 'setTimes', 'setItem', 'removeItem', 'newDay'];
var ACTIVE_STATES = ['WAITING', 'SERVING', 'CARRYOVER', 'SKIPPED'];

/* ------------------------------------------------------------
 *  ONE-TIME SETUP  (Run this once from the Apps Script editor)
 * ------------------------------------------------------------ */
function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();

  // ---- Config ----
  var cfg = ss.getSheetByName(SHEET_CONFIG) || ss.insertSheet(SHEET_CONFIG);
  cfg.getRange('A:B').setNumberFormat('@');
  if (cfg.getLastRow() === 0) {
    var today = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
    var rows = [
      ['Key', 'Value', 'Note (sirf padhne ke liye)'],
      ['DEALER_ID', 'dealer1', 'Dealer ka login ID - ISE BADAL DO'],
      ['DEALER_PASS', 'change123', 'Dealer ka password - ZAROOR BADLO'],
      ['DEPOT_NAME', 'Sarkari Ration Depot', 'App mein dikhne wala naam'],
      ['STATUS', 'OPEN', 'OPEN / PAUSED / CLOSED (dealer panel se badlo)'],
      ['PAUSE_REASON', '', 'PAUSED / CLOSED ka karan (sabko dikhta hai)'],
      ['SESSION', '1', 'Session number (New Day Reset par +1)'],
      ['SESSION_DATE', today, 'Session ki date'],
      ['NEXT_NO', '1', 'Agla token number'],
      ['CURRENT_NO', '0', 'Abhi chal raha token (0 = koi nahi)'],
      ['LAST_NEXT_AT', '0', 'Pichhli baar NEXT kab dabaya (ms) - mat chhedo'],
      ['INTERVALS', '[]', 'Pichhle 10 service times (sec) - mat chhedo'],
      ['AVG_SEC', '180', 'Rolling average (sec per token)'],
      ['DEFAULT_SEC', '180', 'Shuru mein maana jaane wala time (sec per token)'],
      ['MAX_GAP_SEC', '900', 'Isse zyada gap (light gayi / break) average mein ginna nahi (900 = 15 min)'],
      ['OPEN_TIME', '09:00', 'Roz is time par depot apne aap OPEN (aur naya din) - Dealer Panel se bhi badal sakte ho (HH:MM, khali = band)'],
      ['CLOSE_TIME', '17:00', 'Roz is time par depot apne aap CLOSED - Dealer Panel se bhi badal sakte ho (HH:MM, khali = band)'],
      ['LAST_AUTOOPEN_DATE', '', 'mat chhedo'],
      ['LAST_AUTOCLOSE_DATE', '', 'mat chhedo'],
      ['ITEM_Gehu', 'YES', 'ITEM_ se shuru = ration item. YES = aaj hai, NO = nahi'],
      ['ITEM_Chawal', 'YES', ''],
      ['ITEM_Chini', 'YES', ''],
      ['ITEM_Bajra', 'NO', ''],
      ['ITEM_Sarso Tel', 'NO', '']
    ];
    cfg.getRange(1, 1, rows.length, 3).setValues(rows);
    cfg.getRange(1, 1, 1, 3).setFontWeight('bold').setBackground('#FF9933').setFontColor('#000080');
    cfg.setColumnWidth(1, 160); cfg.setColumnWidth(2, 220); cfg.setColumnWidth(3, 420);
    cfg.setFrozenRows(1);
  }

  // ---- Tokens ----
  var tk = ss.getSheetByName(SHEET_TOKENS) || ss.insertSheet(SHEET_TOKENS);
  tk.getRange('A:M').setNumberFormat('@');          // leading zero (0123) bachane ke liye
  if (tk.getLastRow() === 0) {
    tk.getRange(1, 1, 1, TOKEN_HEADERS.length).setValues([TOKEN_HEADERS])
      .setFontWeight('bold').setBackground('#138808').setFontColor('#FFFFFF');
    tk.setFrozenRows(1);
  }

  // ---- Logs ----
  var lg = ss.getSheetByName(SHEET_LOGS) || ss.insertSheet(SHEET_LOGS);
  lg.getRange('A:E').setNumberFormat('@');
  if (lg.getLastRow() === 0) {
    lg.getRange(1, 1, 1, 5).setValues([['Time', 'Session', 'Action', 'TokenNo', 'Detail']])
      .setFontWeight('bold').setBackground('#000080').setFontColor('#FFFFFF');
    lg.setFrozenRows(1);
  }

  var def = ss.getSheetByName('Sheet1');
  if (def && def.getLastRow() === 0 && ss.getSheets().length > 3) { ss.deleteSheet(def); }
  // purani sheet ho to naye keys jod do
  var cc = readConfig_();
  if (cc.rowOf['OPEN_TIME'] === undefined) cfg.appendRow(['OPEN_TIME', '09:00', 'Roz is time par depot apne aap OPEN (aur naya din) - Dealer Panel se bhi badal sakte ho (HH:MM, khali = band)']);
  if (cc.rowOf['LAST_AUTOOPEN_DATE'] === undefined) cfg.appendRow(['LAST_AUTOOPEN_DATE', '', 'mat chhedo']);
  if (cc.rowOf['CLOSE_TIME'] === undefined) cfg.appendRow(['CLOSE_TIME', '17:00', 'Roz is time par depot apne aap CLOSED ho jayega (HH:MM, 24 ghante; khali = band)']);
  if (cc.rowOf['LAST_AUTOCLOSE_DATE'] === undefined) cfg.appendRow(['LAST_AUTOCLOSE_DATE', '', 'mat chhedo']);

  // har 5 minute mein auto-close check (free time trigger)
  var hasTrig = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'autoClose'; });
  if (!hasTrig) ScriptApp.newTrigger('autoClose').timeBased().everyMinutes(5).create();

  Logger.log('Setup ho gaya! Ab Deploy -> Web app karo.');
}

/* ------------------------------------------------------------
 *  HTTP entry points
 * ------------------------------------------------------------ */
function doGet(e) {
  try {
    var p = (e && e.parameter) || {};
    if (p.action === 'status') return json_(getStatus_(p.tokenIds));
    return json_({ ok: true, msg: 'Ration Depot API chal rahi hai. Serving by Vikas, S/o Kamlesh Kumar' });
  } catch (err) {
    return json_({ ok: false, msg: 'Server error: ' + err });
  }
}

function doPost(e) {
  var req;
  try { req = JSON.parse(e.postData.contents); }
  catch (err) { return json_({ ok: false, msg: 'Galat request' }); }

  var a = String(req.action || '');

  // Dealer password check (lock se pehle, taaki galat try lock na roke)
  if (DEALER_ACTIONS.indexOf(a) >= 0) {
    var au = auth_(req);
    if (!au.ok) return json_(au);
  }

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) {
    return json_({ ok: false, msg: 'Server abhi busy hai, 10 second baad dobara try karo' });
  }
  try {
    var res;
    switch (a) {
      case 'book':      res = book_(req); break;
      case 'cancel':    res = cancel_(req); break;
      case 'login':
      case 'state':     res = { ok: true, msg: 'Login ho gaya' }; break;
      case 'next':      res = next_(); break;
      case 'skip':      res = skip_(); break;
      case 'recall':    res = recall_(req.tokenNo, ''); break;
      case 'return':    res = recall_(0, String(req.tokenId || '')); break;   // user: "Main aa gaya"
      case 'setStatus': res = setStatus_(req); break;
      case 'setTimes':  res = setTimes_(req); break;
      case 'setItem':   res = setItem_(req); break;
      case 'removeItem':res = removeItem_(req); break;
      case 'newDay':    res = newDay_(); break;
      default:          res = { ok: false, msg: 'Unknown action' };
    }
    if (DEALER_ACTIONS.indexOf(a) >= 0) res.state = dealerState_();
    return json_(res);
  } catch (err) {
    try { log_('', 'ERROR', '', String(err)); } catch (x) {}
    return json_({ ok: false, msg: 'Error: ' + err });
  } finally {
    CacheService.getScriptCache().remove('pub');
    lock.releaseLock();
  }
}

/* ------------------------------------------------------------
 *  Helpers
 * ------------------------------------------------------------ */
function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
function now_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss'); }
function sheet_(name) {
  var s = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!s) throw new Error('Sheet "' + name + '" nahi mili - pehle setup() chalao');
  return s;
}
function log_(session, action, no, detail) {
  sheet_(SHEET_LOGS).appendRow([now_(), String(session || ''), action, String(no || ''), String(detail || '')]);
}
function clean_(s, max) {
  s = String(s == null ? '' : s).replace(/[<>\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
  s = s.replace(/^[=+\-@]+/, '');            // sheet formula injection roko
  return s.slice(0, max);
}
function readConfig_() {
  var sh = sheet_(SHEET_CONFIG);
  var vals = sh.getDataRange().getValues();
  var map = {}, rowOf = {};
  for (var i = 1; i < vals.length; i++) {
    var k = String(vals[i][0]).trim();
    if (!k) continue;
    map[k] = vals[i][1];
    rowOf[k] = i + 1;
  }
  return { sh: sh, map: map, rowOf: rowOf };
}
function setCfg_(c, key, val) {
  val = String(val);
  if (c.rowOf[key]) {
    c.sh.getRange(c.rowOf[key], 2).setValue(val);
  } else {
    c.sh.appendRow([key, val, '']);
    c.rowOf[key] = c.sh.getLastRow();
  }
  c.map[key] = val;
}
function normTime_(s) {
  s = String(s == null ? '' : s).trim();
  if (!s) return '';
  var m = /^(\d{1,2}):(\d{2})$/.exec(s);
  if (!m) return null;
  var h = Number(m[1]), mi = Number(m[2]);
  if (h > 23 || mi > 59) return null;
  return ('0' + h).slice(-2) + ':' + m[2];
}
function hhmm_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, TZ, 'HH:mm');
  return normTime_(v) || '';
}
function dateStr_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, TZ, 'yyyy-MM-dd');
  return String(v == null ? '' : v).trim();
}
function sessionOf_(c) { return String(c.map.SESSION || '1'); }

function auth_(req) {
  var m = readConfig_().map;
  var pass = String(m.DEALER_PASS == null ? '' : m.DEALER_PASS);
  var okId = String(req.id || '').trim() === String(m.DEALER_ID || '').trim();
  var okPw = String(req.pass || '') === pass;
  if (okId && okPw && pass !== '') return { ok: true };
  Utilities.sleep(1500);                      // brute-force ko dheema karo
  return { ok: false, msg: 'Dealer ID ya Password galat hai' };
}

/* ------------------------------------------------------------
 *  Snapshot (public + dealer data)
 * ------------------------------------------------------------ */
function buildSnapshot_() {
  var c = readConfig_(), m = c.map;
  var session = sessionOf_(c);
  var tv = sheet_(SHEET_TOKENS).getDataRange().getValues();
  var waitingNos = [], queue = [], skipped = [], serving = 0;
  var counts = { total: 0, waiting: 0, done: 0, skipped: 0, carryover: 0, carryPriority: 0 };

  for (var i = 1; i < tv.length; i++) {
    var r = tv[i];
    if (!r[0] || String(r[1]) !== session) continue;
    var st = String(r[7]), no = Number(r[2]);
    counts.total++;
    if (st === 'WAITING') {
      waitingNos.push(no); counts.waiting++;
      if (String(r[8]) === 'YES') counts.carryPriority++;
      queue.push({ no: no, name: String(r[3] || ''), last4: String(r[4] || ''), who: String(r[5] || ''), carry: String(r[8]) === 'YES' });
    } else if (st === 'SERVING') { serving = no; }
    else if (st === 'DONE') { counts.done++; }
    else if (st === 'SKIPPED') {
      counts.skipped++;
      skipped.push({ no: no, name: String(r[3] || ''), last4: String(r[4] || ''), who: String(r[5] || '') });
    }
    else if (st === 'CARRYOVER') { counts.carryover++; }
  }
  waitingNos.sort(function (a, b) { return a - b; });
  queue.sort(function (a, b) { return a.no - b.no; });

  var items = [];
  for (var k in m) {
    if (k.indexOf('ITEM_') === 0) items.push({ name: k.slice(5), available: String(m[k]).toUpperCase() === 'YES' });
  }
  var status = String(m.STATUS || 'CLOSED').toUpperCase();
  var pub = {
    depot: String(m.DEPOT_NAME || 'Ration Depot'),
    status: status,
    reason: String(m.PAUSE_REASON || ''),
    session: Number(session),
    sessionDate: String(m.SESSION_DATE || ''),
    openTime: hhmm_(m.OPEN_TIME),
    closeTime: hhmm_(m.CLOSE_TIME),
    serving: serving,
    waiting: waitingNos.length,
    waitingNos: waitingNos,
    avgSec: Number(m.AVG_SEC) || Number(m.DEFAULT_SEC) || 180,
    items: items,
    ts: Date.now()
  };
  skipped.sort(function (a, b) { return a.no - b.no; });
  return { pub: pub, queue: queue, skipped: skipped, counts: counts };
}

function getPublic_() {
  var cache = CacheService.getScriptCache();
  var hit = cache.get('pub');
  if (hit) { try { return JSON.parse(hit); } catch (e) {} }
  var pub = buildSnapshot_().pub;
  try { cache.put('pub', JSON.stringify(pub), 6); } catch (e) {}
  return pub;
}

function dealerState_() {
  var s = buildSnapshot_();
  delete s.pub.waitingNos;
  return { pub: s.pub, queue: s.queue.slice(0, 80), skipped: s.skipped.slice(0, 40), counts: s.counts };
}

function findToken_(id) {
  var sh = sheet_(SHEET_TOKENS);
  var last = sh.getLastRow();
  if (last < 2) return null;
  var f = sh.getRange(2, 1, last - 1, 1).createTextFinder(id).matchEntireCell(true).findNext();
  if (!f) return null;
  var row = f.getRow();
  return { row: row, v: sh.getRange(row, 1, 1, TOKEN_HEADERS.length).getValues()[0] };
}

function tokenInfo_(id, pub) {
  var f = findToken_(id);
  if (!f) return { id: id, status: 'NOTFOUND' };
  var v = f.v, st = String(v[7]), no = Number(v[2]);
  var same = Number(v[1]) === Number(pub.session);
  var t = { id: id, no: no, status: st, carry: String(v[8]) === 'YES', who: String(v[5]), last4: String(v[4]), session: Number(v[1]) };
  if (same && st === 'WAITING') {
    var ahead = 0;
    for (var i = 0; i < pub.waitingNos.length; i++) { if (pub.waitingNos[i] < no) ahead++; }
    if (pub.serving > 0) ahead++;                 // jo abhi counter par hai
    t.ahead = ahead;
    t.etaSec = Math.round(ahead * pub.avgSec);
  }
  return t;
}

function getStatus_(idsStr) {
  var pub = getPublic_();
  var tokens = [];
  var ids = String(idsStr || '').split(',').slice(0, 6);
  for (var i = 0; i < ids.length; i++) {
    var id = ids[i].trim();
    if (/^[a-f0-9]{16}$/.test(id)) tokens.push(tokenInfo_(id, pub));
  }
  var out = {};
  for (var k in pub) { if (k !== 'waitingNos') out[k] = pub[k]; }
  out.ok = true;
  out.tokens = tokens;
  return out;
}

/* ------------------------------------------------------------
 *  User actions
 * ------------------------------------------------------------ */
function book_(req) {
  var c = readConfig_(), m = c.map;
  var status = String(m.STATUS || 'CLOSED').toUpperCase();
  if (status === 'PAUSED') return { ok: false, msg: 'Depot abhi ruka hua hai: ' + (m.PAUSE_REASON || 'thodi der') + '. Booking baad mein karo.' };
  if (status !== 'OPEN') return { ok: false, msg: 'Aaj Depot Band Hai' };

  var last4 = String(req.last4 || '').trim();
  if (!/^\d{4}$/.test(last4)) return { ok: false, msg: 'Ration Card / Aadhaar ke aakhri 4 ank (sirf number) daalo' };
  var who = String(req.who) === 'PADOSI' ? 'PADOSI' : 'KHUD';
  var buffer = Number(req.buffer);
  if (BUFFERS.indexOf(buffer) < 0) buffer = 10;
  var name = clean_(req.name, 30);

  var session = sessionOf_(c);
  var tsh = sheet_(SHEET_TOKENS);
  var tv = tsh.getDataRange().getValues();
  var maxNo = 0;
  for (var i = 1; i < tv.length; i++) {
    var r = tv[i];
    if (String(r[1]) !== session) continue;
    maxNo = Math.max(maxNo, Number(r[2]) || 0);
    if (String(r[4]) === last4 && ACTIVE_STATES.indexOf(String(r[7])) >= 0) {
      return { ok: false, msg: 'Is number (' + last4 + ') ka token pehle se active hai (Token #' + r[2] + '). Ek hi baar booking ho sakti hai.' };
    }
  }
  var no = Number(m.NEXT_NO) || (maxNo + 1);
  if (no <= maxNo) no = maxNo + 1;
  var id = Utilities.getUuid().replace(/-/g, '').slice(0, 16);
  tsh.appendRow([id, session, no, name, last4, who, buffer, 'WAITING', '', now_(), '', '', '']);
  setCfg_(c, 'NEXT_NO', no + 1);
  log_(session, 'BOOK', no, who + ' ****' + last4);
  return { ok: true, msg: 'Token #' + no + ' ban gaya!', token: { id: id, no: no, name: name, last4: last4, who: who, buffer: buffer, session: Number(session) } };
}

function cancel_(req) {
  var id = String(req.tokenId || '');
  if (!/^[a-f0-9]{16}$/.test(id)) return { ok: false, msg: 'Galat token' };
  var f = findToken_(id);
  if (!f) return { ok: false, msg: 'Token nahi mila' };
  var st = String(f.v[7]);
  if (st !== 'WAITING' && st !== 'CARRYOVER' && st !== 'SKIPPED') return { ok: false, msg: 'Is token ko ab cancel nahi kar sakte' };
  var sh = sheet_(SHEET_TOKENS);
  sh.getRange(f.row, 8).setValue('CANCELLED');
  sh.getRange(f.row, 12).setValue(now_());
  log_(f.v[1], 'CANCEL', f.v[2], 'User ne cancel kiya');
  return { ok: true, msg: 'Token cancel ho gaya' };
}

/* ------------------------------------------------------------
 *  Dealer actions
 * ------------------------------------------------------------ */
function next_() {
  var c = readConfig_(), session = sessionOf_(c);
  var tsh = sheet_(SHEET_TOKENS);
  var tv = tsh.getDataRange().getValues();
  var servRow = 0, servNo = 0, firstRow = 0, firstNo = 0;
  for (var i = 1; i < tv.length; i++) {
    var r = tv[i];
    if (String(r[1]) !== session) continue;
    var st = String(r[7]), no = Number(r[2]);
    if (st === 'SERVING') { servRow = i + 1; servNo = no; }
    else if (st === 'WAITING' && (firstRow === 0 || no < firstNo)) { firstRow = i + 1; firstNo = no; }
  }
  var t = now_(), nowMs = Date.now();
  if (servRow) { tsh.getRange(servRow, 8).setValue('DONE'); tsh.getRange(servRow, 12).setValue(t); }

  if (!firstRow) {
    setCfg_(c, 'CURRENT_NO', 0);
    setCfg_(c, 'LAST_NEXT_AT', 0);
    log_(session, 'NEXT', servNo, 'Queue khali');
    return { ok: true, msg: servNo ? 'Token #' + servNo + ' pura. Ab queue khali hai.' : 'Queue khali hai - koi intezaar mein nahi' };
  }
  tsh.getRange(firstRow, 8).setValue('SERVING');
  tsh.getRange(firstRow, 11).setValue(t);

  // ---- Rolling average (last 10 intervals, > MAX_GAP ignore) ----
  var last = Number(c.map.LAST_NEXT_AT) || 0;
  var maxGap = Number(c.map.MAX_GAP_SEC) || 900;
  var arr = [];
  try { arr = JSON.parse(c.map.INTERVALS || '[]'); } catch (e) { arr = []; }
  if (!Array.isArray(arr)) arr = [];
  if (last > 0) {
    var gap = (nowMs - last) / 1000;
    if (gap >= 3 && gap <= maxGap) {
      arr.push(Math.round(gap));
      if (arr.length > 10) arr = arr.slice(arr.length - 10);
    }
  }
  var avg = arr.length
    ? Math.round(arr.reduce(function (s, x) { return s + x; }, 0) / arr.length)
    : (Number(c.map.DEFAULT_SEC) || 180);
  setCfg_(c, 'INTERVALS', JSON.stringify(arr));
  setCfg_(c, 'AVG_SEC', avg);
  setCfg_(c, 'LAST_NEXT_AT', String(nowMs));
  setCfg_(c, 'CURRENT_NO', firstNo);
  log_(session, 'NEXT', firstNo, 'avg ' + avg + 's');
  return { ok: true, msg: 'Ab Token #' + firstNo + ' ki baari' };
}

function skip_() {
  var c = readConfig_(), session = sessionOf_(c);
  var tsh = sheet_(SHEET_TOKENS);
  var tv = tsh.getDataRange().getValues();
  var row = 0, no = 0, wasServing = false, fRow = 0, fNo = 0;
  for (var i = 1; i < tv.length; i++) {
    var r = tv[i];
    if (String(r[1]) !== session) continue;
    var st = String(r[7]), n = Number(r[2]);
    if (st === 'SERVING') { row = i + 1; no = n; wasServing = true; }
    else if (st === 'WAITING' && (fRow === 0 || n < fNo)) { fRow = i + 1; fNo = n; }
  }
  if (!row) { row = fRow; no = fNo; }
  if (!row) return { ok: false, msg: 'Koi token nahi hai' };

  // Skip = token khatam nahi hota, "Skipped" list mein jata hai. Aane par wapas queue mein.
  tsh.getRange(row, 8).setValue('SKIPPED');
  tsh.getRange(row, 13).setValue('Skip: ' + now_());
  if (wasServing) setCfg_(c, 'CURRENT_NO', 0);
  log_(session, 'SKIP', no, '');
  return { ok: true, msg: 'Token #' + no + ' skip hua. Jab aaye to "Wapas bulao" dabao.' };
}

// Skipped token ko wapas queue mein lao (dealer ya user "Main aa gaya").
// Token number wahi rehta hai, isliye agar woh abhi ke number se chhota hai to sabse pehle aayega.
function recall_(tokenNo, tokenId) {
  var c = readConfig_(), session = sessionOf_(c);
  var tsh = sheet_(SHEET_TOKENS);
  var tv = tsh.getDataRange().getValues();
  var row = 0, no = 0;
  for (var i = 1; i < tv.length; i++) {
    var r = tv[i];
    if (String(r[1]) !== session || String(r[7]) !== 'SKIPPED') continue;
    var hit = tokenId ? String(r[0]) === String(tokenId) : Number(r[2]) === Number(tokenNo);
    if (hit) { row = i + 1; no = Number(r[2]); break; }
  }
  if (!row) return { ok: false, msg: 'Yeh token skip list mein nahi hai' };
  tsh.getRange(row, 8).setValue('WAITING');
  tsh.getRange(row, 13).setValue('Skip ke baad wapas aaya: ' + now_());
  log_(session, 'RECALL', no, tokenId ? 'user ne "main aa gaya" dabaya' : 'dealer ne bulaya');
  return { ok: true, msg: 'Token #' + no + ' wapas queue mein aa gaya (apne number ki jagah par)' };
}

function setStatus_(req) {
  var s = String(req.status || '').toUpperCase();
  if (['OPEN', 'PAUSED', 'CLOSED'].indexOf(s) < 0) return { ok: false, msg: 'Galat status' };
  var reason = clean_(req.reason, 80);
  if (s === 'PAUSED' && reason.length < 3) return { ok: false, msg: 'PAUSE karne ke liye karan likhna zaroori hai (jaise: Light chali gayi)' };
  if (s === 'OPEN') reason = '';
  var c = readConfig_();
  var prev = String(c.map.STATUS || '').toUpperCase();
  setCfg_(c, 'STATUS', s);
  setCfg_(c, 'PAUSE_REASON', reason);
  if (prev === 'PAUSED' && s === 'OPEN') setCfg_(c, 'LAST_NEXT_AT', '0');   // pause ka time average mein na jude
  var extra = '';
  if (s === 'CLOSED' && prev !== 'CLOSED') {            // depot band => bache sab token apne aap Carryover
    var nc = markCarryover_(c);
    extra = ' ' + nc + ' token kal ke liye Carryover ho gaye.';
  }
  if (s === 'OPEN' && prev === 'CLOSED') {              // galti se band kiya aur wapas khola
    var nb = revertAutoClose_(c);
    if (nb) extra = ' ' + nb + ' token wapas queue mein aaye.';
  }
  log_(sessionOf_(c), 'STATUS', '', s + (reason ? ' - ' + reason : ''));
  var msg = s === 'OPEN' ? 'Depot OPEN ho gaya' : (s === 'PAUSED' ? 'Depot PAUSED: ' + reason : 'Depot CLOSED - Aaj Depot Band Hai');
  return { ok: true, msg: msg + extra };
}

function setTimes_(req) {
  var o = normTime_(req.openTime), cl = normTime_(req.closeTime);
  if (o === null || cl === null) return { ok: false, msg: 'Time galat hai (jaise 09:00 ya 17:30)' };
  if (o && cl && cl <= o) return { ok: false, msg: 'Band hone ka time, khulne ke time ke baad ka hona chahiye' };
  var c = readConfig_();
  setCfg_(c, 'OPEN_TIME', o);
  setCfg_(c, 'CLOSE_TIME', cl);
  setCfg_(c, 'LAST_AUTOOPEN_DATE', '');     // naye time aaj se lagu
  setCfg_(c, 'LAST_AUTOCLOSE_DATE', '');
  log_(sessionOf_(c), 'TIMES', '', 'open ' + (o || '-') + ' close ' + (cl || '-'));
  return { ok: true, msg: 'Depot time save: khulna ' + (o || 'auto nahi') + ' • band ' + (cl || 'auto nahi') };
}

function itemName_(raw) {
  return clean_(raw, 24).replace(/[^A-Za-z0-9 \u0900-\u097F.\-()\/]/g, '').trim();
}

function setItem_(req) {
  var name = itemName_(req.name);
  if (!name) return { ok: false, msg: 'Item ka naam likho' };
  var c = readConfig_();
  var key = 'ITEM_' + name;
  var av = req.available === false ? 'NO' : 'YES';
  setCfg_(c, key, av);
  log_(sessionOf_(c), 'ITEM', '', name + ' = ' + av);
  return { ok: true, msg: name + (av === 'YES' ? ' available hai' : ' aaj nahi hai') };
}

function removeItem_(req) {
  var name = itemName_(req.name);
  var c = readConfig_();
  var key = 'ITEM_' + name;
  if (!c.rowOf[key]) return { ok: false, msg: 'Item nahi mila' };
  c.sh.deleteRow(c.rowOf[key]);
  log_(sessionOf_(c), 'ITEM', '', name + ' hata diya');
  return { ok: true, msg: name + ' list se hata diya' };
}

function newDay_() {
  var c = readConfig_();
  var old = Number(c.map.SESSION) || 1, ns = old + 1;
  var tsh = sheet_(SHEET_TOKENS);
  var rng = tsh.getDataRange();
  var tv = rng.getValues();
  var t = now_(), carry = [];

  for (var i = 1; i < tv.length; i++) {
    var r = tv[i];
    if (String(r[1]) !== String(old)) continue;
    var st = String(r[7]);
    if (st === 'SERVING') { r[7] = 'DONE'; r[11] = t; }
    else if (st === 'WAITING' || st === 'CARRYOVER' || st === 'SKIPPED') carry.push(i);
  }
  carry.sort(function (a, b) { return Number(tv[a][2]) - Number(tv[b][2]); });   // purana number pehle
  for (var k = 0; k < carry.length; k++) {
    var rr = tv[carry[k]];
    rr[12] = 'Carryover: pichhla token #' + rr[2] + ' (session ' + old + ')';
    rr[1] = ns;
    rr[2] = k + 1;
    rr[7] = 'WAITING';
    rr[8] = 'YES';
  }
  if (tv.length > 1) rng.setValues(tv);

  setCfg_(c, 'SESSION', ns);
  setCfg_(c, 'SESSION_DATE', Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'));
  setCfg_(c, 'NEXT_NO', carry.length + 1);
  setCfg_(c, 'CURRENT_NO', 0);
  setCfg_(c, 'LAST_NEXT_AT', '0');
  setCfg_(c, 'INTERVALS', '[]');
  setCfg_(c, 'AVG_SEC', Number(c.map.DEFAULT_SEC) || 180);
  log_(ns, 'NEWDAY', '', carry.length + ' token carryover priority mein aaye');
  return { ok: true, msg: 'Naya din shuru! ' + carry.length + ' carryover token sabse aage hain.' };
}

/* ------------------------------------------------------------
 *  AUTO CARRYOVER  (depot band hone par / time khatam hone par)
 * ------------------------------------------------------------ */
// WAITING + SKIPPED tokens => CARRYOVER (note "AUTO_CLOSE"), counter par wala => DONE
function markCarryover_(c) {
  var session = sessionOf_(c);
  var tsh = sheet_(SHEET_TOKENS);
  var rng = tsh.getDataRange(), tv = rng.getValues(), n = 0, t = now_();
  for (var i = 1; i < tv.length; i++) {
    var r = tv[i];
    if (String(r[1]) !== session) continue;
    var st = String(r[7]);
    if (st === 'SERVING') { r[7] = 'DONE'; r[11] = t; }
    else if (st === 'WAITING' || st === 'SKIPPED') { r[7] = 'CARRYOVER'; r[12] = 'AUTO_CLOSE'; n++; }
  }
  if (tv.length > 1) rng.setValues(tv);
  setCfg_(c, 'CURRENT_NO', 0);
  setCfg_(c, 'LAST_NEXT_AT', '0');
  log_(session, 'AUTO_CARRYOVER', '', n + ' token');
  return n;
}

// Depot galti se band hua tha aur wapas OPEN hua => AUTO_CLOSE wale token wapas WAITING
function revertAutoClose_(c) {
  var session = sessionOf_(c);
  var tsh = sheet_(SHEET_TOKENS);
  var rng = tsh.getDataRange(), tv = rng.getValues(), n = 0;
  for (var i = 1; i < tv.length; i++) {
    var r = tv[i];
    if (String(r[1]) === session && String(r[7]) === 'CARRYOVER' && String(r[12]) === 'AUTO_CLOSE') {
      r[7] = 'WAITING'; r[12] = ''; n++;
    }
  }
  if (n && tv.length > 1) rng.setValues(tv);
  return n;
}

// Time trigger (setup() ne har 5 min ke liye bana diya):
//   CLOSE_TIME par depot apne aap CLOSED (bache token Carryover),
//   OPEN_TIME par depot apne aap OPEN (naya din ho to New Day Reset bhi).
// Dono time Dealer Panel se set hote hain. Function ka naam autoClose hi rakha hai taaki purana trigger chalta rahe.
function autoClose() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return;
  try {
    var c = readConfig_(), m = c.map;
    var open = hhmm_(m.OPEN_TIME), close = hhmm_(m.CLOSE_TIME);
    if (!open && !close) return;                                   // dono khali = auto band
    var now = new Date();
    var today = Utilities.formatDate(now, TZ, 'yyyy-MM-dd');
    var hm = Utilities.formatDate(now, TZ, 'HH:mm');
    var status = String(m.STATUS || '').toUpperCase();

    if (close && hm >= close) {
      if (status !== 'CLOSED' && dateStr_(m.LAST_AUTOCLOSE_DATE) !== today) {
        setStatus_({ status: 'CLOSED', reason: 'Time khatam — bache hue token kal sabse pehle' });
        setCfg_(readConfig_(), 'LAST_AUTOCLOSE_DATE', today);
        log_(sessionOf_(readConfig_()), 'AUTOCLOSE', '', 'time ' + close);
      }
    } else if (open && hm >= open) {
      if (status === 'CLOSED' && dateStr_(m.LAST_AUTOOPEN_DATE) !== today) {
        if (dateStr_(m.SESSION_DATE) !== today) newDay_();         // nayi tareekh => New Day Reset (carryover priority)
        setStatus_({ status: 'OPEN' });
        setCfg_(readConfig_(), 'LAST_AUTOOPEN_DATE', today);
        log_(sessionOf_(readConfig_()), 'AUTOOPEN', '', 'time ' + open);
      }
    }
    CacheService.getScriptCache().remove('pub');
  } finally {
    lock.releaseLock();
  }
}
