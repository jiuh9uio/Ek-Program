'use strict';
/**
 * Lagerverwaltung: Bestandsübersicht mit Lagerwert, Lagerjournal (alle Bewegungen),
 * Verbrauchsauswertung (Renner/Penner, Lagerwert-Verlauf, MIN/MAX-Vorschläge) und
 * Chargen mit Mindesthaltbarkeitsdatum (MHD), die nach dem FIFO-Prinzip abgebaut werden.
 *
 * Verbrauch wird aus den Zählungen abgeleitet: Bestand vorher − Bestand nachher.
 * Korrekturen (Bruch, Schwund, Entsorgung) werden getrennt ausgewiesen.
 */
const { loadArticles } = require('./articles');
const { round3, stepOf } = require('./stock');
const { notFound, unprocessable } = require('../http/core');

const DAY = 86400000;
const nowIso = () => new Date().toISOString();
const TYPE_LABELS = { count: 'Zählung', receipt: 'Wareneingang', correction: 'Korrektur' };

/** Lokales Datum JJJJ-MM-TT */
function ymd(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
/** Tage bis zum MHD (heute = 0, gestern = −1). */
function daysUntil(bestBefore, today = ymd()) {
  const a = Date.parse(`${bestBefore}T00:00:00Z`); const b = Date.parse(`${today}T00:00:00Z`);
  return Math.round((a - b) / DAY);
}
function parseDate(s, label = 'MHD') {
  const str = String(s ?? '').trim();
  let m = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  let y; let mo; let d;
  if (m) [, y, mo, d] = m.map(Number);
  else if ((m = str.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/))) { d = +m[1]; mo = +m[2]; y = +m[3] < 100 ? 2000 + +m[3] : +m[3]; } else throw unprocessable(`${label}: bitte ein Datum angeben (TT.MM.JJJJ).`);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d || y < 2000 || y > 2100) throw unprocessable(`${label}: ungültiges Datum.`);
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

const warnDays = (db) => Math.max(1, Number(db.getSetting('mhd_warn_days', 14)) || 14);
const intervalDays = (db) => Math.max(1, Number(db.getSetting('purchase_interval_days', 7)) || 7);

// ---------------------------------------------------------------- MHD / Chargen

/**
 * Offene Chargen an den aktuellen Bestand anpassen: Ist weniger da als in den Chargen steht,
 * wurde verbraucht – zuerst das, was am frühesten abläuft (FIFO nach MHD).
 * Bestand ohne Charge (z. B. Altbestand) gilt als älter und wird zuerst verbraucht.
 */
function syncBatches(db, articleIds = null) {
  const where = articleIds ? `AND b.article_id IN (${articleIds.map(() => '?').join(',') || 'NULL'})` : '';
  const rows = db.all(`SELECT b.id, b.article_id, b.qty, a.current_stock FROM stock_batches b JOIN articles a ON a.id = b.article_id
    WHERE b.status = 'open' ${where} ORDER BY b.article_id, b.best_before, b.received_at, b.id`, ...(articleIds || []));
  const byArt = new Map();
  for (const r of rows) { if (!byArt.has(r.article_id)) byArt.set(r.article_id, []); byArt.get(r.article_id).push(r); }
  const t = nowIso();
  db.transaction(() => {
    for (const list of byArt.values()) {
      const stock = list[0].current_stock;
      if (stock === null) continue; // unbekannter Bestand: nichts annehmen
      let excess = round3(list.reduce((s, b) => s + b.qty, 0) - Math.max(0, stock));
      for (const b of list) {
        if (excess <= 1e-9) break;
        const take = Math.min(b.qty, excess);
        const rest = round3(b.qty - take);
        excess = round3(excess - take);
        if (rest <= 1e-9) db.run("UPDATE stock_batches SET qty = 0, status = 'used', closed_at = ? WHERE id = ?", t, b.id);
        else db.run('UPDATE stock_batches SET qty = ? WHERE id = ?', rest, b.id);
      }
    }
  });
}

function batchRow(b, today) {
  const days = daysUntil(b.best_before, today);
  return { ...b, days_left: days, expired: days < 0 };
}

