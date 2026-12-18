'use strict';
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
/** Abgleich zwischen zwei Geräten: vergleichen, holen, schieben – gerätebezogene Einstellungen bleiben. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../src/app');
const { seedDemo } = require('../src/db/seed');
const { startLanHttps } = require('../src/services/lanhttps');

function device(name, demo) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `ek-sync-${name}-`));
  const config = { isSea: false, dataDir: dir, dbFile: path.join(dir, 'db.sqlite'), backupDir: path.join(dir, 'b'), port: 0, host: '127.0.0.1' };
  const app = createApp(config, { log() {}, error() {} });
  if (demo) app.db.transaction(() => seedDemo(app.db));
  let cookie = '';
  const d = { ...app, dir, config, name };
  d.call = async (method, url, body) => {
    const r = await fetch(d.base + url, { method, headers: { 'X-EK-Client': '1', 'Content-Type': 'application/json', Cookie: cookie }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return { status: r.status, data: await r.json().catch(() => null) };
  };
  return d;
}
const A = device('a', true); // Dell mit Artikeln
const B = device('b', false); // zweiter PC, leer
const ok = async (p) => { const r = await p; assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data; };
const count = (d) => d.db.get('SELECT COUNT(*) AS n FROM articles').n;

test.before(async () => {
  for (const d of [A, B]) {
    await new Promise((r) => d.server.listen(0, '127.0.0.1', r));
    d.base = `http://127.0.0.1:${d.server.address().port}`;
    d.lan = await startLanHttps({ db: d.db, server: d.server, port: 0, host: '127.0.0.1' });
    await ok(d.call('POST', '/api/auth/login', { username: 'admin', password: 'admin' }));
  }
});
test.after(() => { for (const d of [A, B]) { d.lan.close(); d.mobile.stop(); d.server.close(); d.db.close(); fs.rmSync(d.dir, { recursive: true, force: true }); } });

test('Abgleich: holen, schieben, Code und Erlaubnis werden geprüft', async () => {
  const a = await ok(A.call('GET', '/api/sync'));
  await ok(A.call('PUT', '/api/sync', { name: 'Dell Lager' }));
  // B trägt A ein – A hat den Abgleich aber noch nicht erlaubt
  await ok(B.call('PUT', '/api/sync', { peer_url: `127.0.0.1:${A.lan.address().port}`, peer_key: a.key, name: 'Büro-PC' }));
  let r = await B.call('GET', '/api/sync/compare');
  assert.equal(r.status, 502); assert.match(r.data.error, /nicht erlaubt/);
  await ok(A.call('PUT', '/api/sync', { enabled: true }));
  // falscher Code
  await ok(B.call('PUT', '/api/sync', { peer_key: 'falsch' }));
  r = await B.call('GET', '/api/sync/compare');
  assert.match(r.data.error, /Code stimmt nicht/);
  await ok(B.call('PUT', '/api/sync', { peer_key: a.key }));

  const cmp = await ok(B.call('GET', '/api/sync/compare'));
  assert.equal(cmp.there.name, 'Dell Lager');
  assert.ok(cmp.there.articles > 5); assert.equal(cmp.here.articles, 0);

  // Holen: B bekommt die Artikel von A, bleibt angemeldet, behält seine Abgleich-Einstellungen
  assert.equal(count(B), 0);
  await ok(B.call('POST', '/api/sync/pull'));
  assert.equal(count(B), count(A));
  const sb = await ok(B.call('GET', '/api/sync'));
  assert.equal(sb.name, 'Büro-PC'); assert.ok(sb.peer_key_set); assert.equal(sb.last_dir, 'pull');
  assert.ok(B.db.getSetting('sync_peer_fp', ''), 'Zertifikat des anderen Geräts gemerkt');
  const same = await ok(B.call('GET', '/api/sync/compare'));
  assert.equal(same.here.changes_since, 0); assert.equal(same.there.changes_since, 0);

  // Auf B einen Artikel ändern und rüberschieben
  const art = B.db.get('SELECT id, name FROM articles ORDER BY id LIMIT 1');
  await ok(B.call('PUT', `/api/articles/${art.id}`, { name: 'Geändert am Büro-PC' }));
  const after = await ok(B.call('GET', '/api/sync/compare'));
  assert.equal(after.here.changes_since, 1); assert.equal(after.there.changes_since, 0);
  await ok(B.call('POST', '/api/sync/push'));
  assert.equal(A.db.get('SELECT name FROM articles WHERE id = ?', art.id).name, 'Geändert am Büro-PC');
  assert.equal(A.db.getSetting('sync_name', ''), 'Dell Lager', 'A behält eigenen Namen');
  assert.equal(A.db.getSetting('sync_enabled', false), true, 'A erlaubt weiterhin den Abgleich');
  assert.ok(fs.readdirSync(path.join(A.dir, 'b')).some((f) => /vorwiederherstellung/.test(f)), 'A hat vorher gesichert');
  // A bleibt angemeldet
  await ok(A.call('GET', '/api/sync'));
});

test('Login-Codes für das andere Gerät: Adresse aus dem Abgleich, Port und Schlüssel von dort', async () => {
  // B ist mit A verbunden (aus dem Test oben). Handy-Zugang auf A noch aus → verständlicher Fehler
  let r = await B.call('GET', '/api/mobile/admin/peer');
  assert.equal(r.status, 409); assert.match(r.data.error, /ausgeschaltet/);
  A.db.setSetting('mobile_https_port', 20000 + Math.floor(Math.random() * 20000));
  await ok(A.call('PUT', '/api/mobile/admin', { enabled: true }));
  const st = await ok(A.call('GET', '/api/mobile/admin'));
  assert.ok(st.running);
  const p = await ok(B.call('GET', '/api/mobile/admin/peer'));
  assert.equal(p.name, 'Dell Lager');
  assert.equal(p.url, `https://127.0.0.1:${st.port}/m/#k=${A.db.getSetting('mobile_key')}`);
  const mine = await ok(B.call('GET', '/api/mobile/admin'));
  assert.equal(mine.peer_set, true); assert.equal(mine.device_name, 'Büro-PC');
  // ohne Abgleich-Code gibt A nichts heraus
  const raw = await fetch(`https://127.0.0.1:${A.lan.address().port}/api/sync/remote/mobile`, { headers: { 'X-EK-Client': '1' } });
  assert.notEqual(raw.status, 200);
});

test('Artikel zusammenführen: fehlende Artikel auf beide Seiten, doppelte QR-Codes werden neu vergeben', async () => {
  // Ausgangslage: beide Geräte haben denselben Stand (aus den Tests oben)
  const add = async (d, name, printed = false) => {
    const r = await ok(d.call('POST', '/api/articles', { name, article_no: '' }));
    const lab = await ok(d.call('POST', '/api/labels/data', { article_ids: [r.id], printed }));
    return { id: r.id, code: lab[0].code };
  };
  const a1 = await add(A, 'Nur auf A', true); // auf A schon gedruckt, klebt im Regal
  const b1 = await add(B, 'Nur auf B'); // auf B nur in der Vorschau angesehen
  assert.equal(a1.code, b1.code, 'beide Geräte haben unabhängig denselben Etiketten-Code vergeben');
  await add(A, 'Auf beiden'); await add(B, 'auf  BEIDEN');

  const pre = await ok(B.call('GET', '/api/sync/merge'));
  assert.deepEqual(pre.to_here, ['Nur auf A']);
  assert.deepEqual(pre.to_there, ['Nur auf B']);
  assert.equal(pre.reprint.length, 1, `nur einer der beiden Artikel braucht eine neue Nummer: ${JSON.stringify(pre.reprint)}`);
  // das gedruckte Etikett (auf A = „dort“) behält die Nummer
  assert.equal(pre.clashes.length, 1);
  assert.equal(pre.clashes[0].keep, 'there'); assert.equal(pre.clashes[0].why, 'gedruckt');
  assert.equal(pre.reprint[0].name, 'Nur auf B'); assert.equal(pre.reprint[0].printed, false);
  // von Hand umgestellt: dann muss das gedruckte neu
  const flip = await ok(B.call('GET', `/api/sync/merge?keep=${encodeURIComponent(JSON.stringify({ [a1.code]: 'here' }))}`));
  assert.equal(flip.clashes[0].keep, 'here'); assert.equal(flip.reprint[0].name, 'Nur auf A'); assert.equal(flip.reprint[0].printed, true);

  const res = await ok(B.call('POST', '/api/sync/merge', {}));
  assert.equal(res.here.added, 1); assert.equal(res.there.added, 1);
  for (const d of [A, B]) {
    assert.ok(d.db.get("SELECT id FROM articles WHERE name = 'Nur auf A'"), `${d.name}: Nur auf A`);
    assert.ok(d.db.get("SELECT id FROM articles WHERE name = 'Nur auf B'"), `${d.name}: Nur auf B`);
    assert.equal(d.db.get("SELECT COUNT(*) AS n FROM articles WHERE lower(replace(name, '  ', ' ')) = 'auf beiden'").n, 1, `${d.name}: kein Doppel`);
  }
  // Jeder Code zeigt auf beiden Geräten auf denselben Artikel
  const codeMap = (d) => new Map(d.db.all('SELECT ac.code, a.name FROM article_codes ac JOIN articles a ON a.id = ac.article_id').map((r) => [r.code, r.name.toLowerCase().replace(/\s+/g, ' ')]));
  const ca = codeMap(A); const cb = codeMap(B);
  for (const [code, name] of ca) if (cb.has(code)) assert.equal(cb.get(code), name, `Code ${code}`);
  for (const r of res.reprint) {
    assert.equal(ca.get(r.code), r.name.toLowerCase().replace(/\s+/g, ' '));
    assert.equal(cb.get(r.code), r.name.toLowerCase().replace(/\s+/g, ' '));
  }
  assert.equal(ca.get(a1.code), 'nur auf a', 'gedrucktes Etikett gilt weiter');
  assert.equal(cb.get(a1.code), 'nur auf a', 'und jetzt auch auf B');
  assert.ok(B.db.get('SELECT printed_at FROM article_codes WHERE code = ?', a1.code).printed_at, 'Druckvermerk kommt mit');
  assert.equal(res.reprint_ids.length, 0, 'nichts überkleben – das umnummerierte Etikett war nie gedruckt');
  // zweites Mal: nichts mehr zu tun
  const again = await ok(B.call('GET', '/api/sync/merge'));
  assert.equal(again.to_here.length + again.to_there.length + again.reprint.length, 0, JSON.stringify(again));
});
