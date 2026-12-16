'use strict';
/**
 * Handy-Zugang für Mitarbeiter: Ein QR-Code (Adresse + geheimer Schlüssel) öffnet auf dem Handy
 * die Seite /m/. Dort wählt man eines der freigegebenen Benutzerkonten, scannt Artikel in einen
 * Warenkorb und schickt ihn als Einkaufsliste ab.
 *
 * Der Handy-Zugang ist ein eigener, verschlüsselter (https) Zugang im WLAN, der ausschließlich die
 * Handy-Seite und /api/mobile/* ausliefert. https ist nötig, damit das Handy die Live-Kamera nutzen darf;
 * das Zertifikat ist selbst signiert (einmalige Warnung im Handy-Browser).
 */
const https = require('node:https');
const os = require('node:os');
const crypto = require('node:crypto');

const DEFAULT_PORT = 8443;

function settings(db) {
  let key = db.getSetting('mobile_key', '');
  if (!key) { key = newKey(); db.setSetting('mobile_key', key); }
  const ids = db.getSetting('mobile_user_ids', []);
  return {
    enabled: db.getSetting('mobile_enabled', false) === true,
    key,
    user_ids: Array.isArray(ids) ? ids.map(Number).filter(Number.isInteger) : [],
    port: Number(db.getSetting('mobile_https_port', DEFAULT_PORT)) || DEFAULT_PORT,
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

/**
 * Zertifikate: eine eigene Zertifizierungsstelle (bleibt immer gleich – einmal aufs Handy installieren,
 * dann keine Warnung mehr) und ein davon unterschriebenes Server-Zertifikat. Das Server-Zertifikat wird
 * neu ausgestellt, wenn sich die WLAN-Adresse ändert oder es bald abläuft.
 */
function ca(db) {
  let c = db.getSetting('mobile_ca', null);
  if (!c || !c.key || !c.cert) { c = require('./tlscert').makeCA(); db.setSetting('mobile_ca', c); }
  return c;
}
function tls(db) {
  const c = ca(db);
  const ips = lanAddresses().map((a) => a.address);
  let l = db.getSetting('mobile_leaf', null);
  const soon = Date.now() + 30 * 86400e3;
  const fresh = l && l.key && l.cert && l.ca === c.cert && new Date(l.until).getTime() > soon && ips.every((ip) => (l.ips || []).includes(ip));
  if (!fresh) {
    l = { ...require('./tlscert').makeLeaf(c, { cn: 'EK-Service', ips }), ca: c.cert };
    db.setSetting('mobile_leaf', l);
  }
  return { key: l.key, cert: l.cert + c.cert };
}

const ALLOWED = (p) => p === '/m' || p.startsWith('/m/') || p.startsWith('/api/mobile/') || p === '/icon.svg' || p === '/favicon.ico';

/** Steuerung des WLAN-Zugangs (https, eigener Port). */
function createControl({ db, server, config, log = console }) {
  // forced: läuft auch ohne eingeschalteten Handy-Zugang, solange ein Handy mit einer Liste am PC gekoppelt wird
  const state = { listener: null, port: null, error: null, forced: false };

  function stop() {
    if (state.listener) { try { state.listener.close(); } catch { /* egal */ } }
    state.listener = null; state.port = null;
  }

  async function apply() {
    const s = settings(db);
    state.error = null;
    if (!s.enabled && !state.forced) { stop(); return status(); }
    if (state.listener && state.port === s.port) return status();
    stop();
    let cert;
    try { cert = tls(db); } catch (e) { state.error = `Zertifikat konnte nicht erzeugt werden: ${e.message}`; return status(); }
    const l = https.createServer({ key: cert.key, cert: cert.cert }, (req, res) => {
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
    const port = state.port;
    const running = (s.enabled || state.forced) && !!state.listener;
    const addrs = lanAddresses();
    return {
      enabled: s.enabled, port: s.port, running, error: state.error,
      addresses: addrs.map((a) => a.address),
      urls: running ? addrs.map((a) => `https://${a.address}:${port}/m/#k=${s.key}`) : [],
    };
  }

  /** Für das Koppeln mit einer Liste: Zugang im WLAN starten, auch wenn der Handy-Zugang für Mitarbeiter aus ist. */
  async function ensure() { state.forced = true; return apply(); }
  /** Basis-Adressen https://IP:Port (ohne Pfad), nur wenn der Zugang läuft. */
  function bases() { return state.listener ? lanAddresses().map((a) => `https://${a.address}:${state.port}`) : []; }

  return { apply, stop, status, ensure, bases };
}

module.exports = { tls, ca, settings, newKey, keyOk, lanAddresses, createControl, DEFAULT_PORT };
