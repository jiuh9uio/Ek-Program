'use strict';
/**
 * Abgleich zwischen zwei EK-Service-Geräten (z. B. Dell im Lager und PC im Büro).
 * Das gerade offene Gerät kann den kompletten Datenstand vom anderen holen oder seinen eigenen
 * dorthin schieben. Vor jedem Überschreiben wird automatisch gesichert. Gerätebezogene
 * Einstellungen (Abgleich-Partner, Handy-Zugang, Zertifikat) bleiben auf jedem Gerät erhalten.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const https = require('node:https');
const crypto = require('node:crypto');
const B = require('./backup');
const { HttpError, unprocessable } = require('../http/core');

const LOCAL_KEYS = /^(sync_|mobile_)/; // bleiben beim Überschreiben auf dem Gerät
const IGNORE = "action NOT LIKE 'Anmeldung%' AND action NOT LIKE 'Abgleich%' AND action NOT LIKE 'Datensicherung%' AND action NOT LIKE 'Handy-%'";

function syncKey(db) {
  let k = db.getSetting('sync_key', '');
  if (!k) { k = crypto.randomBytes(15).toString('base64url'); db.setSetting('sync_key', k); }
  return k;
}
function deviceName(db) { return db.getSetting('sync_name', '') || os.hostname() || 'EK-Service'; }

/** Kurzinfo über den Datenstand dieses Geräts. since: Zeitpunkt des letzten Abgleichs (für „seitdem geändert“). */
function info(db, maxVersion, since) {
  const last = db.get(`SELECT MAX(at) AS at FROM audit_log WHERE ${IGNORE}`).at || null;
  return {
    name: deviceName(db),
    version: require('../version').VERSION,
    schema: maxVersion,
    last_change: last,
    changes_since: since ? db.get(`SELECT COUNT(*) AS n FROM audit_log WHERE at > ? AND ${IGNORE}`, since).n : null,
    articles: db.get('SELECT COUNT(*) AS n FROM articles WHERE archived = 0').n,
    lists: db.get('SELECT COUNT(*) AS n FROM purchase_lists').n,
  };
}

function keyOk(db, given) {
  if (!db.getSetting('sync_enabled', false)) throw new HttpError(403, 'Auf dem anderen Gerät ist der Abgleich nicht erlaubt (Einstellungen → Abgleich).');
  const a = Buffer.from(String(given || '')); const b = Buffer.from(syncKey(db));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw new HttpError(403, 'Der Abgleich-Code stimmt nicht.');
}

/** Datenbank als Datei-Inhalt (konsistente Kopie). */
function snapshot(db) {
  const tmp = path.join(os.tmpdir(), `ek-sync-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.db`);
  db.conn.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
  try { return fs.readFileSync(tmp); } finally { fs.rmSync(tmp, { force: true }); }
}

