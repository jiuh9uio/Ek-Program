'use strict';
/** Lager: Bestand, Journal, Auswertungen, MIN/MAX-Vorschläge, MHD-Chargen. */
const { RawResponse, unprocessable } = require('../http/core');
const v = require('../http/validate');
const { audit } = require('../services/audit');
const W = require('../services/warehouse');

const fmtNum = (n) => (n === null || n === undefined ? '' : Math.round(n * 1000) / 1000);
const dateDe = (iso) => (iso ? new Date(iso).toLocaleString('de-DE') : '');
const day = () => new Date().toISOString().slice(0, 10);
const okDate = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) ? s : null);

module.exports = function register(router) {
  router.get('/api/warehouse/stock', { perm: 'stock.count' }, ({ db, can }) => W.stockOverview(db, { withValues: can('stats.view') }));

  router.get('/api/warehouse/stock.csv', { perm: 'stock.count' }, ({ db, can }) => {
    const withValues = can('stats.view');
    const { rows } = W.stockOverview(db, { withValues });
    const cols = [['article_no', 'Artikelnummer'], ['name', 'Artikel'], ['category_name', 'Kategorie'], ['location_name', 'Lagerort'],
      ['current_stock', 'Ist-Bestand'], ['unit_name', 'Einheit'], ['min_stock', 'MIN'], ['max_stock', 'MAX'], ['on_order', 'Bestellt'],
      ['stock_checked_at', 'Zuletzt gezählt', (r) => dateDe(r.stock_checked_at)], ['next_mhd', 'Nächstes MHD']];
    if (withValues) cols.push(['price_net', 'EK netto'], ['value', 'Lagerwert']);
    return new RawResponse(W.csv(rows, cols), 'text/csv; charset=utf-8', `bestand_${day()}.csv`);
  });

  const journalOpts = (query, can) => ({
    from: okDate(query.from), to: okDate(query.to), type: ['count', 'receipt', 'correction'].includes(query.type) ? query.type : '',
    q: String(query.q || '').slice(0, 100), articleId: Number(query.article_id) || null, limit: query.limit, withValues: can('stats.view'),
  });
  router.get('/api/warehouse/journal', { perm: 'stock.count' }, ({ db, query, can }) => W.journal(db, journalOpts(query, can)));
  router.get('/api/warehouse/journal.csv', { perm: 'stock.count' }, ({ db, query, can }) => {
    const { rows } = W.journal(db, { ...journalOpts(query, can), limit: 5000 });
    const cols = [['at', 'Zeitpunkt', (r) => dateDe(r.at)], ['type_label', 'Art'], ['article_no', 'Artikelnummer'], ['article_name', 'Artikel'],
      ['qty_before', 'Vorher', (r) => fmtNum(r.qty_before)], ['qty_after', 'Nachher', (r) => fmtNum(r.qty_after)], ['delta', 'Differenz', (r) => fmtNum(r.delta)],
      ['unit_name', 'Einheit'], ['user_name', 'Benutzer'], ['list_number', 'Liste'], ['supplier_name', 'Lieferant'], ['note', 'Bemerkung']];
    if (can('stats.view')) cols.push(['price', 'Preis'], ['value', 'Wert']);
    return new RawResponse(W.csv(rows, cols), 'text/csv; charset=utf-8', `lagerjournal_${day()}.csv`);
  });

  router.get('/api/warehouse/report', { perm: 'stats.view' }, ({ db, query }) => W.report(db, { days: Math.max(7, Math.min(365, Number(query.days) || 30)) }));
  router.get('/api/warehouse/report.csv', { perm: 'stats.view' }, ({ db, query }) => {
    const days = Math.max(7, Math.min(365, Number(query.days) || 30));
    const rows = W.consumption(db, { days });
    const cols = [['article_no', 'Artikelnummer'], ['name', 'Artikel'], ['category_name', 'Kategorie'], ['unit_name', 'Einheit'],
      ['consumption', `Verbrauch ${days} Tage`], ['per_week', 'Ø je Woche'], ['consumption_value', 'Verbrauch Wert'], ['corrections', 'Korrekturen'],
      ['received', 'Wareneingang'], ['current_stock', 'Ist-Bestand'], ['stock_value', 'Lagerwert'], ['reach_days', 'Reichweite (Tage)']];
    return new RawResponse(W.csv(rows, cols), 'text/csv; charset=utf-8', `verbrauch_${day()}.csv`);
  });

  router.get('/api/warehouse/suggestions', { perm: 'minmax.manage' }, ({ db, query }) => W.suggestions(db, { days: Math.max(14, Math.min(365, Number(query.days) || 60)), interval: query.interval }));
  router.post('/api/warehouse/suggestions/apply', { perm: 'minmax.manage' }, ({ db, user, body }) => {
    if (!Array.isArray(body.items) || !body.items.length) throw unprocessable('Keine Artikel ausgewählt.');
    const t = new Date().toISOString();
    let n = 0;
    db.transaction(() => {
      for (const it of body.items.slice(0, 2000)) {
        const id = v.id(it.id, 'id', { required: true });
        const min = v.num(it.min, 'min', { required: true, min: 0, max: 1e6, label: 'MIN' });
        const max = v.num(it.max, 'max', { required: true, min: 0, max: 1e6, label: 'MAX' });
        if (max < min) throw unprocessable('MAX darf nicht kleiner als MIN sein.');
        const a = db.get('SELECT id, name, min_stock, max_stock FROM articles WHERE id = ?', id);
        if (!a) continue;
        db.run('UPDATE articles SET min_stock = ?, max_stock = ?, updated_at = ? WHERE id = ?', min, max, t, id);
        audit(db, user, 'MIN/MAX aus Verbrauch übernommen', 'article', id, { name: a.name, min: `${a.min_stock} → ${min}`, max: `${a.max_stock} → ${max}` });
        n++;
      }
    });
    return { ok: true, updated: n };
  });

  // ---------- MHD ----------
  router.get('/api/warehouse/batches', { perm: 'stock.count' }, ({ db, query }) => ({
    warn_days: W.warnDays(db),
    batches: W.listBatches(db, { status: ['open', 'used', 'disposed', 'all'].includes(query.status) ? query.status : 'open', articleId: Number(query.article_id) || null }),
  }));
  router.get('/api/warehouse/mhd-warnings', {}, ({ db, can }) => (can('stock.count') && db.getSetting('module_warehouse', true) !== false && db.getSetting('module_mhd', true) !== false ? W.mhdWarnings(db) : { days: 0, expired: 0, soon: 0, items: [] }));
  router.post('/api/warehouse/batches', { perm: 'goods.receive' }, ({ db, user, body }) => {
    const id = W.addBatch(db, user, { article_id: body.article_id, qty: body.qty, best_before: body.best_before, note: v.optStr(body.note, 'note', { max: 300 }) });
    W.syncBatches(db, [Number(body.article_id)]);
    return { ok: true, id };
  });
  router.post('/api/warehouse/batches/:id/dispose', { perm: 'goods.receive' }, ({ db, user, params, body }) => {
    const r = W.disposeBatch(db, user, params.id, { qty: body.qty, note: v.optStr(body.note, 'note', { max: 300 }) });
    audit(db, user, 'Ware entsorgt (MHD)', 'batch', Number(params.id), r);
    return { ok: true, ...r };
  });
  router.post('/api/warehouse/batches/:id/close', { perm: 'goods.receive' }, ({ db, user, params }) => {
    W.closeBatch(db, params.id);
    audit(db, user, 'MHD-Charge als erledigt markiert', 'batch', Number(params.id), null);
    return { ok: true };
  });
};
