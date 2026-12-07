'use strict';
// Der Handy-Zugang nutzt ein selbst signiertes Zertifikat
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
/** Handy-Zugang: QR-Schlüssel, freigegebene Konten, Warenkorb → Einkaufsliste, eingeschränkter WLAN-Zugang. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const net = require('node:net');
const path = require('node:path');
const { createApp } = require('../src/app');
const { seedDemo } = require('../src/db/seed');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ek-mob-'));
const config = { isSea: false, dataDir: dir, dbFile: path.join(dir, 'db.sqlite'), backupDir: path.join(dir, 'b'), port: 0, host: '127.0.0.1' };
const { db, server, mobile } = createApp(config, { log() {}, error() {} });
db.transaction(() => seedDemo(db));
let base;

function client(origin = () => base) {
  let cookie = '';
  return async (method, url, body) => {
    const r = await fetch(origin() + url, { method, redirect: 'manual', headers: { 'X-EK-Client': '1', 'Content-Type': 'application/json', Cookie: cookie }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const data = (r.headers.get('content-type') || '').includes('json') ? await r.json() : await r.text();
    return { status: r.status, data, headers: r.headers };
  };
}
const admin = client();
const phone = client();
const ok = async (p) => { const r = await p; assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data; };
let staff; let key;

test.before(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  config.port = server.address().port;
  base = `http://127.0.0.1:${config.port}`;
  await ok(admin('POST', '/api/auth/login', { username: 'admin', password: 'admin' }));
});
test.after(() => { mobile.stop(); server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('Einrichtung: Mitarbeiter anlegen, freigeben, Schlüssel', async () => {
  let s = await ok(admin('GET', '/api/mobile/admin'));
  assert.equal(s.enabled, false);
  s = await ok(admin('POST', '/api/mobile/admin/staff', { name: 'Anna Müller' }));
  staff = s.users.find((u) => u.display_name === 'Anna Müller');
  assert.ok(staff && staff.selected);
  assert.equal(staff.username, 'anna.muller');
  key = db.getSetting('mobile_key');
  assert.ok(key.length >= 20);
  // ausgeschaltet → Schlüssel gilt nicht
  assert.equal((await phone('GET', `/api/mobile/info?k=${key}`)).status, 403);
});

test('Handy: Konto wählen, nur freigegebene Konten, Sitzung ist eingeschränkt', async () => {
  // Port für den WLAN-Zugang: freien Port suchen
  const port = await new Promise((r) => { const s = net.createServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
  db.setSetting('mobile_https_port', port);
  const s = await ok(admin('PUT', '/api/mobile/admin', { enabled: true }));
  assert.equal(s.enabled, true);
  assert.equal(s.running, true, s.error || '');

  assert.equal((await phone('GET', '/api/mobile/info?k=falsch')).status, 403);
  const info = await ok(phone('GET', `/api/mobile/info?k=${key}`));
  assert.deepEqual(info.users.map((u) => u.display_name), ['Anna Müller']);
  const adminId = db.get("SELECT id FROM users WHERE username = 'admin'").id;
  assert.equal((await phone('POST', '/api/mobile/login', { k: key, user_id: adminId })).status, 403);
  await ok(phone('POST', '/api/mobile/login', { k: key, user_id: staff.id }));
  const me = await ok(phone('GET', '/api/mobile/me'));
  assert.equal(me.user.display_name, 'Anna Müller');
  // Handy-Sitzung darf nicht an die normale Programm-Schnittstelle
  assert.equal((await phone('GET', '/api/articles')).status, 403);
  assert.equal((await phone('GET', '/api/users')).status, 403);
});

test('Handy: scannen, Warenkorb abschicken → Einkaufsliste „Einkaufsbereit“', async () => {
  const arts = db.all("SELECT * FROM articles WHERE active = 1 AND archived = 0 AND department = 'service' ORDER BY id LIMIT 2");
  const a = await ok(phone('GET', `/api/mobile/lookup?code=${encodeURIComponent(arts[0].article_no)}`));
  assert.equal(a.id, arts[0].id);
  assert.ok('min' in a && 'max' in a && 'stock' in a && 'location' in a);
  assert.equal((await phone('GET', '/api/mobile/lookup?code=GIBTSNICHT')).status, 404);
  const found = await ok(phone('GET', `/api/mobile/search?q=${encodeURIComponent(arts[1].name.slice(0, 4))}`));
  assert.ok(found.some((x) => x.id === arts[1].id));

  // Mehr als MAX ist vom Handy erlaubt
  const r = await ok(phone('POST', '/api/mobile/submit', { items: [{ article_id: arts[0].id, qty: 999 }, { article_id: arts[1].id, qty: 2 }], note: 'dringend' }));
  const list = db.get('SELECT * FROM purchase_lists WHERE id = ?', r.id);
  assert.equal(list.status, 'ready');
  assert.match(list.title, /^Handy: Anna Müller/);
  assert.equal(list.note, 'dringend');
  assert.equal(list.created_by, staff.id);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM purchase_items WHERE list_id = ?', r.id).n, 2);
  assert.equal(db.get('SELECT source FROM purchase_items WHERE list_id = ? LIMIT 1', r.id).source, 'mobile');
  const recent = await ok(phone('GET', '/api/mobile/recent'));
  assert.equal(recent[0].number, r.number);
  assert.equal(recent[0].status_label, 'Einkaufsbereit');
  assert.equal((await phone('POST', '/api/mobile/submit', { items: [] })).status, 422);
  // fremde Liste drucken geht nicht
  const other = await ok(admin('POST', '/api/lists', { title: 'fremd' }));
  assert.equal((await phone('POST', `/api/mobile/print/${other.id}`)).status, 404);
});

test('WLAN-Zugang liefert nur die Handy-Seite und /api/mobile/*', async () => {
  const port = db.getSetting('mobile_https_port');
  const lan = client(() => `https://127.0.0.1:${port}`);
  const page = await lan('GET', '/m/');
  assert.equal(page.status, 200);
  assert.match(page.data, /Einkauf/);
  assert.equal((await lan('GET', '/')).status, 302);
  assert.equal((await lan('GET', '/index.html')).status, 404);
  assert.equal((await lan('GET', '/api/articles')).status, 404);
  assert.equal((await lan('POST', '/api/auth/login', { username: 'admin', password: 'admin' })).status, 404);
  assert.equal((await lan('GET', `/api/mobile/info?k=${key}`)).status, 200);
  assert.equal((await lan('GET', '/m/jsqr.js')).status, 200);
  const p2 = client(() => `https://127.0.0.1:${port}`);
  await ok(p2('POST', '/api/mobile/login', { k: key, user_id: staff.id }));
  await ok(p2('POST', '/api/mobile/logout'));
  assert.equal((await p2('GET', '/api/mobile/me')).status, 401);
});

test('Neuer QR-Code beendet Handy-Sitzungen, Abwählen sperrt das Konto', async () => {
  await ok(admin('POST', '/api/mobile/admin/reset-key', {}));
  assert.equal((await phone('GET', '/api/mobile/me')).status, 401);
  assert.equal((await phone('GET', `/api/mobile/info?k=${key}`)).status, 403);
  key = db.getSetting('mobile_key');
  await ok(phone('POST', '/api/mobile/login', { k: key, user_id: staff.id }));
  await ok(admin('PUT', '/api/mobile/admin', { user_ids: [] }));
  assert.equal((await phone('GET', '/api/mobile/me')).status, 401);
  const s = await ok(admin('PUT', '/api/mobile/admin', { enabled: false }));
  assert.equal(s.running, false);
});
