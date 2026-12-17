'use strict';
// CI-Hilfe: aus einer app.asar ein Test-Update-Paket mit anderer Versionsnummer bauen.
// Aufruf: node scripts/make-test-paket.js <app.asar> <ziel.asar> <version>
const asar = require('@electron/asar');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

(async () => {
  const [src, dest, version] = process.argv.slice(2);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ek-paket-'));
  asar.extractAll(src, tmp);
  const pj = path.join(tmp, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pj, 'utf8'));
  pkg.version = version;
  fs.writeFileSync(pj, JSON.stringify(pkg, null, 2));
  await asar.createPackage(tmp, dest);
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`Test-Paket ${version}: ${dest} (${fs.statSync(dest).size} Bytes)`);
})().catch((e) => { console.error(e); process.exit(1); });
