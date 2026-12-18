'use strict';
/** Mehrere Flaschengrößen je Artikel (Aperol 0,7 / 1 / 1,5 l): Auswahl-Regel, Einkaufsliste, Handy, Zusammenführen. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../src/app');
const { seedDemo } = require('../src/db/seed');
const V = require('../src/services/variants');
const M = require('../src/services/merge');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ek-var-'));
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

test('Inhalt aus der Gebindegröße lesen', () => {
  assert.equal(V.parseContent('0,7 l'), 0.7);
  assert.equal(V.parseContent('6 x 0,33 l'), 0.33);
  assert.equal(V.parseContent('700 ml'), 0.7);
  assert.equal(V.parseContent('5 kg'), 5);
  assert.equal(V.parseContent('Karton'), null);
});

test('Größen und Regel: Hauptgröße oder günstigster Preis je Liter', async () => {
  const a = await ok(call('POST', '/api/articles', { name: 'Aperol Test', pack_size: '0,7 l', price_net: 9.8 }));
  let s = await ok(call('GET', `/api/articles/${a.id}/sizes`));
  assert.equal(s.sizes.length, 1); assert.equal(s.pick, 0);
  s = await ok(call('PUT', `/api/articles/${a.id}/sizes`, { rule: 'cheapest', variants: [{ label: '1 l', price_net: 12.5 }, { label: '1,5 l', price_net: 21 }] }));
  assert.deepEqual(s.sizes.map((x) => x.label), ['0,7 l', '1 l', '1,5 l']);
  assert.deepEqual(s.sizes.map((x) => x.per_liter), [14, 12.5, 14]);
  const one = s.sizes.find((x) => x.label === '1 l');
  assert.equal(s.pick, one.id, 'günstigster Literpreis wird vorgewählt');
  assert.equal(s.cheapest, one.id);
  // Regel „Hauptgröße“
  s = await ok(call('PUT', `/api/articles/${a.id}/sizes`, { rule: 'main', variants: s.sizes.filter((x) => !x.main).map((x) => ({ id: x.id, label: x.label, price_net: x.price })) }));
  assert.equal(s.pick, 0);
  // ohne Preise fällt „günstigste“ auf die Hauptgröße zurück
  s = await ok(call('PUT', `/api/articles/${a.id}/sizes`, { rule: 'cheapest', variants: [{ label: '1 l' }] }));
  assert.equal(s.pick, 0); assert.equal(s.cheapest, null);
  assert.equal((await call('PUT', `/api/articles/${a.id}/sizes`, { rule: 'cheapest', variants: [{ label: '' }] })).status, 422);
  assert.equal((await call('PUT', `/api/articles/${a.id}/sizes`, { rule: 'quatsch', variants: [] })).status, 422);
});

test('Einkaufsliste: gewählte Größe, Preis und Beschriftung; Handy bekommt die Größen', async () => {
  const a = await ok(call('POST', '/api/articles', { name: 'Lillet Test', pack_size: '0,75 l', price_net: 11 }));
  const s = await ok(call('PUT', `/api/articles/${a.id}/sizes`, { rule: 'main', variants: [{ label: '1 l', price_net: 13.5 }] }));
  const big = s.sizes.find((x) => !x.main);
  const L = require('../src/services/lists');
  const admin = db.get("SELECT * FROM users WHERE username = 'admin'");
  const list = L.createList(db, admin, { title: 'Größen' });
  L.upsertItem(db, admin, () => true, list, a.id, { qty: 2, mode: 'set', variant_id: big.id });
  let l = L.loadList(db, list);
  let it = l.items.find((i) => i.article_id === a.id);
  assert.equal(it.pack_size, '1 l'); assert.equal(it.unit_price_est, 13.5); assert.equal(it.qty, 2);
  // andere Größe ersetzt die alte, 0 = Hauptgröße
  L.upsertItem(db, admin, () => true, list, a.id, { qty: 3, mode: 'set', variant_id: 0 });
  it = L.loadList(db, list).items.find((i) => i.article_id === a.id);
  assert.equal(it.pack_size, '0,75 l'); assert.equal(it.unit_price_est, 11); assert.equal(it.variant_id, null);
  // Größe, die es nicht gibt
  assert.throws(() => L.upsertItem(db, admin, () => true, list, a.id, { qty: 1, mode: 'set', variant_id: 99999 }), /Größe/);
  // ohne Angabe bleibt die gewählte Größe stehen
  L.upsertItem(db, admin, () => true, list, a.id, { qty: 1, mode: 'set', variant_id: big.id });
  L.upsertItem(db, admin, () => true, list, a.id, { qty: 4, mode: 'set' });
  it = L.loadList(db, list).items.find((i) => i.article_id === a.id);
  assert.equal(it.pack_size, '1 l'); assert.equal(it.qty, 4);
});

test('Zusammenführen nimmt Größen und Regel mit; Artikel-Reset löscht sie', async () => {
  const a = db.get("SELECT id FROM articles WHERE name = 'Lillet Test'");
  await ok(call('PUT', `/api/articles/${a.id}/sizes`, { rule: 'cheapest', variants: [{ label: '1 l', price_net: 13.5 }, { label: '1,5 l', price_net: 18 }] }));
  const exp = M.exportArticles(db);
  const lil = exp.articles.find((x) => x.name === 'Lillet Test');
  assert.equal(lil.size_rule, 'cheapest'); assert.equal(lil.variants.length, 2);
  // auf ein leeres zweites Gerät übertragen
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'ek-var2-'));
  const app2 = createApp({ ...config, dataDir: dir2, dbFile: path.join(dir2, 'db.sqlite'), backupDir: path.join(dir2, 'b') }, { log() {}, error() {} });
  try {
    const admin2 = app2.db.get("SELECT * FROM users WHERE username = 'admin'");
    M.apply(app2.db, admin2, { articles: [lil], alias: [], recodes: [] });
    const id2 = app2.db.get("SELECT id FROM articles WHERE name = 'Lillet Test'").id;
    const s2 = V.sizes(app2.db, id2);
    assert.equal(s2.rule, 'cheapest'); assert.deepEqual(s2.sizes.map((x) => x.label), ['0,75 l', '1 l', '1,5 l']);
  } finally { app2.mobile.stop(); app2.db.close(); fs.rmSync(dir2, { recursive: true, force: true }); }
  await ok(call('POST', '/api/articles-reset', { confirm: 'ZURÜCKSETZEN' }));
  assert.equal(db.get('SELECT COUNT(*) AS n FROM article_variants').n, 0);
});
