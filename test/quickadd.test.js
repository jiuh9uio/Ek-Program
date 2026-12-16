'use strict';
/** Artikel schnell anlegen: mehrere auf einmal, Einheiten/Kategorien über Namen, Doppelte überspringen. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../src/app');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ek-qa-'));
const { db, server } = createApp({ isSea: false, dataDir: dir, dbFile: path.join(dir, 'db.sqlite'), backupDir: path.join(dir, 'b'), port: 0 }, { log() {}, error() {} });
let base; let cookie = '';
async function call(method, url, body) {
  const r = await fetch(base + url, { method, headers: { 'X-EK-Client': '1', 'Content-Type': 'application/json', Cookie: cookie }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  return { status: r.status, data: await r.json() };
}
test.before(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  await call('POST', '/api/auth/login', { username: 'admin', password: 'admin' });
});
test.after(() => { server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('mehrere Artikel auf einmal, mit Gebinde, Bereich und MIN/MAX', async () => {
  const bar = db.get("SELECT id FROM locations WHERE name = 'Bar'").id;
  const r = await call('POST', '/api/articles/quick', { items: [
    { name: 'Coca-Cola 0,2 l', manufacturer: 'Coca-Cola', category: 'Alkoholfreie Getränke', pack_size: '0,2 l', unit: 'Flasche', order_unit: 'Kasten', units_per_order: 24, location_id: bar, min_stock: 2, max_stock: 6 },
    { name: 'Strohhalme', unit: 'Packung', location_id: bar },
    { name: 'Limetten', unit: 'Netz', category: 'Obst' },
    { name: '  ' },
  ] });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.created.length, 3);
  const cola = db.get("SELECT a.*, u.name AS u, ou.name AS ou FROM articles a JOIN units u ON u.id = a.unit_id LEFT JOIN units ou ON ou.id = a.order_unit_id WHERE a.name = 'Coca-Cola 0,2 l'");
  assert.deepEqual([cola.u, cola.ou, cola.units_per_order, cola.min_stock, cola.max_stock, cola.location_id], ['Flasche', 'Kasten', 24, 2, 6, bar]);
  assert.match(cola.article_no, /^A-\d{4}$/);
  // neue Einheit und Kategorie wurden angelegt
  assert.ok(db.get("SELECT id FROM units WHERE name = 'Netz'"));
  assert.ok(db.get("SELECT id FROM categories WHERE name = 'Obst'"));
  // Doppelte werden übersprungen
  const again = await call('POST', '/api/articles/quick', { items: [{ name: 'coca-cola 0,2 L', unit: 'Flasche' }, { name: 'Servietten', unit: 'Packung' }] });
  assert.deepEqual(again.data.skipped, ['coca-cola 0,2 L']);
  assert.equal(again.data.created.length, 1);
  const bad = await call('POST', '/api/articles/quick', { items: [{ name: 'X', unit: 'Stück', min_stock: 5, max_stock: 2 }] });
  assert.equal(bad.status, 422);
  assert.match(bad.data.error, /Zeile 1/);
});

test('Fassbier: Zähleinheit „Glas 0,4 l“ mit Mehrzahl, bestellt im Fass', async () => {
  const r = await call('POST', '/api/articles/quick', { items: [
    { name: 'Tippner Pils Fass 30 l', category: 'Bier', unit: 'Glas 0,4 l', unit_plural: 'Gläser 0,4 l', order_unit: 'Fass', units_per_order: 75 },
    { name: 'Tippner Kupfer Fass 50 l', category: 'Bier', unit: 'Glas 0,3 l', order_unit: 'Fass', units_per_order: 166.667 },
  ] });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const a = db.get("SELECT u.name, u.plural, ou.name AS ou, a.units_per_order FROM articles a JOIN units u ON u.id = a.unit_id JOIN units ou ON ou.id = a.order_unit_id WHERE a.name = 'Tippner Pils Fass 30 l'");
  assert.deepEqual([a.name, a.plural, a.ou, a.units_per_order], ['Glas 0,4 l', 'Gläser 0,4 l', 'Fass', 75]);
  // ohne mitgegebene Mehrzahl wird sie abgeleitet
  assert.equal(db.get("SELECT plural FROM units WHERE name = 'Glas 0,3 l'").plural, 'Gläser 0,3 l');
  assert.equal(db.get("SELECT plural FROM units WHERE name = 'Fass'").plural, 'Fässer');
});

test('Sammeländerung: Kategorie und Bestellart für mehrere Artikel', async () => {
  const ids = db.all("SELECT id FROM articles WHERE name IN ('Coca-Cola 0,2 l', 'Strohhalme')").map((r) => r.id);
  let r = await call('POST', '/api/articles/bulk', { ids, category: 'Bar-Bedarf', order_unit: 'Karton', units_per_order: 6 });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const rows = db.all(`SELECT c.name AS cat, ou.name AS ou, a.units_per_order AS per FROM articles a JOIN categories c ON c.id = a.category_id LEFT JOIN units ou ON ou.id = a.order_unit_id WHERE a.id IN (${ids.join(',')})`);
  assert.deepEqual(rows.map((x) => [x.cat, x.ou, x.per]), [['Bar-Bedarf', 'Karton', 6], ['Bar-Bedarf', 'Karton', 6]]);
  r = await call('POST', '/api/articles/bulk', { ids: [ids[0]], order_unit: '' });
  assert.equal(r.status, 200);
  assert.deepEqual({ ...db.get('SELECT order_unit_id, units_per_order FROM articles WHERE id = ?', ids[0]) }, { order_unit_id: null, units_per_order: 1 });
  r = await call('POST', '/api/articles/bulk', { ids, order_unit: 'Karton', units_per_order: 1 });
  assert.equal(r.status, 422);
});
