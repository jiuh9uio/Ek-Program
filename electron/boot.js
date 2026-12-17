'use strict';
/**
 * Startlader: lädt – wenn vorhanden und passend – das zuletzt geladene Update-Paket (nur Programmteil),
 * sonst das installierte Programm. Fehlerhafte Pakete werden automatisch übersprungen.
 */
const { app } = require('electron');
const path = require('node:path');
const P = require('./patch');
const { compareVersions } = require('./update-logic');

const BASE = require('../package.json').version;
global.__ekBoot = true; // Programm wurde über den Startlader gestartet → Update-Pakete möglich

function choose() {
  if (process.argv.includes('--ohne-paket') || process.env.EK_NO_PATCH === '1') return null;
  const st = P.read(app);
  if (!st || !st.version || !st.file) return null;
  if (compareVersions(st.version, BASE) <= 0) { P.cleanup(app); return null; } // installiertes Programm ist neuer/gleich
  if (st.state === 'failed') return null;
  if (st.electron && st.electron !== process.versions.electron) return null;
  const file = path.join(P.dir(app), st.file);
  if (!P.ofs.existsSync(file)) return null;
  if (st.state === 'pending') {
    if ((st.tries || 0) >= 1) { P.write(app, { ...st, state: 'failed' }); return null; } // letzter Start ging schief
    P.write(app, { ...st, tries: (st.tries || 0) + 1 });
  }
  return { st, file };
}

const pick = choose();
if (pick) {
  global.__ekPaket = {
    version: pick.st.version,
    base: BASE,
    file: pick.file,
    /** nach erfolgreichem Start aufrufen */
    ok() {
      const cur = P.read(app);
      if (cur && cur.version === pick.st.version && cur.state !== 'ok') { P.write(app, { ...cur, state: 'ok', tries: 0 }); P.cleanup(app, cur.file); }
    },
  };
  try {
    require(path.join(pick.file, 'electron', 'main.js'));
  } catch (e) {
    console.error('Update-Paket lässt sich nicht starten, nehme installiertes Programm:', e);
    P.write(app, { ...pick.st, state: 'failed' });
    app.relaunch();
    app.exit(0);
  }
} else {
  global.__ekPaket = null;
  require('./main.js');
}