function listBatches(db, { status = 'open', articleId = null, department = 'service' } = {}) {
  syncBatches(db, articleId ? [articleId] : null);
  const where = ['a.department = ?']; const params = [department];
  if (status !== 'all') { where.push('b.status = ?'); params.push(status); }
  if (articleId) { where.push('b.article_id = ?'); params.push(articleId); }
  const today = ymd();
  return db.all(`SELECT b.*, a.name AS article_name, a.article_no, a.current_stock, un.name AS unit_name, un.plural AS unit_plural,
      lo.name AS location_name, pl.number AS list_number, u.display_name AS created_by_name
    FROM stock_batches b JOIN articles a ON a.id = b.article_id LEFT JOIN units un ON un.id = a.unit_id
    LEFT JOIN locations lo ON lo.id = a.location_id LEFT JOIN purchase_lists pl ON pl.id = b.list_id LEFT JOIN users u ON u.id = b.created_by
    WHERE ${where.join(' AND ')} ORDER BY ${status === 'open' ? 'b.best_before, a.name' : 'COALESCE(b.closed_at, b.received_at) DESC'} LIMIT 1000`, ...params)
    .map((b) => batchRow(b, today));
}

/** Warnungen für die Startseite: abgelaufen oder innerhalb der Warnfrist. */
function mhdWarnings(db, { department = 'service' } = {}) {
  const days = warnDays(db);
  const open = listBatches(db, { department });
  const items = open.filter((b) => b.qty > 0 && b.days_left <= days);
  return { days, expired: items.filter((b) => b.expired).length, soon: items.filter((b) => !b.expired).length, items: items.slice(0, 20) };
}

function addBatch(db, user, { article_id, qty, best_before, note = null, list_id = null, received_at = null }) {
  const a = db.get('SELECT id FROM articles WHERE id = ?', Number(article_id));
  if (!a) throw notFound('Artikel nicht gefunden.');
  const q = round3(Number(String(qty ?? '').replace(',', '.')));
  if (!(q > 0) || q > 1e6) throw unprocessable('Menge: bitte eine Zahl größer 0 angeben.');
  const bb = parseDate(best_before);
  const r = db.run(`INSERT INTO stock_batches(article_id, qty_received, qty, best_before, received_at, list_id, note, created_by)
    VALUES(?,?,?,?,?,?,?,?)`, a.id, q, q, bb, received_at || nowIso(), list_id, note || null, user ? user.id : null);
  return Number(r.lastInsertRowid);
}

/** Charge als entsorgt buchen: Bestand wird um die (Rest-)Menge korrigiert. */
function disposeBatch(db, user, id, { qty = null, note = null } = {}) {
  return db.transaction(() => {
    syncBatches(db);
    const b = db.get("SELECT b.*, a.current_stock, a.name FROM stock_batches b JOIN articles a ON a.id = b.article_id WHERE b.id = ? AND b.status = 'open'", Number(id));
    if (!b) throw notFound('Charge nicht gefunden oder bereits erledigt.');
    let q = qty === null || qty === undefined || qty === '' ? b.qty : round3(Number(String(qty).replace(',', '.')));
    if (!(q > 0)) throw unprocessable('Menge: bitte eine Zahl größer 0 angeben.');
    q = Math.min(q, b.qty);
    const t = nowIso();
    if (b.current_stock !== null) {
      const after = round3(Math.max(0, b.current_stock - q));
      db.run('UPDATE articles SET current_stock = ?, updated_at = ? WHERE id = ?', after, t, b.article_id);
      db.run(`INSERT INTO stock_movements(article_id, at, user_id, type, qty_before, qty_after, delta, note)
        VALUES(?,?,?,'correction',?,?,?,?)`, b.article_id, t, user ? user.id : null, b.current_stock, after, round3(after - b.current_stock),
      `Entsorgt (MHD ${b.best_before.split('-').reverse().join('.')})${note ? ` – ${note}` : ''}`);
    }
    const rest = round3(b.qty - q);
    if (rest <= 1e-9) db.run("UPDATE stock_batches SET qty = 0, status = 'disposed', closed_at = ? WHERE id = ?", t, b.id);
    else db.run('UPDATE stock_batches SET qty = ? WHERE id = ?', rest, b.id);
    return { article: b.name, qty: q, rest };
  });
}

