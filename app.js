/* ============================================================
   Ration Depot Token & Queue — app.js
   Serving by Vikas, S/o Kamlesh Kumar
   ============================================================ */

// 👇 Sirf yahi ek jagah badalni hai: apna Google Apps Script Web App URL yahan paste karo
const API_URL = "https://script.google.com/macros/s/AKfycbxzRefSjx08fVyZf6INZxmdA2g920R0atEMvFxSAsGD6-FSAwon2ex4U9sk6dTefzP5bA/exec";

const POLL_MS = 15000;          // user page har 15 sec mein refresh
const DEALER_POLL_MS = 8000;    // dealer panel har 8 sec mein
const MAX_TOKENS = 5;           // ek phone se max token
const TERMINAL = ['DONE', 'CANCELLED'];
const LS = { tokens: 'rdt_tokens', prefs: 'rdt_prefs', alerted: 'rdt_alerted' };

/* ---------- tiny helpers ---------- */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function lsGet(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
function apiReady() { return typeof API_URL === 'string' && /^https:\/\//.test(API_URL); }
function fmtClock(hm) {
  const p = String(hm || '').split(':'); if (p.length < 2) return '';
  const h = Number(p[0]);
  return (h % 12 || 12) + ':' + p[1] + ' ' + (h >= 12 ? 'PM' : 'AM');
}
function fmtEta(sec) {
  if (sec <= 0) return 'bas ab — aapki baari aane wali hai';
  const m = Math.ceil(sec / 60);
  if (m < 60) return 'lagbhag ' + m + ' min';
  return 'lagbhag ' + Math.floor(m / 60) + ' ghanta' + (m % 60 ? ' ' + (m % 60) + ' min' : '');
}
let toastTimer = null;
function toast(msg, ok) {
  const t = $('toast');
  t.textContent = msg;
  t.className = 'toast ' + (ok === false ? 'err' : ok === true ? 'ok' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), 3500);
}

/* ---------- network ---------- */
async function fetchJson(url, opt) {
  const ctl = new AbortController();
  const to = setTimeout(() => ctl.abort(), 25000);
  try {
    const r = await fetch(url, Object.assign({ signal: ctl.signal, redirect: 'follow' }, opt));
    return JSON.parse(await r.text());
  } catch (e) {
    return { ok: false, net: true, msg: 'Internet ya server se connect nahi ho paya. Thodi der baad dobara try karo.' };
  } finally { clearTimeout(to); }
}
function apiGet(params) {
  const q = new URLSearchParams(params); q.set('t', Date.now());
  return fetchJson(API_URL + '?' + q.toString(), { method: 'GET' });
}
function apiPost(body) {
  // text/plain => "simple request", CORS preflight nahi lagta (Apps Script ke liye zaroori)
  return fetchJson(API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) });
}

/* ---------- Ashoka Chakra ---------- */
(function drawChakra() {
  let s = '<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="46" fill="none" stroke="#000080" stroke-width="4"/><circle cx="50" cy="50" r="6" fill="#000080"/>';
  for (let i = 0; i < 24; i++) s += '<line x1="50" y1="50" x2="50" y2="8" stroke="#000080" stroke-width="2" transform="rotate(' + (i * 15) + ' 50 50)"/>';
  s += '</svg>';
  document.querySelectorAll('[data-chakra]').forEach((el) => { el.innerHTML = s; });
})();

/* ============================================================
   ALERT SYSTEM  (Web Audio chime + vibrate + notification + banner)
   ============================================================ */
let audioCtx = null, alarmTimer = null, swReg = null, wakeLock = null;

function unlockAudio() {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
  } catch (e) {}
}
document.addEventListener('pointerdown', unlockAudio, { passive: true });

function playChime() {
  unlockAudio();
  if (!audioCtx) return;
  const t0 = audioCtx.currentTime;
  [[784, 0], [988, 0.22], [1175, 0.44], [1568, 0.7]].forEach(([f, d]) => {
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = 'sine'; o.frequency.value = f;
    o.connect(g); g.connect(audioCtx.destination);
    const s = t0 + d;
    g.gain.setValueAtTime(0.0001, s);
    g.gain.exponentialRampToValueAtTime(0.6, s + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, s + 0.65);
    o.start(s); o.stop(s + 0.7);
  });
}
function vibrate(p) { try { if (navigator.vibrate) navigator.vibrate(p); } catch (e) {} }

