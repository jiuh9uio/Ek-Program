'use strict';
/**
 * Gerät einer Anmeldung fürs Protokoll. Browser verraten den Namen eines Handys nicht („Annas iPhone“),
 * deshalb: am Handy einmal selbst benennen (wird mitgeschickt), sonst Gerätetyp aus der Browser-Kennung.
 * Anmeldungen am Programm selbst (localhost) bekommen den Gerätenamen aus dem Abgleich bzw. den Rechnernamen.
 */
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/** „iPhone“, „iPad“, „Android (SM-G991B)“, „Windows-PC“, „Mac“ … aus dem User-Agent. */
function guess(ua) {
  const s = String(ua || '');
  if (/iPhone/.test(s)) return 'iPhone';
  if (/iPad/.test(s) || (/Macintosh/.test(s) && /Mobile\//.test(s))) return 'iPad';
  if (/Android/.test(s)) {
    const m = s.match(/Android [\d.]+;\s*(?:[a-z]{2}[-_][a-z]{2};\s*)?([^;)]+?)(?:\s+Build|\))/i);
    const model = m && m[1].trim() && !/^K$/i.test(m[1].trim()) ? m[1].trim() : '';
    return model ? `Android (${model.slice(0, 30)})` : 'Android-Gerät';
  }
  if (/Electron\//.test(s)) return 'EK-Service-Programm';
  if (/Windows/.test(s)) return 'Windows-PC';
  if (/Macintosh/.test(s)) return 'Mac';
  if (/Linux/.test(s)) return 'Linux-PC';
  return 'unbekanntes Gerät';
}

const clean = (n) => String(n ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 40);

/** Angaben fürs Protokoll: { Gerät, IP } */
function of(db, req, given) {
  const ip = String((req && req.socket && req.socket.remoteAddress) || '').replace(/^::ffff:/, '');
  const ua = req && req.headers ? req.headers['user-agent'] : '';
  if (LOOPBACK.has((req && req.socket && req.socket.remoteAddress) || '')) {
    return { 'Gerät': `dieses Gerät (${require('./sync').deviceName(db)})` };
  }
  const name = clean(given);
  const typ = guess(ua);
  return { 'Gerät': name ? `${name} · ${typ}` : typ, IP: ip };
}

module.exports = { guess, of, clean };
