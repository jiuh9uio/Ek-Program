'use strict';
/** Nachfüllen: Artikel einrichten, am Handy anfordern, am PC erledigen – Verbrauch wird am Konzentrat abgebucht. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../src/app');
const { seedDemo } = require('../src/db/seed');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ek-refill-'));
const config = { isSea: false, dataDir: dir, dbFile: path.join(dir, 'db.sqlite'), backupDir: path.join(dir, 'b'), port: 0, host: '127.0.0.1' };
const { db, server, mobile } = createApp(config, { log() {}, error() {} });
db.transaction(() => seedDemo(db));
let base; const jar = { pc: '', phone: '' };
async function call(who, method, url, body) {
  const r = await fetch(base + url, { method, headers: { 'X-EK-Client': '1', 'Content-Type': 'application/json', Cookie: jar[who] }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) jar[who] = sc.split(';')[0];
  return { status: r.status, data: await r.json().catch(() => null) };
}
const ok = async (p) => { const r = await p; assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data; };
test.before(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  await ok(call('pc', 'POST', '/api/auth/login', { username: 'admin', password: 'admin' }));
});
test.after(() => { mobile.stop(); server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('Kategorie Housekeeping ist da', () => {
  assert.ok(db.get("SELECT id FROM categories WHERE name = 'Housekeeping'"));
});

test('Nachfüllen: einrichten, anfordern (Handy), zusammenfassen, erledigen mit Abbuchung', async () => {
  const [flasche, konzentrat] = db.all('SELECT id, name FROM articles ORDER BY id LIMIT 2');
  // Konzentrat: 2 Einheiten gezählt, 1 Einheit reicht für 50 Sprühflaschen
  await ok(call('pc', 'POST', `/api/articles/${konzentrat.id}/correct-stock`, { stock: 2, note: 'Test' }));
  let r = await call('pc', 'POST', '/api/refills', { article_id: flasche.id });
  assert.equal(r.status, 422, 'ohne Einrichtung kein Nachfüllen');
  r = await call('pc', 'PUT', `/api/refill-items/${flasche.id}`, { source_id: flasche.id, per_source: 50 });
  assert.equal(r.status, 422, 'nicht aus sich selbst');
  const it = await ok(call('pc', 'PUT', `/api/refill-items/${flasche.id}`, { source_id: konzentrat.id, per_source: '50' }));
  assert.equal(it.reach, 100);

  // Handy anmelden
  db.setSetting('mobile_enabled', true);
  const staff = db.get("SELECT id FROM users WHERE role = 'admin' LIMIT 1").id;
  db.setSetting('mobile_user_ids', [staff]);
  await ok(call('phone', 'POST', '/api/mobile/login', { k: require('../src/services/mobile').settings(db).key, user_id: staff }));
  const me = await ok(call('phone', 'GET', '/api/mobile/me'));
  assert.equal(me.refill, true);
  const list = await ok(call('phone', 'GET', '/api/mobile/refill'));
  assert.equal(list.items[0].id, flasche.id);
  await ok(call('phone', 'POST', '/api/mobile/refill', { article_id: flasche.id, qty: 2, note: 'Etage 2' }));
  const again = await ok(call('phone', 'POST', '/api/mobile/refill', { article_id: flasche.id, qty: 1, note: 'Etage 3' }));
  assert.equal(again.merged, true);
  const lookup = await ok(call('phone', 'GET', `/api/mobile/article/${flasche.id}`));
  assert.equal(lookup.refill, true);

  let st = await ok(call('pc', 'GET', '/api/refills'));
  assert.equal(st.open.length, 1);
  assert.equal(st.open[0].qty, 3);
  assert.equal(st.open[0].note, 'Etage 2 · Etage 3');
  assert.equal((await ok(call('pc', 'GET', '/api/refills/count'))).open, 1);

  const d = await ok(call('pc', 'POST', `/api/refills/${st.open[0].id}/done`, {}));
  assert.equal(d.used, 0.06);
  assert.equal(d.source_after, 1.94);
  assert.equal(db.get('SELECT current_stock FROM articles WHERE id = ?', konzentrat.id).current_stock, 1.94);
  assert.match(db.get('SELECT note FROM stock_movements WHERE article_id = ? ORDER BY id DESC LIMIT 1', konzentrat.id).note, /Nachgefüllt: 3/);
  r = await call('pc', 'POST', `/api/refills/${st.open[0].id}/done`, {});
  assert.equal(r.status, 422, 'nicht zweimal');

  // Verwerfen
  await ok(call('pc', 'POST', '/api/refills', { article_id: flasche.id }));
  st = await ok(call('pc', 'GET', '/api/refills'));
  await ok(call('pc', 'POST', `/api/refills/${st.open[0].id}/cancel`));
  st = await ok(call('pc', 'GET', '/api/refills'));
  assert.equal(st.open.length, 0); assert.equal(st.done.length, 2);
  // Einrichtung entfernen
  await ok(call('pc', 'DELETE', `/api/refill-items/${flasche.id}`));
  assert.equal((await ok(call('pc', 'GET', '/api/refills'))).items.length, 0);
});
