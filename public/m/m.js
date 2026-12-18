// Handy-Einkauf für Mitarbeiter: Konto wählen → Artikel per QR-Code scannen → Menge → Warenkorb → Bestätigen.
// Gekoppelt mit dem PC (QR-Code aus „Handy verbinden“): jeder Artikel landet sofort in der Liste am PC.
const $app = document.getElementById('app');
const $sheet = document.getElementById('sheet-root');
const $toast = document.getElementById('toast');
const $photo = document.getElementById('photo');

// ---------------------------------------------------------------- Hilfen
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => String(Math.round(Number(n) * 1000) / 1000).replace('.', ',');
const num = (s) => Number(String(s).replace(',', '.'));
const store = {
  get(k, d) { try { const v = localStorage.getItem(`ekm.${k}`); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(`ekm.${k}`, JSON.stringify(v)); } catch { /* privat-Modus */ } },
  del(k) { try { localStorage.removeItem(`ekm.${k}`); } catch { /* egal */ } },
};

const P = {
  scan: '<path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><rect x="7" y="7" width="4" height="4" rx=".5"/><rect x="13" y="13" width="4" height="4" rx=".5"/><path d="M13 7h4v2M7 15v2h2"/>',
  back: '<path d="M15 18l-6-6 6-6"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  cart: '<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l2.6 12.2a2 2 0 0 0 2 1.6h8.2a2 2 0 0 0 2-1.5L22 8H6"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  printer: '<path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M6 14h12v7H6z"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  flash: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  drop: '<path d="M12 2.7s-6 6.6-6 11.3a6 6 0 0 0 12 0c0-4.7-6-11.3-6-11.3z"/>',
  camera: '<path d="M4 7h3l2-3h6l2 3h3a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="4"/>',
};
const icon = (n, cls = '') => `<svg class="ico ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n]}</svg>`;

let toastT = 0;
function toast(msg, err = false) {
  $toast.textContent = msg;
  $toast.className = `show${err ? ' err' : ''}`;
  clearTimeout(toastT);
  toastT = setTimeout(() => { $toast.className = ''; }, err ? 4500 : 2200);
}
// Piepton beim Scannen (Web Audio; der Kontext wird beim Antippen von „Scannen“ freigeschaltet, sonst blockiert iOS den Ton)
let beepCtx = null;
function beepUnlock() {
  try { beepCtx = beepCtx || new (window.AudioContext || window.webkitAudioContext)(); if (beepCtx.state === 'suspended') beepCtx.resume(); } catch { /* egal */ }
}
function beep() {
  try {
    beepUnlock(); if (!beepCtx) return;
    const t = beepCtx.currentTime; const o = beepCtx.createOscillator(); const g = beepCtx.createGain();
    o.type = 'square'; o.frequency.setValueAtTime(1800, t);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.005); g.gain.setValueAtTime(0.25, t + 0.09); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    o.connect(g).connect(beepCtx.destination); o.start(t); o.stop(t + 0.14);
  } catch { /* egal */ }
}
function buzz(ms = 40) { try { navigator.vibrate && navigator.vibrate(ms); } catch { /* egal */ } }

