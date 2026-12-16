'use strict';
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
/** WLAN-Zugriff per https: ganzes Programm verschlüsselt erreichbar, Dienst selbst nur lokal. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../src/app');
const { startLanHttps } = require('../src/services/lanhttps');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ek-lan-'));
const config = { isSea: false, dataDir: dir, dbFile: path.join(dir, 'db.sqlite'), backupDir: path.join(dir, 'b'), port: 0, host: '127.0.0.1', autoLogin: true };
const { db, server, mobile } = createApp(config, { log() {}, error() {} });
let lan;
test.before(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  config.port = server.address().port;
  lan = await startLanHttps({ db, server, port: 0, host: '127.0.0.1' });
  config.lanHttpsPort = lan.address().port;
});
test.after(() => { lan.close(); mobile.stop(); server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('Programm ist per https erreichbar, Anmeldung funktioniert, Adressen zeigen https', async () => {
  const base = `https://127.0.0.1:${config.lanHttpsPort}`;
  const page = await fetch(base + '/');
  assert.equal(page.status, 200);
  assert.match(await page.text(), /<html/i);
  const r = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'X-EK-Client': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: 'admin' }) });
  assert.equal(r.status, 200);
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const s = await (await fetch(base + '/api/settings', { headers: { 'X-EK-Client': '1', Cookie: cookie } })).json();
  assert.equal(s.lan_mode, 'https');
  assert.ok(s.lan_urls.every((u) => u.startsWith('https://')));
});
