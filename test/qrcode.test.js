'use strict';
/**
 * QR-Code-Erzeuger (public/js/qrcode.js). Die Fingerabdrücke stammen von Codes, die mit einem
 * unabhängigen Leser (ZXing) bei 180 dpi – der Auflösung eines Brother P-touch – geprüft wurden.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');

const load = () => import(pathToFileURL(path.join(__dirname, '..', 'public', 'js', 'qrcode.js')).href);
const fp = (m) => crypto.createHash('sha256').update(m.map((r) => r.map((v) => (v ? 1 : 0)).join('')).join('\n')).digest('hex').slice(0, 16);

test('QR-Codes bleiben unverändert (geprüft mit ZXing)', async () => {
  const { qrMatrix } = await load();
  const cases = [['EK000001', 21, 'f9400059f14a5708'], ['4029764001807', 21, '1420d5a3f5d5f2e1'], ['Cola 0,2 l – Flasche', 25, 'e95c693a225e9a37'], ['X'.repeat(150), 49, 'f64c3fd91ffb957e']];
  for (const [text, size, hash] of cases) {
    const m = qrMatrix(text);
    assert.equal(m.length, size, text);
    assert.equal(fp(m), hash, text);
  }
});

test('Suchmuster in den Ecken und Grenzen', async () => {
  const { qrMatrix, qrSvg } = await load();
  const m = qrMatrix('EK000123');
  const n = m.length;
  for (const [x, y] of [[0, 0], [n - 7, 0], [0, n - 7]]) {
    assert.ok(m[y][x] && m[y + 6][x + 6] && !m[y + 1][x + 1] && m[y + 3][x + 3], 'Suchmuster');
  }
  assert.throws(() => qrMatrix('X'.repeat(400)), /zu lang/);
  assert.match(qrSvg('EK000123', { size: '18mm' }), /^<svg[^>]+width="18mm"/);
});
