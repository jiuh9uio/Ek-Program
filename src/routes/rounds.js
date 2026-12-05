'use strict';
/** Feste Einkaufsrunden (z. B. „Service“, „Bar“): gespeicherte Auswahl von Lieferanten, Lagerorten, Kategorien. */
const { notFound, unprocessable, forbidden } = require('../http/core');
const v = require('../http/validate');
const { audit } = require('../services/audit');
const C = require('../services/counts');

const ids = (x) => (Array.isArray(x) ? [...new Set(x.map(Number).filter((n) => Number.isInteger(n) && n > 0))] : []);
const row = (r) => ({ ...r, supplier_ids: JSON.parse(r.supplier_ids), location_ids: JSON.parse(r.location_ids), category_ids: JSON.parse(r.category_ids), only_due: !!r.only_due, only_minmax: !!r.only_minmax });

function input(body) {
  return {
    name: v.str(body.name, 'name', { required: true, max: 60, label: 'Name' }),
    supplier_ids: JSON.stringify(ids(body.supplier_ids)),
    location_ids: JSON.stringify(ids(body.location_ids)),
    category_ids: JSON.stringify(ids(body.category_ids)),
    only_due: v.bool(body.only_due) ? 1 : 0,
    only_minmax: body.only_minmax === undefined ? 1 : (v.bool(body.only_minmax) ? 1 : 0),
  };
}

module.exports = function register(router) {
  router.get('/api/rounds', {}, ({ db }) => db.all("SELECT * FROM purchase_rounds WHERE department = 'service' ORDER BY sort_order, name COLLATE NOCASE").map(row));

  router.post('/api/rounds', { perm: 'list.create' }, ({ db, user, body }) => {
    const r = input(body);
    if (db.get("SELECT id FROM purchase_rounds WHERE department = 'service' AND name = ?", r.name)) throw unprocessable(`Eine Runde „${r.name}“ gibt es schon.`);
    const id = Number(db.run('INSERT INTO purchase_rounds(name, supplier_ids, location_ids, category_ids, only_due, only_minmax, sort_order, created_at) VALUES(?,?,?,?,?,?,(SELECT COALESCE(MAX(sort_order),0)+1 FROM purchase_rounds),?)',
      r.name, r.supplier_ids, r.location_ids, r.category_ids, r.only_due, r.only_minmax, new Date().toISOString()).lastInsertRowid);
    audit(db, user, 'Einkaufsrunde angelegt', 'round', id, { name: r.name });
    return row(db.get('SELECT * FROM purchase_rounds WHERE id = ?', id));
  });

  router.put('/api/rounds/:id', { perm: 'list.create' }, ({ db, user, body, params }) => {
    const before = db.get('SELECT * FROM purchase_rounds WHERE id = ?', params.id);
    if (!before) throw notFound('Runde nicht gefunden.');
    const r = input({ ...row(before), ...body });
    db.run('UPDATE purchase_rounds SET name = ?, supplier_ids = ?, location_ids = ?, category_ids = ?, only_due = ?, only_minmax = ? WHERE id = ?',
      r.name, r.supplier_ids, r.location_ids, r.category_ids, r.only_due, r.only_minmax, before.id);
    audit(db, user, 'Einkaufsrunde geändert', 'round', before.id, { name: r.name });
    return row(db.get('SELECT * FROM purchase_rounds WHERE id = ?', before.id));
  });

  router.delete('/api/rounds/:id', { perm: 'list.create' }, ({ db, user, params }) => {
    const r = db.get('SELECT * FROM purchase_rounds WHERE id = ?', params.id);
    if (!r) throw notFound('Runde nicht gefunden.');
    db.run('DELETE FROM purchase_rounds WHERE id = ?', r.id);
    audit(db, user, 'Einkaufsrunde gelöscht', 'round', r.id, { name: r.name });
    return { ok: true };
  });

  // Runde starten = Zählung mit den gespeicherten Einstellungen
  router.post('/api/rounds/:id/start', { perm: 'list.create' }, ({ db, user, params, can }) => {
    if (!can('stock.count')) throw forbidden('Keine Berechtigung für Bestandskontrollen.');
    const r = db.get('SELECT * FROM purchase_rounds WHERE id = ?', params.id);
    if (!r) throw notFound('Runde nicht gefunden.');
    const x = row(r);
    const d = new Date();
    return C.loadCount(db, C.createCount(db, user, { title: `${x.name} ${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`, supplier_ids: x.supplier_ids, location_ids: x.location_ids, category_ids: x.category_ids, only_due: x.only_due, only_minmax: x.only_minmax }));
  });
};
