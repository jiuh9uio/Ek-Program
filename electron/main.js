'use strict';
/**
 * EK-Service als echtes Windows-Programm (Electron).
 * - eigenes Programmfenster, kein Browser, kein Konsolenfenster
 * - interner Dienst (Datenbank, Bondruck, E-Mail) läuft im Programm selbst, nur lokal (127.0.0.1)
 * - Fenster schließen = Programm beendet; nur eine Instanz
 * - Daten in %APPDATA%\EK-Service\daten; alte Daten (ek-data) werden beim ersten Start übernommen
 */
const { app, BrowserWindow, dialog, shell, Menu, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

const ROOT = path.join(__dirname, '..');
const ICON = path.join(ROOT, 'assets', 'icon.ico');
const argFile = (flag) => { const i = process.argv.indexOf(flag); return i > 0 ? process.argv[i + 1] : null; };
const selftestFile = argFile('--selbsttest');
const updateTestFile = argFile('--update-test'); // CI: Update prüfen + herunterladen, Ergebnis als JSON
const { createUpdater } = require('./updater');
// Version des laufenden Programmteils (bei einem Update-Paket dessen Version, nicht die installierte)
const VERSION = require('../package.json').version;

let win = null;
let core = null; // { db, server, port }
const send = (msg) => { if (win && !win.isDestroyed()) win.webContents.send('ek:update', msg); };
const updater = createUpdater({
  dataDir: () => dataDir(),
  send,
  version: VERSION,
  // Pakete gehen nur, wenn das installierte Programm den Startlader (boot.js) hat
  canPatch: global.__ekBoot === true,
  // vor dem Wechsel auf ein Update-Paket die Datenbank sichern
  beforePaket: () => {
    if (!core) return null;
    const { createBackup } = require(path.join(ROOT, 'src', 'services', 'backup.js'));
    return createBackup(core.db, path.join(core.dir, 'backups'), 'vorupdate');
  },
  restart: () => { app.relaunch(); app.quit(); },
});

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
  });
  app.whenReady().then(start).catch((e) => fatal(e));
}

app.on('window-all-closed', () => app.quit());
app.on('before-quit', stopCore);

function fatal(e) {
  try { console.error(e); } catch { /* egal */ }
  dialog.showErrorBox('EK-Service', `EK-Service konnte nicht gestartet werden.\n\n${e && e.message ? e.message : e}`);
  app.exit(1);
}

// ---------------------------------------------------------------- Daten
function dataDir() {
  return process.env.EK_DATA_DIR || path.join(app.getPath('userData'), 'daten');
}

/** Ordner mit alten Daten (ek-data/ek-service.db) aus der früheren EXE-Version suchen. */
function findLegacyData() {
  const home = os.homedir();
  const roots = [
    ...(process.env.EK_LEGACY_DIR ? [process.env.EK_LEGACY_DIR] : []), // für automatische Tests
    path.dirname(process.execPath),
    'C:\\EK-Service', 'D:\\EK-Service',
    path.join(home, 'Desktop'), path.join(home, 'Documents'), path.join(home, 'Downloads'), path.join(home, 'OneDrive', 'Desktop'),
    'C:\\',
  ];
  const found = [];
  const check = (dir) => {
    for (const cand of [path.join(dir, 'ek-data'), dir]) {
      const db = path.join(cand, 'ek-service.db');
      try { if (fs.statSync(db).size > 0 && !found.some((f) => f.dir === cand)) found.push({ dir: cand, mtime: fs.statSync(db).mtime }); } catch { /* nicht da */ }
    }
  };
  for (const r of roots) {
    check(r);
    // eine Ebene tiefer (z. B. Desktop\EK-Service\ek-data, Downloads\EK-Service-Windows\ek-data)
    try { for (const e of fs.readdirSync(r, { withFileTypes: true })) if (e.isDirectory() && /ek|service|einkauf/i.test(e.name)) check(path.join(r, e.name)); } catch { /* kein Zugriff */ }
  }
  const legacyFallback = path.join(process.env.LOCALAPPDATA || '', 'EK-Service');
  if (process.env.LOCALAPPDATA) check(legacyFallback);
  return found.sort((a, b) => b.mtime - a.mtime);
}