/** Charge als verbraucht markieren (ohne Bestandsbuchung), z. B. wenn sie falsch erfasst wurde. */
function closeBatch(db, id) {
  const r = db.run("UPDATE stock_batches SET status = 'used', closed_at = ? WHERE id = ? AND status = 'open'", nowIso(), Number(id));
  if (!r.changes) throw notFound('Charge nicht gefunden oder bereits erledigt.');
}

// ---------------------------------------------------------------- Bestand

function stockOverview(db, { department = 'service', withValues = true } = {}) {
  syncBatches(db);
  const arts = loadArticles(db, { department, includeInactive: false });
  const today = ymd();
  const next = new Map(db.all(`SELECT article_id, MIN(best_before) AS bb, SUM(qty) AS qty FROM stock_batches WHERE status = 'open' AND qty > 0 GROUP BY article_id`)
    .map((r) => [r.article_id, r]));
  const rows = arts.map((a) => {
    const n = next.get(a.id);
    const value = a.current_stock === null ? null : round3(a.current_stock * (a.price_net || 0));
    return {
      id: a.id, article_no: a.article_no, name: a.name, category_id: a.category_id, category_name: a.category_name,
      location_id: a.location_id, location_name: a.location_name, supplier_name: a.supplier_name,
      unit_name: a.unit_name, unit_plural: a.unit_plural, current_stock: a.current_stock, min_stock: a.min_stock, max_stock: a.max_stock,
      on_order: a.on_order, status: a.status, stock_checked_at: a.stock_checked_at,
      price_net: withValues ? a.price_net : undefined, value: withValues ? value : undefined,
      next_mhd: n ? n.bb : null, mhd_days: n ? daysUntil(n.bb, today) : null,
    };
  });
  return {
    rows,
    totals: {
      articles: rows.length,
      value: withValues ? round3(rows.reduce((s, r) => s + (r.value || 0), 0)) : undefined,
      unknown: rows.filter((r) => r.current_stock === null).length,
    },
  };
}

// ---------------------------------------------------------------- Journal

function journal(db, { department = 'service', from = null, to = null, type = '', q = '', articleId = null, limit = 500, withValues = true } = {}) {
  const where = ['a.department = ?']; const params = [department];
  if (from) { where.push('m.at >= ?'); params.push(new Date(`${from}T00:00:00`).toISOString()); }
  if (to) { where.push('m.at < ?'); params.push(new Date(new Date(`${to}T00:00:00`).getTime() + DAY).toISOString()); }
  if (type) { where.push('m.type = ?'); params.push(type); }
  if (articleId) { where.push('m.article_id = ?'); params.push(Number(articleId)); }
  if (q) { where.push("(a.name LIKE ? OR a.article_no LIKE ? OR COALESCE(m.note,'') LIKE ? OR COALESCE(pl.number,'') LIKE ?)"); const like = `%${q}%`; params.push(like, like, like, like); }
  const lim = Math.max(1, Math.min(5000, Number(limit) || 500));
  const rows = db.all(`SELECT m.id, m.at, m.type, m.article_id, a.name AS article_name, a.article_no, m.qty_before, m.qty_after, m.delta,
      COALESCE(m.unit_price, a.price_net) AS price, m.note, u.display_name AS user_name, s.name AS supplier_name, pl.number AS list_number, m.list_id,
      un.name AS unit_name, un.plural AS unit_plural
    FROM stock_movements m JOIN articles a ON a.id = m.article_id LEFT JOIN users u ON u.id = m.user_id
    LEFT JOIN suppliers s ON s.id = m.supplier_id LEFT JOIN purchase_lists pl ON pl.id = m.list_id LEFT JOIN units un ON un.id = a.unit_id
    WHERE ${where.join(' AND ')} ORDER BY m.at DESC, m.id DESC LIMIT ${lim + 1}`, ...params);
  const more = rows.length > lim;
  return {
    more,
    rows: rows.slice(0, lim).map((r) => ({
      ...r, type_label: TYPE_LABELS[r.type] || r.type,
      price: withValues ? r.price : undefined,
      value: withValues && r.delta !== null ? round3(r.delta * (r.price || 0)) : undefined,
    })),
  };
}