function stopAlarm() {
  if (alarmTimer) { clearInterval(alarmTimer); alarmTimer = null; }
  vibrate(0);
}
function startAlarm() {
  stopAlarm();
  let n = 0;
  const go = () => { playChime(); vibrate([400, 150, 400, 150, 700]); if (++n >= 6) stopAlarm(); };
  go();
  alarmTimer = setInterval(go, 2800);
}
function askNotifPermission() {
  try { if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission(); } catch (e) {}
}
async function showNotification(title, body) {
  try {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const opts = { body, tag: 'rdt-alert', requireInteraction: true, vibrate: [300, 150, 300] };
    if (swReg) await swReg.showNotification(title, opts); else new Notification(title, opts);
  } catch (e) {
    try { new Notification(title, { body }); } catch (_) {}
  }
}
function fireAlert(title, msg) {
  $('alertTitle').textContent = title;
  $('alertMsg').textContent = msg;
  $('alertBanner').classList.remove('hidden');
  document.title = '🔔 ' + title;
  startAlarm();
  showNotification(title, msg);
}
$('alertDismiss').addEventListener('click', () => {
  stopAlarm();
  $('alertBanner').classList.add('hidden');
  document.title = 'Ration Depot Token';
});
$('testAlertBtn').addEventListener('click', () => {
  unlockAudio(); askNotifPermission();
  fireAlert('🔔 TEST ALERT', 'Agar awaaz, vibration aur flashing dikh rahi hai to alert sahi chal raha hai ✅');
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').then((r) => { swReg = r; }).catch(() => {});
}
async function keepAwake() {
  try {
    if ('wakeLock' in navigator && !wakeLock && myTokens.some(isActiveLocal)) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    }
  } catch (e) {}
}

/* ============================================================
   USER VIEW
   ============================================================ */
let myTokens = lsGet(LS.tokens, []);
let prefs = Object.assign({ buffer: 10, self: { name: '', last4: '' } }, lsGet(LS.prefs, {}));
let lastPub = null, serverTokens = {}, pollBusy = false;

function isActiveLocal(t) {
  const s = serverTokens[t.id];
  return !(s && TERMINAL.indexOf(s.status) >= 0);
}
function saveTokens() { lsSet(LS.tokens, myTokens); }

function renderPub(p) {
  lastPub = p;
  $('depotName').textContent = p.depot || 'Ration Depot';
  const card = $('statusCard');
  card.className = 'card status ' + String(p.status).toLowerCase();
  const reason = $('statusReason');
  if (p.status === 'OPEN') {
    $('statusBadge').textContent = '🟢 DEPOT OPEN';
    $('statusText').textContent = 'Depot khula hai — token le sakte ho.';
    reason.classList.add('hidden');
  } else if (p.status === 'PAUSED') {
    $('statusBadge').textContent = '🟠 DEPOT RUKA HAI';
    $('statusText').textContent = 'Thodi der ke liye ruka hai. Nayi booking abhi band hai.';
    reason.textContent = '📢 Karan: ' + (p.reason || 'dealer ne bataya nahi');
    reason.classList.remove('hidden');
  } else {
    $('statusBadge').textContent = '🔴 CLOSED';
    $('statusText').textContent = 'Aaj Depot Band Hai';
    if (p.reason) { reason.textContent = '📢 ' + p.reason; reason.classList.remove('hidden'); } else reason.classList.add('hidden');
  }

  const tm = $('statusTimes');
  if (p.openTime || p.closeTime) {
    tm.textContent = '⏰ Depot Time: ' + (p.openTime ? fmtClock(p.openTime) : '—') + ' se ' + (p.closeTime ? fmtClock(p.closeTime) : '—') + ' tak';
    tm.classList.remove('hidden');
  } else tm.classList.add('hidden');

  const items = p.items || [];
  $('itemsList').innerHTML = items.length
    ? items.map((i) => i.available
        ? '<li class="ok">✅ ' + esc(i.name) + '</li>'
        : '<li class="no">❌ ' + esc(i.name) + '</li>').join('')
    : '<li class="empty">Dealer ne abhi items nahi daale.</li>';

  $('nowServing').textContent = p.serving > 0 ? '#' + p.serving : '–';
  $('waitCount').textContent = p.waiting;
  $('avgTime').textContent = (p.avgSec / 60).toFixed(1) + ' min';
  updateBookState();
}

