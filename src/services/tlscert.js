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

// ---------------------------------------------------------------- eigene Zertifizierungsstelle
// Damit Handys dem PC dauerhaft vertrauen: Die Zertifizierungsstelle (CA) wird einmal auf dem Handy
// installiert; das eigentliche Server-Zertifikat wird von ihr unterschrieben und kann sich ändern
// (z. B. neue WLAN-Adresse), ohne dass das Handy wieder warnt.
const BOOL_TRUE = Buffer.from([0x01, 0x01, 0xff]);
const extn = (id, value, critical = false) => seq(oid(id), ...(critical ? [BOOL_TRUE] : []), tlv(0x04, value));
const keyId = (spkiDer) => {
  // SHA-1 über den öffentlichen Schlüssel (BIT STRING-Inhalt) – übliche Schlüsselkennung
  const pubKey = crypto.createPublicKey({ key: spkiDer, format: 'der', type: 'spki' });
  const raw = pubKey.export({ type: 'spki', format: 'der' });
  return crypto.createHash('sha1').update(raw.subarray(raw.length - 65)).digest();
};
function sign(tbs, privateKey, alg) {
  const sig = crypto.sign('sha256', tbs, privateKey);
  const der = seq(tbs, alg, tlv(0x03, Buffer.concat([Buffer.from([0]), sig])));
  return `-----BEGIN CERTIFICATE-----\n${der.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`;
}
const serialNo = () => { const b = crypto.randomBytes(16); b[0] &= 0x7f; b[0] |= 0x01; return b; };
const ALG = () => seq(oid('1.2.840.10045.4.3.2'));

/** Zertifizierungsstelle (10 Jahre). */
function makeCA({ cn = 'EK-Service Zertifizierungsstelle', years = 10 } = {}) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const spki = publicKey.export({ type: 'spki', format: 'der' });
  const name = seq(set(seq(oid('2.5.4.3'), utf8(cn))), set(seq(oid('2.5.4.10'), utf8('EK-Service'))));
  const from = new Date(Date.now() - 86400e3);
  const to = new Date(Date.now() + years * 365 * 86400e3);
  const ski = keyId(spki);
  const ext = ctx(3, seq(
    extn('2.5.29.19', seq(BOOL_TRUE, int(0)), true), // basicConstraints: CA, pathLen 0
    extn('2.5.29.15', tlv(0x03, Buffer.from([0x01, 0x86])), true), // keyUsage: digitalSignature, keyCertSign, cRLSign
    extn('2.5.29.14', tlv(0x04, ski)), // subjectKeyIdentifier
  ));
  const tbs = seq(ctx(0, int(2)), int(serialNo()), ALG(), name, seq(time(from), time(to)), name, spki, ext);
  return { key: privateKey.export({ type: 'pkcs8', format: 'pem' }), cert: sign(tbs, privateKey, ALG()) };
}