// ---------------------------------------------------------------- Auswertungen

/**
 * Verbrauch je Artikel im Zeitraum (Tage).
 * consumption = −Σ Zähldifferenzen (nie negativ), corrections = Σ Korrekturen (meist Bruch/Schwund),
 * received = Σ Wareneingänge. span = beobachtete Tage (ab erster Zählung, max. Zeitraum).
 */
function consumption(db, { department = 'service', days = 30 } = {}) {
  const d = Math.max(1, Math.min(730, Number(days) || 30));
  const now = Date.now();
  const since = new Date(now - d * DAY).toISOString();
  const arts = loadArticles(db, { department, includeInactive: false });
  const mov = db.all(`SELECT m.article_id, m.type, SUM(COALESCE(m.delta, 0)) AS sum_delta, COUNT(*) AS n
    FROM stock_movements m WHERE m.at >= ? GROUP BY m.article_id, m.type`, since);
  const firstCount = new Map(db.all("SELECT article_id, MIN(at) AS first FROM stock_movements WHERE type = 'count' GROUP BY article_id").map((r) => [r.article_id, r.first]));
  const agg = new Map();
  for (const m of mov) {
    if (!agg.has(m.article_id)) agg.set(m.article_id, { count: 0, counts: 0, correction: 0, receipt: 0 });
    const x = agg.get(m.article_id);
    if (m.type === 'count') { x.count += m.sum_delta; x.counts += m.n; } else x[m.type] += m.sum_delta;
  }
  return arts.map((a) => {
    const x = agg.get(a.id) || { count: 0, counts: 0, correction: 0, receipt: 0 };
    const first = firstCount.get(a.id);
    const spanDays = first ? Math.max(1, Math.min(d, (now - Date.parse(first)) / DAY)) : 0;
    const cons = first ? round3(Math.max(0, -x.count)) : null;
    const perDay = cons !== null && spanDays >= 1 ? cons / spanDays : null;
    const price = a.price_net || 0;
    return {
      id: a.id, name: a.name, article_no: a.article_no, category_name: a.category_name, location_name: a.location_name,
      unit_name: a.unit_name, unit_plural: a.unit_plural, units_per_order: a.units_per_order, order_unit_name: a.order_unit_name, order_step: a.order_step,
      current_stock: a.current_stock, min_stock: a.min_stock, max_stock: a.max_stock, price_net: price,
      consumption: cons, consumption_value: cons === null ? null : round3(cons * price),
      corrections: round3(x.correction), received: round3(x.receipt), counts: x.counts,
      span_days: Math.round(spanDays * 10) / 10, per_day: perDay === null ? null : round3(perDay), per_week: perDay === null ? null : round3(perDay * 7),
      stock_value: a.current_stock === null ? null : round3(a.current_stock * price),
      reach_days: perDay > 0 && a.current_stock !== null ? Math.round(a.current_stock / perDay) : null,
    };
  });
}

/** Lagerwert-Verlauf (zu heutigen Preisen) aus den Bewegungen zurückgerechnet. */
function valueHistory(db, { department = 'service', days = 90, points = 13 } = {}) {
  const d = Math.max(7, Math.min(730, Number(days) || 90));
  const now = Date.now();
  const arts = loadArticles(db, { department, includeInactive: true });
  const price = new Map(arts.map((a) => [a.id, a.price_net || 0]));
  const current = arts.reduce((s, a) => s + (a.active && a.current_stock !== null ? a.current_stock * (a.price_net || 0) : 0), 0);
  const mov = db.all(`SELECT article_id, at, COALESCE(qty_after, 0) - COALESCE(qty_before, 0) AS eff FROM stock_movements WHERE at >= ? ORDER BY at DESC`,
    new Date(now - d * DAY).toISOString());
  const out = [];
  const step = d / (points - 1);
  let value = current; let i = 0;
  for (let p = 0; p < points; p++) {
    const t = new Date(now - p * step * DAY).toISOString();
    while (i < mov.length && mov[i].at > t) { value -= mov[i].eff * (price.get(mov[i].article_id) || 0); i++; }
    out.push({ at: t, value: round3(Math.max(0, value)) });
  }
  return out.reverse();
}