function updateBookState() {
  const blk = $('bookBlock'), btn = $('bookBtn');
  if (!lastPub) return;
  if (lastPub.status === 'OPEN') {
    blk.classList.add('hidden'); btn.disabled = false;
  } else {
    blk.textContent = lastPub.status === 'PAUSED'
      ? '⏸ Booking abhi band hai — Karan: ' + (lastPub.reason || 'depot ruka hai') + '. Depot chalu hone par token le sakte ho.'
      : '🚫 Aaj Depot Band Hai — booking nahi ho sakti.';
    blk.classList.remove('hidden'); btn.disabled = true;
  }
}

function tokenCardHtml(t) {
  const s = serverTokens[t.id] || {};
  const st = s.status || '';
  let cls = st.toLowerCase(), state = '', extra = '';
  const who = t.who === 'PADOSI' ? '🧓 Padosi / Bujurg' : '👤 Khud';
  if (st === 'SERVING') {
    state = '<div class="tstate serving">🔔 Aapki baari hai! Counter par jao</div>';
  } else if (st === 'WAITING') {
    state = '<div class="tstate">⏳ Intezaar mein</div>';
    if (typeof s.ahead === 'number') {
      extra += '<div class="eta">Aapse pehle: <b>' + s.ahead + '</b> log</div>';
      extra += (lastPub && lastPub.status === 'PAUSED')
        ? '<div class="eta">⏸ Depot ruka hai — time pakka nahi bata sakte</div>'
        : '<div class="eta">Andaaza: <b>' + fmtEta(s.etaSec) + '</b></div>';
    }
  } else if (st === 'CARRYOVER') {
    state = '<div class="tstate">📅 Kal ke liye Carryover</div><div class="eta">Depot band ho gaya, isliye aapka token kal sabse pehle chalega (Priority Carryover). Naye din par number badal sakta hai.</div>';
  } else if (st === 'DONE') {
    state = '<div class="tstate">✅ Token pura hua</div>';
  } else if (st === 'SKIPPED') {
    state = '<div class="tstate">⏭ Token skip ho gaya</div><div class="eta">Aap counter par nahi the. Aate hi neeche “Main aa gaya” dabao — aapka number chhota hai to jaldi baari aayegi.</div>'
      + '<div class="trow"><button class="btn primary" data-act="return" data-id="' + esc(t.id) + '" type="button">🙋 Main aa gaya</button></div>';
  } else if (st === 'CANCELLED') {
    state = '<div class="tstate">❌ Token cancel hua</div>';
  } else {
    state = '<div class="tstate">Status dekh rahe hain…</div>';
  }
  const carry = s.carry ? '<span class="pill">⭐ Carryover Priority</span>' : '';
  const finished = TERMINAL.indexOf(st) >= 0;
  const bufSel = [5, 10, 15, 20, 30].map((b) => '<option value="' + b + '"' + (Number(t.buffer) === b ? ' selected' : '') + '>' + b + ' min</option>').join('');
  let controls = '';
  if (!finished) {
    controls += '<div class="trow"><label>⏰ Alert pehle:</label><select data-act="buf" data-id="' + esc(t.id) + '">' + bufSel + '</select>';
    if (st === 'WAITING' || st === 'CARRYOVER' || st === 'SKIPPED') controls += '<button class="btn" data-act="cancel" data-id="' + esc(t.id) + '" type="button">❌ Cancel</button>';
    controls += '</div>';
  } else {
    controls += '<div class="trow"><button class="btn" data-act="remove" data-id="' + esc(t.id) + '" type="button">🗑 Hatao</button></div>';
  }
  return '<div class="tcard ' + cls + '">'
    + '<div class="thead"><div class="tnum"><small>TOKEN</small> #' + esc(t.no) + '</div>' + carry + '</div>'
    + '<div class="tmeta">' + who + (t.name ? ' • ' + esc(t.name) : '') + ' • Card ****' + esc(t.last4) + '</div>'
    + state + extra + controls + '</div>';
}
function renderTokens() {
  $('myTokens').innerHTML = myTokens.map(tokenCardHtml).join('');
}

