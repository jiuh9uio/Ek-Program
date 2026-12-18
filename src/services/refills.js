'use strict';
/**
 * Nachfüllen (Housekeeping): z. B. Sprühflasche Sanitärreiniger leer → am Handy „Nachfüllen anfordern“.
 * Wer nachfüllt, hakt den Wunsch am PC ab; ist eine Quelle (Konzentrat) mit „Nachfüllungen je Einheit“
 * hinterlegt und deren Bestand gezählt, wird der Verbrauch dort abgebucht.
 */
const { unprocessable, notFound } = require('../http/core');
const { audit } = require('./audit');

const round3 = (n) => Math.round(n * 1000) / 1000;
const nowIso = () => new Date().toISOString();

const ITEM_SQL = `SELECT ri.article_id AS id, a.name, l.name AS location, u.name AS unit, u.plural AS unit_plural,
    ri.source_id, s.name AS source_name, s.current_stock AS source_stock, su.name AS source_unit, su.plural AS source_unit_plural, ri.per_source,
    (SELECT COALESCE(SUM(qty), 0) FROM refill_requests r WHERE r.article_id = ri.article_id AND r.status = 'open') AS open_qty
  FROM refill_items ri JOIN articles a ON a.id = ri.article_id
  LEFT JOIN locations l ON l.id = a.location_id LEFT JOIN units u ON u.id = a.unit_id
  LEFT JOIN articles s ON s.id = ri.source_id LEFT JOIN units su ON su.id = s.unit_id`;

/** Wie viele Nachfüllungen reicht die Quelle noch (nur wenn gezählt und Verhältnis bekannt). */
const reach = (r) => (r.source_id && r.per_source && r.source_stock !== null && r.source_stock !== undefined ? Math.floor(r.source_stock * r.per_source + 1e-9) : null);

function items(db) {
  return db.all(`${ITEM_SQL} WHERE a.archived = 0 AND a.active = 1 ORDER BY l.sort_order, l.name, a.name COLLATE NOCASE`)
    .map((r) => ({ ...r, reach: reach(r) }));
}

function isItem(db, articleId) { return !!db.get('SELECT 1 AS x FROM refill_items WHERE article_id = ?', articleId); }

function setItem(db, user, articleId, { source_id = null, per_source = null } = {}) {
  const a = db.get('SELECT id, name FROM articles WHERE id = ?', articleId);
  if (!a) throw notFound('Artikel nicht gefunden.');
  const src = source_id ? db.get('SELECT id, name FROM articles WHERE id = ?', source_id) : null;
  if (source_id && !src) throw unprocessable('Quelle (Konzentrat): Artikel nicht gefunden.');
  if (src && src.id === a.id) throw unprocessable('Ein Artikel kann nicht aus sich selbst nachgefüllt werden.');
  const per = per_source === null || per_source === undefined || per_source === '' ? null : Number(String(per_source).replace(',', '.'));
  if (per !== null && !(per > 0 && per <= 1e5)) throw unprocessable('Nachfüllungen je Einheit: bitte eine Zahl größer 0 angeben.');
  db.run(`INSERT INTO refill_items(article_id, source_id, per_source, created_at) VALUES(?,?,?,?)
    ON CONFLICT(article_id) DO UPDATE SET source_id = excluded.source_id, per_source = excluded.per_source`, a.id, src ? src.id : null, src ? per : null, nowIso());
  audit(db, user, 'Nachfüll-Artikel eingerichtet', 'article', a.id, { name: a.name, quelle: src ? src.name : null, je_einheit: per });
  return items(db).find((r) => r.id === a.id) || null;
}

function removeItem(db, user, articleId) {
  const a = db.get('SELECT ri.article_id, a.name FROM refill_items ri JOIN articles a ON a.id = ri.article_id WHERE ri.article_id = ?', articleId);
  if (!a) throw notFound('Nicht als Nachfüll-Artikel eingerichtet.');
  db.run('DELETE FROM refill_items WHERE article_id = ?', articleId);
  audit(db, user, 'Nachfüll-Artikel entfernt', 'article', articleId, { name: a.name });
  return { ok: true };
}

/** Nachfüllen anfordern. Gibt es schon einen offenen Wunsch für den Artikel, wird die Menge dazugezählt. */
function request(db, user, { article_id, qty = 1, note = null, via = 'pc' }) {
  const id = Number(article_id);
  if (!isItem(db, id)) throw unprocessable('Für diesen Artikel ist kein Nachfüllen eingerichtet.');
  const q = round3(Number(String(qty ?? 1).replace(',', '.')));
  if (!(q > 0 && q <= 1000)) throw unprocessable('Menge: bitte eine Zahl zwischen 1 und 1000.');
  const n = note ? String(note).trim().slice(0, 300) : '';
  const a = db.get('SELECT name FROM articles WHERE id = ?', id);
  const t = nowIso();
  return db.transaction(() => {
    const open = db.get("SELECT id, qty, note FROM refill_requests WHERE article_id = ? AND status = 'open' ORDER BY id LIMIT 1", id);
    let rid;
    if (open) {
      const notes = [open.note, n].filter(Boolean);
      db.run('UPDATE refill_requests SET qty = ?, note = ? WHERE id = ?', round3(open.qty + q), [...new Set(notes)].join(' · ').slice(0, 600) || null, open.id);
      rid = open.id;
    } else {
      rid = Number(db.run('INSERT INTO refill_requests(article_id, qty, note, requested_by, requested_at) VALUES(?,?,?,?,?)', id, q, n || null, user ? user.id : null, t).lastInsertRowid);
    }
    audit(db, user, via === 'mobile' ? 'Handy: Nachfüllen angefordert' : 'Nachfüllen angefordert', 'article', id, { name: a.name, menge: q, hinweis: n || null });
    return { id: rid, merged: !!open, name: a.name };
  });
}