function report(db, { department = 'service', days = 30 } = {}) {
  const rows = consumption(db, { department, days });
  const used = rows.filter((r) => r.consumption > 0);
  const tops = [...used].sort((a, b) => b.consumption_value - a.consumption_value || b.consumption - a.consumption).slice(0, 15);
  // Ladenhüter: kein Verbrauch, obwohl mind. 14 Tage beobachtet (oder nie gezählt), und Bestand vorhanden
  const flops = rows.filter((r) => (r.consumption === 0 && r.span_days >= Math.min(14, days)) && r.current_stock > 0)
    .sort((a, b) => (b.stock_value || 0) - (a.stock_value || 0)).slice(0, 15);
  const sum = (k, list = rows) => round3(list.reduce((s, r) => s + (r[k] || 0), 0));
  const corrValue = round3(rows.reduce((s, r) => s + Math.min(0, r.corrections) * r.price_net, 0));
  return {
    days: Number(days) || 30,
    totals: {
      consumption_value: sum('consumption_value'), stock_value: sum('stock_value'), corrections_value: corrValue,
      flop_value: sum('stock_value', flops), articles_with_data: rows.filter((r) => r.consumption !== null).length, articles: rows.length,
    },
    tops, flops, rows: rows.sort((a, b) => (b.consumption_value || 0) - (a.consumption_value || 0) || a.name.localeCompare(b.name, 'de')),
    history: valueHistory(db, { department, days: Math.max(days, 28) }),
  };
}

/**
 * MIN/MAX-Vorschläge aus dem echten Verbrauch.
 * d = Ø Tagesverbrauch, I = Einkaufsintervall (Tage):
 *   MIN = ⌈d · I · 1,2⌉ (Verbrauch bis zum nächsten Einkauf + 20 % Puffer)
 *   MAX = MIN + d · I, aufgerundet auf ganze Bestelleinheiten
 */
function suggestions(db, { department = 'service', days = 60, interval = null } = {}) {
  const I = Number(interval) > 0 ? Number(interval) : intervalDays(db);
  const rows = consumption(db, { department, days });
  return {
    interval: I, days: Number(days) || 60,
    rows: rows.filter((r) => r.per_day > 0 && r.span_days >= 7).map((r) => {
      const d = r.per_day;
      const min = Math.max(1, Math.ceil(d * I * 1.2 - 1e-9));
      const step = stepOf(r);
      const max = Math.max(min + step, Math.ceil((min + d * I) / step - 1e-9) * step);
      return {
        id: r.id, name: r.name, unit_name: r.unit_name, unit_plural: r.unit_plural, per_week: r.per_week, span_days: r.span_days,
        min_stock: r.min_stock, max_stock: r.max_stock, suggest_min: round3(min), suggest_max: round3(max),
        changed: Math.abs(min - r.min_stock) > 1e-9 || Math.abs(max - r.max_stock) > 1e-9,
      };
    }).sort((a, b) => Number(b.changed) - Number(a.changed) || a.name.localeCompare(b.name, 'de')),
  };
}

function csv(rows, cols) {
  const cell = (x) => {
    if (x === null || x === undefined) return '';
    let s = typeof x === 'number' ? String(x).replace('.', ',') : String(x);
    if (/^[=+\-@]/.test(s) && typeof x !== 'number') s = "'" + s;
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '﻿' + [cols.map((c) => c[1]).join(';'), ...rows.map((r) => cols.map(([k, , f]) => cell(f ? f(r) : r[k])).join(';'))].join('\r\n');
}

module.exports = {
  TYPE_LABELS, ymd, daysUntil, parseDate, warnDays, intervalDays,
  syncBatches, listBatches, mhdWarnings, addBatch, disposeBatch, closeBatch,
  stockOverview, journal, consumption, valueHistory, report, suggestions, csv,
};
