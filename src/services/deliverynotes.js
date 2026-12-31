'use strict';
/**
 * Lieferscheine – ein einfaches Formular, z. B. für Bierfässer: wie viele neue Fässer kamen,
 * wie viel Leergut ging zurück. Positionen sind Artikel oder eigene Posten. Bucht keinen Bestand.
 */
const { notFound, unprocessable } = require('../http/core');
const { audit } = require('./audit');
const receipt = require('../print/receipt');

const round3 = (n) => Math.round(n * 1000) / 1000;
const pad = (n) => String(n).padStart(2, '0');
const today = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function sums(items) {
  return { qty_in: round3(items.reduce((t, i) => t + i.qty_in, 0)), qty_out: round3(items.reduce((t, i) => t + i.qty_out, 0)) };
}

function list(db, { limit = 200 } = {}) {
  const rows = db.all(`SELECT dn.id, dn.number, dn.date, dn.supplier_id, COALESCE(s.name, dn.supplier_name) AS supplier_name, dn.note, dn.created_at, dn.updated_at,
      u.display_name AS created_by_name,
      (SELECT COUNT(*) FROM delivery_note_items i WHERE i.note_id = dn.id) AS positions,
      (SELECT COALESCE(SUM(qty_in), 0) FROM delivery_note_items i WHERE i.note_id = dn.id) AS qty_in,
      (SELECT COALESCE(SUM(qty_out), 0) FROM delivery_note_items i WHERE i.note_id = dn.id) AS qty_out
    FROM delivery_notes dn LEFT JOIN suppliers s ON s.id = dn.supplier_id LEFT JOIN users u ON u.id = dn.created_by
    ORDER BY dn.date DESC, dn.id DESC LIMIT ?`, Math.min(Number(limit) || 200, 1000));
  return rows;
}

function get(db, id) {
  const dn = db.get(`SELECT dn.*, COALESCE(s.name, dn.supplier_name) AS supplier_label, u.display_name AS created_by_name
    FROM delivery_notes dn LEFT JOIN suppliers s ON s.id = dn.supplier_id LEFT JOIN users u ON u.id = dn.created_by WHERE dn.id = ?`, id);
  if (!dn) throw notFound('Lieferschein nicht gefunden.');
  const items = db.all('SELECT id, article_id, name, unit, qty_in, qty_out, sort_order FROM delivery_note_items WHERE note_id = ? ORDER BY sort_order, id', dn.id);
  return { ...dn, supplier_name: dn.supplier_label, items, totals: sums(items) };
}

function cleanInput(db, body) {
  const date = String(body.date || today()).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date + 'T12:00:00'))) throw unprocessable('Bitte ein gültiges Datum angeben.');
  const sid = Number(body.supplier_id) || null;
  if (sid && !db.get('SELECT id FROM suppliers WHERE id = ?', sid)) throw unprocessable('Lieferant nicht gefunden.');
  const supplierName = sid ? null : (String(body.supplier_name || '').trim().slice(0, 120) || null);
  const note = String(body.note || '').trim().slice(0, 500) || null;
  const raw = Array.isArray(body.items) ? body.items : [];
  if (raw.length > 100) throw unprocessable('Höchstens 100 Positionen je Lieferschein.');
  const items = raw.map((x, i) => {
    const aid = Number(x.article_id) || null;
    const art = aid ? db.get('SELECT id, name FROM articles WHERE id = ?', aid) : null;
    if (aid && !art) throw unprocessable(`Position ${i + 1}: Artikel nicht gefunden.`);
    const name = String(x.name || (art && art.name) || '').trim().slice(0, 120);
    if (!name) throw unprocessable(`Position ${i + 1}: Bitte eine Bezeichnung eintragen.`);
    const q = (v, label) => {
      const n = v === '' || v === null || v === undefined ? 0 : Number(String(v).replace(',', '.'));
      if (!(n >= 0) || n > 1e6) throw unprocessable(`Position ${i + 1} (${name}): ${label} ist ungültig.`);
      return round3(n);
    };
    return { article_id: art ? art.id : null, name, unit: String(x.unit || '').trim().slice(0, 40) || null, qty_in: q(x.qty_in, 'Neu erhalten'), qty_out: q(x.qty_out, 'Leergut zurück') };
  });
  return { date, sid, supplierName, note, items };
}

