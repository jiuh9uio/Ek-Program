'use strict';
/** Handy-Zugang: Einrichtung (Einstellungen) und die Schnittstelle der Handy-Seite /m/. */
const { HttpError, unprocessable, notFound, forbidden } = require('../http/core');
const v = require('../http/validate');
const A = require('../auth');
const { audit } = require('../services/audit');
const L = require('../services/lists');
const C = require('../services/codes');
const P = require('../services/printing');
const S = require('../services/stock');
const MO = require('../services/mobile');

const round3 = (n) => Math.round(n * 1000) / 1000;

module.exports = function register(router, { runtime = {} } = {}) {
  const control = () => runtime.mobile || null;
  const adminState = (db) => {
    const s = MO.settings(db);
    const st = control() ? control().status() : { enabled: s.enabled, running: false, urls: [], addresses: MO.lanAddresses().map((a) => a.address), port: s.port, error: null, lan_served: false };
    const users = db.all('SELECT id, username, display_name, role FROM users WHERE active = 1 ORDER BY display_name COLLATE NOCASE')
      .map((u) => ({ ...u, selected: s.user_ids.includes(u.id) }));
    return { ...st, user_ids: s.user_ids, users };
  };

  // ---------------- Einrichtung (Einstellungen → Handy-Zugang) ----------------
  router.get('/api/mobile/admin', { perm: 'users.manage' }, ({ db }) => adminState(db));

  router.put('/api/mobile/admin', { perm: 'users.manage' }, async ({ db, user, body }) => {
    if (body.enabled !== undefined) db.setSetting('mobile_enabled', v.bool(body.enabled));
    if (Array.isArray(body.user_ids)) {
      const ids = [...new Set(body.user_ids.map(Number).filter(Number.isInteger))];
      db.setSetting('mobile_user_ids', ids.filter((id) => db.get('SELECT id FROM users WHERE id = ?', id)));
    }
    if (body.port !== undefined) db.setSetting('mobile_port', v.num(body.port, 'port', { required: true, min: 1024, max: 65535, label: 'Port' }));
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
    audit(db, u, 'Anmeldung (Handy)', 'user', u.id);
    return { user: { id: u.id, display_name: u.display_name } };
  });

  router.post('/api/mobile/logout', { auth: false }, ({ db, token, setCookie }) => {
    if (token) db.run("DELETE FROM sessions WHERE token = ? AND kind = 'mobile'", token);
    setCookie('', 0);
    return { ok: true };
  });

  /** Handy-Sitzung prüfen: Zugang aktiv und Konto weiterhin freigegeben. */
  const guard = (db, user) => {
    if (user.session_kind !== 'mobile') return;
    const s = MO.settings(db);
    if (!s.enabled || !s.user_ids.includes(user.id)) throw new HttpError(401, 'Der Handy-Zugang wurde geändert. Bitte neu anmelden.');
  };

  router.get('/api/mobile/me', { auth: true }, ({ db, user }) => {
    guard(db, user);
    const printer = db.get('SELECT id FROM printers WHERE active = 1 LIMIT 1');
    return { user: { id: user.id, display_name: user.display_name }, company: db.getSetting('company_name', ''), can_print: !!printer };
  });

  const articleInfo = (db, id) => {
    const a = db.get(`SELECT a.*, u.name AS unit_name, u.plural AS unit_plural, ou.name AS order_unit_name, ou.plural AS order_unit_plural, l.name AS location_name
      FROM articles a LEFT JOIN units u ON u.id = a.unit_id LEFT JOIN units ou ON ou.id = a.order_unit_id LEFT JOIN locations l ON l.id = a.location_id
      WHERE a.id = ?`, id);
    if (!a) throw notFound('Artikel nicht gefunden.');
    const open = S.openQuantities(db, { department: a.department, articleId: a.id }).get(a.id);
    const onOrder = open ? open.qty : 0;
    const ev = S.evaluate(a, onOrder, Number(db.getSetting('check_valid_days', 7)) || 7);
    const upo = Number(a.units_per_order) || 1;
    return {
      id: a.id, name: a.name, article_no: a.article_no, active: !!a.active && !a.archived,
      unit: a.unit_name || '', unit_plural: a.unit_plural || a.unit_name || '',
      order_unit: upo > 1 && a.order_unit_name ? a.order_unit_name : null, order_unit_plural: upo > 1 ? (a.order_unit_plural || a.order_unit_name) : null,
      units_per_order: upo, location: a.location_name || '',
      min: a.max_stock > 0 ? a.min_stock : null, max: a.max_stock > 0 ? a.max_stock : null,
      stock: a.current_stock, stock_checked_at: a.stock_checked_at, on_order: round3(onOrder),
      suggested: ev.recommended,
    };
  };

  router.get('/api/mobile/lookup', { auth: true }, ({ db, user, query }) => {
    guard(db, user);
    const r = C.lookup(db, String(query.code || '').slice(0, 200));
    const info = articleInfo(db, r.article.id);
    if (!info.active) throw unprocessable(`„${info.name}“ ist inaktiv und kann nicht bestellt werden.`);
    return info;
  });

  router.get('/api/mobile/article/:id', { auth: true }, ({ db, user, params }) => {
    guard(db, user);
    return articleInfo(db, Number(params.id));
  });

  router.get('/api/mobile/search', { auth: true }, ({ db, user, query }) => {
    guard(db, user);
    const q = String(query.q || '').trim().slice(0, 60);
    if (q.length < 2) return [];
    const like = `%${q.replace(/[%_]/g, '')}%`;
    return db.all(`SELECT a.id FROM articles a WHERE a.active = 1 AND a.archived = 0 AND a.department = 'service' AND (a.name LIKE ? OR a.article_no LIKE ?)
      ORDER BY (a.name LIKE ?) DESC, a.name COLLATE NOCASE LIMIT 20`, like, like, `${q.replace(/[%_]/g, '')}%`).map((r) => articleInfo(db, r.id));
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
        L.upsertItem(db, user, can, listId, articleId, { qty, mode: 'add', source: 'mobile' });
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
