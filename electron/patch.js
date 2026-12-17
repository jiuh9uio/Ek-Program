'use strict';
/**
 * Update-Pakete: Statt jedes Mal das ganze Programm (über 100 MB) zu laden, kommt meist nur der
 * Programmteil (app.asar, wenige hundert KB). Er liegt im Benutzerordner unter „update-pakete“ und wird
 * beim Start statt des installierten Programmteils geladen (siehe boot.js).
 *
 * Zustand in update-pakete/aktiv.json:
 *   { version, file, electron, state: 'pending' | 'ok' | 'failed', tries }
 * „pending“: frisch eingespielt, muss einmal erfolgreich starten. Klappt der Start nicht, wird das
 * Paket als „failed“ markiert und das installierte Programm verwendet (automatischer Rückfall).
 */
const path = require('node:path');
const ofs = require('original-fs'); // ohne asar-Sonderbehandlung (wir schreiben/löschen .asar-Dateien)

function dir(app) { return path.join(app.getPath('userData'), 'update-pakete'); }
function stateFile(app) { return path.join(dir(app), 'aktiv.json'); }

function read(app) {
  try { return JSON.parse(ofs.readFileSync(stateFile(app), 'utf8')); } catch { return null; }
}
function write(app, st) {
  ofs.mkdirSync(dir(app), { recursive: true });
  const tmp = stateFile(app) + '.tmp';
  ofs.writeFileSync(tmp, JSON.stringify(st, null, 2));
  ofs.renameSync(tmp, stateFile(app));
}

/** Alte Paketdateien entfernen (außer der aktuellen). */
function cleanup(app, keep = null) {
  try {
    for (const f of ofs.readdirSync(dir(app))) {
      if (/\.(asar|tmp)$/i.test(f) && f !== keep) ofs.rmSync(path.join(dir(app), f), { force: true });
    }
  } catch { /* Ordner fehlt */ }
}

module.exports = { dir, read, write, cleanup, ofs };