class ApiError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
async function api(method, url, body) {
  let r;
  try {
    r = await fetch(url, { method, credentials: 'same-origin', headers: { 'X-EK-Client': '1', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  } catch { throw new ApiError(0, 'Keine Verbindung zum Programm. Ist das Handy im selben WLAN und das Programm am PC geöffnet?'); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(r.status, data.error || `Fehler ${r.status}`);
  return data;
}

// ---------------------------------------------------------------- Zustand
const S = { key: null, me: null, company: '', canPrint: false, link: null, items: [], minmax: false, refill: false, mode: 'shop' };
const cartKey = () => `cart.${S.me ? S.me.id : 0}`;
const cart = {
  all: () => store.get(cartKey(), []),
  save: (items) => store.set(cartKey(), items),
  count: () => cart.all().length,
  put(a, qty, v = null) {
    const items = cart.all().filter((x) => x.id !== a.id);
    items.unshift({ id: a.id, name: a.name, qty, vid: v ? v.id : 0, vlabel: v && !v.main ? v.label : '', unit: a.unit, unit_plural: a.unit_plural, order_unit: a.order_unit, order_unit_plural: a.order_unit_plural, upo: a.units_per_order, location: a.location, max: a.max });
    cart.save(items);
  },
  remove(id) { cart.save(cart.all().filter((x) => x.id !== id)); },
  qtyOf(id) { const x = cart.all().find((i) => i.id === id); return x ? x.qty : 0; },
};
/** Was gerade gesammelt wird: gekoppelt = Liste am PC (Server), sonst der Warenkorb auf dem Handy. */
const basket = {
  all: () => (S.link ? S.items : cart.all()),
  count: () => basket.all().length,
  qtyOf: (id) => { const x = basket.all().find((i) => i.id === id); return x ? x.qty : 0; },
  async put(a, qty, v = null) {
    if (!S.link) return cart.put(a, qty, v);
    S.items = (await api('POST', '/api/mobile/link/set', { article_id: a.id, qty, ...(v ? { variant_id: v.id } : {}) })).items;
  },
  async remove(id) {
    if (!S.link) return cart.remove(id);
    S.items = (await api('POST', '/api/mobile/link/set', { article_id: id, qty: 0 })).items;
  },
  async refresh() { if (S.link) { const r = await api('GET', '/api/mobile/link/items'); S.items = r.items; S.link = r.list; } },
};

/** Menge in der Anzeigeeinheit (Kasten, falls vorhanden) – intern immer Grundeinheit. */
const shown = (a, base) => (a.order_unit ? base / (a.upo || a.units_per_order || 1) : base);
const unitWord = (a, n) => (a.order_unit ? (n === 1 ? a.order_unit : a.order_unit_plural || a.order_unit) : (n === 1 ? a.unit : a.unit_plural || a.unit)) || '';
const baseWord = (a, n) => (n === 1 ? a.unit : a.unit_plural || a.unit) || '';
const upoOf = (a) => a.upo || a.units_per_order || 1;
/** „2 Kästen“, bei angebrochenem Gebinde „1 Karton + 2 Flaschen“ (Fass bleibt „1,5 Fässer“). */
const qtyText = (a, base) => {
  const n = shown(a, base);
  if (a.order_unit && a.order_unit !== 'Fass' && Math.abs(n - Math.round(n)) > 1e-6) {
    const packs = Math.floor(base / upoOf(a) + 1e-9); const rest = Math.round((base - packs * upoOf(a)) * 1000) / 1000;
    return packs ? `${packs} ${packs === 1 ? a.order_unit : a.order_unit_plural || a.order_unit} + ${fmt(rest)} ${baseWord(a, rest)}` : `${fmt(rest)} ${baseWord(a, rest)}`;
  }
  return `${fmt(n)} ${unitWord(a, n)}`.trim();
};

// ---------------------------------------------------------------- Start
async function boot() {
  const h = new URLSearchParams(location.hash.slice(1));
  if (h.get('k')) { store.set('key', h.get('k')); history.replaceState(null, '', location.pathname); }
  S.key = store.get('key', null);
  if (h.get('p')) {
    history.replaceState(null, '', location.pathname);
    try { await api('POST', '/api/mobile/pair', { p: h.get('p') }); buzz([40, 40, 80]); } catch (e) { return fatal(e.message, e.status !== 403); }
  }
  try {
    const me = await api('GET', '/api/mobile/me');
    S.me = me.user; S.company = me.company; S.canPrint = me.can_print; S.link = me.link || null; S.minmax = !!me.show_minmax; S.refill = !!me.refill;
    if (S.link) { await basket.refresh(); return linkedStart(); }
    return home();
  } catch (e) {
    if (e.status && e.status !== 401 && e.status !== 403) return fatal(e.message);
    if (!e.status) return fatal(e.message);
  }
  pick();
}

function fatal(msg, retry = true) {
  $app.innerHTML = `<div class="wrap" style="padding-top:48px">
    <div class="card"><div class="hint">${icon('alert')}<div>${esc(msg)}</div></div>
    ${retry ? '<button class="btn btn-primary" id="retry">Erneut versuchen</button>' : ''}</div></div>`;
  const b = document.getElementById('retry');
  if (b) b.onclick = boot;
}

// ---------------------------------------------------------------- Konto wählen
async function pick() {
  if (!S.key) return fatal('Bitte den QR-Code für den Handy-Einkauf scannen (hängt im Lager bzw. steht im Programm unter Einstellungen → Handy-Zugang).', false);
  let info;
  try { info = await api('GET', `/api/mobile/info?k=${encodeURIComponent(S.key)}`); } catch (e) {
    if (e.status === 403) store.del('key');
    return fatal(e.message, e.status !== 403);
  }
  S.company = info.company;
  const last = store.get('lastUser', null);
  $app.innerHTML = `<header class="top"><h1>${esc(info.company || 'EK-Service')}<span class="sub">Einkauf per Handy</span></h1></header>
    <div class="wrap">
      <div><h2>Wer bist du?</h2><p class="lead">Konto antippen – kein Passwort nötig.</p></div>
      ${info.users.length ? `<div class="people">${info.users.map((u) => `<button class="person ${u.id === last ? 'last' : ''}" data-id="${u.id}">
        <span class="av">${esc(initials(u.display_name))}</span>${esc(u.display_name)}</button>`).join('')}</div>`
    : '<div class="card muted">Noch keine Konten freigegeben. Im Programm unter Einstellungen → Handy-Zugang die Mitarbeiter auswählen.</div>'}
      <label class="dev-name"><span>Name dieses Handys <small>(optional, steht im Protokoll am PC)</small></span>
        <input id="dev" maxlength="40" autocomplete="off" placeholder="z. B. Dienst-iPhone Bar" value="${esc(store.get('device', ''))}"></label>
    </div>`;
  document.getElementById('dev').addEventListener('input', (e) => store.set('device', e.target.value.trim().slice(0, 40)));
  $app.querySelectorAll('[data-id]').forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true;
    try {
      const r = await api('POST', '/api/mobile/login', { k: S.key, user_id: Number(b.dataset.id), device: store.get('device', '') });
      store.set('lastUser', r.user.id);
      const me = await api('GET', '/api/mobile/me');
      S.me = me.user; S.canPrint = me.can_print; S.minmax = !!me.show_minmax; S.refill = !!me.refill;
      home();
    } catch (e) { b.disabled = false; toast(e.message, true); }
  }));
}
const initials = (n) => String(n).split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');

async function logout() {
  try { await api('POST', '/api/mobile/logout'); } catch { /* egal */ }
  S.me = null;
  pick();
}

/** Sitzung abgelaufen o. ä. → zurück zur Kontoauswahl, Warenkorb bleibt erhalten. */
function handle(e) {
  if (e.status === 401 && S.link) { S.link = null; S.items = []; document.querySelector('.cam')?.remove(); closeSheet(); return linkEnded(e.message); }
  if (e.status === 401) { toast('Bitte Konto neu wählen.'); S.me = null; pick(); return; }
  toast(e.message, true);
}

// ---------------------------------------------------------------- Startseite
// ---------------------------------------------------------------- Warnung „nicht privat“ dauerhaft abschalten
const isIOS = () => /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function caDone() { try { return localStorage.getItem('ek.caDone') === '1'; } catch { return false; } }
function caHint() {
  return caDone() ? '' : `<button class="ca-hint" id="ca">${icon('lock')}<span><b>Warnung „nicht privat“ abschalten</b><small>Einmal einrichten, dann vertraut das Handy dem PC dauerhaft.</small></span></button>`;
}
function bindCaHint() { const b = document.getElementById('ca'); if (b) b.onclick = caSheet; }
function caSheet() {
  const ios = isIOS();
  const steps = ios ? [
    'Unten auf <b>Profil laden</b> tippen und „Zulassen“ wählen.',
    'Einstellungen öffnen → oben <b>Profil geladen</b> → <b>Installieren</b> (Code eingeben, zweimal „Installieren“).',
    'Einstellungen → Allgemein → Info → ganz unten <b>Zertifikatsvertrauenseinstellungen</b> → bei „EK-Service Zertifizierungsstelle“ den Schalter <b>einschalten</b>.',
    'Safari ganz schließen und den QR-Code neu scannen – die Warnung ist weg.',
  ] : [
    'Unten auf <b>Zertifikat laden</b> tippen.',
    'Einstellungen → Sicherheit (bzw. „Sicherheit und Datenschutz“) → Weitere Einstellungen → <b>Verschlüsselung und Anmeldedaten</b> → <b>Zertifikat installieren</b> → <b>CA-Zertifikat</b> → „Trotzdem installieren“ → die Datei „EK-Service-Zertifikat“ wählen.',
    'Browser schließen und den QR-Code neu scannen – die Warnung ist weg.',
  ];
  $sheet.innerHTML = `<div class="sheet-bg" id="bg"><div class="sheet" role="dialog" aria-modal="true"><div class="grip"></div>
    <h3>Warnung dauerhaft abschalten</h3>
    <p class="muted">Der PC verschlüsselt die Verbindung mit einem eigenen Zertifikat. Das Handy kennt es noch nicht und warnt deshalb. Einmal installiert, vertraut das Handy dem PC – auch wenn sich seine WLAN-Adresse ändert.</p>
    <ol class="ca-steps">${steps.map((t) => `<li>${t}</li>`).join('')}</ol>
    <a class="btn btn-primary btn-big" href="/api/mobile/${ios ? 'ca.mobileconfig' : 'ca.crt'}" download>${icon('lock')}${ios ? 'Profil laden' : 'Zertifikat laden'}</a>
    <div class="row-2"><button class="btn" id="ca-done">Erledigt</button><button class="btn" id="ca-close">Später</button></div>
  </div></div>`;
  document.getElementById('bg').onclick = (e) => { if (e.target.id === 'bg') closeSheet(); };
  document.getElementById('ca-close').onclick = closeSheet;
  document.getElementById('ca-done').onclick = () => { try { localStorage.setItem('ek.caDone', '1'); } catch { /* egal */ } closeSheet(); document.getElementById('ca')?.remove(); };
}

async function home() {
  const n = cart.count();
  $app.innerHTML = `<header class="top"><h1>Hallo ${esc(S.me.display_name)}<span class="sub">${esc(S.company || 'EK-Service')}</span></h1>
      <button class="icon-btn" id="out" aria-label="Konto wechseln">${icon('logout')}</button></header>
    <div class="wrap">
      <button class="scan-cta" id="go">${icon('cart')}${n ? 'Einkauf fortsetzen' : 'Einkauf starten'}<small>${n ? `${n} Artikel im Warenkorb` : 'Artikel scannen, Menge eingeben, abschicken'}</small></button>
      ${S.refill ? `<button class="scan-cta scan-alt" id="refill">${icon('drop')}Nachfüllen anfordern<small>z. B. Sprühflasche leer – Reiniger auffüllen lassen</small></button>` : ''}
      <div id="recent"></div>
      ${caHint()}
    </div>`;
  bindCaHint();
  document.getElementById('go').onclick = () => { S.mode = 'shop'; shop(); if (liveOk()) scan(); };
  const rf = document.getElementById('refill');
  if (rf) rf.onclick = refillView;
  document.getElementById('out').onclick = logout;
  try {
    const rows = await api('GET', '/api/mobile/recent');
    if (rows.length) {
      document.getElementById('recent').innerHTML = `<div class="section-h">Zuletzt abgeschickt</div><div class="lines" style="margin-top:10px">${rows.map((r) => `<div class="line"><div class="txt">
        <div class="name">${esc(r.number)}</div><div class="meta">${new Date(r.created_at).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })} · ${r.positions} Artikel</div></div>
        <span class="chip">${esc(r.status_label)}</span></div>`).join('')}</div>`;
    }
  } catch (e) { if (e.status === 401) handle(e); }
}