$('myTokens').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const id = b.dataset.id, act = b.dataset.act;
  if (act === 'remove') {
    myTokens = myTokens.filter((t) => t.id !== id); saveTokens(); renderTokens();
  } else if (act === 'return') {
    b.disabled = true;
    const r = await apiPost({ action: 'return', tokenId: id });
    toast(r.msg || (r.ok ? 'Ho gaya' : 'Error'), !!r.ok);
    refresh();
  } else if (act === 'cancel') {
    if (!confirm('Pakka is token ko cancel karna hai?')) return;
    b.disabled = true;
    const r = await apiPost({ action: 'cancel', tokenId: id });
    toast(r.msg || (r.ok ? 'Cancel ho gaya' : 'Error'), !!r.ok);
    refresh();
  }
});
$('myTokens').addEventListener('change', (e) => {
  const s = e.target.closest('select[data-act="buf"]');
  if (!s) return;
  const t = myTokens.find((x) => x.id === s.dataset.id);
  if (t) {
    t.buffer = Number(s.value); saveTokens();
    const al = lsGet(LS.alerted, {}); delete al[t.id + ':' + t.session + ':eta']; lsSet(LS.alerted, al); // naye buffer par dobara alert
    toast('Alert ab ' + t.buffer + ' min pehle aayega', true);
  }
});

function checkAlerts(pub) {
  const al = lsGet(LS.alerted, {});
  if (Object.keys(al).length > 150) { Object.keys(al).forEach((k) => delete al[k]); }
  let dirty = false;
  myTokens.forEach((t) => {
    const s = serverTokens[t.id];
    if (!s) return;
    const kTurn = t.id + ':' + s.session + ':turn', kEta = t.id + ':' + s.session + ':eta', kSkip = t.id + ':' + s.session + ':skip';
    if (s.status === 'SERVING') {
      if (!al[kTurn]) { al[kTurn] = 1; dirty = true; fireAlert('🔔 Aapka number aa gaya! Token #' + s.no, 'Ab counter par jao.'); }
    } else if (s.status === 'SKIPPED') {
      if (!al[kSkip]) { al[kSkip] = 1; dirty = true; fireAlert('⏭ Token #' + s.no + ' skip ho gaya', 'Jaldi counter par aao aur “Main aa gaya” dabao.'); }
    } else if (s.status === 'WAITING' && pub.status === 'OPEN' && typeof s.etaSec === 'number' && s.etaSec / 60 <= Number(t.buffer)) {
      if (!al[kEta]) { al[kEta] = 1; dirty = true; fireAlert('⏰ Token #' + s.no + ' — nikalne ka time!', 'Aapki baari ' + fmtEta(s.etaSec) + ' mein hai. Ab depot ke liye nikal jao.'); }
    }
  });
  if (dirty) lsSet(LS.alerted, al);
}

async function refresh() {
  if (!apiReady()) { $('apiWarn').classList.remove('hidden'); return; }
  if (pollBusy) return;
  pollBusy = true;
  try {
    const ids = myTokens.slice(0, 6).map((t) => t.id).join(',');
    const r = await apiGet({ action: 'status', tokenIds: ids });
    if (!r || !r.ok) {
      const w = $('netWarn');
      w.textContent = '📡 ' + ((r && r.msg) || 'Connection problem') + ' (purana status dikh raha hai)';
      w.classList.remove('hidden');
      return;
    }
    $('netWarn').classList.add('hidden');
    serverTokens = {};
    (r.tokens || []).forEach((t) => { serverTokens[t.id] = t; });
    let changed = false;
    myTokens = myTokens.filter((t) => {
      const s = serverTokens[t.id];
      if (s && s.status === 'NOTFOUND') { changed = true; return false; }
      if (s && s.no && (s.no !== t.no || s.session !== t.session)) { t.no = s.no; t.session = s.session; changed = true; }
      return true;
    });
    if (changed) saveTokens();
    renderPub(r);
    renderTokens();
    checkAlerts(r);
    keepAwake();
  } finally { pollBusy = false; }
}

