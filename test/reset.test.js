'use strict';
/** Alle Artikel zurücksetzen: vorher Sicherung, danach leer – und per Wiederherstellung rückgängig. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../src/app');
const { seedDemo } = require('../src/db/seed');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ek-reset-'));
const config = { isSea: false, dataDir: dir, dbFile: path.join(dir, 'db.sqlite'), backupDir: path.join(dir, 'b'), port: 0, host: '127.0.0.1' };
const { db, server, mobile } = createApp(config, { log() {}, error() {} });
db.transaction(() => seedDemo(db));
let base; let cookie = '';
async function call(method, url, body) {
  const r = await fetch(base + url, { method, headers: { 'X-EK-Client': '1', 'Content-Type': 'application/json', Cookie: cookie }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  return { status: r.status, data: await r.json().catch(() => null) };
}
test.before(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  assert.equal((await call('POST', '/api/auth/login', { username: 'admin', password: 'admin' })).status, 200);
});
test.after(() => { mobile.stop(); server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('Alle Artikel zurücksetzen löscht Artikel samt Listen und ist rückgängig zu machen', async () => {
  const before = db.get('SELECT COUNT(*) AS n FROM articles').n;
  assert.ok(before > 5);
  const cats = db.get('SELECT COUNT(*) AS n FROM categories').n;
  const list = await call('POST', '/api/lists', { title: 'Test' });
  assert.equal(list.status, 200);
  const art = db.get('SELECT id FROM articles LIMIT 1');
  assert.equal((await call('POST', `/api/lists/${list.data.id}/items`, { article_id: art.id, qty: 2 })).status, 200);
  assert.equal((await call('POST', `/api/articles/${art.id}/correct-stock`, { stock: 3, note: 'Test' })).status, 200);

  const bad = await call('POST', '/api/articles-reset', { confirm: 'ja' });
  assert.equal(bad.status, 422);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM articles').n, before, 'ohne Bestätigung passiert nichts');

  const r = await call('POST', '/api/articles-reset', { confirm: 'zurücksetzen' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.deleted, before);
  assert.match(r.data.backup, /vorartikelreset/);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM articles').n, 0);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM purchase_lists').n, 0);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM categories').n, cats, 'Kategorien bleiben');

  const u = await call('POST', `/api/backups/${r.data.backup}/restore`, {});
  assert.equal(u.status, 200, JSON.stringify(u.data));
  assert.equal(db.get('SELECT COUNT(*) AS n FROM articles').n, before, 'Rückgängig stellt alles wieder her');
});