/** Alte Datenbank konsistent übernehmen (SQLite-Sicherung, funktioniert auch mit WAL-Dateien). */
function importLegacy(fromDir, toDir) {
  const { DatabaseSync } = require('node:sqlite');
  fs.mkdirSync(toDir, { recursive: true });
  const target = path.join(toDir, 'ek-service.db');
  if (fs.existsSync(target)) fs.renameSync(target, `${target}.vor-import-${Date.now()}`);
  const src = new DatabaseSync(path.join(fromDir, 'ek-service.db'));
  try { src.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`); } finally { src.close(); }
  const bak = path.join(fromDir, 'backups');
  if (fs.existsSync(bak)) fs.cpSync(bak, path.join(toDir, 'backups'), { recursive: true, force: false, errorOnExist: false });
}

async function maybeMigrate(dir) {
  if (fs.existsSync(path.join(dir, 'ek-service.db'))) return;
  const legacy = findLegacyData();
  if (selftestFile || process.env.EK_AUTO_IMPORT === '1') { // Test: gefundene Altdaten ohne Rückfrage übernehmen
    if (process.env.EK_LEGACY_DIR && legacy.length) importLegacy(legacy[0].dir, dir);
    return;
  }
  const fmt = (d) => d.toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
  const buttons = legacy.length ? ['Übernehmen', 'Anderen Ordner wählen …', 'Neu beginnen'] : ['Ordner wählen …', 'Neu beginnen'];
  const r = await dialog.showMessageBox({
    type: 'question', title: 'EK-Service – erster Start', icon: ICON, buttons, defaultId: 0, cancelId: buttons.length - 1, noLink: true,
    message: legacy.length ? 'Daten aus der bisherigen EK-Service-Version gefunden' : 'Willkommen bei EK-Service',
    detail: legacy.length
      ? `Ordner: ${legacy[0].dir}\nStand: ${fmt(legacy[0].mtime)}\n\nSollen Artikel, Listen, Zählungen und Einstellungen übernommen werden? Die alten Dateien bleiben unverändert.`
      : 'Falls du EK-Service schon benutzt hast, kannst du den alten Datenordner („ek-data“) auswählen und alles übernehmen.',
  });
  let from = null;
  const label = buttons[r.response];
  if (label === 'Übernehmen') from = legacy[0].dir;
  else if (label.endsWith('wählen …')) {
    const p = await dialog.showOpenDialog({ title: 'Alten Datenordner „ek-data“ auswählen', properties: ['openDirectory'] });
    if (!p.canceled && p.filePaths[0]) {
      const pick = p.filePaths[0];
      from = fs.existsSync(path.join(pick, 'ek-service.db')) ? pick : fs.existsSync(path.join(pick, 'ek-data', 'ek-service.db')) ? path.join(pick, 'ek-data') : null;
      if (!from) await dialog.showMessageBox({ type: 'warning', title: 'EK-Service', message: 'In diesem Ordner wurde keine EK-Service-Datenbank (ek-service.db) gefunden. Es wird neu begonnen.' });
    }
  }
  if (from) {
    importLegacy(from, dir);
    await dialog.showMessageBox({ type: 'info', title: 'EK-Service', icon: ICON, message: 'Daten übernommen', detail: `Aus: ${from}\nNach: ${dir}` });
  }
}

// ---------------------------------------------------------------- interner Dienst
async function startCore() {
  const dir = dataDir();
  fs.mkdirSync(dir, { recursive: true });
  await maybeMigrate(dir);
  process.env.EK_DATA_DIR = dir;
  const { setupFileLog } = require(path.join(ROOT, 'src', 'desktop.js'));
  if (!process.env.EK_CONSOLE_LOG) setupFileLog(dir);
  const { loadConfig } = require(path.join(ROOT, 'src', 'config.js'));
  const config = loadConfig(['--no-browser']);
  let fileCfg = {};
  try { fileCfg = JSON.parse(fs.readFileSync(path.join(dir, 'config.json'), 'utf8')); } catch { /* Standard */ }
  // Standard: nur dieses Gerät. Optional WLAN-Zugriff für weitere Geräte: "lanAccess": true in config.json
  // Im WLAN standardmäßig verschlüsselt (https); "lanHttps": false schaltet zurück auf http.
  const lan = fileCfg.lanAccess === true;
  const lanHttps = lan && fileCfg.lanHttps !== false;
  config.host = lan && !lanHttps ? '0.0.0.0' : '127.0.0.1';
  config.port = lan && !lanHttps ? (fileCfg.port || 8080) : 0;
  // Ohne Anmeldung starten – gilt nur für das Programmfenster auf diesem Gerät (Loopback),
  // Handys/Tablets im WLAN müssen sich weiter anmelden. Abschaltbar mit "autoLogin": false.
  config.autoLogin = fileCfg.autoLogin !== false;
  const { createApp } = require(path.join(ROOT, 'src', 'app.js'));
  const { startScheduler } = require(path.join(ROOT, 'src', 'services', 'backup.js'));
  const { db, server, mobile } = createApp(config);
  const port = await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(config.port, config.host, () => resolve(server.address().port));
  });
  config.port = port;
  let lanServer = null;
  if (lanHttps) {
    try {
      const { startLanHttps } = require(path.join(ROOT, 'src', 'services', 'lanhttps.js'));
      lanServer = await startLanHttps({ db, server, port: fileCfg.port || 8080 });
      config.lanHttpsPort = lanServer.address().port;
    } catch (e) { console.error('WLAN-Zugang (https):', e.message); }
  }
  startScheduler(db, config.backupDir);
  mobile.apply().catch((e) => console.error('Handy-Zugang:', e.message));
  console.log(`EK-Service ${VERSION}${global.__ekPaket ? ' (Update-Paket)' : ''} (Programm) bereit auf ${config.host}:${port}, Daten: ${dir}`);
  core = { db, server, port, dir, mobile, lanServer };
}

function stopCore() {
  if (!core) return;
  try { core.mobile && core.mobile.stop(); } catch { /* egal */ }
  try { core.lanServer && core.lanServer.close(); } catch { /* egal */ }
  try { core.server.close(); } catch { /* egal */ }
  try { core.db.close(); } catch { /* egal */ }
  core = null;
}

// ---------------------------------------------------------------- Fenster
function createWindow() {
  const origin = `http://127.0.0.1:${core.port}`;
  win = new BrowserWindow({
    width: 1400, height: 900, minWidth: 900, minHeight: 600, show: false,
    title: 'EK-Service', icon: ICON, backgroundColor: '#f4f2ee', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, plugins: true, spellcheck: false },
  });
  Menu.setApplicationMenu(null);
  const wc = win.webContents;
  const internal = (url) => url.startsWith(origin + '/');

  // Druckansichten, Etiketten, PDF: eigene Programmfenster; alles andere (mailto, Webseiten) extern
  wc.setWindowOpenHandler(({ url }) => {
    if (internal(url)) {
      return { action: 'allow', overrideBrowserWindowOptions: { icon: ICON, autoHideMenuBar: true, width: 1000, height: 1100, backgroundColor: '#e5e7eb', webPreferences: { plugins: true, sandbox: true, contextIsolation: true } } };
    }
    shell.openExternal(url);
    return { action: 'deny' };
  });
  app.on('web-contents-created', (_e, contents) => {
    contents.on('will-navigate', (ev, url) => { if (!internal(url)) { ev.preventDefault(); shell.openExternal(url); } });
    contents.setWindowOpenHandler(({ url }) => (internal(url)
      ? { action: 'allow', overrideBrowserWindowOptions: { icon: ICON, autoHideMenuBar: true, webPreferences: { plugins: true } } }
      : (shell.openExternal(url), { action: 'deny' })));
  });

  // Tastatur: F5 neu laden, F11 Vollbild, Strg +/−/0 Zoom (für Touch auch Pinch-Zoom)
  wc.on('before-input-event', (ev, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F5') { wc.reload(); ev.preventDefault(); }
    else if (input.key === 'F11') { win.setFullScreen(!win.isFullScreen()); ev.preventDefault(); }
    else if (input.control && (input.key === '+' || input.key === '=')) { wc.setZoomLevel(wc.getZoomLevel() + 0.5); ev.preventDefault(); }
    else if (input.control && input.key === '-') { wc.setZoomLevel(wc.getZoomLevel() - 0.5); ev.preventDefault(); }
    else if (input.control && input.key === '0') { wc.setZoomLevel(0); ev.preventDefault(); }
  });
  wc.setVisualZoomLevelLimits(1, 3).catch(() => {});

  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  win.on('page-title-updated', (e) => { e.preventDefault(); win.setTitle('EK-Service'); });
  // Start erfolgreich → ein frisch eingespieltes Update-Paket gilt als in Ordnung
  wc.once('did-finish-load', () => { try { global.__ekPaket && global.__ekPaket.ok(); } catch { /* egal */ } });
  win.loadURL(origin + '/');

  if (selftestFile) {
    wc.once('did-finish-load', async () => {
      try {
        // warten, bis Startseite (ohne Anmeldung) bzw. Anmeldung angezeigt wird
        let page = null;
        for (let i = 0; i < 40; i++) {
          await new Promise((r) => setTimeout(r, 250));
          page = await wc.executeJavaScript(`({ title: document.title, login: !!document.querySelector('#login-form'), start: !!document.querySelector('.start-btn'), menu: [...document.querySelectorAll('.sidebar nav a')].map((a) => a.textContent.trim()) })`);
          if (page.login || page.start) break;
        }
        const health = await (await fetch(`${origin}/api/health`)).json();
        fs.writeFileSync(selftestFile, JSON.stringify({ ok: (page.login || page.start) && health.ok, version: VERSION, paket: global.__ekPaket ? global.__ekPaket.version : null, installed: app.getVersion(), page, health, dataDir: core.dir, node: process.versions.node, electron: process.versions.electron }, null, 2));
      } catch (e) {
        fs.writeFileSync(selftestFile, JSON.stringify({ ok: false, error: String(e && e.stack || e) }));
      }
      app.quit();
    });
  }
}