// ---------------------------------------------------------------- Warenkorb
function shop() {
  const items = basket.all();
  const L = S.link;
  $app.innerHTML = `<header class="top">${L ? '' : `<button class="icon-btn" id="back" aria-label="Zurück">${icon('back')}</button>`}
      <h1>${L ? `Liste ${esc(L.number)}` : 'Einkauf'}<span class="sub">${L ? `${icon('check', 'tiny')} Mit dem PC verbunden` : esc(S.me.display_name)}</span></h1></header>
    <div class="wrap">
      <button class="scan-cta" id="scan">${icon('scan')}Artikel scannen<small>${liveOk() ? 'Kamera an – Etiketten nacheinander scannen' : 'QR-Code am Regal fotografieren'}</small></button>
      <label class="search">${icon('search')}<input id="q" type="search" placeholder="Oder Artikel suchen …" autocomplete="off" enterkeyhint="search"></label>
      <div class="results" id="res"></div>
      <div class="section-h"><span>${L ? 'Auf der Liste am PC' : 'Warenkorb'}</span><span>${items.length} Artikel</span></div>
      <div class="lines">${items.length ? items.map((a) => `<div class="line" data-id="${a.id}">
          <button class="txt" data-edit><div class="name">${esc(a.name)}</div><div class="meta">${esc([a.vlabel, a.location].filter(Boolean).join(' · '))}</div></button>
          <span class="qty">${esc(qtyText(a, a.qty))}</span>
          <button class="icon-btn" data-del aria-label="Entfernen">${icon('x')}</button></div>`).join('')
    : '<div class="empty">Noch leer. Ersten Artikel scannen.</div>'}</div>
      ${caHint()}
    </div>
    <div class="bar">${L ? `<button class="btn btn-primary btn-big" id="finish">${icon('check')}Fertig – am PC weiter${items.length ? ` · ${items.length} Artikel` : ''}</button>`
    : `<button class="btn btn-primary btn-big" id="confirm" ${items.length ? '' : 'disabled'}>${icon('check')}Bestätigen${items.length ? ` · ${items.length} Artikel` : ''}</button>`}</div>`;
  bindCaHint();
  if (L) document.getElementById('finish').onclick = finishLinked;
  else { document.getElementById('back').onclick = home; document.getElementById('confirm').onclick = confirmView; }
  document.getElementById('scan').onclick = scan;
  $app.querySelectorAll('.line[data-id]').forEach((row) => {
    const id = Number(row.dataset.id);
    row.querySelector('[data-del]').onclick = async () => { try { await basket.remove(id); buzz(); shop(); } catch (e) { handle(e); } };
    row.querySelector('[data-edit]').onclick = async () => {
      try { qtySheet(await api('GET', `/api/mobile/article/${id}`)); } catch (e) { handle(e); }
    };
  });
  const q = document.getElementById('q');
  let t = 0;
  q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => search(q.value), 250); });
  // Handscanner / Eingabe eines Codes: Enter → erst als Code versuchen
  q.addEventListener('keydown', async (e) => {
    if (e.key !== 'Enter' || !q.value.trim()) return;
    e.preventDefault();
    const v = q.value.trim();
    try { const a = await api('GET', `/api/mobile/lookup?code=${encodeURIComponent(v)}`); q.value = ''; document.getElementById('res').innerHTML = ''; qtySheet(a); } catch { search(v); }
  });
}

