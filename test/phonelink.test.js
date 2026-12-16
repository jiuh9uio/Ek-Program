'use strict';
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
/** Handy mit einer Einkaufsliste am PC koppeln: QR-Code → Handy scannt → Positionen landen live in der Liste. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const net = require('node:net');
const path = require('node:path');
const { createApp } = require('../src/app');
const { seedDemo } = require('../src/db/seed');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ek-link-'));
const config = { isSea: false, dataDir: dir, dbFile: path.join(dir, 'db.sqlite'), backupDir: path.join(dir, 'b'), port: 0, host: '127.0.0.1' };
const { db, server, mobile } = createApp(config, { log() {}, error() {} });
db.transaction(() => seedDemo(db));
let base; let lanBase;

function client(origin) {
  let cookie = '';
  return async (method, url, body) => {
    const r = await fetch(origin() + url, { method, headers: { 'X-EK-Client': '1', 'Content-Type': 'application/json', Cookie: cookie }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return { status: r.status, data: await r.json().catch(() => null) };
  };
}
const pc = client(() => base);
const ok = async (p) => { const r = await p; assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data; };

test.before(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  const port = await new Promise((r) => { const s = net.createServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
  db.setSetting('mobile_https_port', port);
  lanBase = `https://127.0.0.1:${port}`;
  await ok(pc('POST', '/api/auth/login', { username: 'admin', password: 'admin' }));
});
test.after(() => { mobile.stop(); server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('PC zeigt QR-Code, Handy koppelt sich und schreibt direkt in die Liste', async () => {
  assert.equal(db.getSetting('mobile_enabled', false), false, 'Handy-Zugang für Mitarbeiter bleibt aus');
  const list = await ok(pc('POST', '/api/lists', { title: 'Rundgang' }));
  const link = await ok(pc('POST', '/api/mobile/link', { list_id: list.id }));
  assert.ok(link.token.length > 20);
  assert.equal(mobile.status().running, true, 'WLAN-Zugang wurde für die Kopplung gestartet');

  const phone = client(() => lanBase);
  assert.equal((await phone('POST', '/api/mobile/pair', { p: 'falsch' })).status, 403);
  const pr = await ok(phone('POST', '/api/mobile/pair', { p: link.token }));
  assert.equal(pr.list.id, list.id);
  const me = await ok(phone('GET', '/api/mobile/me'));
  assert.equal(me.link.number, list.number);

  // Artikel per Code suchen und Menge setzen
  const art = db.get("SELECT id FROM articles WHERE active = 1 AND department = 'service' AND units_per_order > 1 LIMIT 1")
    || db.get("SELECT id FROM articles WHERE active = 1 AND department = 'service' LIMIT 1");
  let r = await ok(phone('POST', '/api/mobile/link/set', { article_id: art.id, qty: 24 }));
  assert.equal(r.items.length, 1);
  r = await ok(phone('POST', '/api/mobile/link/set', { article_id: art.id, qty: 48 }));
  assert.equal(r.items[0].qty, 48, 'erneutes Scannen ändert die Menge, statt doppelt zu zählen');

  // PC sieht das Handy und die Position
  const st = await ok(pc('GET', `/api/mobile/link/${list.id}/status`));
  assert.equal(st.phones.length, 1);
  assert.equal(st.positions, 1);
  const full = await ok(pc('GET', `/api/lists/${list.id}`));
  assert.equal(full.items[0].qty, 48);
  assert.equal(full.items[0].source, 'mobile');

  // Menge 0 entfernt die Position wieder
  r = await ok(phone('POST', '/api/mobile/link/set', { article_id: art.id, qty: 0 }));
  assert.equal(r.items.length, 0);
  await ok(phone('POST', '/api/mobile/link/set', { article_id: art.id, qty: 12 }));

  // gekoppeltes Handy kommt nicht an die normale Programm-Schnittstelle
  assert.equal((await phone('GET', '/api/articles')).status, 404);

  // Liste wird bestellt → Handy wird abgemeldet
  await ok(pc('POST', `/api/lists/${list.id}/status`, { status: 'ordered' }));
  assert.equal((await phone('GET', '/api/mobile/link/items')).status, 401);
});

test('PC trennt das Handy', async () => {
  const list = await ok(pc('POST', '/api/lists', { title: 'Zweiter Rundgang' }));
  const link = await ok(pc('POST', '/api/mobile/link', { list_id: list.id }));
  const phone = client(() => lanBase);
  await ok(phone('POST', '/api/mobile/pair', { p: link.token }));
  assert.equal((await ok(pc('DELETE', `/api/mobile/link/${list.id}`))).removed, 1);
  assert.equal((await phone('GET', '/api/mobile/me')).status, 401);
  assert.equal((await phone('POST', '/api/mobile/pair', { p: link.token })).status, 403, 'Code nach dem Trennen ungültig');
});
