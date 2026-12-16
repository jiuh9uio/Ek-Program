'use strict';
/**
 * WLAN-Zugriff auf das komplette Programm per https (verschlüsselt). Der eigentliche Dienst läuft nur
 * auf diesem Gerät (127.0.0.1); dieser Zugang nimmt Verbindungen aus dem WLAN verschlüsselt an und reicht
 * sie an denselben Dienst weiter. Zertifikat: dasselbe selbst erstellte wie beim Handy-Zugang.
 */
const https = require('node:https');
const { tls } = require('./mobile');

function startLanHttps({ db, server, port, host = '0.0.0.0' }) {
  const cert = tls(db);
  const l = https.createServer({ key: cert.key, cert: cert.cert }, (req, res) => server.emit('request', req, res));
  return new Promise((resolve, reject) => {
    l.once('error', reject);
    l.listen(port, host, () => { l.removeListener('error', reject); resolve(l); });
  });
}

module.exports = { startLanHttps };