/* ---------- Booking form ---------- */
function currentWho() { return document.querySelector('input[name="who"]:checked').value; }
function applyWhoUi() {
  const padosi = currentWho() === 'PADOSI';
  $('nameLabel').textContent = padosi ? 'Padosi / Bujurg ka naam (optional)' : 'Aapka naam (optional)';
  $('last4Label').textContent = padosi ? 'Unke Ration Card / Aadhaar ke aakhri 4 ank *' : 'Ration Card / Aadhaar ke aakhri 4 ank *';
  if (padosi) { $('nameInput').value = ''; $('last4Input').value = ''; }
  else { $('nameInput').value = prefs.self.name || ''; $('last4Input').value = prefs.self.last4 || ''; }
}
document.querySelectorAll('input[name="who"]').forEach((r) => r.addEventListener('change', applyWhoUi));
$('last4Input').addEventListener('input', (e) => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 4); });
$('bufferSelect').value = String(prefs.buffer || 10);
applyWhoUi();

function formMsg(text, ok) {
  const m = $('formMsg');
  m.textContent = text; m.className = 'msg ' + (ok ? 'ok' : 'err');
}

$('bookForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  unlockAudio(); askNotifPermission();
  if (!apiReady()) { formMsg('API_URL set nahi hai (app.js dekho).', false); return; }
  const who = currentWho();
  const name = $('nameInput').value.trim();
  const last4 = $('last4Input').value.trim();
  const buffer = Number($('bufferSelect').value);

  if (!/^\d{4}$/.test(last4)) { formMsg('Aakhri 4 ank (sirf number) daalo, jaise 1234', false); return; }
  myTokens = myTokens.filter((t) => isActiveLocal(t) || serverTokens[t.id] === undefined);
  if (myTokens.some((t) => t.last4 === last4 && isActiveLocal(t))) { formMsg('Is number ka token is phone par pehle se active hai.', false); return; }
  if (myTokens.length >= MAX_TOKENS) { formMsg('Ek phone par max ' + MAX_TOKENS + ' token. Purane “Hatao” karo.', false); return; }

  const btn = $('bookBtn');
  btn.disabled = true; btn.textContent = '⏳ Token ban raha hai…';
  const r = await apiPost({ action: 'book', name, last4, who, buffer });
  btn.textContent = '🎫 Token Lelo'; btn.disabled = false;
  updateBookState();

  if (!r || !r.ok) { formMsg((r && r.msg) || 'Token nahi ban paya', false); return; }
  myTokens.push({ id: r.token.id, no: r.token.no, name: r.token.name, last4: r.token.last4, who: r.token.who, buffer: r.token.buffer, session: r.token.session });
  saveTokens();
  prefs.buffer = buffer;
  if (who === 'KHUD') prefs.self = { name, last4 };
  lsSet(LS.prefs, prefs);
  formMsg('✅ Token #' + r.token.no + ' ban gaya! Is page ko khula rakho.', true);
  if (who === 'PADOSI') { $('nameInput').value = ''; $('last4Input').value = ''; }
  refresh();
  keepAwake();
});

/* ============================================================
   DEALER VIEW
   ============================================================ */
let dCreds = null;
try { dCreds = JSON.parse(sessionStorage.getItem('rdt_dealer') || 'null'); } catch (e) {}
let dState = null, dBusy = false, timesDirty = false;

function showDealerLogin(msg) {
  $('dLoginCard').classList.remove('hidden');
  $('dPanel').classList.add('hidden');
  const m = $('dLoginMsg');
  if (msg) { m.textContent = msg; m.classList.remove('hidden'); } else m.classList.add('hidden');
}
function showDealerPanel() {
  $('dLoginCard').classList.add('hidden');
  $('dPanel').classList.remove('hidden');
}
function logoutDealer() {
  dCreds = null; dState = null;
  try { sessionStorage.removeItem('rdt_dealer'); } catch (e) {}
  showDealerLogin();
}
function setDealerBusy(b) { $('dPanel').classList.toggle('busy', b); }

$('dLoginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!apiReady()) { showDealerLogin('API_URL set nahi hai (app.js dekho).'); return; }
  const id = $('dId').value.trim(), pass = $('dPass').value;
  if (!id || !pass) { showDealerLogin('ID aur Password dono daalo'); return; }
  showDealerLogin('');
  const btn = e.target.querySelector('button'); btn.disabled = true; btn.textContent = 'Check ho raha hai…';
  const r = await apiPost({ action: 'login', id, pass });
  btn.disabled = false; btn.textContent = 'Login';
  if (!r || !r.ok) { showDealerLogin((r && r.msg) || 'Login nahi hua'); return; }
  dCreds = { id, pass };
  try { sessionStorage.setItem('rdt_dealer', JSON.stringify(dCreds)); } catch (er) {}
  $('dPass').value = '';
  dState = r.state; showDealerPanel(); renderDealer();
});
$('dLogout').addEventListener('click', logoutDealer);

