'use strict';
/** Start ohne Anmeldung (Windows-Programm, nur dieses Gerät). */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../src/app');

const quiet = { log() {}, error() {} };
function start(autoLogin) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ek-auto-'));
  const { db, server } = createApp({ isSea: false, dataDir: dir, dbFile: path.join(dir, 'db.sqlite'), backupDir: path.join(dir, 'backups'), port: 0, autoLogin }, quiet);
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ db, server, base: `http://127.0.0.1:${server.address().port}` })));
}
const H = { 'X-EK-Client': '1', 'Content-Type': 'application/json' };

test('automatische Anmeldung nur mit Schalter', async () => {
  const off = await start(false);
  const r = await fetch(off.base + '/api/auth/auto', { method: 'POST', headers: H, body: '{}' });
  assert.equal(r.status, 403);
  off.server.close(); off.db.close();

  const on = await start(true);
  const a = await fetch(on.base + '/api/auth/auto', { method: 'POST', headers: H, body: '{}' });
  assert.equal(a.status, 200);
  const cookie = a.headers.get('set-cookie').split(';')[0];
  const me = await (await fetch(on.base + '/api/auth/me', { headers: { ...H, Cookie: cookie } })).json();
  assert.equal(me.user.role, 'admin');
  assert.equal(me.auto_login, true);
  assert.equal(me.default_admin_password, false, 'kein Passwort-Hinweis ohne Anmeldung');
  // Sitzung abgelaufen (z. B. über Nacht offen) → still erneut anmelden möglich
  on.db.run("UPDATE sessions SET expires_at = '2000-01-01T00:00:00.000Z', last_seen_at = '2000-01-01T00:00:00.000Z'");
  assert.equal((await fetch(on.base + '/api/auth/me', { headers: { ...H, Cookie: cookie } })).status, 401);
  const again = await fetch(on.base + '/api/auth/auto', { method: 'POST', headers: H, body: '{}' });
  assert.equal(again.status, 200);
  const c2 = again.headers.get('set-cookie').split(';')[0];
  assert.equal((await fetch(on.base + '/api/auth/me', { headers: { ...H, Cookie: c2 } })).status, 200);
  on.server.close(); on.db.close();
});