/** Ersetzt den Datenstand durch buf – mit Sicherung vorher, gerätebezogene Einstellungen bleiben. */
function replaceWith(db, backupDir, buf, maxVersion) {
  const keep = db.all('SELECT key, value FROM settings').filter((r) => LOCAL_KEYS.test(r.key));
  // Anmeldungen auf diesem Gerät behalten, wenn es den Benutzer im neuen Stand genauso gibt
  const sessions = db.all("SELECT s.*, u.username FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.kind = 'app' AND s.expires_at > ?", new Date().toISOString());
  const tmp = path.join(os.tmpdir(), `ek-sync-in-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.db`);
  fs.writeFileSync(tmp, buf);
  try {
    try { B.validateDbFile(tmp, maxVersion); } catch (e) {
      if (/kompatiblen/.test(e.message)) throw unprocessable('Das andere Gerät hat eine neuere EK-Service-Version. Bitte dieses Gerät zuerst aktualisieren.');
      throw e;
    }
    const r = B.restore(db, backupDir, tmp, maxVersion);
    db.transaction(() => {
      db.run("DELETE FROM settings WHERE key LIKE 'sync\\_%' ESCAPE '\\' OR key LIKE 'mobile\\_%' ESCAPE '\\'");
      for (const k of keep) db.run('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k.key, k.value);
      for (const sess of sessions) {
        if (!db.get('SELECT id FROM users WHERE id = ? AND username = ? AND active = 1', sess.user_id, sess.username)) continue;
        db.run("INSERT OR REPLACE INTO sessions(token, user_id, created_at, expires_at, last_seen_at, user_agent, kind) VALUES(?,?,?,?,?,?,'app')",
          sess.token, sess.user_id, sess.created_at, sess.expires_at, sess.last_seen_at, sess.user_agent);
      }
    });
    return r;
  } finally { fs.rmSync(tmp, { force: true }); }
}

// ---------------------------------------------------------------- Gegenstelle ansprechen
function normalizeUrl(u) {
  let s = String(u || '').trim().replace(/\/+$/, '');
  if (!s) throw unprocessable('Bitte die Adresse des anderen Geräts eintragen.');
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  let url;
  try { url = new URL(s); } catch { throw unprocessable('Die Adresse ist ungültig (Beispiel: 192.168.178.20:8080).'); }
  if (!url.port) url.port = '8080';
  return `${url.protocol}//${url.host}`;
}

/**
 * Anfrage an das andere Gerät. Das Zertifikat ist selbst erstellt – deshalb merken wir uns beim
 * ersten Kontakt seinen Fingerabdruck und lehnen später ein anderes Zertifikat ab.
 */
function peerRequest(db, method, p, { body, timeout = 15000 } = {}) {
  const base = db.getSetting('sync_peer_url', '');
  const key = db.getSetting('sync_peer_key', '');
  if (!base || !key) return Promise.reject(unprocessable('Bitte zuerst das andere Gerät eintragen.'));
  const url = new URL(base + p);
  const isHttps = url.protocol === 'https:';
  const pinned = db.getSetting('sync_peer_fp', '');
  return new Promise((resolve, reject) => {
    const req = (isHttps ? https : http).request(url, {
      method, timeout,
      rejectUnauthorized: false,
      headers: { 'X-EK-Client': '1', 'X-EK-Sync': key, ...(body ? { 'Content-Type': 'application/octet-stream', 'Content-Length': body.length } : {}) },
    }, (res) => {
      if (isHttps) {
        const fp = res.socket.getPeerCertificate && res.socket.getPeerCertificate().fingerprint256;
        if (pinned && fp && fp !== pinned) {
          req.destroy();
          return reject(new HttpError(409, 'Das andere Gerät meldet sich mit einem anderen Zertifikat als beim letzten Mal. Zur Sicherheit bitte die Verbindung neu eintragen (Speichern).'));
        }
        if (!pinned && fp) db.setSetting('sync_peer_fp', fp);
      }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        if (res.statusCode !== 200) {
          let msg = `Das andere Gerät antwortet mit Fehler ${res.statusCode}.`;
          try { msg = JSON.parse(buf.toString('utf8')).error || msg; } catch { /* kein JSON */ }
          return reject(new HttpError(502, msg));
        }
        resolve({ buf, type: res.headers['content-type'] || '' });
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', (e) => reject(new HttpError(502, e.message === 'timeout' || e.code === 'ETIMEDOUT'
      ? 'Das andere Gerät antwortet nicht. Dort prüfen: 1) EK-Service läuft, 2) „Zugriff aus dem WLAN“ steht auf WLAN (https), 3) Firewall freigegeben (Knopf unter Zugriff & System), 4) Adresse stimmt – beide Geräte im selben WLAN.'
      : e.code === 'ECONNREFUSED' ? 'Verbindung abgelehnt. Ist auf dem anderen Gerät „Zugriff aus dem WLAN“ eingeschaltet und stimmt der Port?'
      : /EPROTO|wrong version|SSL/i.test(e.message) ? 'Das andere Gerät spricht kein https. Dort „WLAN (https)“ einstellen oder die Adresse mit http:// eintragen.'
      : `Keine Verbindung zum anderen Gerät (${e.code || e.message}).`)));
    if (body) req.end(body); else req.end();
  });
}

module.exports = { syncKey, deviceName, info, keyOk, snapshot, replaceWith, normalizeUrl, peerRequest };
