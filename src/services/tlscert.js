'use strict';
/**
 * Selbst signiertes Zertifikat (EC P-256, SHA-256) ohne Zusatzpakete – für die verschlüsselte
 * Handy-Seite im WLAN. Browser erlauben die Live-Kamera nur über https.
 */
const crypto = require('node:crypto');

// ---- minimaler DER-Encoder ----
function len(n) {
  if (n < 0x80) return Buffer.from([n]);
  const b = [];
  while (n > 0) { b.unshift(n & 0xff); n >>= 8; }
  return Buffer.from([0x80 | b.length, ...b]);
}
const tlv = (tag, body) => Buffer.concat([Buffer.from([tag]), len(body.length), body]);
const seq = (...items) => tlv(0x30, Buffer.concat(items));
const set = (...items) => tlv(0x31, Buffer.concat(items));
const ctx = (n, body, constructed = true) => tlv((constructed ? 0xa0 : 0x80) | n, body);
function int(buf) {
  let b = Buffer.isBuffer(buf) ? buf : Buffer.from([buf]);
  if (b[0] & 0x80) b = Buffer.concat([Buffer.from([0]), b]);
  return tlv(0x02, b);
}
function oid(s) {
  const p = s.split('.').map(Number);
  const out = [40 * p[0] + p[1]];
  for (const n of p.slice(2)) {
    const bytes = [n & 0x7f];
    let v = n >> 7;
    while (v > 0) { bytes.unshift(0x80 | (v & 0x7f)); v >>= 7; }
    out.push(...bytes);
  }
  return tlv(0x06, Buffer.from(out));
}
const utf8 = (s) => tlv(0x0c, Buffer.from(s, 'utf8'));
function time(d) {
  const z = (n) => String(n).padStart(2, '0');
  if (d.getUTCFullYear() < 2050) {
    return tlv(0x17, Buffer.from(`${z(d.getUTCFullYear() % 100)}${z(d.getUTCMonth() + 1)}${z(d.getUTCDate())}${z(d.getUTCHours())}${z(d.getUTCMinutes())}${z(d.getUTCSeconds())}Z`));
  }
  return tlv(0x18, Buffer.from(`${d.getUTCFullYear()}${z(d.getUTCMonth() + 1)}${z(d.getUTCDate())}${z(d.getUTCHours())}${z(d.getUTCMinutes())}${z(d.getUTCSeconds())}Z`));
}

/** @returns {{ key: string, cert: string }} PEM */
function selfSigned({ cn = 'EK-Service', ips = [], dns = ['localhost'], years = 10 } = {}) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const alg = seq(oid('1.2.840.10045.4.3.2')); // ecdsa-with-SHA256
  const name = seq(set(seq(oid('2.5.4.3'), utf8(cn))), set(seq(oid('2.5.4.10'), utf8('EK-Service'))));
  const serial = crypto.randomBytes(16); serial[0] &= 0x7f; serial[0] |= 0x01;
  const from = new Date(Date.now() - 86400e3);
  const to = new Date(Date.now() + years * 365 * 86400e3);
  const ip4 = [...new Set(['127.0.0.1', ...ips])].filter((ip) => /^\d+\.\d+\.\d+\.\d+$/.test(ip));
  const san = seq(...dns.map((d) => ctx(2, Buffer.from(d), false)), ...ip4.map((ip) => ctx(7, Buffer.from(ip.split('.').map(Number)), false)));
  const ext = ctx(3, seq(
    seq(oid('2.5.29.19'), tlv(0x04, seq())), // basicConstraints: kein CA
    seq(oid('2.5.29.17'), tlv(0x04, san)), // subjectAltName
    seq(oid('2.5.29.37'), tlv(0x04, seq(oid('1.3.6.1.5.5.7.3.1')))), // serverAuth
  ));
  const tbs = seq(ctx(0, int(2)), int(serial), alg, name, seq(time(from), time(to)), name, publicKey.export({ type: 'spki', format: 'der' }), ext);
  const sig = crypto.sign('sha256', tbs, privateKey); // DER-kodierte ECDSA-Signatur
  const der = seq(tbs, alg, tlv(0x03, Buffer.concat([Buffer.from([0]), sig])));
  const pem = `-----BEGIN CERTIFICATE-----\n${der.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`;
  return { key: privateKey.export({ type: 'pkcs8', format: 'pem' }), cert: pem };
}

module.exports = { selfSigned };