/** Server-Zertifikat, von der CA unterschrieben. Höchstens 825 Tage gültig (Vorgabe von Apple). */
function makeLeaf(ca, { cn = 'EK-Service', ips = [], dns = ['localhost'], days = 800 } = {}) {
  const caCert = new crypto.X509Certificate(ca.cert);
  const caKey = crypto.createPrivateKey(ca.key);
  const caSpki = caCert.publicKey.export({ type: 'spki', format: 'der' });
  const issuer = caCert.raw.subarray(0); // Subject der CA aus dem DER herauslösen
  const issuerName = subjectOf(issuer);
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const spki = publicKey.export({ type: 'spki', format: 'der' });
  const name = seq(set(seq(oid('2.5.4.3'), utf8(cn))), set(seq(oid('2.5.4.10'), utf8('EK-Service'))));
  const from = new Date(Date.now() - 86400e3);
  const to = new Date(Date.now() + days * 86400e3);
  const ip4 = [...new Set(['127.0.0.1', ...ips])].filter((ip) => /^\d+\.\d+\.\d+\.\d+$/.test(ip));
  const san = seq(...dns.map((d) => ctx(2, Buffer.from(d), false)), ...ip4.map((ip) => ctx(7, Buffer.from(ip.split('.').map(Number)), false)));
  const ext = ctx(3, seq(
    extn('2.5.29.19', seq(), true), // basicConstraints: kein CA
    extn('2.5.29.15', tlv(0x03, Buffer.from([0x07, 0x80])), true), // keyUsage: digitalSignature
    extn('2.5.29.37', seq(oid('1.3.6.1.5.5.7.3.1'))), // extKeyUsage: serverAuth
    extn('2.5.29.17', san), // subjectAltName
    extn('2.5.29.14', tlv(0x04, keyId(spki))),
    extn('2.5.29.35', seq(ctx(0, keyId(caSpki), false))), // authorityKeyIdentifier
  ));
  const tbs = seq(ctx(0, int(2)), int(serialNo()), ALG(), issuerName, seq(time(from), time(to)), name, spki, ext);
  return { key: privateKey.export({ type: 'pkcs8', format: 'pem' }), cert: sign(tbs, caKey, ALG()), ips: ip4, until: to.toISOString() };
}

// ---- minimaler DER-Leser: Subject (6. Element im tbsCertificate) aus einem Zertifikat holen ----
function readTlv(buf, pos) {
  const tag = buf[pos]; let len = buf[pos + 1]; let hdr = 2;
  if (len & 0x80) { const n = len & 0x7f; len = 0; for (let i = 0; i < n; i++) len = (len << 8) | buf[pos + 2 + i]; hdr = 2 + n; }
  return { tag, start: pos, body: pos + hdr, end: pos + hdr + len };
}
function subjectOf(der) {
  const cert = readTlv(der, 0);
  const tbs = readTlv(der, cert.body);
  let p = tbs.body; const items = [];
  while (p < tbs.end && items.length < 6) { const t = readTlv(der, p); items.push(t); p = t.end; }
  const hasVersion = items[0].tag === 0xa0;
  const subj = items[hasVersion ? 5 : 4];
  return der.subarray(subj.start, subj.end);
}

/** Profil für iPhone/iPad (.mobileconfig) mit der CA. */
function mobileconfig(caPem, { name = 'EK-Service' } = {}) {
  const der = new crypto.X509Certificate(caPem).raw.toString('base64');
  const uuid = () => crypto.randomUUID().toUpperCase();
  const fp = crypto.createHash('sha256').update(caPem).digest('hex').slice(0, 12);
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>PayloadContent</key><array><dict>
    <key>PayloadCertificateFileName</key><string>ek-service-ca.cer</string>
    <key>PayloadContent</key><data>${der}</data>
    <key>PayloadDescription</key><string>Damit das Handy der EK-Service-Verbindung im WLAN vertraut.</string>
    <key>PayloadDisplayName</key><string>${name} Zertifizierungsstelle</string>
    <key>PayloadIdentifier</key><string>de.ek-service.ca.${fp}.cert</string>
    <key>PayloadType</key><string>com.apple.security.root</string>
    <key>PayloadUUID</key><string>${uuid()}</string>
    <key>PayloadVersion</key><integer>1</integer>
  </dict></array>
  <key>PayloadDescription</key><string>Installiert das Zertifikat von EK-Service, damit Safari nicht mehr warnt.</string>
  <key>PayloadDisplayName</key><string>${name} – sichere Verbindung</string>
  <key>PayloadIdentifier</key><string>de.ek-service.ca.${fp}</string>
  <key>PayloadRemovalDisallowed</key><false/>
  <key>PayloadType</key><string>Configuration</string>
  <key>PayloadUUID</key><string>${uuid()}</string>
  <key>PayloadVersion</key><integer>1</integer>
</dict></plist>
`;
}

module.exports = { selfSigned, makeCA, makeLeaf, mobileconfig };