// Kleine Brücke zur Oberfläche (Datenordner öffnen, Update-Datei starten)
ipcMain.handle('ek:openDataFolder', () => shell.openPath(dataDir()));
// Windows-Firewall: Status prüfen und (mit Admin-Abfrage) Freigabe für EK-Service einrichten.
// Hat jemand die Firewall-Abfrage beim ersten Start weggeklickt, legt Windows still eine Sperre an –
// deshalb werden vorher alle Regeln für dieses Programm entfernt und eine saubere Freigabe angelegt.
function run(cmd, args) {
  return new Promise((resolve) => {
    require('node:child_process').execFile(cmd, args, { windowsHide: true, timeout: 60000 }, (err, stdout) => resolve({ ok: !err, out: String(stdout || '') }));
  });
}
ipcMain.handle('ek:firewall', async (_e, action) => {
  if (process.platform !== 'win32') return { supported: false };
  const exe = process.execPath;
  if (action === 'allow') {
    const inner = `/c netsh advfirewall firewall delete rule name=all program="${exe}" & netsh advfirewall firewall add rule name="EK-Service" dir=in action=allow program="${exe}" enable=yes profile=private,domain`;
    const ps = `Start-Process -FilePath cmd.exe -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '${inner.replace(/'/g, "''")}'`;
    const r = await run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps]);
    if (!r.ok) return { supported: true, error: 'Die Freigabe wurde abgebrochen (Administrator-Abfrage nicht bestätigt).' };
  }
  const rules = await run('netsh', ['advfirewall', 'firewall', 'show', 'rule', 'name=all', 'dir=in', 'verbose']);
  // Regeln dieses Programms heraussuchen (Blöcke sind durch Leerzeilen getrennt)
  const mine = rules.out.split(/\r?\n\s*\r?\n/).filter((b) => b.toLowerCase().includes(exe.toLowerCase()));
  const allow = mine.some((b) => /(Aktion|Action):\s*(Zulassen|Allow)/i.test(b) && /(Aktiviert|Enabled):\s*(Ja|Yes)/i.test(b));
  const block = mine.some((b) => /(Aktion|Action):\s*(Blockieren|Block)/i.test(b) && /(Aktiviert|Enabled):\s*(Ja|Yes)/i.test(b));
  const prof = await run('powershell.exe', ['-NoProfile', '-Command', '(Get-NetConnectionProfile | ForEach-Object { $_.Name + "=" + $_.NetworkCategory }) -join ";"']);
  const networks = prof.out.trim().split(';').filter(Boolean).map((x) => { const i = x.lastIndexOf('='); return { name: x.slice(0, i), category: x.slice(i + 1) }; });
  return { supported: true, allow, block, networks };
});
// WLAN-Zugriff: aus | https | http (config.json), danach Neustart des Programms
ipcMain.handle('ek:lanAccess', (_e, mode) => {
  const file = path.join(dataDir(), 'config.json');
  let c = {};
  try { c = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* neu */ }
  if (mode === undefined) return c.lanAccess === true ? (c.lanHttps === false ? 'http' : 'https') : 'off';
  if (!['off', 'https', 'http'].includes(mode)) throw new Error('Ungültige Auswahl.');
  c.lanAccess = mode !== 'off';
  c.lanHttps = mode !== 'http';
  fs.writeFileSync(file, JSON.stringify(c, null, 2));
  setTimeout(() => { app.relaunch(); app.exit(0); }, 300);
  return mode;
});
// Beim Hochfahren von Windows automatisch starten (Schalter in den Einstellungen)
ipcMain.handle('ek:autostart', (_e, on) => {
  const supported = (process.platform === 'win32' || process.platform === 'darwin') && app.isPackaged;
  if (!supported) return { supported: false, enabled: false };
  if (on !== undefined) app.setLoginItemSettings({ openAtLogin: !!on, path: process.execPath });
  return { supported: true, enabled: !!app.getLoginItemSettings({ path: process.execPath }).openAtLogin };
});
ipcMain.handle('ek:runUpdater', () => {
  const bat = path.join(path.dirname(process.execPath), 'EK-Service-Update.bat');
  if (!fs.existsSync(bat)) return { ok: false, error: 'Update-Datei nicht gefunden.' };
  shell.openPath(bat);
  return { ok: true };
});