const REQ_SQL = `SELECT r.*, a.name, l.name AS location, u.name AS unit, u.plural AS unit_plural,
    ub.display_name AS requested_by_name, ud.display_name AS done_by_name,
    ri.source_id, s.name AS source_name, s.current_stock AS source_stock, su.name AS source_unit, su.plural AS source_unit_plural, ri.per_source
  FROM refill_requests r JOIN articles a ON a.id = r.article_id
  LEFT JOIN locations l ON l.id = a.location_id LEFT JOIN units u ON u.id = a.unit_id
  LEFT JOIN users ub ON ub.id = r.requested_by LEFT JOIN users ud ON ud.id = r.done_by
  LEFT JOIN refill_items ri ON ri.article_id = r.article_id
  LEFT JOIN articles s ON s.id = ri.source_id LEFT JOIN units su ON su.id = s.unit_id`;

function list(db, { days = 14, userId = null } = {}) {
  const since = new Date(Date.now() - days * 86400000).toISOString();
  const mine = userId ? ' AND r.requested_by = ?' : '';
  const args = userId ? [userId] : [];
  const open = db.all(`${REQ_SQL} WHERE r.status = 'open'${mine} ORDER BY r.requested_at`, ...args).map((r) => ({ ...r, reach: reach(r) }));
  const done = db.all(`${REQ_SQL} WHERE r.status <> 'open' AND COALESCE(r.done_at, r.requested_at) >= ?${mine} ORDER BY COALESCE(r.done_at, r.requested_at) DESC LIMIT 30`, since, ...args);
  return { open, done };
}

function openCount(db) { return db.get("SELECT COUNT(*) AS n FROM refill_requests WHERE status = 'open'").n; }

/** Erledigt: optional mit tatsächlicher Menge; bucht den Verbrauch an der Quelle ab (falls gezählt). */
function done(db, user, id, { qty = null } = {}) {
  return db.transaction(() => {
    const r = db.get(`${REQ_SQL} WHERE r.id = ?`, Number(id));
    if (!r) throw notFound('Nachfüll-Wunsch nicht gefunden.');
    if (r.status !== 'open') throw unprocessable('Dieser Wunsch ist schon erledigt.');
    const q = qty === null || qty === undefined || qty === '' ? r.qty : round3(Number(String(qty).replace(',', '.')));
    if (!(q > 0 && q <= 1000)) throw unprocessable('Menge: bitte eine Zahl größer 0.');
    const t = nowIso();
    let used = null; let after = null;
    if (r.source_id && r.per_source) {
      used = round3(q / r.per_source);
      if (r.source_stock !== null && r.source_stock !== undefined) {
        after = round3(Math.max(0, r.source_stock - used));
        db.run('UPDATE articles SET current_stock = ?, updated_at = ? WHERE id = ?', after, t, r.source_id);
        db.run(`INSERT INTO stock_movements(article_id, at, user_id, type, qty_before, qty_after, delta, note) VALUES(?,?,?,'correction',?,?,?,?)`,
          r.source_id, t, user ? user.id : null, r.source_stock, after, round3(after - r.source_stock), `Nachgefüllt: ${q} × ${r.name}`);
      }
    }
    db.run("UPDATE refill_requests SET status = 'done', qty = ?, done_by = ?, done_at = ?, source_used = ? WHERE id = ?", q, user ? user.id : null, t, used, r.id);
    audit(db, user, 'Nachgefüllt', 'article', r.article_id, { name: r.name, menge: q, quelle: r.source_name || null, verbrauch: used });
    return { ok: true, name: r.name, qty: q, source_name: r.source_name, used, source_after: after };
  });
}

function cancel(db, user, id) {
  const r = db.get("SELECT r.id, r.article_id, a.name FROM refill_requests r JOIN articles a ON a.id = r.article_id WHERE r.id = ? AND r.status = 'open'", Number(id));
  if (!r) throw notFound('Offener Nachfüll-Wunsch nicht gefunden.');
  db.run("UPDATE refill_requests SET status = 'cancelled', done_by = ?, done_at = ? WHERE id = ?", user ? user.id : null, nowIso(), r.id);
  audit(db, user, 'Nachfüll-Wunsch verworfen', 'article', r.article_id, { name: r.name });
  return { ok: true };
}

module.exports = { items, isItem, setItem, removeItem, request, list, openCount, done, cancel };
