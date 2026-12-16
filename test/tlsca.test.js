'use strict';
/** Eigene Zertifizierungsstelle: Handy installiert sie einmal, danach ist die Verbindung ohne Warnung gültig. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const https = require('node:https');
const crypto = require('node:crypto');
const { createApp } = require('../src/app');
const { startLanHttps } = require('../src/services/lanhttps');
const MO = require('../src/services/mobile');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ek-ca-'));
const config = { isSea: false, dataDir: dir, dbFile: path.join(dir, 'db.sqlite'), backupDir: path.join(dir, 'b'), port: 0, host: '127.0.0.1' };
const { db, server, mobile } = createApp(config, { log() {}, error() {} });
let lan;
test.before(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  lan = await startLanHttps({ db, server, port: 0, host: '127.0.0.1' });
});
test.after(() => { lan.close(); mobile.stop(); server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

const get = (p, opts = {}) => new Promise((resolve, reject) => {
  https.get({ host: '127.0.0.1', port: lan.address().port, path: p, ...opts }, (res) => {
    const c = []; res.on('data', (d) => c.push(d)); res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'], body: Buffer.concat(c) }));
  }).on('error', reject);
});

test('Verbindung ist mit installierter Zertifizierungsstelle gültig (ohne Warnung)', async () => {
  const caPem = MO.ca(db).cert;
  const r = await get('/api/health', { ca: caPem, rejectUnauthorized: true });
  assert.equal(r.status, 200);
  // ohne installierte CA: wird abgelehnt (das ist die Warnung im Browser)
  await assert.rejects(get('/api/health', { rejectUnauthorized: true }));
});

test('Server-Zertifikat: max. 825 Tage, wird bei neuer Adresse neu ausgestellt, CA bleibt gleich', () => {
  const c1 = MO.ca(db).cert;
  const leaf = db.getSetting('mobile_leaf', null);
  const x = new crypto.X509Certificate(leaf.cert);
  const days = (new Date(x.validTo) - new Date(x.validFrom)) / 86400e3;
  assert.ok(days <= 825, `Gültigkeit ${days} Tage`);
  assert.ok(x.checkIssued(new crypto.X509Certificate(c1)));
  db.setSetting('mobile_leaf', { ...leaf, ips: [] }); // so tun, als hätte sich die WLAN-Adresse geändert
  MO.tls(db);
  const leaf2 = db.getSetting('mobile_leaf', null);
  if (MO.lanAddresses().length) assert.notEqual(leaf2.cert, leaf.cert);
  assert.equal(MO.ca(db).cert, c1);
});

test('Profil (iPhone) und Zertifikat (Android) lassen sich ohne Anmeldung laden', async () => {
  const insecure = { rejectUnauthorized: false };
  const p = await get('/api/mobile/ca.mobileconfig', insecure);
  assert.equal(p.status, 200);
  assert.match(p.type, /apple-aspen-config/);
  assert.match(p.body.toString(), /com\.apple\.security\.root/);
  const c = await get('/api/mobile/ca.crt', insecure);
  assert.equal(c.status, 200);
  assert.ok(new crypto.X509Certificate(c.body).ca);
});