async function search(q) {
  const box = document.getElementById('res');
  if (!box) return;
  if (q.trim().length < 2) { box.innerHTML = ''; return; }
  try {
    const rows = await api('GET', `/api/mobile/search?q=${encodeURIComponent(q.trim())}`);
    box.innerHTML = rows.length ? rows.map((a, i) => `<button class="result" data-i="${i}"><span><b>${esc(a.name)}</b><span class="muted small">${esc([a.location, a.order_unit ? `${a.order_unit} à ${fmt(a.units_per_order)} ${a.unit}` : a.unit].filter(Boolean).join(' · '))}</span></span>${icon('back', 'flip')}</button>`).join('')
      : '<div class="muted small" style="padding:4px 2px">Nichts gefunden.</div>';
    box.querySelectorAll('[data-i]').forEach((b) => { b.onclick = () => qtySheet(rows[Number(b.dataset.i)]); });
    box.querySelectorAll('.flip').forEach((s) => { s.style.transform = 'rotate(180deg)'; });
  } catch (e) { handle(e); }
}

// ---------------------------------------------------------------- Menge
function closeSheet() { $sheet.innerHTML = ''; }
function qtySheet(a, { onClose = null } = {}) {
  $toast.className = '';
  const inCart = basket.qtyOf(a.id);
  const step = 1;
  // MIN/MAX vorerst nur auf Wunsch (Einstellungen → Handy-Zugang): im Laden gibt es oft andere Größen als geplant
  const mm = S.minmax;
  const lastQty = store.get(`qty.${a.id}`, 0); // zuletzt gewählte Menge (Basis) – spart Tippen bei Standard-Mengen
  const startBase = inCart || (mm && a.suggested) || (lastQty > 0 ? lastQty : (a.order_unit ? a.units_per_order : 1));
  const upo = upoOf(a);
  // Gebinde-Artikel: umschaltbar zwischen einzeln (Flaschen) und ganzen Gebinden (Kästen/Kartons)
  let mode = a.order_unit && Math.abs(startBase / upo - Math.round(startBase / upo)) < 1e-6 ? 'pack' : 'single';
  const inMode = (base) => (mode === 'pack' ? base / upo : base);
  const facts = [
    ['MIN', a.min === null ? '–' : qtyText(a, a.min)],
    ['MAX', a.max === null ? '–' : qtyText(a, a.max)],
    ['Bestand', a.stock === null || a.stock === undefined ? 'nicht gezählt' : qtyText(a, a.stock)],
  ];
  $sheet.innerHTML = `<div class="sheet-bg" id="bg"><div class="sheet" role="dialog" aria-modal="true">
    <div class="grip"></div>
    <h3>${esc(a.name)}</h3>
    <div class="muted small">${esc([a.location, a.order_unit ? `${a.order_unit} à ${fmt(a.units_per_order)} ${a.unit_plural || a.unit}` : ''].filter(Boolean).join(' · '))}</div>
    ${mm ? '' : '<div style="height:10px"></div>'}<div class="facts" ${mm ? '' : 'hidden'}>${facts.map(([k, v]) => `<div class="fact"><span>${k}</span><b>${esc(v)}</b></div>`).join('')}</div>
    ${a.on_order > 0 ? `<div class="hint">${icon('alert')}<div>Schon bestellt bzw. auf einer offenen Liste: ${esc(qtyText(a, a.on_order))}</div></div>` : ''}
    ${inCart ? `<div class="hint ok">${icon('check')}<div>Steht schon ${S.link ? 'auf der Liste' : 'im Warenkorb'} (${esc(qtyText(a, inCart))}) – hier die neue Menge eingeben.</div></div>` : ''}
    ${a.sizes ? `<div class="sizes" id="sizes"><div class="section-h"><span>Flaschengröße</span><span>${a.size_rule === 'cheapest' ? 'Regel: günstigste' : ''}</span></div><div class="size-row"></div></div>` : ''}
    ${a.order_unit ? `<div class="seg-toggle" role="tablist"><button type="button" data-mode="single">${esc(a.unit_plural || a.unit)}</button><button type="button" data-mode="pack">${esc(a.order_unit_plural || a.order_unit)} à ${fmt(upo)}</button></div>` : ''}
    <div class="qchips" id="qchips" aria-label="Schnellwahl"></div>
    <div class="stepper"><button type="button" id="minus" aria-label="weniger">−</button>
      <input id="qty" inputmode="decimal" value="${fmt(inMode(startBase))}" aria-label="Menge">
      <button type="button" id="plus" aria-label="mehr">+</button></div>
    <div class="unit-label" id="ul"></div>
    ${a.order_unit ? `<div class="pack-quick" id="pq"><button type="button" class="btn" id="addpack">+ 1 ${esc(a.order_unit)} (${fmt(upo)} ${esc(a.unit_plural || a.unit)})</button></div>` : ''}
    <div id="warn"></div>
    ${mm && a.suggested > 0 && a.suggested !== startBase ? `<button class="btn btn-ghost" id="sug">Vorschlag bis MAX: ${esc(qtyText(a, a.suggested))}</button>` : ''}
    <div class="row2" style="margin-top:8px">
      <button class="btn" id="cancel">Abbrechen</button>
      <button class="btn btn-primary" id="ok">${inCart ? 'Ändern' : S.link ? 'Auf die Liste' : 'In den Warenkorb'}</button>
    </div>
    ${a.refill && !S.link ? `<button class="btn btn-ghost" id="asrefill">${icon('drop')}Nicht kaufen – nur nachfüllen lassen</button>` : ''}
    ${inCart ? `<button class="btn btn-ghost" id="rm" style="color:var(--danger);margin-top:6px">${icon('trash')}${S.link ? 'Von der Liste nehmen' : 'Aus dem Warenkorb'}</button>` : ''}
  </div></div>`;
  const inp = document.getElementById('qty');
  // Flaschengröße: bereits gewählte (Warenkorb), sonst nach Regel vorgewählt
  let chosen = null;
  if (a.sizes) {
    const inItem = basket.all().find((i) => i.id === a.id);
    chosen = a.sizes.find((z) => z.id === (inItem && inItem.vid !== undefined ? Number(inItem.vid) || 0 : a.size_pick)) || a.sizes[0];
    const row = $sheet.querySelector('.size-row');
    const drawSizes = () => {
      row.innerHTML = a.sizes.map((z) => `<button type="button" class="size ${z.id === chosen.id ? 'on' : ''}" data-z="${z.id}"><b>${esc(z.label)}</b>
        <span>${z.price > 0 ? `${fmt(z.price)} €` : 'kein Preis'}</span>${z.per_liter ? `<span>${fmt(z.per_liter)} €/l</span>` : ''}${z.id === a.size_cheapest ? '<em>günstigster</em>' : ''}</button>`).join('');
      row.querySelectorAll('[data-z]').forEach((b) => { b.onclick = () => { chosen = a.sizes.find((z) => z.id === Number(b.dataset.z)); drawSizes(); sizeChanged(); buzz(15); }; });
    };
    var sizeChanged = () => { const pq = document.getElementById('pq'); const tg = $sheet.querySelector('.seg-toggle'); const non = !chosen.main; if (pq) pq.style.display = non ? 'none' : ''; if (tg) tg.style.display = non ? 'none' : ''; if (non && mode === 'pack') { mode = 'single'; } check(); };
    drawSizes();
  }
  const toBase = (n) => (mode === 'pack' ? n * upo : n);
  const check = () => {
    const n = num(inp.value);
    const base = toBase(n);
    const word = mode === 'pack' ? (n === 1 ? a.order_unit : a.order_unit_plural || a.order_unit) : baseWord(a, n);
    const mixed = a.order_unit && mode === 'single' && base >= upo ? ` = ${qtyText(a, base)}` : '';
    document.getElementById('ul').textContent = `${word}${mixed}`;
    $sheet.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
    const pq = document.getElementById('pq'); if (pq) pq.hidden = mode !== 'single';
    const w = document.getElementById('warn');
    const over = mm && a.max !== null && a.stock !== null && a.stock !== undefined && base + a.stock + (a.on_order || 0) > a.max;
    w.innerHTML = over ? `<div class="hint">${icon('alert')}<div>Damit wäre mehr als MAX (${esc(qtyText(a, a.max))}) da. Trotzdem möglich.</div></div>` : '';
  };
  const set = (n) => { inp.value = fmt(Math.max(0, Math.round(n * 1000) / 1000)); check(); drawChips(); buzz(15); };
  // Schnellwahl: ganze Zahlen bzw. bei Gebinden 1 / 2 / 3 Kästen
  const drawChips = () => {
    const opts = mode === 'pack' ? [1, 2, 3, 4, 5] : (a.order_unit && upo > 1 ? [1, 2, 3, 6, upo].filter((v, i, arr) => arr.indexOf(v) === i && v <= 999).sort((x, y) => x - y) : [1, 2, 3, 4, 6, 12]);
    const cur = num(inp.value);
    const box = document.getElementById('qchips');
    box.innerHTML = opts.map((v) => `<button type="button" class="qchip ${cur === v ? 'on' : ''}" data-v="${v}">${fmt(v)}</button>`).join('');
    box.querySelectorAll('[data-v]').forEach((b) => { b.onclick = () => set(Number(b.dataset.v)); });
  };
  // Gedrückt halten = schnell hoch-/runterzählen
  const hold = (btn, delta) => {
    let t = 0; let iv = 0; let fired = false;
    const stop = () => { clearTimeout(t); clearInterval(iv); };
    btn.addEventListener('pointerdown', (e) => { e.preventDefault(); fired = true; set(num(inp.value) + delta); t = setTimeout(() => { iv = setInterval(() => set(num(inp.value) + delta), 90); }, 420); });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => btn.addEventListener(ev, stop));
    btn.addEventListener('click', (e) => { if (fired) { fired = false; e.preventDefault(); return; } set(num(inp.value) + delta); }); // Tastatur
  };
  $sheet.querySelectorAll('[data-mode]').forEach((b) => { b.onclick = () => {
    if (b.dataset.mode === mode) return;
    const base = toBase(num(inp.value) || 0);
    mode = b.dataset.mode;
    // beim Wechsel auf Gebinde auf ganze Kästen/Kartons aufrunden
    set(mode === 'pack' ? Math.max(1, Math.ceil(base / upo - 1e-9)) : base);
  }; });
  const ap = document.getElementById('addpack');
  if (ap) ap.onclick = () => set((num(inp.value) || 0) + upo);
  hold(document.getElementById('minus'), -step);
  hold(document.getElementById('plus'), step);
  inp.addEventListener('input', () => { check(); drawChips(); });
  inp.addEventListener('focus', () => inp.select());
  const sug = document.getElementById('sug');
  if (sug) sug.onclick = () => { if (a.order_unit && Math.abs(a.suggested / upo - Math.round(a.suggested / upo)) > 1e-6) mode = 'single'; set(inMode(a.suggested)); };
  const cancel = () => { closeSheet(); if (onClose) onClose(false); };
  document.getElementById('cancel').onclick = cancel;
  document.getElementById('bg').addEventListener('click', (e) => { if (e.target.id === 'bg') cancel(); });
  const asr = document.getElementById('asrefill');
  if (asr) asr.onclick = () => refillSheet(a, { onClose });
  const rm = document.getElementById('rm');
  if (rm) rm.onclick = async () => {
    rm.disabled = true;
    try { await basket.remove(a.id); } catch (e) { rm.disabled = false; return handle(e); }
    closeSheet(); if (onClose) onClose(false); else shop();
  };
  const okBtn = document.getElementById('ok');
  okBtn.onclick = async () => {
    const n = num(inp.value);
    if (!(n > 0)) { toast('Bitte eine Menge größer als 0 eingeben.', true); inp.focus(); return; }
    okBtn.disabled = true;
    try { await basket.put(a, Math.round(toBase(n) * 1000) / 1000, chosen); } catch (e) { okBtn.disabled = false; return handle(e); }
    store.set(`qty.${a.id}`, Math.round(toBase(n) * 1000) / 1000);
    buzz(60);
    closeSheet();
    if (onClose) return onClose(true, `${a.name}${chosen && !chosen.main ? ` (${chosen.label})` : ''}: ${qtyText(a, toBase(n))}`);
    toast(`${a.name}: ${qtyText(a, toBase(n))} ${S.link ? 'auf der Liste' : 'im Warenkorb'}`);
    shop();
  };
  check(); drawChips();
  if (a.sizes) sizeChanged();
}