async function dealerAct(action, extra) {
  if (!dCreds || dBusy) return null;
  dBusy = true; setDealerBusy(true);
  const r = await apiPost(Object.assign({ action, id: dCreds.id, pass: dCreds.pass }, extra || {}));
  dBusy = false; setDealerBusy(false);
  if (!r) return null;
  if (r.ok === false && /ID ya Password/.test(r.msg || '')) { logoutDealer(); showDealerLogin(r.msg); return r; }
  toast(r.msg || (r.ok ? 'Ho gaya' : 'Error'), !!r.ok);
  if (r.state) { dState = r.state; renderDealer(); }
  return r;
}
async function dealerRefresh() {
  if (!dCreds || dBusy) return;
  const r = await apiPost({ action: 'state', id: dCreds.id, pass: dCreds.pass });
  if (r && r.ok && r.state) { dState = r.state; renderDealer(); }
  else if (r && r.ok === false && /ID ya Password/.test(r.msg || '')) { logoutDealer(); showDealerLogin(r.msg); }
}

function renderDealer() {
  if (!dState) return;
  const p = dState.pub, c = dState.counts, q = dState.queue || [];
  $('dSessionInfo').textContent = (p.depot || '') + ' • Session #' + p.session + ' • ' + (p.sessionDate || '');
  $('dServing').textContent = p.serving > 0 ? '#' + p.serving : '–';
  $('dWaiting').textContent = c.waiting;
  $('dAvg').textContent = (p.avgSec / 60).toFixed(1) + 'm';
  $('dDone').textContent = c.done;
  $('dSkipped').textContent = c.skipped;
  $('dCarry').textContent = c.carryover + (c.carryPriority ? ' (+' + c.carryPriority + '⭐)' : '');
  $('nextHint').textContent = q.length ? 'Agla: #' + q[0].no + (q[0].carry ? ' ⭐ Carryover' : '') : 'Queue khali hai';

  if (!timesDirty) {
    if (document.activeElement !== $('openTimeInput')) $('openTimeInput').value = p.openTime || '';
    if (document.activeElement !== $('closeTimeInput')) $('closeTimeInput').value = p.closeTime || '';
  }

  ['OPEN', 'PAUSED', 'CLOSED'].forEach((s) => {
    $('st' + s.charAt(0) + s.slice(1).toLowerCase()).classList.toggle('active', p.status === s);
  });
  if (document.activeElement !== $('reasonInput') && !$('reasonInput').value && p.reason) $('reasonInput').value = p.reason;

  $('dItems').innerHTML = (p.items && p.items.length)
    ? p.items.map((i) => '<div class="irow"><span>' + esc(i.name) + '</span>'
        + '<button type="button" class="tog ' + (i.available ? 'on' : 'off') + '" data-act="toggleItem" data-name="' + esc(i.name) + '" data-av="' + (i.available ? 1 : 0) + '">' + (i.available ? '✅ Hai' : '❌ Nahi') + '</button>'
        + '<button type="button" class="del" data-act="delItem" data-name="' + esc(i.name) + '" aria-label="Hatao">🗑</button></div>').join('')
    : '<p class="hint">Koi item nahi — neeche se jodo.</p>';

  const sk = dState.skipped || [];
  $('dSkipList').innerHTML = sk.length
    ? sk.map((t) => '<div class="qrow"><div class="qno">#' + t.no + '</div><div class="qinfo">'
        + (t.name ? esc(t.name) : '<small>naam nahi</small>') + ' • ****' + esc(t.last4)
        + '<br><small>' + (t.who === 'PADOSI' ? '🧓 Padosi/Bujurg' : '👤 Khud') + '</small></div>'
        + '<button type="button" class="btn" data-act="recall" data-no="' + t.no + '">🔁 Wapas bulao</button></div>').join('')
    : '<p class="hint">Koi skipped token nahi.</p>';

  $('dQueue').innerHTML = q.length
    ? q.map((t) => '<div class="qrow"><div class="qno">#' + t.no + '</div><div class="qinfo">'
        + (t.name ? esc(t.name) : '<small>naam nahi</small>') + ' • ****' + esc(t.last4)
        + '<br><small>' + (t.who === 'PADOSI' ? '🧓 Padosi/Bujurg' : '👤 Khud') + '</small></div>'
        + (t.carry ? '<span class="pill">⭐ Carryover</span>' : '') + '</div>').join('')
    : '<p class="hint">Queue khali hai.</p>';
}

