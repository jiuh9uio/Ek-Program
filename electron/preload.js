'use strict';
// Sichere Brücke zwischen Programmfenster und Hauptprozess (nur wenige, feste Funktionen).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ekDesktop', {
  isDesktop: true,
  openDataFolder: () => ipcRenderer.invoke('ek:openDataFolder'),
  lanAccess: (mode) => ipcRenderer.invoke('ek:lanAccess', mode),
  firewall: (action) => ipcRenderer.invoke('ek:firewall', action),
  autostart: (on) => ipcRenderer.invoke('ek:autostart', on),
  runUpdater: () => ipcRenderer.invoke('ek:runUpdater'),
  printers: () => ipcRenderer.invoke('ek:printers'),
  printTape: (opts) => ipcRenderer.invoke('ek:printTape', opts),
  checkUpdate: () => ipcRenderer.invoke('ek:updateCheck'),
  updateState: () => ipcRenderer.invoke('ek:updateState'),
  installUpdate: () => ipcRenderer.invoke('ek:updateInstall'),
  onUpdate: (cb) => { ipcRenderer.on('ek:update', (_e, msg) => cb(msg)); },
});