// ---------------------------------------------------------------- Scannen
async function found(code, cam = null) {
  try {
    const a = await api('GET', `/api/mobile/lookup?code=${encodeURIComponent(code)}`);
    buzz(80);
    const opts = cam ? { onClose: (added, text) => cam.resume(added ? text : null) } : {};
    if (S.mode === 'refill') {
      if (!a.refill) { toast(`„${a.name}“ ist nicht zum Nachfüllen eingerichtet.`, true); if (cam) setTimeout(() => cam.resume(null), 1200); return; }
      return refillSheet(a, opts);
    }
    qtySheet(a, opts);
  } catch (e) {
    if (e.status === 401) { if (cam) cam.close(); return handle(e); }
    toast(e.status === 404 ? `Code „${code}“ ist keinem Artikel zugeordnet.` : e.message, true);
    if (cam) setTimeout(() => cam.resume(null), 1200);
  }
}

const liveOk = () => window.isSecureContext && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
function scan() {
  // Live-Kamera nur in „sicheren“ Verbindungen (https/localhost) – im WLAN per http wird ein Foto gemacht
  if (liveOk()) return liveScan();
  $photo.value = '';
  $photo.click();
}

$photo.addEventListener('change', async () => {
  const f = $photo.files && $photo.files[0];
  if (!f) return;
  toast('QR-Code wird gelesen …');
  try {
    const code = await decodeFile(f);
    if (code) found(code);
    else toast('Kein QR-Code erkannt. Etwas näher ran und scharf stellen, dann nochmal.', true);
  } catch { toast('Das Foto konnte nicht gelesen werden.', true); }
});

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = (e) => { URL.revokeObjectURL(url); reject(e); };
    img.src = url;
  });
}

