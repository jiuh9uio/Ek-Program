'use strict';
/** Anmeldungen im Protokoll mit Gerät: Handy mit eigenem Namen, Browser per Gerätetyp, Programm selbst per Gerätename. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../src/app');
const D = require('../src/services/device');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ek-dev-'));
const config = { isSea: false, dataDir: dir, dbFile: path.join(dir, 'db.sqlite'), backupDir: path.join(dir, 'b'), port: 0, host: '127.0.0.1' };
const { db, server, mobile } = createApp(config, { log() {}, error() {} });
let base;
const call = async (method, url, body, ua) => {
  const r = await fetch(base + url, { method, headers: { 'X-EK-Client': '1', 'Content-Type': 'application/json', ...(ua ? { 'User-Agent': ua } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json().catch(() => null) };
};
const lastAudit = (action) => { const r = db.get('SELECT details FROM audit_log WHERE action = ? ORDER BY id DESC LIMIT 1', action); return r && JSON.parse(r.details); };
test.before(async () => { await new Promise((r) => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${server.address().port}`; });
test.after(() => { mobile.stop(); server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('Gerätetyp aus der Browser-Kennung', () => {
  assert.equal(D.guess('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X)'), 'iPhone');
  assert.equal(D.guess('Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36'), 'Android (SM-S918B)');
  assert.equal(D.guess('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), 'Windows-PC');
  assert.equal(D.of(db, { socket: { remoteAddress: '192.168.1.20' }, headers: { 'user-agent': 'x (iPhone; …)' } }, '  Dienst-iPhone Bar  ')['Gerät'], 'Dienst-iPhone Bar · iPhone');
  assert.equal(D.of(db, { socket: { remoteAddress: '192.168.1.20' }, headers: {} }, 'x').IP, '192.168.1.20');
});

test('Anmeldung und Fehlversuch stehen mit Gerät im Protokoll', async () => {
  db.setSetting('sync_name', 'Büro-PC');
  assert.equal((await call('POST', '/api/auth/login', { username: 'admin', password: 'falsch' })).status, 401);
  assert.match(lastAudit('Anmeldung fehlgeschlagen')['Gerät'], /Büro-PC/);
  assert.equal((await call('POST', '/api/auth/login', { username: 'admin', password: 'admin' })).status, 200);
  assert.equal(lastAudit('Anmeldung')['Gerät'], 'dieses Gerät (Büro-PC)');
  // Handy mit selbst vergebenem Namen
  db.setSetting('mobile_enabled', true);
  const staff = db.get("SELECT id FROM users WHERE username = 'admin'").id;
  db.setSetting('mobile_user_ids', [staff]);
  const k = require('../src/services/mobile').settings(db).key;
  assert.equal((await call('POST', '/api/mobile/login', { k, user_id: staff, device: 'Dienst-iPhone Bar' }, 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5)')).status, 200);
  assert.equal(lastAudit('Anmeldung (Handy)')['Gerät'], 'dieses Gerät (Büro-PC)', 'localhost zählt als dieses Gerät');
});