$('nextBtn').addEventListener('click', () => dealerAct('next'));
['openTimeInput', 'closeTimeInput'].forEach((id) => $(id).addEventListener('input', () => { timesDirty = true; }));
$('saveTimesBtn').addEventListener('click', async () => {
  const r = await dealerAct('setTimes', { openTime: $('openTimeInput').value, closeTime: $('closeTimeInput').value });
  if (r && r.ok) timesDirty = false;
});
$('skipBtn').addEventListener('click', () => {
  const cur = dState && dState.pub.serving > 0 ? '#' + dState.pub.serving : 'agla token';
  if (confirm('Token ' + cur + ' ko SKIP karna hai? (Woh baad mein wapas aa sakta hai)')) dealerAct('skip');
});
$('newDayBtn').addEventListener('click', () => {
  if (!confirm('🌅 NEW DAY RESET\n\nBache hue (waiting + carryover) tokens naye din mein sabse aage aayenge. Naya session shuru hoga.\n\nAage badhein?')) return;
  if (!confirm('Pakka? Yeh wapas nahi ho sakta.')) return;
  dealerAct('newDay');
});
$('addItemBtn').addEventListener('click', async () => {
  const name = $('itemName').value.trim();
  if (!name) { toast('Item ka naam likho', false); return; }
  const r = await dealerAct('setItem', { name, available: true });
  if (r && r.ok) $('itemName').value = '';
});
$('dPanel').addEventListener('click', (e) => {
  const chip = e.target.closest('[data-reason]');
  if (chip) { $('reasonInput').value = chip.dataset.reason; return; }
  const st = e.target.closest('[data-status]');
  if (st) {
    const s = st.dataset.status, reason = $('reasonInput').value.trim();
    if (s === 'PAUSED' && reason.length < 3) { toast('PAUSE ke liye pehle karan likho (ya neeche se chip dabao)', false); $('reasonInput').focus(); return; }
    if (s === 'CLOSED' && !confirm('Depot CLOSED karna hai? Sabko “Aaj Depot Band Hai” dikhega.')) return;
    dealerAct('setStatus', { status: s, reason: s === 'OPEN' ? '' : reason }).then((r) => { if (r && r.ok && s === 'OPEN') $('reasonInput').value = ''; });
    return;
  }
  const b = e.target.closest('[data-act]');
  if (!b) return;
  if (b.dataset.act === 'recall') dealerAct('recall', { tokenNo: Number(b.dataset.no) });
  if (b.dataset.act === 'toggleItem') dealerAct('setItem', { name: b.dataset.name, available: b.dataset.av !== '1' });
  if (b.dataset.act === 'delItem' && confirm(b.dataset.name + ' ko list se hatana hai?')) dealerAct('removeItem', { name: b.dataset.name });
});

/* ============================================================
   ROUTER + TIMERS
   ============================================================ */
function isDealerRoute() { return location.hash === '#dealer'; }
function route() {
  const d = isDealerRoute();
  $('viewUser').classList.toggle('hidden', d);
  $('viewDealer').classList.toggle('hidden', !d);
  $('dealerLink').parentElement.classList.toggle('hidden', d);
  if (d) {
    if (dCreds) { showDealerPanel(); if (dState) renderDealer(); dealerRefresh(); } else showDealerLogin();
  } else refresh();
}
window.addEventListener('hashchange', route);
$('backUser').addEventListener('click', () => { /* href="#" => hashchange */ });

setInterval(() => { if (!isDealerRoute()) refresh(); }, POLL_MS);
setInterval(() => { if (isDealerRoute() && dCreds) dealerRefresh(); }, DEALER_POLL_MS);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    keepAwake();
    if (isDealerRoute()) dealerRefresh(); else refresh();
  }
});

if (!apiReady()) $('apiWarn').classList.remove('hidden');
renderTokens();
route();