function decodeCanvas(src, w, h, maxSide, crop = 1) {
  const sw = w * crop; const sh = h * crop;
  const scale = Math.min(1, maxSide / Math.max(sw, sh));
  const c = document.createElement('canvas');
  c.width = Math.round(sw * scale); c.height = Math.round(sh * scale);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(src, (w - sw) / 2, (h - sh) / 2, sw, sh, 0, 0, c.width, c.height);
  const d = ctx.getImageData(0, 0, c.width, c.height);
  const r = window.jsQR(d.data, c.width, c.height, { inversionAttempts: 'attemptBoth' });
  return r && r.data ? r.data.trim() : null;
}

async function decodeFile(file) {
  const img = await loadImage(file);
  const w = img.naturalWidth; const h = img.naturalHeight;
  // mehrere Versuche: Mitte vergrößert (kleines Band-Etikett), dann ganzes Bild
  for (const [side, crop] of [[1000, 0.6], [1200, 1], [1600, 0.4], [800, 1], [2000, 1]]) {
    const code = decodeCanvas(img, w, h, side, crop);
    if (code) return code;
  }
  return null;
}

/**
 * Live-Kamera (nur über https): bleibt offen und scannt am Stück. Nach jedem Treffer erscheint die
 * Mengen-Abfrage über dem Kamerabild, danach geht es direkt mit dem nächsten Artikel weiter.
 */
