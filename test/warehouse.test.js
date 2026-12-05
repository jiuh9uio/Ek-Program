'use strict';
/** Lager: Bestand/Lagerwert, Journal, Verbrauch & Vorschläge, MHD-Chargen mit FIFO-Abbau und Entsorgung. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../src/app');
const { seedDemo } = require('../src/db/seed');
const W = require('../src/services/warehouse');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ek-wh-'));
const { db, server } = createApp({ isSea: false, dataDir: dir, dbFile: path.join(dir, 'db.sqlite'), backupDir: path.join(dir, 'b'), port: 0 }, { log() {}, error() {} });
db.transaction(() => seedDemo(db));
let base; let cookie = '';
async function call(method, url, body) {
  const r = await fetch(base + url, { method, headers: { 'X-EK-Client': '1', 'Content-Type': 'application/json', Cookie: cookie }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  const data = (r.headers.get('content-type') || '').includes('json') ? await r.json() : await r.text();
  return { status: r.status, data };
}
const ok = async (p) => { const r = await p; assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data; };
const DAY = 86400000;
let art;

test.before(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  await ok(call('POST', '/api/auth/login', { username: 'admin', password: 'admin' }));
  art = db.get('SELECT * FROM articles WHERE active = 1 ORDER BY id LIMIT 1');
  db.run('DELETE FROM stock_movements');
  db.run('UPDATE articles SET current_stock = NULL');
  // Verlauf: vor 28 Tagen 40 gezählt, vor 14 Tagen 26 (−14), dann +24 Eingang, heute 36 (−14) → 28 in 28 Tagen = 7/Woche
  const at = (d) => new Date(Date.now() - d * DAY).toISOString();
  const mv = (d, type, before, after, note = null) => db.run('INSERT INTO stock_movements(article_id, at, type, qty_before, qty_after, delta, note) VALUES(?,?,?,?,?,?,?)',
    art.id, at(d), type, before, after, before === null ? null : after - before, note);
  mv(28, 'count', null, 40); mv(14, 'count', 40, 26); mv(10, 'receipt', 26, 50); mv(5, 'correction', 50, 48, 'Bruch'); mv(0.01, 'count', 48, 34);
  db.run('UPDATE articles SET current_stock = 34, price_net = 2, min_stock = 1, max_stock = 2 WHERE id = ?', art.id);
});
test.after(() => { server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('Datumsprüfung und Resttage', () => {
  assert.equal(W.parseDate('03.02.2027'), '2027-02-03');
  assert.equal(W.parseDate('3.2.27'), '2027-02-03');
  assert.equal(W.parseDate('2027-12-31'), '2027-12-31');
  assert.throws(() => W.parseDate('31.02.2027'));
  assert.throws(() => W.parseDate(''));
  assert.equal(W.daysUntil('2027-01-10', '2027-01-01'), 9);
  assert.equal(W.daysUntil('2026-12-31', '2027-01-01'), -1);
});

test('Bestand mit Lagerwert und CSV', async () => {
  const s = await ok(call('GET', '/api/warehouse/stock'));
  const r = s.rows.find((x) => x.id === art.id);
  assert.equal(r.current_stock, 34);
  assert.equal(r.value, 68);
  assert.ok(s.totals.value >= 68);
  const csv = await call('GET', '/api/warehouse/stock.csv');
  assert.equal(csv.status, 200);
  assert.match(csv.data, /Lagerwert/);
});

test('Journal: alle Bewegungen, Filter nach Art, CSV', async () => {
  const j = await ok(call('GET', `/api/warehouse/journal?article_id=${art.id}`));
  assert.equal(j.rows.length, 5);
  assert.equal(j.rows[0].type, 'count');
  const corr = await ok(call('GET', '/api/warehouse/journal?type=correction'));
  assert.equal(corr.rows.length, 1);
  assert.equal(corr.rows[0].note, 'Bruch');
  assert.equal(corr.rows[0].value, -4);
  const csv = await call('GET', '/api/warehouse/journal.csv');
  assert.match(csv.data, /Wareneingang/);
});

test('Verbrauch aus Zählungen, Korrekturen getrennt, Reichweite', async () => {
  const rows = W.consumption(db, { days: 30 });
  const r = rows.find((x) => x.id === art.id);
  assert.equal(r.consumption, 28);
  assert.equal(r.corrections, -2);
  assert.equal(r.received, 24);
  assert.equal(r.per_week, 7);
  assert.equal(r.reach_days, 34);
  const rep = await ok(call('GET', '/api/warehouse/report?days=30'));
  assert.equal(rep.tops[0].id, art.id);
  assert.equal(rep.totals.corrections_value, -4);
  assert.equal(rep.history.length, 13);
  // Wert vor 30 Tagen: noch kein Bestand bekannt → 0; heute 68 (nur dieser Artikel hat Bestand)
  assert.equal(rep.history[0].value, 0);
  assert.equal(rep.history.at(-1).value, 68);
});

test('MIN/MAX-Vorschlag aus Verbrauch und Übernahme', async () => {
  db.setSetting('purchase_interval_days', 7);
  const s = await ok(call('GET', '/api/warehouse/suggestions?days=30'));
  const r = s.rows.find((x) => x.id === art.id);
  // d = 1/Tag, I = 7: MIN = ceil(8,4) = 9, MAX = 9 + 7 = 16 (auf Bestellschritt gerundet)
  assert.equal(r.suggest_min, 9);
  assert.ok(r.suggest_max >= 16);
  assert.equal(r.changed, true);
  await ok(call('POST', '/api/warehouse/suggestions/apply', { items: [{ id: art.id, min: 9, max: 16 }] }));
  const a = db.get('SELECT min_stock, max_stock FROM articles WHERE id = ?', art.id);
  assert.deepEqual([a.min_stock, a.max_stock], [9, 16]);
  const bad = await call('POST', '/api/warehouse/suggestions/apply', { items: [{ id: art.id, min: 9, max: 3 }] });
  assert.equal(bad.status, 422);
});

test('MHD: Chargen, Warnung, FIFO-Abbau beim Zählen, Entsorgung bucht Korrektur', async () => {
  const day = (d) => W.ymd(new Date(Date.now() + d * DAY));
  const b1 = await ok(call('POST', '/api/warehouse/batches', { article_id: art.id, qty: 10, best_before: day(-1) }));
  const b2 = await ok(call('POST', '/api/warehouse/batches', { article_id: art.id, qty: 12, best_before: day(5) }));
  await ok(call('POST', '/api/warehouse/batches', { article_id: art.id, qty: 6, best_before: day(60) }));
  const w = await ok(call('GET', '/api/warehouse/mhd-warnings'));
  assert.equal(w.expired, 1);
  assert.equal(w.soon, 1);
  assert.equal(w.items[0].id, b1.id);

  // Bestand 34, Chargen 28 → nichts abbauen. Zählung auf 20 → 8 zu viel, zuerst die älteste Charge
  db.run('UPDATE articles SET current_stock = 20 WHERE id = ?', art.id);
  let open = (await ok(call('GET', `/api/warehouse/batches?article_id=${art.id}`))).batches;
  assert.deepEqual(open.map((b) => b.qty), [2, 12, 6]);
  db.run('UPDATE articles SET current_stock = 15 WHERE id = ?', art.id);
  open = (await ok(call('GET', `/api/warehouse/batches?article_id=${art.id}`))).batches;
  assert.deepEqual(open.map((b) => b.qty), [9, 6]);
  const used = (await ok(call('GET', '/api/warehouse/batches?status=used'))).batches;
  assert.equal(used[0].id, b1.id);

  // Entsorgen: 4 von 9 → Bestand 15 → 11, Korrektur im Journal
  const d = await ok(call('POST', `/api/warehouse/batches/${b2.id}/dispose`, { qty: 4, note: 'verdorben' }));
  assert.equal(d.rest, 5);
  assert.equal(db.get('SELECT current_stock FROM articles WHERE id = ?', art.id).current_stock, 11);
  const corr = (await ok(call('GET', '/api/warehouse/journal?type=correction'))).rows[0];
  assert.equal(corr.delta, -4);
  assert.match(corr.note, /Entsorgt \(MHD .*verdorben/);
  await ok(call('POST', `/api/warehouse/batches/${b2.id}/dispose`, {}));
  assert.equal(db.get('SELECT status FROM stock_batches WHERE id = ?', b2.id).status, 'disposed');
  assert.equal(db.get('SELECT current_stock FROM articles WHERE id = ?', art.id).current_stock, 6);

  const bad = await call('POST', '/api/warehouse/batches', { article_id: art.id, qty: 1, best_before: '31.02.2027' });
  assert.equal(bad.status, 422);
});

test('Wareneingang mit MHD legt Charge an', async () => {
  const a2 = db.get('SELECT * FROM articles WHERE active = 1 AND id <> ? ORDER BY id LIMIT 1', art.id);
  const list = await ok(call('POST', '/api/lists', { title: 'MHD-Test' }));
  const withItem = await ok(call('POST', `/api/lists/${list.id}/items`, { article_id: a2.id, qty: 6 }));
  const item = withItem.list.items.find((i) => i.article_id === a2.id);
  await ok(call('POST', `/api/lists/${list.id}/status`, { status: 'ready' }));
  await ok(call('POST', `/api/lists/${list.id}/receive`, { entries: [{ item_id: item.id, qty: 6, best_before: '2030-05-01' }] }));
  const b = db.get('SELECT * FROM stock_batches WHERE article_id = ?', a2.id);
  assert.equal(b.qty, 6);
  assert.equal(b.best_before, '2030-05-01');
  assert.equal(b.list_id, list.id);
});

test('Lager und MHD lassen sich ausschalten', async () => {
  let me = await ok(call('GET', '/api/auth/me'));
  assert.deepEqual(me.features, { warehouse: true, mhd: true });
  await ok(call('PUT', '/api/settings', { module_mhd: false }));
  me = await ok(call('GET', '/api/auth/me'));
  assert.deepEqual(me.features, { warehouse: true, mhd: false });
  const w = await ok(call('GET', '/api/warehouse/mhd-warnings'));
  assert.equal(w.items.length, 0);
  await ok(call('PUT', '/api/settings', { module_warehouse: false, module_mhd: true }));
  me = await ok(call('GET', '/api/auth/me'));
  assert.equal(me.features.warehouse, false);
  // andere Einstellungen speichern lässt die Schalter unverändert
  await ok(call('PUT', '/api/settings', { company_name: 'Hotel', check_valid_days: 7, auto_backup: true, backup_keep: 30, session_hours: 12 }));
  assert.equal((await ok(call('GET', '/api/settings'))).module_warehouse, false);
  await ok(call('PUT', '/api/settings', { module_warehouse: true }));
});