/** ZIP-Variante (ohne Installer): beim ersten Start Verknüpfungen auf Desktop und im Startmenü anlegen. */
function ensurePortableShortcuts() {
  if (process.platform !== 'win32' || !app.isPackaged || selftestFile) return;
  const exeDir = path.dirname(process.execPath);
  if (fs.existsSync(path.join(exeDir, 'Uninstall EK-Service.exe'))) return; // per Installer installiert
  const marker = path.join(dataDir(), `.verknuepfungen-${exeDir.replace(/[^a-z0-9]/gi, '_').slice(-60)}`);
  if (fs.existsSync(marker)) return;
  require(path.join(ROOT, 'src', 'desktop.js')).ensureShortcuts(process.execPath)
    .then((ok) => { if (ok) fs.writeFileSync(marker, new Date().toISOString()); })
    .catch(() => {});
}

// Etikettendrucker (z. B. Brother P-touch): Windows-Drucker auflisten und Bandetiketten direkt drucken
ipcMain.handle('ek:printers', async (e) => {
  try {
    const list = await e.sender.getPrintersAsync();
    return list.map((p) => ({ name: p.name, label: p.displayName || p.name, isDefault: !!p.isDefault, status: p.status }));
  } catch { return []; }
});
ipcMain.handle('ek:printTape', async (_e, opts = {}) => {
  if (!core) return { ok: false, error: 'Programm ist nicht bereit.' };
  const url = String(opts.url || '');
  if (!url.startsWith('/labels.html#')) return { ok: false, error: 'Ungültiger Druckauftrag.' };
  const tape = Number(opts.tape); const len = Number(opts.len);
  if (!(tape >= 6 && tape <= 36 && len >= 20 && len <= 300)) return { ok: false, error: 'Ungültige Etikettengröße.' };
  const w = new BrowserWindow({ show: false, width: 800, height: 600, webPreferences: { sandbox: true, contextIsolation: true } });
  try {
    await w.loadURL(`http://127.0.0.1:${core.port}${url}&auto=0`);
    let ready = null;
    for (let i = 0; i < 60 && !ready; i++) {
      await new Promise((r) => setTimeout(r, 200));
      const st = await w.webContents.executeJavaScript('({ ready: window.__labelsReady || null, error: window.__labelsError || null })');
      if (st.error) return { ok: false, error: st.error };
      ready = st.ready;
    }
    if (!ready) return { ok: false, error: 'Etiketten konnten nicht vorbereitet werden.' };
    // Brother-Treiber: Papierbreite = Bandbreite, Papierlänge = Etikettenlänge, Text quer (Querformat)
    const flip = !!opts.flip;
    const pageSize = flip ? { width: len * 1000, height: tape * 1000 } : { width: tape * 1000, height: len * 1000 };
    const result = await new Promise((resolve) => {
      w.webContents.print({
        silent: !opts.dialog, deviceName: opts.printer || undefined, printBackground: true, color: false,
        margins: { marginType: 'none' }, pageSize, landscape: !flip, scaleFactor: 100,
      }, (success, reason) => resolve({ ok: success, error: success ? null : (reason === 'cancelled' ? 'Abgebrochen.' : `Druck fehlgeschlagen (${reason}).`) }));
    });
    return { ...result, count: ready.count };
  } catch (err) {
    return { ok: false, error: err.message };
  } finally {
    setTimeout(() => { if (!w.isDestroyed()) w.destroy(); }, 1500);
  }
});

// Eingebauter Updater (holt die neueste Version selbst, kein Link nötig)
ipcMain.handle('ek:updateCheck', async () => {
  try { return { ok: true, ...(await updater.check()) }; } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('ek:updateState', () => updater.state());
ipcMain.handle('ek:updateInstall', async () => {
  try {
    return await updater.install((p) => send({ type: 'progress', ...p }));
  } catch (e) { send({ type: 'error', error: e.message }); return { ok: false, error: e.message }; }
});

async function runUpdateTest(file) {
  const out = {};
  try {
    out.check = await updater.check();
    if (out.check.available) out.download = await updater.download(out.check, () => {});
    if (out.check.available && out.check.kind === 'paket' && process.argv.includes('--paket-anwenden')) out.applied = updater.activatePaket(out.check, out.download);
    out.ok = true;
  } catch (e) { out.ok = false; out.error = e.message; }
  fs.writeFileSync(file, JSON.stringify(out, null, 2));
  app.quit();
}

async function start() {
  app.setAppUserModelId('de.ekservice.app');
  if (updateTestFile) return runUpdateTest(updateTestFile);
  await startCore();
  createWindow();
  ensurePortableShortcuts();
  if (!selftestFile && app.isPackaged) updater.startAuto();
}
