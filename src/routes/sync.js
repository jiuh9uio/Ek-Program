'use strict';
/** Abgleich zwischen zwei EK-Service-Geräten: Daten holen / dorthin schieben. */
const S = require('../services/sync');
const v = require('../http/validate');
const { RawResponse, unprocessable } = require('../http/core');
const { audit } = require('../services/audit');
const migrations = require('../db/schema');

module.exports = function register(router, { config }) {
  const MAX = migrations.length;

  // ---- Schnittstelle für das andere Gerät (Schutz: Abgleich-Code, nur wenn hier erlaubt) ----
  router.get('/api/sync/remote/info', { auth: false }, ({ db, req, query }) => {
    S.keyOk(db, req.headers['x-ek-sync']);
    return S.info(db, MAX, query.since || null);
  });
  router.get('/api/sync/remote/db', { auth: false }, ({ db, req }) => {
    S.keyOk(db, req.headers['x-ek-sync']);
    audit(db, null, 'Abgleich: Daten an anderes Gerät gegeben', 'system', null, {});
    return new RawResponse(S.snapshot(db), 'application/octet-stream', 'ek-sync.db');
  });
  router.post('/api/sync/remote/db', { auth: false, rawBody: true }, ({ db, req, raw }) => {
    S.keyOk(db, req.headers['x-ek-sync']);
    if (!raw || raw.length < 1024) throw unprocessable('Keine gültigen Daten empfangen.');
    const r = S.replaceWith(db, config.backupDir, raw, MAX);
    db.setSetting('sync_last_at', new Date().toISOString());
    audit(db, null, 'Abgleich: Daten von anderem Gerät übernommen', 'system', null, r);
    return { ok: true, ...r };
  });

  // ---- Bedienung auf diesem Gerät ----
  const state = (db) => ({
    enabled: !!db.getSetting('sync_enabled', false),
    name: S.deviceName(db),
    key: S.syncKey(db),
    peer_url: db.getSetting('sync_peer_url', ''),
    peer_key_set: !!db.getSetting('sync_peer_key', ''),
    last_at: db.getSetting('sync_last_at', null),
    last_dir: db.getSetting('sync_last_dir', null),
  });
  router.get('/api/sync', { perm: 'system.manage' }, ({ db }) => state(db));
  router.put('/api/sync', { perm: 'system.manage' }, ({ db, user, body }) => {
    if (body.enabled !== undefined) db.setSetting('sync_enabled', !!body.enabled);
    if (body.name !== undefined) db.setSetting('sync_name', v.optStr(body.name, 'name', { max: 60, label: 'Gerätename' }) || '');
    if (body.new_key) db.setSetting('sync_key', '');
    if (body.peer_url !== undefined) {
      const url = body.peer_url ? S.normalizeUrl(body.peer_url) : '';
      if (url !== db.getSetting('sync_peer_url', '')) db.setSetting('sync_last_at', null);
      db.setSetting('sync_peer_url', url);
      db.setSetting('sync_peer_fp', ''); // Zertifikat beim nächsten Kontakt neu merken
    }
    if (body.peer_key !== undefined && body.peer_key !== '') db.setSetting('sync_peer_key', String(body.peer_key).trim().slice(0, 60));
    audit(db, user, 'Abgleich-Einstellungen geändert', 'settings', null, { erlaubt: body.enabled, partner: body.peer_url });
    return state(db);
  });
  // Vergleich: dieses Gerät ↔ anderes Gerät
  router.get('/api/sync/compare', { perm: 'system.manage' }, async ({ db }) => {
    const since = db.getSetting('sync_last_at', null);
    const q = since ? `?since=${encodeURIComponent(since)}` : '';
    const { buf } = await S.peerRequest(db, 'GET', `/api/sync/remote/info${q}`, { timeout: 8000 });
    return { here: S.info(db, MAX, since), there: JSON.parse(buf.toString('utf8')), last_at: since, last_dir: db.getSetting('sync_last_dir', null) };
  });
  // Vom anderen Gerät holen (überschreibt hier)
  router.post('/api/sync/pull', { perm: 'system.manage' }, async ({ db, user }) => {
    const { buf } = await S.peerRequest(db, 'GET', '/api/sync/remote/db', { timeout: 120000 });
    const r = S.replaceWith(db, config.backupDir, buf, MAX);
    const t = new Date().toISOString();
    db.setSetting('sync_last_at', t); db.setSetting('sync_last_dir', 'pull');
    audit(db, user, 'Abgleich: Daten vom anderen Gerät geholt', 'system', null, r);
    return { ok: true, ...r };
  });
  // Zum anderen Gerät schieben (überschreibt dort)
  router.post('/api/sync/push', { perm: 'system.manage' }, async ({ db, user }) => {
    const data = S.snapshot(db);
    const { buf } = await S.peerRequest(db, 'POST', '/api/sync/remote/db', { body: data, timeout: 120000 });
    const t = new Date().toISOString();
    db.setSetting('sync_last_at', t); db.setSetting('sync_last_dir', 'push');
    audit(db, user, 'Abgleich: Daten zum anderen Gerät geschoben', 'system', null, { groesse: data.length });
    return { ok: true, ...JSON.parse(buf.toString('utf8')) };
  });
};