async function liveScan() {
  beepUnlock();
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
  } catch (e) {
    toast(e && e.name === 'NotAllowedError' ? 'Kamera nicht erlaubt – bitte im Browser die Kamera für diese Seite erlauben. Jetzt per Foto.' : 'Kamera nicht verfügbar – per Foto.', true);
    $photo.value = ''; $photo.click(); return;
  }
  const box = document.createElement('div');
  box.className = 'cam';
  box.innerHTML = `<video playsinline muted autoplay></video>
    <div class="cam-shade"></div>
    <div class="frame" id="frame"><i class="c tl"></i><i class="c tr"></i><i class="c bl"></i><i class="c br"></i><span class="beam"></span></div>
    <div class="cam-top">
      <button class="cam-btn" id="camx" aria-label="Kamera schließen">${icon('x')}</button>
      <div class="cam-title">${S.mode === 'refill' ? `${icon('drop')}Nachfüllen` : `${icon('scan')}${S.link ? 'Liste füllen' : 'Einkauf'}`}</div>
      <button class="cam-btn cam-light" id="light" aria-label="Licht" hidden>${icon('flash')}</button>
    </div>
    <div class="cam-bar">
      <div class="cam-last" id="last"><span class="cam-hint">QR-Code am Etikett in den Rahmen halten</span></div>
      <div class="cam-actions">
        <button class="cam-key" id="camtype">${icon('search')}Code eintippen</button>
        <button class="btn btn-primary" id="camdone">${icon('cart')}<span id="camcount"></span></button>
      </div>
    </div>`;
  document.body.appendChild(box);
  const video = box.querySelector('video');
  video.srcObject = stream;
  const track = stream.getVideoTracks()[0];
  let closed = false; let paused = false; let lastCode = ''; let lastAt = 0;
  const count = () => { const n = S.mode === 'refill' ? 0 : basket.count(); box.querySelector('#camcount').textContent = n ? `Fertig · ${n}` : 'Fertig'; };
  count();
  const cam = {
    close() { if (closed) return; closed = true; stream.getTracks().forEach((t) => t.stop()); box.remove(); closeSheet(); if (S.mode === 'refill') refillView(); else shop(); },
    resume(text) {
      if (closed) return;
      if (text) { box.querySelector('#last').innerHTML = `<span class="cam-got">${icon('check')}<b>${esc(text)}</b></span>`; }
      count(); lastAt = Date.now(); paused = false; tick();
    },
  };
  box.querySelector('#camdone').onclick = () => cam.close();
  box.querySelector('#camx').onclick = () => cam.close();
  // Code von Hand eintippen (Etikett beschädigt, Kamera schwierig): läuft wie ein gescannter Code
  box.querySelector('#camtype').onclick = () => {
    paused = true;
    $sheet.innerHTML = `<div class="sheet-bg" id="bg"><div class="sheet" role="dialog" aria-modal="true"><div class="grip"></div>
      <h3>Code eintippen</h3><div class="muted small">Nummer unter dem QR-Code, Strichcode oder Artikelnummer.</div>
      <div class="search" style="margin:12px 0"><input id="typed" autocomplete="off" autocapitalize="characters" placeholder="z. B. EK000123" enterkeyhint="go"></div>
      <div class="row2"><button class="btn" id="tcancel">Abbrechen</button><button class="btn btn-primary" id="tok">Suchen</button></div></div></div>`;
    const back = () => { closeSheet(); if (!closed) { paused = false; tick(); } };
    const inp = document.getElementById('typed'); inp.focus();
    const go = () => { const v = inp.value.trim(); if (!v) return; closeSheet(); lastCode = v; lastAt = Date.now(); beep(); found(v, cam); };
    document.getElementById('tok').onclick = go;
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    document.getElementById('tcancel').onclick = back;
    document.getElementById('bg').addEventListener('click', (e) => { if (e.target.id === 'bg') back(); });
  };
  // Taschenlampe, falls das Handy es kann (dunkles Lager)
  try {
    const caps = track.getCapabilities ? track.getCapabilities() : {};
    if (caps.torch) {
      const lb = box.querySelector('#light'); let on = false;
      lb.hidden = false;
      lb.onclick = async () => { on = !on; try { await track.applyConstraints({ advanced: [{ torch: on }] }); lb.classList.toggle('on', on); } catch { /* egal */ } };
    }
  } catch { /* egal */ }
  const det = 'BarcodeDetector' in window ? new window.BarcodeDetector({ formats: ['qr_code', 'ean_13', 'ean_8', 'code_128'] }) : null;
  async function tick() {
    if (closed || paused) return;
    if (video.readyState >= 2) {
      let code = null;
      try {
        if (det) { const r = await det.detect(video); code = r[0] && r[0].rawValue; } else code = decodeCanvas(video, video.videoWidth, video.videoHeight, 720, 0.7);
      } catch { code = null; }
      code = code && code.trim();
      // denselben Code direkt nach dem Hinzufügen nicht gleich noch einmal auslösen
      if (code && !(code === lastCode && Date.now() - lastAt < 2500)) {
        paused = true; lastCode = code;
        beep();
        box.classList.remove('hit'); void box.offsetWidth; box.classList.add('hit');
        found(code, cam);
        return;
      }
    }
    setTimeout(tick, 100);
  }
  tick();
}

// ---------------------------------------------------------------- Nachfüllen (Housekeeping)
const REFILL_ST = { open: 'offen', done: 'erledigt', cancelled: 'verworfen' };
async function refillView() {
  S.mode = 'refill';
  let d;
  try { d = await api('GET', '/api/mobile/refill'); } catch (e) { return handle(e); }
  $app.innerHTML = `<header class="top"><button class="icon-btn" id="back" aria-label="Zurück">${icon('back')}</button>
      <h1>Nachfüllen<span class="sub">${esc(S.me.display_name)}</span></h1></header>
    <div class="wrap">
      <button class="scan-cta scan-alt" id="scan">${icon('scan')}Etikett scannen<small>oder unten antippen, was leer ist</small></button>
      <div class="section-h"><span>Was ist leer?</span><span>${d.items.length}</span></div>
      <div class="results">${d.items.map((a, i) => `<button class="result" data-i="${i}"><span><b>${esc(a.name)}</b><span class="muted small">${esc([a.location, a.open_qty ? `schon angefordert: ${fmt(a.open_qty)}` : ''].filter(Boolean).join(' · '))}</span></span>${icon('drop')}</button>`).join('')
    || '<div class="muted small">Noch nichts eingerichtet (am PC unter Lager → Nachfüllen).</div>'}</div>
      ${d.mine.length ? `<div class="section-h">Meine Wünsche</div><div class="lines" style="margin-top:10px">${d.mine.map((r) => `<div class="line"><div class="txt">
        <div class="name">${esc(r.name)} · ${fmt(r.qty)}</div><div class="meta">${new Date(r.at).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}${r.note ? ` · ${esc(r.note)}` : ''}</div></div>
        <span class="chip ${r.status === 'done' ? 'ok' : ''}">${REFILL_ST[r.status] || r.status}</span></div>`).join('')}</div>` : ''}
    </div>`;
  document.getElementById('back').onclick = () => { S.mode = 'shop'; home(); };
  document.getElementById('scan').onclick = scan;
  $app.querySelectorAll('[data-i]').forEach((b) => { b.onclick = () => refillSheet(d.items[Number(b.dataset.i)]); });
}

