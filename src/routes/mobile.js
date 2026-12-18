'use strict';
/** Handy-Zugang: Einrichtung (Einstellungen) und die Schnittstelle der Handy-Seite /m/. */
const { HttpError, unprocessable, notFound, forbidden, RawResponse } = require('../http/core');
const v = require('../http/validate');
const A = require('../auth');
const { audit } = require('../services/audit');
const L = require('../services/lists');
const C = require('../services/codes');
const P = require('../services/printing');
const S = require('../services/stock');
const MO = require('../services/mobile');
const SY = require('../services/sync');
const RF = require('../services/refills');
const VA = require('../services/variants');

const round3 = (n) => Math.round(n * 1000) / 1000;

module.exports = function register(router, { runtime = {} } = {}) {
  const control = () => runtime.mobile || null;
  const adminState = (db) => {
    const s = MO.settings(db);
    const st = control() ? control().status() : { enabled: s.enabled, running: false, urls: [], addresses: MO.lanAddresses().map((a) => a.address), port: s.port, error: null };
    const users = db.all('SELECT id, username, display_name, role FROM users WHERE active = 1 ORDER BY display_name COLLATE NOCASE')
      .map((u) => ({ ...u, selected: s.user_ids.includes(u.id) }));
    return { ...st, user_ids: s.user_ids, users, show_minmax: !!db.getSetting('mobile_show_minmax', false),
      device_name: SY.deviceName(db), peer_set: !!(db.getSetting('sync_peer_url', '') && db.getSetting('sync_peer_key', '')) };
  };

  // ---------------- Login-Codes für das andere Gerät (über den Abgleich) ----------------
  // Das andere Gerät fragt mit dem Abgleich-Code nach Port und Schlüssel des Handy-Zugangs hier.
  router.get('/api/sync/remote/mobile', { auth: false }, ({ db, req }) => {
    SY.keyOk(db, req.headers['x-ek-sync']);
    const s = MO.settings(db);
    const st = control() ? control().status() : { running: false };
    return { name: SY.deviceName(db), enabled: !!s.enabled, running: !!st.running, port: st.port || s.port, key: s.key };
  });
  // Login-Adresse des anderen Geräts (Adresse aus dem Abgleich, Port/Schlüssel von dort)
  router.get('/api/mobile/admin/peer', { perm: 'users.manage' }, async ({ db }) => {
    const { buf } = await SY.peerRequest(db, 'GET', '/api/sync/remote/mobile', { timeout: 8000 });
    const r = JSON.parse(buf.toString('utf8'));
    if (!r.enabled || !r.running) throw new HttpError(409, `Auf „${r.name}“ ist „Einkauf per Handy“ ausgeschaltet. Dort unter Einstellungen → Handy-Zugang einschalten.`);
    const host = new URL(db.getSetting('sync_peer_url', '')).hostname;
    return { name: r.name, url: `https://${host}:${r.port}/m/#k=${r.key}` };
  });

  // ---------------- Einrichtung (Einstellungen → Handy-Zugang) ----------------
  router.get('/api/mobile/admin', { perm: 'users.manage' }, ({ db }) => adminState(db));

  router.put('/api/mobile/admin', { perm: 'users.manage' }, async ({ db, user, body }) => {
    if (body.enabled !== undefined) db.setSetting('mobile_enabled', v.bool(body.enabled));
    if (Array.isArray(body.user_ids)) {
      const ids = [...new Set(body.user_ids.map(Number).filter(Number.isInteger))];
      db.setSetting('mobile_user_ids', ids.filter((id) => db.get('SELECT id FROM users WHERE id = ?', id)));
    }
    if (body.show_minmax !== undefined) db.setSetting('mobile_show_minmax', v.bool(body.show_minmax));
    if (body.port !== undefined) db.setSetting('mobile_https_port', v.num(body.port, 'port', { required: true, min: 1024, max: 65535, label: 'Port' }));
    if (control()) await control().apply();
    audit(db, user, 'Handy-Zugang geändert', 'setting', null, { aktiv: MO.settings(db).enabled, konten: MO.settings(db).user_ids.length });
    return adminState(db);
  });

  router.post('/api/mobile/admin/reset-key', { perm: 'users.manage' }, ({ db, user }) => {
    db.setSetting('mobile_key', MO.newKey());
    db.run("DELETE FROM sessions WHERE kind = 'mobile'");
    audit(db, user, 'Handy-Zugang: neuer QR-Code', 'setting', null, null);
    return adminState(db);
  });

  // Mitarbeiter nur mit Namen anlegen (PIN wird zufällig gesetzt – für den Handy-Zugang nicht nötig)
  router.post('/api/mobile/admin/staff', { perm: 'users.manage' }, ({ db, user, body }) => {
    const name = v.str(body.name, 'name', { required: true, max: 80, label: 'Name' });
    const base = name.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '.').replace(/^\.|\.$/g, '') || 'mitarbeiter';
    let username = base;
    for (let i = 2; db.get('SELECT id FROM users WHERE username = ?', username); i++) username = `${base}${i}`;
    const t = new Date().toISOString();
    const id = Number(db.run("INSERT INTO users(username, display_name, role, pass_hash, permissions, active, created_at, updated_at) VALUES(?,?,'service',?,'[]',1,?,?)",
      username, name, A.hashPassword(require('node:crypto').randomBytes(12).toString('base64url')), t, t).lastInsertRowid);
    const s = MO.settings(db);
    db.setSetting('mobile_user_ids', [...s.user_ids, id]);
    audit(db, user, 'Benutzer angelegt', 'user', id, { benutzer: username, rolle: 'service', handy: true });
    return adminState(db);
  });

  // ---------------- Handy-Seite ----------------
  // Zertifizierungsstelle zum Installieren auf dem Handy (öffentlich – enthält keinen geheimen Schlüssel)
  router.get('/api/mobile/ca.mobileconfig', { auth: false }, ({ db }) => new RawResponse(
    Buffer.from(require('../services/tlscert').mobileconfig(MO.ca(db).cert, { name: db.getSetting('company_name', '') || 'EK-Service' })),
    'application/x-apple-aspen-config', 'EK-Service.mobileconfig'));
  router.get('/api/mobile/ca.crt', { auth: false }, ({ db }) => new RawResponse(
    new (require('node:crypto').X509Certificate)(MO.ca(db).cert).raw, 'application/x-x509-ca-cert', 'EK-Service-Zertifikat.crt'));

  router.get('/api/mobile/info', { auth: false }, ({ db, query }) => {
    if (!MO.keyOk(db, query.k)) throw new HttpError(403, 'Dieser Zugang ist nicht (mehr) gültig. Bitte den QR-Code neu scannen.');
    const s = MO.settings(db);
    const users = s.user_ids.length
      ? db.all(`SELECT id, display_name FROM users WHERE active = 1 AND id IN (${s.user_ids.map(() => '?').join(',')}) ORDER BY display_name COLLATE NOCASE`, ...s.user_ids)
      : [];
    return { company: db.getSetting('company_name', ''), users };
  });

  router.post('/api/mobile/login', { auth: false }, ({ db, body, req, setCookie }) => {
    if (!MO.keyOk(db, body.k)) throw new HttpError(403, 'Dieser Zugang ist nicht (mehr) gültig. Bitte den QR-Code neu scannen.');
    const id = Number(body.user_id);
    const s = MO.settings(db);
    const u = s.user_ids.includes(id) ? db.get('SELECT * FROM users WHERE id = ? AND active = 1', id) : null;
    if (!u) throw forbidden('Dieses Konto ist für das Handy nicht freigegeben.');
    const token = A.createSession(db, u.id, req.headers['user-agent'], 'mobile');
    db.run('UPDATE users SET last_login_at = ? WHERE id = ?', new Date().toISOString(), u.id);
    setCookie(token, 60 * 60 * 24 * 30);
    audit(db, u, 'Anmeldung (Handy)', 'user', u.id, require('../services/device').of(db, req, body.device));
    return { user: { id: u.id, display_name: u.display_name } };
  });

  router.post('/api/mobile/logout', { auth: false }, ({ db, token, setCookie }) => {
    if (token) db.run("DELETE FROM sessions WHERE token = ? AND kind = 'mobile'", token);
    setCookie('', 0);
    return { ok: true };
  });

  // ---------------- Handy mit einer Liste am PC koppeln ----------------
  // Kopplungs-Codes leben nur im Speicher (15 Minuten gültig, mehrere Handys pro Code möglich).
  const pairs = new Map();
  const PAIR_MS = 15 * 60 * 1000;
  const prune = () => { const now = Date.now(); for (const [k, x] of pairs) if (x.exp < now) pairs.delete(k); };
  const LINKABLE = ['draft', 'ready'];
  const linkedPhones = (db, listId) => db.all("SELECT user_agent, created_at, last_seen_at FROM sessions WHERE kind = 'mobile' AND list_id = ? AND expires_at > ? ORDER BY created_at", listId, new Date().toISOString())
    .map((r) => ({ device: deviceName(r.user_agent), since: r.created_at, last_seen: r.last_seen_at }));
  const deviceName = (ua) => {
    const s = String(ua || '');
    const m = /Android[^;)]*;\s*([^;)]+?)(?:\s+Build|\))/.exec(s);
    if (/iPhone/.test(s)) return 'iPhone';
    if (/iPad/.test(s)) return 'iPad';
    if (m && !/^(K|wv)$/.test(m[1].trim())) return m[1].trim();
    return /Android/.test(s) ? 'Android-Handy' : 'Handy';
  };

  router.post('/api/mobile/link', { perm: 'list.create' }, async ({ db, user, body }) => {
    const listId = v.id(body.list_id, 'list_id', { required: true, label: 'Liste' });
    const list = db.get('SELECT id, number, status FROM purchase_lists WHERE id = ?', listId);
    if (!list) throw notFound('Einkaufsliste nicht gefunden.');
    if (!LINKABLE.includes(list.status)) throw unprocessable(`Liste ${list.number} ist nicht mehr offen – Handy verbinden geht nur bei Entwurf oder fertigen Listen.`);
    if (!control()) throw unprocessable('Der Handy-Zugang ist in dieser Umgebung nicht verfügbar.');
    const st = await control().ensure();
    if (!st.running) throw unprocessable(st.error || 'Der Zugang im WLAN konnte nicht gestartet werden.');
    prune();
    const token = require('node:crypto').randomBytes(18).toString('base64url');
    pairs.set(token, { list_id: listId, user_id: user.id, exp: Date.now() + PAIR_MS });
    audit(db, user, 'Handy-Kopplung gestartet', 'list', listId, { liste: list.number });
    return { token, urls: control().bases().map((b) => `${b}/m/#p=${token}`), expires_in: PAIR_MS / 1000, phones: linkedPhones(db, listId) };
  });

  // PC fragt regelmäßig: verbundene Handys und Stand der Liste
  router.get('/api/mobile/link/:listId/status', { perm: 'list.create' }, ({ db, params }) => {
    const listId = Number(params.listId);
    const list = db.get('SELECT id, updated_at FROM purchase_lists WHERE id = ?', listId);
    if (!list) throw notFound('Einkaufsliste nicht gefunden.');
    const items = db.all(`SELECT pi.qty, pi.updated_at, COALESCE(a.name, pi.free_name) AS name, u.name AS unit_name, u.plural AS unit_plural, a.units_per_order, ou.name AS order_unit_name, ou.plural AS order_unit_plural
      FROM purchase_items pi LEFT JOIN articles a ON a.id = pi.article_id LEFT JOIN units u ON u.id = a.unit_id LEFT JOIN units ou ON ou.id = a.order_unit_id
      WHERE pi.list_id = ? ORDER BY pi.updated_at DESC, pi.id DESC`, listId);
    return { phones: linkedPhones(db, listId), positions: items.length, rev: `${list.updated_at}|${items.length}`, recent: items.slice(0, 8) };
  });

  router.delete('/api/mobile/link/:listId', { perm: 'list.create' }, ({ db, user, params }) => {
    const listId = Number(params.listId);
    for (const [k, x] of pairs) if (x.list_id === listId) pairs.delete(k);
    const n = db.run("DELETE FROM sessions WHERE kind = 'mobile' AND list_id = ?", listId).changes;
    if (n) audit(db, user, 'Handy-Kopplung getrennt', 'list', listId, { handys: n });
    return { ok: true, removed: n };
  });

  // Handy: Kopplungs-Code aus dem QR-Code einlösen → angemeldet als die Person am PC, nur für diese Liste
  router.post('/api/mobile/pair', { auth: false }, ({ db, body, req, setCookie }) => {
    prune();
    const x = pairs.get(String(body.p || ''));
    if (!x) throw new HttpError(403, 'Dieser QR-Code ist abgelaufen. Bitte am PC „Handy verbinden“ neu öffnen und nochmal scannen.');
    const list = db.get('SELECT id, number, status FROM purchase_lists WHERE id = ?', x.list_id);
    if (!list || !LINKABLE.includes(list.status)) throw new HttpError(403, 'Diese Einkaufsliste ist nicht mehr offen.');
    const u = db.get('SELECT * FROM users WHERE id = ? AND active = 1', x.user_id);
    if (!u) throw forbidden('Das Konto am PC ist nicht mehr aktiv.');
    const token = A.createSession(db, u.id, req.headers['user-agent'], 'mobile');
    db.run('UPDATE sessions SET list_id = ? WHERE token = ?', list.id, token);
    setCookie(token, 60 * 60 * 12);
    L.logEvent(db, list.id, u, 'Handy verbunden', { geraet: deviceName(req.headers['user-agent']) });
    return { user: { id: u.id, display_name: u.display_name }, list: { id: list.id, number: list.number } };
  });

  /** Handy-Sitzung prüfen: Zugang aktiv und Konto weiterhin freigegeben (bzw. gekoppelte Liste noch offen). */
  const guard = (db, user) => {
    if (user.session_kind !== 'mobile') return;
    if (user.session_list_id) {
      const l = db.get('SELECT status FROM purchase_lists WHERE id = ?', user.session_list_id);
      if (!l || !LINKABLE.includes(l.status)) throw new HttpError(401, 'Die Liste am PC ist nicht mehr offen – Verbindung beendet.');
      return;
    }
    const s = MO.settings(db);
    if (!s.enabled || !s.user_ids.includes(user.id)) throw new HttpError(401, 'Der Handy-Zugang wurde geändert. Bitte neu anmelden.');
  };

  router.get('/api/mobile/me', { auth: true }, ({ db, user }) => {
    guard(db, user);
    const printer = db.get('SELECT id FROM printers WHERE active = 1 LIMIT 1');
    const link = user.session_list_id ? db.get('SELECT id, number, title FROM purchase_lists WHERE id = ?', user.session_list_id) : null;
    return { user: { id: user.id, display_name: user.display_name }, company: db.getSetting('company_name', ''), can_print: !!printer, link, show_minmax: !!db.getSetting('mobile_show_minmax', false),
      refill: RF.items(db).length > 0 };
  });

  // ---- Nachfüllen (Housekeeping): Liste der Nachfüll-Artikel, anfordern, eigene offene Wünsche ----
  router.get('/api/mobile/refill', { auth: true }, ({ db, user }) => {
    guard(db, user);
    const items = RF.items(db).map((r) => ({ id: r.id, name: r.name, location: r.location || '', open_qty: r.open_qty }));
    const { open, done } = RF.list(db, { days: 2, userId: user.id });
    const slim = (r) => ({ id: r.id, name: r.name, qty: r.qty, note: r.note, status: r.status, at: r.done_at || r.requested_at });
    return { items, mine: [...open.map(slim), ...done.map(slim)].slice(0, 10) };
  });
  router.post('/api/mobile/refill', { auth: true }, ({ db, user, body }) => {
    guard(db, user);
    return RF.request(db, user, { article_id: v.id(body.article_id, 'article_id', { required: true, label: 'Artikel' }), qty: body.qty,
      note: v.optStr(body.note, 'note', { max: 300, label: 'Hinweis' }), via: 'mobile' });
  });

  // ---- gekoppelt: direkt in die Liste am PC schreiben ----
  const linked = (db, user) => {
    guard(db, user);
    if (!user.session_list_id) throw unprocessable('Dieses Handy ist mit keiner Liste am PC verbunden.');
    return user.session_list_id;
  };
  const linkItems = (db, listId) => db.all(`SELECT pi.article_id AS id, a.name, pi.qty, pi.variant_id AS vid, pi.variant_label AS vlabel, u.name AS unit, u.plural AS unit_plural, ou.name AS order_unit, ou.plural AS order_unit_plural,
      a.units_per_order AS upo, l.name AS location, CASE WHEN a.max_stock > 0 THEN a.max_stock END AS max
    FROM purchase_items pi JOIN articles a ON a.id = pi.article_id LEFT JOIN units u ON u.id = a.unit_id LEFT JOIN units ou ON ou.id = a.order_unit_id LEFT JOIN locations l ON l.id = a.location_id
    WHERE pi.list_id = ? ORDER BY pi.updated_at DESC, pi.id DESC`, listId)
    .map((r) => (Number(r.upo) > 1 && r.order_unit ? r : { ...r, order_unit: null, order_unit_plural: null, upo: 1 }));

  router.get('/api/mobile/link/items', { auth: true }, ({ db, user }) => {
    const listId = linked(db, user);
    const l = db.get('SELECT id, number, title FROM purchase_lists WHERE id = ?', listId);
    return { list: l, items: linkItems(db, listId) };
  });

  router.post('/api/mobile/link/set', { auth: true }, ({ db, user, perms, body }) => {
    const listId = linked(db, user);
    const articleId = v.id(body.article_id, 'article_id', { required: true, label: 'Artikel' });
    const qty = v.num(body.qty, 'qty', { required: true, min: 0, max: 1e6, label: 'Menge' });
    const can = (p) => p === 'list.exceed_max' || perms.includes(p);
    if (qty === 0) {
      const it = db.get('SELECT id FROM purchase_items WHERE list_id = ? AND article_id = ?', listId, articleId);
      if (it) L.removeItem(db, user, can, listId, it.id);
    } else L.upsertItem(db, user, can, listId, articleId, { qty, mode: 'set', source: 'mobile', variant_id: body.variant_id === undefined ? undefined : Number(body.variant_id) || 0 });
    return { items: linkItems(db, listId) };
  });

  router.post('/api/mobile/link/end', { auth: true }, ({ db, user, token, setCookie }) => {
    const listId = user.session_list_id;
    db.run("DELETE FROM sessions WHERE token = ? AND kind = 'mobile'", token);
    setCookie('', 0);
    if (listId) L.logEvent(db, listId, user, 'Handy-Einkauf beendet', null);
    return { ok: true };
  });

  const articleInfo = (db, id, ownListId = null) => {
    const a = db.get(`SELECT a.*, u.name AS unit_name, u.plural AS unit_plural, ou.name AS order_unit_name, ou.plural AS order_unit_plural, l.name AS location_name
      FROM articles a LEFT JOIN units u ON u.id = a.unit_id LEFT JOIN units ou ON ou.id = a.order_unit_id LEFT JOIN locations l ON l.id = a.location_id
      WHERE a.id = ?`, id);
    if (!a) throw notFound('Artikel nicht gefunden.');
    const open = S.openQuantities(db, { department: a.department, articleId: a.id }).get(a.id);
    // gekoppelt: die Menge auf der eigenen Liste zählt nicht als „schon bestellt“
    const own = ownListId ? (db.get('SELECT SUM(qty) AS q FROM purchase_items WHERE list_id = ? AND article_id = ?', ownListId, a.id).q || 0) : 0;
    const onOrder = Math.max(0, (open ? open.qty : 0) - own);
    const ev = S.evaluate(a, onOrder, Number(db.getSetting('check_valid_days', 7)) || 7);
    const upo = Number(a.units_per_order) || 1;
    return {
      id: a.id, name: a.name, article_no: a.article_no, price_net: a.price_net, active: !!a.active && !a.archived,
      unit: a.unit_name || '', unit_plural: a.unit_plural || a.unit_name || '',
      order_unit: upo > 1 && a.order_unit_name ? a.order_unit_name : null, order_unit_plural: upo > 1 ? (a.order_unit_plural || a.order_unit_name) : null,
      units_per_order: upo, location: a.location_name || '',
      min: a.max_stock > 0 ? a.min_stock : null, max: a.max_stock > 0 ? a.max_stock : null,
      stock: a.current_stock, stock_checked_at: a.stock_checked_at, on_order: round3(onOrder),
      suggested: ev.recommended, refill: RF.isItem(db, a.id),
      ...(() => { const z = VA.sizes(db, a.id, a); return z.sizes.length > 1 ? { sizes: z.sizes, size_rule: z.rule, size_pick: z.pick, size_cheapest: z.cheapest } : {}; })(),
    };
  };

  router.get('/api/mobile/lookup', { auth: true }, ({ db, user, query }) => {
    guard(db, user);
    const r = C.lookup(db, String(query.code || '').slice(0, 200));
    const info = articleInfo(db, r.article.id, user.session_list_id);
    if (!info.active) throw unprocessable(`„${info.name}“ ist inaktiv und kann nicht bestellt werden.`);
    return info;
  });

  router.get('/api/mobile/article/:id', { auth: true }, ({ db, user, params }) => {
    guard(db, user);
    return articleInfo(db, Number(params.id), user.session_list_id);
  });

  router.get('/api/mobile/search', { auth: true }, ({ db, user, query }) => {
    guard(db, user);
    const q = String(query.q || '').trim().slice(0, 60);
    if (q.length < 2) return [];
    const like = `%${q.replace(/[%_]/g, '')}%`;
    return db.all(`SELECT a.id FROM articles a WHERE a.active = 1 AND a.archived = 0 AND a.department = 'service' AND (a.name LIKE ? OR a.article_no LIKE ?)
      ORDER BY (a.name LIKE ?) DESC, a.name COLLATE NOCASE LIMIT 20`, like, like, `${q.replace(/[%_]/g, '')}%`).map((r) => articleInfo(db, r.id, user.session_list_id));
  });

  router.post('/api/mobile/submit', { auth: true }, ({ db, user, body, perms }) => {
    guard(db, user);
    if (!Array.isArray(body.items) || !body.items.length) throw unprocessable('Der Warenkorb ist leer.');
    if (body.items.length > 500) throw unprocessable('Zu viele Positionen.');
    const note = v.optStr(body.note, 'note', { max: 1000, label: 'Hinweis' });
    // Mehr als MAX ist vom Handy aus erlaubt (wird angezeigt) – entscheidet der Einkauf
    const can = (p) => p === 'list.exceed_max' || perms.includes(p);
    const day = new Date().toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
    const id = db.transaction(() => {
      const listId = L.createList(db, user, { title: `Handy: ${user.display_name} ${day}`, note });
      for (const it of body.items) {
        const articleId = v.id(it.article_id, 'article_id', { required: true, label: 'Artikel' });
        const qty = v.num(it.qty, 'qty', { required: true, min: 0.001, max: 1e6, label: 'Menge' });
        L.upsertItem(db, user, can, listId, articleId, { qty, mode: 'add', source: 'mobile', variant_id: it.variant_id === undefined ? undefined : Number(it.variant_id) || 0 });
      }
      L.changeStatus(db, user, () => true, listId, 'ready');
      L.logEvent(db, listId, user, 'Vom Handy abgeschickt', { positionen: body.items.length });
      return listId;
    });
    const list = L.loadList(db, id);
    return { id, number: list.number, positions: list.items.length };
  });

  router.get('/api/mobile/recent', { auth: true }, ({ db, user }) => {
    guard(db, user);
    return db.all(`SELECT pl.id, pl.number, pl.title, pl.status, pl.created_at, (SELECT COUNT(*) FROM purchase_items pi WHERE pi.list_id = pl.id) AS positions
      FROM purchase_lists pl WHERE pl.created_by = ? ORDER BY pl.id DESC LIMIT 5`, user.id).map((r) => ({ ...r, status_label: L.STATUS_LABELS[r.status] }));
  });

  router.post('/api/mobile/print/:id', { auth: true }, async ({ db, user, params }) => {
    guard(db, user);
    const list = db.get('SELECT id, created_by FROM purchase_lists WHERE id = ?', Number(params.id));
    if (!list || list.created_by !== user.id) throw notFound('Liste nicht gefunden.');
    const r = await P.printList(db, user, list.id, { groupBy: 'location' });
    const failed = r.results.filter((x) => x.status === 'error');
    if (failed.length) throw unprocessable(`Drucken fehlgeschlagen: ${failed[0].error || 'Drucker nicht erreichbar'}`);
    return { ok: true };
  });
};
