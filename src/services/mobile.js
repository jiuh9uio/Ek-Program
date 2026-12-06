'use strict';
/**
 * Handy-Zugang für Mitarbeiter: Ein QR-Code (Adresse + geheimer Schlüssel) öffnet auf dem Handy
 * die Seite /m/. Dort wählt man eines der freigegebenen Benutzerkonten, scannt Artikel in einen
 * Warenkorb und schickt ihn als Einkaufsliste ab.
 *
 * Läuft das Programm nur auf diesem Gerät (127.0.0.1), öffnet der Handy-Zugang einen zweiten,
 * eingeschränkten Zugang im WLAN, der ausschließlich die Handy-Seite und /api/mobile/* ausliefert.
 */
const http = require('node:http');
const os = require('node:os');
const crypto = require('node:crypto');

const DEFAULT_PORT = 8080;

function settings(db) {
  let key = db.getSetting('mobile_key', '');
  if (!key) { key = newKey(); db.setSetting('mobile_key', key); }
  const ids = db.getSetting('mobile_user_ids', []);
  return {
    enabled: db.getSetting('mobile_enabled', false) === true,
    key,
    user_ids: Array.isArray(ids) ? ids.map(Number).filter(Number.isInteger) : [],
    port: Number(db.getSetting('mobile_port', DEFAULT_PORT)) || DEFAULT_PORT,
  };
}

function newKey() { return crypto.randomBytes(18).toString('base64url'); }

function keyOk(db, k) {
  const s = settings(db);
  const a = Buffer.from(String(k || ''));
  const b = Buffer.from(s.key);
  return s.enabled && a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** IPv4-Adressen im lokalen Netz (WLAN/LAN), private Bereiche zuerst. */
function lanAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' && a.family !== 4) continue;
      if (a.internal || a.address.startsWith('169.254.')) continue;
      if (/vmware|virtualbox|vethernet|docker|wsl|hyper-v|loopback/i.test(name)) continue;
      const priv = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address);
      out.push({ address: a.address, name, wifi: /wi-?fi|wlan|wireless/i.test(name), priv });
    }
  }
  return out.sort((x, y) => (y.wifi - x.wifi) || (y.priv - x.priv));
}

const ALLOWED = (p) => p === '/m' || p.startsWith('/m/') || p.startsWith('/api/mobile/') || p === '/icon.svg' || p === '/favicon.ico';

/**
 * Steuerung des WLAN-Zugangs. config.host = 0.0.0.0 → das Hauptprogramm ist ohnehin im WLAN erreichbar,
 * dann wird kein zweiter Zugang geöffnet.
 */
function createControl({ db, server, config, log = console }) {
  const state = { listener: null, port: null, error: null };
  const lanServed = () => !!config.host && !['127.0.0.1', 'localhost', '::1'].includes(config.host);

  function stop() {
    if (state.listener) { try { state.listener.close(); } catch { /* egal */ } }
    state.listener = null; state.port = null;
  }

  async function apply() {
    const s = settings(db);
    state.error = null;
    if (!s.enabled || lanServed()) { stop(); return status(); }
    if (state.listener && state.port === s.port) return status();
    stop();
    const l = http.createServer((req, res) => {
      const p = new URL(req.url, 'http://x').pathname;
      if (p === '/') { res.writeHead(302, { Location: '/m/' }); res.end(); return; }
      if (!ALLOWED(p)) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Nicht gefunden'); return; }
      server.emit('request', req, res);
    });
    try {
      await new Promise((resolve, reject) => { l.once('error', reject); l.listen(s.port, '0.0.0.0', resolve); });
      l.on('error', (e) => { state.error = e.message; });
      state.listener = l; state.port = l.address().port;
      log.log && log.log(`Handy-Zugang im WLAN auf Port ${state.port}`);
    } catch (e) {
      state.error = e.code === 'EADDRINUSE' ? `Port ${s.port} ist schon belegt – bitte einen anderen Port wählen.` : e.message;
    }
    return status();
  }

  function status() {
    const s = settings(db);
    const port = lanServed() ? config.port : state.port;
    const running = s.enabled && (lanServed() || !!state.listener);
    const addrs = lanAddresses();
    return {
      enabled: s.enabled, port: s.port, running, error: state.error, lan_served: lanServed(),
      addresses: addrs.map((a) => a.address),
      urls: running ? addrs.map((a) => `http://${a.address}:${port}/m/#k=${s.key}`) : [],
    };
  }

  return { apply, stop, status };
}

module.exports = { settings, newKey, keyOk, lanAddresses, createControl, DEFAULT_PORT };