function refillSheet(a, { onClose = null } = {}) {
  $toast.className = '';
  $sheet.innerHTML = `<div class="sheet-bg" id="bg"><div class="sheet" role="dialog" aria-modal="true"><div class="grip"></div>
    <h3>${icon('drop')} ${esc(a.name)}</h3>
    <div class="muted small">${esc(a.location || '')}</div>
    <div class="section-h" style="margin:12px 2px 6px">Wie viele?</div>
    <div class="stepper"><button type="button" id="minus" aria-label="weniger">−</button>
      <input id="qty" inputmode="numeric" value="1" aria-label="Anzahl"><button type="button" id="plus" aria-label="mehr">+</button></div>
    <label><div class="section-h" style="margin:12px 2px 6px">Wo? (freiwillig)</div><textarea id="note" maxlength="300" placeholder="z. B. Etage 2, Wagen 1"></textarea></label>
    <div class="row2" style="margin-top:10px"><button class="btn" id="cancel">Abbrechen</button>
      <button class="btn btn-primary" id="ok">${icon('drop')}Anfordern</button></div>
  </div></div>`;
  const inp = document.getElementById('qty');
  const set = (n) => { inp.value = String(Math.max(1, Math.min(99, Math.round(n) || 1))); buzz(15); };
  document.getElementById('minus').onclick = () => set(num(inp.value) - 1);
  document.getElementById('plus').onclick = () => set(num(inp.value) + 1);
  const cancel = () => { closeSheet(); if (onClose) onClose(false); };
  document.getElementById('cancel').onclick = cancel;
  document.getElementById('bg').addEventListener('click', (e) => { if (e.target.id === 'bg') cancel(); });
  const ok = document.getElementById('ok');
  ok.onclick = async () => {
    ok.disabled = true;
    const qty = Math.max(1, num(inp.value) || 1);
    try { await api('POST', '/api/mobile/refill', { article_id: a.id, qty, note: document.getElementById('note').value.trim() || null }); } catch (e) { ok.disabled = false; return handle(e); }
    buzz([60, 40, 60]);
    closeSheet();
    if (onClose) return onClose(true, `${a.name}: nachfüllen angefordert`);
    toast(`${a.name}: Nachfüllen angefordert`);
    if (S.mode === 'refill') refillView(); else shop();
  };
}

// ---------------------------------------------------------------- Bestätigen
function confirmView() {
  const items = cart.all();
  if (!items.length) return shop();
  $app.innerHTML = `<header class="top"><button class="icon-btn" id="back" aria-label="Zurück">${icon('back')}</button><h1>Bestätigen<span class="sub">${items.length} Artikel</span></h1></header>
    <div class="wrap">
      <div class="lines">${items.map((a) => `<div class="line"><div class="txt"><div class="name">${esc(a.name)}</div><div class="meta">${esc([a.vlabel, a.location].filter(Boolean).join(' · '))}</div></div><span class="qty">${esc(qtyText(a, a.qty))}</span></div>`).join('')}</div>
      <label><div class="section-h" style="margin-bottom:8px">Hinweis (optional)</div><textarea id="note" maxlength="1000" placeholder="z. B. dringend bis Freitag"></textarea></label>
    </div>
    <div class="bar"><button class="btn btn-primary btn-big" id="send">${icon('check')}Jetzt abschicken</button></div>`;
  document.getElementById('back').onclick = shop;
  document.getElementById('send').onclick = async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    try {
      const r = await api('POST', '/api/mobile/submit', { items: items.map((a) => ({ article_id: a.id, qty: a.qty, ...(a.vid !== undefined ? { variant_id: a.vid || 0 } : {}) })), note: document.getElementById('note').value.trim() || null });
      cart.save([]);
      buzz([60, 60, 120]);
      doneView(r);
    } catch (err) { b.disabled = false; handle(err); }
  };
}

function doneView(r) {
  $app.innerHTML = `<header class="top"><h1>Fertig<span class="sub">${esc(S.me.display_name)}</span></h1></header>
    <div class="wrap">
      <div class="card done"><span class="check">${icon('check')}</span>
        <h2>Einkauf abgeschickt</h2>
        <p class="lead">Liste <b>${esc(r.number)}</b> mit ${r.positions} Artikel${r.positions === 1 ? '' : 'n'} ist im Programm angekommen.</p></div>
      ${S.canPrint ? `<button class="btn" id="print">${icon('printer')}Als Bon drucken</button>` : ''}
      <button class="btn btn-primary btn-big" id="again">${icon('cart')}Neuer Einkauf</button>
      <button class="btn btn-ghost" id="home">Zur Startseite</button>
    </div>`;
  document.getElementById('again').onclick = shop;
  document.getElementById('home').onclick = home;
  const p = document.getElementById('print');
  if (p) p.onclick = async () => {
    p.disabled = true;
    try { await api('POST', `/api/mobile/print/${r.id}`); toast('Bon wird gedruckt.'); } catch (e) { handle(e); } finally { p.disabled = false; }
  };
}

// ---------------------------------------------------------------- Gekoppelt mit dem PC
function linkedStart() {
  shop();
  if (liveOk() && !S.items.length) scan();
  else if (S.items.length) toast(`Verbunden mit Liste ${S.link.number}`);
}

async function finishLinked() {
  const n = basket.count();
  try { await api('POST', '/api/mobile/link/end'); } catch { /* egal – PC hat die Daten schon */ }
  const listNo = S.link ? S.link.number : '';
  S.link = null; S.items = []; S.me = null;
  buzz([60, 60, 120]);
  $app.innerHTML = `<header class="top"><h1>Fertig<span class="sub">Liste ${esc(listNo)}</span></h1></header>
    <div class="wrap"><div class="card done"><span class="check">${icon('check')}</span>
      <h2>Alles am PC</h2>
      <p class="lead">${n} Artikel stehen auf der Liste <b>${esc(listNo)}</b>. Am PC kannst du sie jetzt prüfen und drucken.</p></div>
      <p class="muted small center">Für den nächsten Rundgang am PC wieder „Handy verbinden“ öffnen und den QR-Code scannen.</p></div>`;
}

function linkEnded(msg) {
  $app.innerHTML = `<header class="top"><h1>Verbindung beendet</h1></header>
    <div class="wrap"><div class="card"><div class="hint">${icon('alert')}<div>${esc(msg || 'Die Verbindung zum PC wurde beendet.')}</div></div>
      <p class="muted small">Was du gescannt hast, steht bereits am PC. Für einen neuen Rundgang am PC „Handy verbinden“ öffnen und den QR-Code neu scannen.</p></div></div>`;
}

window.addEventListener('hashchange', () => { if (location.hash.includes('k=') || location.hash.includes('p=')) boot(); });
boot();
