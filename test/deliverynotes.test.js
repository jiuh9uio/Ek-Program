'use strict';
/** Lieferscheine (Bierfässer: neu erhalten / Leergut zurück) – anlegen, ändern, Vorlage, Bon, löschen. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../src/app');
const { seedDemo } = require('../src/db/seed');
const D = require('../src/services/deliverynotes');
const receipt = require('../src/print/receipt');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ek-dn-'));
const config = { isSea: false, dataDir: dir, dbFile: path.join(dir, 'db.sqlite'), backupDir: path.join(dir, 'b'), port: 0, host: '127.0.0.1' };
const { db, server, mobile } = createApp(config, { log() {}, error() {} });
db.transaction(() => seedDemo(db));
let base; let cookie = '';
async function call(method, url, body) {
  const r = await fetch(base + url, { method, headers: { 'X-EK-Client': '1', 'Content-Type': 'application/json', Cookie: cookie }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  return { status: r.status, data: await r.json().catch(() => null) };
}
const ok = async (p) => { const r = await p; assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data; };
test.before(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  await ok(call('POST', '/api/auth/login', { username: 'admin', password: 'admin' }));
});
test.after(() => { mobile.stop(); server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('Lieferschein anlegen, ändern, Vorlage für den nächsten, löschen', async () => {
  const art = db.get('SELECT id, name FROM articles LIMIT 1');
  const stock = db.get('SELECT current_stock FROM articles WHERE id = ?', art.id).current_stock;
  assert.deepEqual(await ok(call('GET', '/api/delivery-notes/template')), { date: D.today(), supplier_id: null, supplier_name: null, items: [] });
  const dn = await ok(call('POST', '/api/delivery-notes', { date: '2026-12-30', supplier_name: 'Brauerei Test', note: 'Fahrer Max', items: [
    { article_id: art.id, unit: 'Fass', qty_in: 4, qty_out: '3' },
    { name: 'CO2-Flasche 10 kg', unit: 'Flasche', qty_in: 1, qty_out: 1 },
    { name: 'Leerer Kasten', qty_out: '2,5' },
  ] }));
  assert.match(dn.number, /^LS-\d{5}$/);
  assert.equal(dn.items[0].name, art.name, 'Name kommt vom Artikel');
  assert.deepEqual(dn.totals, { qty_in: 5, qty_out: 6.5 });
  assert.equal(dn.supplier_name, 'Brauerei Test');
  assert.equal(db.get('SELECT current_stock FROM articles WHERE id = ?', art.id).current_stock, stock, 'Bestand bleibt unverändert');
  // Liste
  const rows = await ok(call('GET', '/api/delivery-notes'));
  assert.equal(rows[0].number, dn.number); assert.equal(rows[0].qty_in, 5); assert.equal(rows[0].positions, 3);
  // ändern: Position entfernen
  const sup = db.get('SELECT id, name FROM suppliers LIMIT 1');
  const d2 = await ok(call('PUT', `/api/delivery-notes/${dn.id}`, { date: '2026-12-30', supplier_id: sup.id, items: dn.items.slice(0, 2) }));
  assert.equal(d2.items.length, 2); assert.equal(d2.supplier_name, sup.name); assert.equal(d2.number, dn.number);
  // Vorlage: gleiche Positionen, Mengen 0, heutiges Datum
  const t = await ok(call('GET', '/api/delivery-notes/template'));
  assert.equal(t.date, D.today()); assert.equal(t.supplier_id, sup.id);
  assert.deepEqual(t.items.map((i) => [i.name, i.qty_in, i.qty_out]), [[art.name, 0, 0], ['CO2-Flasche 10 kg', 0, 0]]);
  // Fehler
  assert.equal((await call('POST', '/api/delivery-notes', { items: [{ name: '' }] })).status, 422);
  assert.equal((await call('POST', '/api/delivery-notes', { items: [{ name: 'X', qty_in: -1 }] })).status, 422);
  assert.equal((await call('POST', '/api/delivery-notes', { date: '30.12.', items: [] })).status, 422);
  // zweite Nummer fortlaufend
  const n2 = await ok(call('POST', '/api/delivery-notes', { items: [] }));
  assert.equal(Number(n2.number.slice(3)), Number(dn.number.slice(3)) + 1);
  // Bon-Text
  const text = receipt.toText(D.buildDoc(D.get(db, dn.id), { width: 42, company: 'Hotel' }), 42);
  assert.match(text, /L I E F E R S C H E I N/); assert.match(text, /CO2-Flasche 10 kg \(Flasche\)\s+1\s+1/); assert.match(text, /Summe\s+5\s+4/);
  // löschen
  await ok(call('DELETE', `/api/delivery-notes/${dn.id}`));
  assert.equal((await call('GET', `/api/delivery-notes/${dn.id}`)).status, 404);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM delivery_note_items WHERE note_id = ?', dn.id).n, 0);
});

test('Einkaufsbon: Fässer ohne Kauderwelsch, Menge passt immer zur Summe', () => {
  const keg = (name, qty, upo, ps, price) => ({ article_name: name, qty, unit_name: 'Glas 0,5 l', unit_plural: 'Gläser 0,5 l', order_unit_name: 'Fass', order_unit_plural: 'Fässer', units_per_order: upo, pack_size: ps, supplier_id: 7, supplier_name: 'Tippner Bier', category_name: 'Bier', unit_price_est: price });
  const list = { number: 'EK-1', title: '', note: null, items: [
    keg('Tippner Hefeweizen Fass 30 l', 2, 60, '30 l', 40), // angebrochen → echte Menge, nicht „1 Fass“
    keg('Tippner Pils Fass 50 l', 200, 100, '50 l', 0.55), // ganze Fässer
  ] };
  const text = receipt.toText(receipt.buildListDoc(list, { width: 48, showPrices: true }), 48);
  assert.match(text, /Tippner Hefeweizen Fass 30 l\s+2 Gläser 0,5 l\n/);
  assert.match(text, /ca\. 80,00 EUR/);
  assert.match(text, /Tippner Pils Fass 50 l\s+2 Fässer\n/);
  assert.doesNotMatch(text, /0,033|\| 30 l|Tippner Bier\n|1 Fass\n/);
  assert.equal(receipt.kegCount(60, list.items[0]), 1);
  assert.equal(receipt.kegCount(61, list.items[0]), null);
  assert.equal(receipt.kegCount(2, list.items[0]), null);
});