function save(db, user, id, body) {
  const c = cleanInput(db, body);
  const t = new Date().toISOString();
  let noteId = id ? Number(id) : null;
  db.transaction(() => {
    if (noteId) {
      if (!db.get('SELECT id FROM delivery_notes WHERE id = ?', noteId)) throw notFound('Lieferschein nicht gefunden.');
      db.run('UPDATE delivery_notes SET date = ?, supplier_id = ?, supplier_name = ?, note = ?, updated_at = ? WHERE id = ?', c.date, c.sid, c.supplierName, c.note, t, noteId);
      db.run('DELETE FROM delivery_note_items WHERE note_id = ?', noteId);
    } else {
      const number = `LS-${String(db.nextNumber('delivery_note')).padStart(5, '0')}`;
      noteId = Number(db.run('INSERT INTO delivery_notes(number, date, supplier_id, supplier_name, note, created_by, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?)',
        number, c.date, c.sid, c.supplierName, c.note, user.id, t, t).lastInsertRowid);
    }
    c.items.forEach((x, i) => db.run('INSERT INTO delivery_note_items(note_id, article_id, name, unit, qty_in, qty_out, sort_order) VALUES(?,?,?,?,?,?,?)',
      noteId, x.article_id, x.name, x.unit, x.qty_in, x.qty_out, i));
  });
  const dn = get(db, noteId);
  audit(db, user, id ? 'Lieferschein geändert' : 'Lieferschein angelegt', 'delivery_note', noteId, {
    nummer: dn.number, lieferant: dn.supplier_name || undefined, neu: dn.totals.qty_in, leergut: dn.totals.qty_out,
  });
  return dn;
}

function remove(db, user, id) {
  const dn = get(db, id);
  db.run('DELETE FROM delivery_notes WHERE id = ?', dn.id);
  audit(db, user, 'Lieferschein gelöscht', 'delivery_note', dn.id, { nummer: dn.number });
  return { ok: true };
}

/** Vorlage für einen neuen Lieferschein: Positionen und Lieferant des letzten, Mengen auf 0. */
function template(db) {
  const last = db.get('SELECT id FROM delivery_notes ORDER BY date DESC, id DESC LIMIT 1');
  if (!last) return { date: today(), supplier_id: null, supplier_name: null, items: [] };
  const dn = get(db, last.id);
  return { date: today(), supplier_id: dn.supplier_id, supplier_name: dn.supplier_id ? null : dn.supplier_name, items: dn.items.map((i) => ({ article_id: i.article_id, name: i.name, unit: i.unit, qty_in: 0, qty_out: 0 })) };
}

const deDate = (d) => d.split('-').reverse().join('.');
const fq = (n) => String(round3(n)).replace('.', ',');

/** Bon für den Bondrucker. */
function buildDoc(dn, { width = 48, company = '', userName = '' } = {}) {
  const W = width;
  const doc = [];
  const line = (text, o = {}) => doc.push({ text: receipt.normalizeText(text), align: o.align || 'left', bold: !!o.bold, size: o.size || 'normal' });
  const cols = (a, b, c) => {
    const right = `${b.padStart(6)} ${c.padStart(6)}`;
    const lw = W - right.length - 1;
    const parts = receipt.wrap(a, lw);
    parts.forEach((p, i) => line(i === parts.length - 1 ? `${p.padEnd(lw)} ${right}` : p));
  };
  line('='.repeat(W));
  line('LIEFERSCHEIN', { size: 'double', bold: true, align: 'center' });
  if (company) line(company, { align: 'center' });
  line('');
  line(`Nr.: ${dn.number}`, { bold: true });
  line(`Datum: ${deDate(dn.date)}`);
  if (dn.supplier_name) line(`Lieferant: ${dn.supplier_name}`);
  line('-'.repeat(W));
  cols('Position', 'Neu', 'Leer');
  line('-'.repeat(W));
  for (const i of dn.items) cols(i.unit ? `${i.name} (${i.unit})` : i.name, fq(i.qty_in), fq(i.qty_out));
  line('-'.repeat(W));
  cols('Summe', fq(dn.totals.qty_in), fq(dn.totals.qty_out));
  if (dn.note) { line(''); receipt.wrap(`Hinweis: ${dn.note}`, W).forEach((l) => line(l)); }
  line(''); line('');
  line('Übergeben: ____________________');
  line(''); line('');
  line('Erhalten:  ____________________');
  line('');
  if (userName) line(`Erstellt von ${userName}`, { align: 'center' });
  line('='.repeat(W));
  return doc;
}

async function print(db, user, id, printerId) {
  const P = require('./printing');
  const printer = P.getPrinter(db, printerId);
  const dn = get(db, id);
  if (!dn.items.length) throw unprocessable('Der Lieferschein hat keine Positionen.');
  const doc = buildDoc(dn, { width: printer.chars_per_line || 48, company: db.getSetting('company_name', ''), userName: user.display_name });
  const r = await P.printDoc(db, user, printer, doc, { kind: 'delivery', title: `Lieferschein ${dn.number}` });
  audit(db, user, 'Lieferschein gedruckt', 'delivery_note', dn.id, { nummer: dn.number, drucker: printer.name, status: r.status });
  return r;
}

module.exports = { list, get, save, remove, template, buildDoc, print, today };
