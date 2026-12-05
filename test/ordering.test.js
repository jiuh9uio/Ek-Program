'use strict';
/** Bestellen je Lieferant (E-Mail/Bon) und feste Einkaufsrunden. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { createApp } = require('../src/app');
const { seedDemo } = require('../src/db/seed');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ek-order-'));
const { db, server } = createApp({ isSea: false, dataDir: dir, dbFile: path.join(dir, 'db.sqlite'), backupDir: path.join(dir, 'b'), port: 0 }, { log() {}, error() {} });
db.transaction(() => seedDemo(db));
let base; let cookie = '';
async function call(method, url, body) {
  const r = await fetch(base + url, { method, headers: { 'X-EK-Client': '1', 'Content-Type': 'application/json', Cookie: cookie }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  const data = (r.headers.get('content-type') || '').includes('json') ? await r.json() : await r.text();
  return { status: r.status, data };
}
const ok = async (p) => { const r = await p; assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data; };

// Simulierter Bondrucker (ESC/POS über TCP) und SMTP-Server
const bons = [];
const printer = net.createServer((s) => { const c = []; s.on('data', (d) => { c.push(d); if (d.length === 9 && d[0] === 0x10) s.write(Buffer.from([0x12, 0x12, 0x12])); }); s.on('end', () => { bons.push(Buffer.concat(c).toString('latin1')); s.end(); }); s.on('error', () => {}); });
const mails = [];
const smtp = net.createServer((s) => {
  let data = false; let buf = ''; let msg = { to: [] };
  s.write('220 test\r\n');
  s.on('data', (d) => {
    buf += d.toString();
    let i;
    while ((i = buf.indexOf('\r\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 2);
      if (data) { if (line === '.') { data = false; mails.push(msg); msg = { to: [] }; s.write('250 ok\r\n'); } else msg.body = (msg.body || '') + line + '\n'; continue; }
      const u = line.toUpperCase();
      if (u.startsWith('EHLO') || u.startsWith('HELO')) s.write('250-test\r\n250 OK\r\n');
      else if (u.startsWith('RCPT TO')) { msg.to.push(line.slice(8).replace(/[<>]/g, '').trim()); s.write('250 ok\r\n'); } else if (u === 'DATA') { data = true; s.write('354 go\r\n'); } else if (u === 'QUIT') { s.write('221 bye\r\n'); s.end(); } else s.write('250 ok\r\n');
    }
  });
  s.on('error', () => {});
});

let huber; let metro;
test.before(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  await new Promise((r) => printer.listen(0, '127.0.0.1', r));
  await new Promise((r) => smtp.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  await ok(call('POST', '/api/auth/login', { username: 'admin', password: 'admin' }));
  await ok(call('POST', '/api/printers', { name: 'Bon WLAN', protocol: 'escpos_tcp', host: '127.0.0.1', port: printer.address().port, is_default: true }));
  for (const [k, val] of Object.entries({ smtp_host: '127.0.0.1', smtp_port: smtp.address().port, smtp_secure: 'none', smtp_from: 'service@hotel.test', company_name: 'Hotel Test' })) db.setSetting(k, val);
  const sups = await ok(call('GET', '/api/suppliers'));
  [huber, metro] = sups;
});
test.after(() => { server.close(); printer.close(); smtp.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('Bestellweg je Lieferant: E-Mail braucht Adresse', async () => {
  const bad = await call('PUT', `/api/suppliers/${huber.id}`, { ...huber, email: '', order_via: 'email' });
  assert.equal(bad.status, 422);
  await ok(call('PUT', `/api/suppliers/${huber.id}`, { ...huber, email: 'bestellung@huber.test', order_via: 'email' }));
  await ok(call('PUT', `/api/suppliers/${metro.id}`, { ...metro, order_via: 'print' }));
  // ohne order_via bleibt der Weg erhalten
  await ok(call('PUT', `/api/suppliers/${huber.id}`, { name: huber.name, email: 'bestellung@huber.test' }));
  assert.equal(db.get('SELECT order_via FROM suppliers WHERE id = ?', huber.id).order_via, 'email');
});

test('Ein Knopf: Huber per E-Mail, Metro als Bon, Liste dann „Bestellt“', async () => {
  const a1 = db.get('SELECT id FROM articles WHERE supplier_id = ? LIMIT 1', huber.id);
  const a2 = db.get('SELECT id FROM articles WHERE supplier_id = ? LIMIT 1', metro.id);
  const l = await ok(call('POST', '/api/lists', { title: 'Bestelltest' }));
  await ok(call('POST', `/api/lists/${l.id}/items`, { article_id: a1.id, qty: 3 }));
  await ok(call('POST', `/api/lists/${l.id}/items`, { article_id: a2.id, qty: 2 }));
  const plan = await ok(call('GET', `/api/lists/${l.id}/order-plan`));
  const g = (id) => plan.groups.find((x) => x.supplier_id === id);
  assert.equal(g(huber.id).via, 'email');
  assert.equal(g(metro.id).via, 'print');
  assert.equal(g(huber.id).problem, null);
  const r = await ok(call('POST', `/api/lists/${l.id}/order`, { note: 'Bitte bis Freitag' }));
  assert.equal(r.all_ok, true, JSON.stringify(r.results));
  assert.equal(r.status, 'ordered');
  assert.equal(mails.length, 1);
  assert.deepEqual(mails[0].to, ['bestellung@huber.test']);
  const b64 = mails[0].body.split('Content-Transfer-Encoding: base64\n\n')[1].split('--')[0].replace(/\s/g, '');
  assert.match(Buffer.from(b64, 'base64').toString('utf8'), /Bitte bis Freitag/);
  assert.match(mails[0].body, /application\/pdf/);
  assert.equal(bons.length, 1);
  assert.match(bons[0], /Lieferant: Gro.markt/);
  assert.match(bons[0], /Aperol/);
  assert.doesNotMatch(bons[0], /Coca-Cola/);
});

test('Fehlender Drucker wird gemeldet, nichts auf „Bestellt“', async () => {
  db.run('UPDATE printers SET active = 0');
  const a2 = db.get('SELECT id FROM articles WHERE supplier_id = ? LIMIT 1', metro.id);
  const l = await ok(call('POST', '/api/lists', { title: 'Ohne Drucker' }));
  await ok(call('POST', `/api/lists/${l.id}/items`, { article_id: a2.id, qty: 1 }));
  const r = await ok(call('POST', `/api/lists/${l.id}/order`, {}));
  assert.equal(r.all_ok, false);
  assert.match(r.results[0].error, /Bondrucker/);
  assert.equal(r.status, 'draft');
  db.run('UPDATE printers SET active = 1');
});

test('Feste Einkaufsrunden: speichern, starten, löschen', async () => {
  const locs = await ok(call('GET', '/api/locations'));
  const bar = locs.find((x) => x.name === 'Bar') || locs[0];
  const r = await ok(call('POST', '/api/rounds', { name: 'Bar', location_ids: [bar.id], only_minmax: true }));
  assert.deepEqual(r.location_ids, [bar.id]);
  assert.equal((await call('POST', '/api/rounds', { name: 'Bar' })).status, 422);
  const c = await ok(call('POST', `/api/rounds/${r.id}/start`));
  assert.match(c.list_title || '', /^Bar \d\d\.\d\d\.\d{4}$/);
  assert.ok(c.items.length > 0);
  assert.ok(c.items.every((i) => i.location_name === bar.name));
  assert.equal((await ok(call('GET', '/api/rounds'))).length, 1);
  await ok(call('DELETE', `/api/rounds/${r.id}`));
  assert.equal((await ok(call('GET', '/api/rounds'))).length, 0);
});
