'use strict';
/** Smarter Einkauf: Preise je Lieferant, befristete Angebote, Vorschlag „kauf da“ inkl. Versand und Mindestbestellwert. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../src/app');
const { seedDemo } = require('../src/db/seed');
const O = require('../src/services/offers');
const L = require('../src/services/lists');
const M = require('../src/services/merge');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ek-off-'));
const config = { isSea: false, dataDir: dir, dbFile: path.join(dir, 'db.sqlite'), backupDir: path.join(dir, 'b'), port: 0, host: '127.0.0.1' };
const { db, server, mobile } = createApp(config, { log() {}, error() {} });
db.transaction(() => seedDemo(db));
let base; let cookie = '';
async function call(method, url, body) {
  const r = await fetch(base + url, { method, headers: { 'X-EK-Client': '1', 'Content-Type': 'application/json', Cookie: cookie }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  const text = await r.text();
  let data = null; try { data = JSON.parse(text); } catch { data = text; }
  return { status: r.status, data };
}
const ok = async (p) => { const r = await p; assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data; };
const day = (off) => { const d = new Date(); d.setDate(d.getDate() + off); return O.today(d); };
let metro; let hans; let ship; let cola; let admin;
test.before(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  await ok(call('POST', '/api/auth/login', { username: 'admin', password: 'admin' }));
  admin = db.get("SELECT * FROM users WHERE username = 'admin'");
  metro = (await ok(call('POST', '/api/suppliers', { name: 'Test-Metro' }))).id;
  hans = (await ok(call('POST', '/api/suppliers', { name: 'Getränke Hans', min_order_value: 100 }))).id;
  ship = (await ok(call('POST', '/api/suppliers', { name: 'Versand-Shop', shipping_cost: 9.9 }))).id;
  cola = await ok(call('POST', '/api/articles', { name: 'Cola Test 1 l', pack_size: '1 l', price_net: 1.5, supplier_id: metro }));
});
test.after(() => { mobile.stop(); server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('Datum in Ortszeit; Angebote: laufend, abgelaufen, künftig; kein Doppelzählen', async () => {
  assert.match(O.today(), /^\d{4}-\d{2}-\d{2}$/);
  const r = await ok(call('PUT', `/api/articles/${cola.id}/prices`, { rows: [
    { supplier_id: hans, price_net: '1,40' },
    { supplier_id: hans, price_net: 1.1, valid_until: day(3), note: 'Wochenangebot' },
    { supplier_id: metro, price_net: 0.9, valid_until: day(-1), note: 'vorbei' },
    { supplier_id: ship, price_net: 0.5, valid_from: day(2), valid_until: day(9) },
  ] }));
  assert.equal(r.rows.length, 4);
  assert.deepEqual(r.rows.map((x) => x.status).sort(), ['active', 'active', 'expired', 'future']);
  const c = O.candidates(db, cola.id);
  assert.deepEqual(c.map((x) => [x.supplier_name, x.price, x.offer]), [['Getränke Hans', 1.1, true], ['Test-Metro', 1.5, false]]);
  // deutsches Datum wird angenommen, Unsinn nicht
  await ok(call('PUT', `/api/articles/${cola.id}/prices`, { rows: [{ supplier_id: hans, price_net: 1.4 }, { supplier_id: hans, price_net: 1.1, valid_until: day(3).split('-').reverse().join('.'), note: 'Wochenangebot' }] }));
  assert.equal(O.priceFor(db, cola.id, hans), 1.1);
  assert.equal((await call('PUT', `/api/articles/${cola.id}/prices`, { rows: [{ supplier_id: hans, price_net: 1, valid_until: '32.13.2026' }] })).status, 422);
  assert.equal((await call('PUT', `/api/articles/${cola.id}/prices`, { rows: [{ supplier_id: hans, price_net: '' }] })).status, 422);
  assert.equal((await call('PUT', `/api/articles/${cola.id}/prices`, { rows: [{ supplier_id: hans, price_net: 1, valid_from: day(5), valid_until: day(1) }] })).status, 422);
  // Angebot läuft heute aus → zählt heute noch, morgen nicht mehr
  await ok(call('PUT', `/api/articles/${cola.id}/prices`, { rows: [{ supplier_id: hans, price_net: 1.4 }, { supplier_id: hans, price_net: 1.1, valid_until: day(0) }] }));
  assert.equal(O.candidates(db, cola.id)[0].price, 1.1);
  const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
  assert.equal(O.candidates(db, cola.id, 0, O.today(tomorrow)).find((x) => x.supplier_id === hans).price, 1.4, 'abgelaufen → Dauerpreis');
});

test('Vorschlag „kauf da“ und Übernehmen setzt Lieferant und Preis', async () => {
  await ok(call('PUT', `/api/articles/${cola.id}/prices`, { rows: [{ supplier_id: hans, price_net: 1.4 }, { supplier_id: hans, price_net: 1.1, valid_until: day(3) }] }));
  const list = L.createList(db, admin, { title: 'Smart' });
  L.upsertItem(db, admin, () => true, list, cola.id, { qty: 24, mode: 'set' });
  let s = await ok(call('GET', `/api/lists/${list}/smart`));
  const it = s.items.find((x) => x.article_id === cola.id);
  assert.equal(it.current.supplier_name, 'Test-Metro'); assert.equal(it.current.price, 1.5);
  assert.equal(it.best.supplier_name, 'Getränke Hans'); assert.equal(it.best.offer, true);
  assert.equal(it.saving, 9.6); assert.equal(it.recommend, true);
  assert.ok(it.warnings.some((w) => /Mindestbestellwert bei Getränke Hans/.test(w)), 'Mindestbestellwert-Hinweis');
  const r = await ok(call('POST', `/api/lists/${list}/smart`, { item_ids: [it.item_id] }));
  assert.equal(r.applied, 1);
  const pos = r.list.items.find((x) => x.article_id === cola.id);
  assert.equal(pos.supplier_id, hans); assert.equal(pos.unit_price_est, 1.1);
  // jetzt nichts mehr zu sparen
  s = await ok(call('GET', `/api/lists/${list}/smart`));
  assert.equal(s.items.filter((x) => x.recommend).length, 0);
  // Lieferant von Hand zurück → Preis zieht mit (Grundpreis Stammlieferant)
  const l2 = await ok(call('PUT', `/api/lists/${list}/items/${pos.id}`, { supplier_id: metro }));
  assert.equal(l2.items.find((x) => x.id === pos.id).unit_price_est, 1.5);
});

test('Versandkosten: neuer Lieferant nur, wenn die Ersparnis den Versand übersteigt', async () => {
  const a = await ok(call('POST', '/api/articles', { name: 'Tonic Test', pack_size: '0,2 l', price_net: 1, supplier_id: metro }));
  await ok(call('PUT', `/api/articles/${a.id}/prices`, { rows: [{ supplier_id: ship, price_net: 0.8 }] }));
  const list = L.createList(db, admin, { title: 'Versand' });
  L.upsertItem(db, admin, () => true, list, a.id, { qty: 12, mode: 'set' }); // spart 2,40 € < 9,90 € Versand
  let it = (await ok(call('GET', `/api/lists/${list}/smart`))).items[0];
  assert.equal(it.best.supplier_name, 'Versand-Shop'); assert.equal(it.recommend, false);
  assert.ok(it.warnings.some((w) => /Versand/.test(w)));
  L.upsertItem(db, admin, () => true, list, a.id, { qty: 120, mode: 'set' }); // spart 24 € > 9,90 €
  const s = await ok(call('GET', `/api/lists/${list}/smart`));
  it = s.items[0];
  assert.equal(it.recommend, true);
  // alter Lieferant wird leer → dessen Versand (0) entfällt; neuer Versand wird abgezogen
  assert.equal(s.totals.goods_saving, 24); assert.equal(s.totals.new_shipping, 9.9); assert.equal(s.totals.net_saving, 14.1);
});

test('Liste: Größe am PC wechseln holt den Preis der Größe', async () => {
  const a = await ok(call('POST', '/api/articles', { name: 'Aperol Smart', pack_size: '0,7 l', price_net: 9.8, supplier_id: metro }));
  const s = await ok(call('PUT', `/api/articles/${a.id}/sizes`, { rule: 'main', variants: [{ label: '1 l', price_net: 12.5 }] }));
  const big = s.sizes.find((x) => !x.main);
  const list = L.createList(db, admin, { title: 'Größe PC' });
  L.upsertItem(db, admin, () => true, list, a.id, { qty: 2, mode: 'set' });
  let l = L.loadList(db, list);
  let it = l.items.find((i) => i.article_id === a.id);
  assert.deepEqual(it.sizes.map((x) => x.label), ['0,7 l', '1 l']);
  l = await ok(call('PUT', `/api/lists/${list}/items/${it.id}`, { variant_id: big.id }));
  it = l.items.find((i) => i.article_id === a.id);
  assert.equal(it.pack_size, '1 l'); assert.equal(it.unit_price_est, 12.5);
  l = await ok(call('PUT', `/api/lists/${list}/items/${it.id}`, { variant_id: 0 }));
  it = l.items.find((i) => i.article_id === a.id);
  assert.equal(it.pack_size, '0,7 l'); assert.equal(it.unit_price_est, 9.8);
  // Angebot für die große Flasche bei Hans → Tipp je Liter in der Vorschlagsliste
  await ok(call('PUT', `/api/articles/${a.id}/prices`, { rows: [{ supplier_id: hans, variant_id: big.id, price_net: 10, valid_until: day(5) }] }));
  const sm = await ok(call('GET', `/api/lists/${list}/smart`));
  assert.equal(sm.items.find((x) => x.article_id === a.id), undefined, 'gleiche Größe: kein anderer Lieferant bekannt');
  assert.equal(sm.no_data >= 1, true);
  // Größe ohne Preis: kein Grundpreis (nicht der 0,7-l-Preis) und kein falscher Literpreis-Tipp
  const noPrice = await ok(call('POST', '/api/articles', { name: 'Lillet Smart', pack_size: '0,75 l', price_net: 11, supplier_id: metro }));
  const ns = await ok(call('PUT', `/api/articles/${noPrice.id}/sizes`, { rule: 'main', variants: [{ label: '1,5 l' }] }));
  const nv = ns.sizes.find((x) => !x.main);
  assert.deepEqual(O.candidates(db, noPrice.id, nv.id), []);
  await ok(call('PUT', `/api/articles/${noPrice.id}/prices`, { rows: [{ supplier_id: hans, price_net: 10.5 }] }));
  const l3 = L.createList(db, admin, { title: 'ohne Preis' });
  L.upsertItem(db, admin, () => true, l3, noPrice.id, { qty: 2, mode: 'set' });
  const s3 = await ok(call('GET', `/api/lists/${l3}/smart`));
  assert.equal(s3.items[0].tip, null);
});

test('Duplizieren kopiert Größen, Regel und Lieferantenpreise; CSV mit Größen hin und zurück', async () => {
  const a = db.get("SELECT id FROM articles WHERE name = 'Aperol Smart'");
  await ok(call('PUT', `/api/articles/${a.id}/sizes`, { rule: 'cheapest', variants: [{ label: '1 l', price_net: 12.5 }, { label: '1,5 l', price_net: 18 }] }));
  const big = db.get("SELECT id FROM article_variants WHERE article_id = ? AND label = '1,5 l'", a.id);
  await ok(call('PUT', `/api/articles/${a.id}/prices`, { rows: [{ supplier_id: hans, price_net: 9 }, { supplier_id: hans, variant_id: big.id, price_net: 16 }] }));
  const d = await ok(call('POST', `/api/articles/${a.id}/duplicate`));
  const ds = await ok(call('GET', `/api/articles/${d.id}/sizes`));
  assert.equal(ds.rule, 'cheapest'); assert.deepEqual(ds.sizes.map((x) => x.label), ['0,7 l', '1 l', '1,5 l']);
  const dp = await ok(call('GET', `/api/articles/${d.id}/prices`));
  assert.deepEqual(dp.rows.map((x) => [x.supplier_name, x.variant_label, x.price_net]).sort(), [['Getränke Hans', '1,5 l', 16], ['Getränke Hans', null, 9]].sort());
  assert.notEqual(dp.rows.find((x) => x.variant_label).variant_id, big.id, 'Größe zeigt auf die Kopie');

  // CSV-Export enthält Größen und Regel
  const csv = (await call('GET', '/api/articles/export.csv')).data;
  const head = csv.replace(/^\uFEFF/, '').split('\r\n')[0].split(';');
  assert.ok(head.includes('Weitere Größen') && head.includes('Größen-Regel'));
  const row = csv.split('\r\n').find((l) => l.includes('Aperol Smart;'));
  assert.match(row, /1 l=12,5 \| 1,5 l=18;Günstigste/);
  const no = db.get('SELECT article_no FROM articles WHERE id = ?', a.id).article_no;
  // Import: Größen ändern, Größen-ID der bestehenden bleibt
  const one = db.get("SELECT id FROM article_variants WHERE article_id = ? AND label = '1 l'", a.id).id;
  let r = await ok(call('POST', '/api/articles/import', { csv: `Artikelnummer;Artikelname;Weitere Größen;Größen-Regel\n${no};Aperol Smart;1 l=13 | 3 l=30;Hauptgröße` }));
  assert.equal(r.errors.length, 0, r.errors.join());
  let s = await ok(call('GET', `/api/articles/${a.id}/sizes`));
  assert.equal(s.rule, 'main'); assert.deepEqual(s.sizes.map((x) => [x.label, x.price]), [['0,7 l', 9.8], ['1 l', 13], ['3 l', 30]]);
  assert.equal(s.sizes.find((x) => x.label === '1 l').id, one);
  // Spalte fehlt → Größen bleiben; Spalte leer → keine weiteren Größen
  await ok(call('POST', '/api/articles/import', { csv: `Artikelnummer;Artikelname\n${no};Aperol Smart` }));
  assert.equal((await ok(call('GET', `/api/articles/${a.id}/sizes`))).sizes.length, 3);
  r = await ok(call('POST', '/api/articles/import', { csv: `Artikelnummer;Artikelname;Weitere Größen\n${no};Aperol Smart;` }));
  assert.equal((await ok(call('GET', `/api/articles/${a.id}/sizes`))).sizes.length, 1);
});

test('Zusammenführen zweier Geräte nimmt Lieferantenpreise mit', async () => {
  const exp = M.exportArticles(db);
  const c = exp.articles.find((x) => x.name === 'Cola Test 1 l');
  assert.ok(c.prices.some((p) => p.supplier === 'Getränke Hans' && p.price_net === 1.1));
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'ek-off2-'));
  const app2 = createApp({ ...config, dataDir: dir2, dbFile: path.join(dir2, 'db.sqlite'), backupDir: path.join(dir2, 'b') }, { log() {}, error() {} });
  try {
    const db2 = app2.db;
    const admin2 = db2.get("SELECT * FROM users WHERE username = 'admin'");
    M.apply(db2, admin2, { articles: [c], alias: [], recodes: [] });
    const id2 = db2.get("SELECT id FROM articles WHERE name = 'Cola Test 1 l'").id;
    const rows = O.list(db2, id2).rows;
    assert.ok(rows.some((p) => p.supplier_name === 'Getränke Hans' && p.price_net === 1.1));
  } finally { app2.mobile.stop(); app2.db.close(); fs.rmSync(dir2, { recursive: true, force: true }); }
});
