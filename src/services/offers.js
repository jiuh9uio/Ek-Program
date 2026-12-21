'use strict';
/**
 * Preise je Lieferant und befristete Angebote – Grundlage für den „Smarten Einkauf“.
 *
 * Regeln (überall gleich):
 *  - Preise gelten je Mengeneinheit des Artikels (z. B. je Flasche), netto – wie der Einkaufspreis am Artikel.
 *  - Beim Stammlieferanten des Artikels gilt ohne eigenen Eintrag der Artikelpreis (bzw. der Preis der Größe).
 *  - Ein Dauerpreis (ohne „gültig bis“) ersetzt beim jeweiligen Lieferanten diesen Grundpreis.
 *  - Ein laufendes Angebot schlägt beim selben Lieferanten den Dauerpreis; Preise werden nie addiert.
 *  - Abgelaufene oder noch nicht begonnene Angebote zählen nicht (Datum nach Ortszeit, „bis“ einschließlich).
 *  - Verglichen wird nur dieselbe Größe; andere Größen erscheinen höchstens als Tipp (Preis je Liter).
 * Es gibt keine automatische Preisabfrage aus dem Internet – Preise und Angebote werden von Hand gepflegt.
 */
const { notFound, unprocessable } = require('../http/core');
const { audit } = require('./audit');

const round2 = (n) => Math.round(n * 100) / 100;
const round3 = (n) => Math.round(n * 1000) / 1000;
const pad = (n) => String(n).padStart(2, '0');
/** Heutiges Datum als YYYY-MM-DD in Ortszeit (nicht UTC – sonst kippt ein Angebot „bis heute“ nachts um 1 Uhr). */
function today(d = new Date()) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }

const DATE = /^\d{4}-\d{2}-\d{2}$/;
function dateIn(x, label) {
  if (x === null || x === undefined || String(x).trim() === '') return null;
  let s = String(x).trim();
  const de = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/);
  if (de) s = `${de[3].length === 2 ? '20' + de[3] : de[3]}-${pad(de[2])}-${pad(de[1])}`;
  if (!DATE.test(s) || Number.isNaN(Date.parse(s + 'T12:00:00'))) throw unprocessable(`${label}: bitte als Datum angeben (TT.MM.JJJJ).`);
  return s;
}

function status(r, day = today()) {
  if (r.valid_from && r.valid_from > day) return 'future';
  if (r.valid_until && r.valid_until < day) return 'expired';
  return 'active';
}

/** Alle hinterlegten Preise eines Artikels mit Lieferanten- und Größenname. */
function list(db, articleId) {
  const a = db.get('SELECT id, name, supplier_id, price_net, pack_size FROM articles WHERE id = ?', articleId);
  if (!a) throw notFound('Artikel nicht gefunden.');
  const day = today();
  const rows = db.all(`SELECT sp.id, sp.supplier_id, s.name AS supplier_name, sp.variant_id, av.label AS variant_label, sp.price_net, sp.valid_from, sp.valid_until, sp.note, sp.updated_at
    FROM supplier_prices sp JOIN suppliers s ON s.id = sp.supplier_id LEFT JOIN article_variants av ON av.id = sp.variant_id
    WHERE sp.article_id = ? ORDER BY COALESCE(sp.variant_id, 0), sp.price_net, s.name`, a.id).map((r) => ({ ...r, status: status(r, day), is_offer: !!r.valid_until }));
  return { today: day, rows };
}

/** Preisliste eines Artikels komplett ersetzen. rows: [{ supplier_id, variant_id?, price_net, valid_from?, valid_until?, note? }] */
function save(db, user, articleId, rows) {
  const a = db.get('SELECT id, name FROM articles WHERE id = ?', articleId);
  if (!a) throw notFound('Artikel nicht gefunden.');
  const input = Array.isArray(rows) ? rows : [];
  if (input.length > 60) throw unprocessable('Höchstens 60 Preise je Artikel.');
  const clean = input.map((r, i) => {
    const n = `Zeile ${i + 1}`;
    const sid = Number(r.supplier_id);
    if (!sid || !db.get('SELECT id FROM suppliers WHERE id = ?', sid)) throw unprocessable(`${n}: Bitte einen Lieferanten wählen.`);
    const vid = Number(r.variant_id) || null;
    if (vid && !db.get('SELECT id FROM article_variants WHERE id = ? AND article_id = ?', vid, a.id)) throw unprocessable(`${n}: Diese Größe gibt es beim Artikel nicht.`);
    const price = Number(String(r.price_net ?? '').replace(',', '.'));
    if (String(r.price_net ?? '').trim() === '' || !(price >= 0) || price > 1e6) throw unprocessable(`${n}: Bitte einen gültigen Preis eintragen.`);
    const from = dateIn(r.valid_from, `${n}, gültig ab`);
    const until = dateIn(r.valid_until, `${n}, gültig bis`);
    if (from && until && from > until) throw unprocessable(`${n}: „gültig ab“ liegt nach „gültig bis“.`);
    const note = r.note ? String(r.note).trim().slice(0, 120) : null;
    return { sid, vid, price: round3(price), from, until, note };
  });
  const t = new Date().toISOString();
  db.transaction(() => {
    db.run('DELETE FROM supplier_prices WHERE article_id = ?', a.id);
    for (const r of clean) {
      db.run('INSERT INTO supplier_prices(article_id, supplier_id, variant_id, price_net, valid_from, valid_until, note, updated_at) VALUES(?,?,?,?,?,?,?,?)',
        a.id, r.sid, r.vid, r.price, r.from, r.until, r.note, t);
    }
  });
  audit(db, user, 'Artikel: Lieferantenpreise/Angebote geändert', 'article', a.id, {
    artikel: a.name, preise: clean.filter((r) => !r.until).length, angebote: clean.filter((r) => r.until).length,
  });
  return list(db, a.id);
}

/**
 * Alle heute gültigen Preise je Lieferant für eine Größe (variantId 0/null = Hauptgröße), günstigster zuerst.
 * → [{ supplier_id, supplier_name, price, offer, valid_until, note, base }]
 */
function candidates(db, articleOrId, variantId = 0, day = today()) {
  const a = typeof articleOrId === 'object' ? articleOrId : db.get('SELECT id, supplier_id, price_net FROM articles WHERE id = ?', articleOrId);
  if (!a) return [];
  const vid = Number(variantId) || null;
  const per = new Map();
  // Grundpreis beim Stammlieferanten: Artikelpreis bzw. Preis der Größe (Größe ohne Preis → kein Grundpreis,
  // sonst würde z. B. 1,5 l mit dem 0,7-l-Preis verglichen)
  if (a.supplier_id) {
    const vp = vid ? db.get('SELECT price_net FROM article_variants WHERE id = ? AND article_id = ?', vid, a.id) : null;
    const p = vid ? (vp ? vp.price_net : null) : a.price_net;
    if (p > 0) per.set(a.supplier_id, { supplier_id: a.supplier_id, price: p, offer: false, valid_until: null, note: null, base: true });
  }
  const rows = db.all(`SELECT supplier_id, price_net, valid_from, valid_until, note FROM supplier_prices
    WHERE article_id = ? AND ${vid ? 'variant_id = ?' : 'variant_id IS NULL'}`, ...(vid ? [a.id, vid] : [a.id]));
  // erst Dauerpreise (ersetzen den Grundpreis), dann laufende Angebote (schlagen den Dauerpreis)
  for (const r of rows.filter((x) => !x.valid_until && status(x, day) === 'active')) {
    const cur = per.get(r.supplier_id);
    if (!cur || cur.base || r.price_net < cur.price) per.set(r.supplier_id, { supplier_id: r.supplier_id, price: r.price_net, offer: false, valid_until: null, note: r.note, base: false });
  }
  for (const r of rows.filter((x) => x.valid_until && status(x, day) === 'active')) {
    const cur = per.get(r.supplier_id);
    if (!cur || !cur.offer || r.price_net < cur.price) per.set(r.supplier_id, { supplier_id: r.supplier_id, price: r.price_net, offer: true, valid_until: r.valid_until, note: r.note, base: false });
  }
  const names = new Map(db.all('SELECT id, name, active FROM suppliers').map((s) => [s.id, s]));
  return [...per.values()].filter((x) => names.has(x.supplier_id) && (names.get(x.supplier_id).active || x.supplier_id === a.supplier_id))
    .map((x) => ({ ...x, supplier_name: names.get(x.supplier_id).name }))
    .sort((x, y) => x.price - y.price || (y.offer ? 1 : 0) - (x.offer ? 1 : 0));
}

/** Heute gültiger Preis bei genau diesem Lieferanten für diese Größe – oder null, wenn keiner bekannt ist. */
function priceFor(db, articleOrId, supplierId, variantId = 0) {
  if (!supplierId) return null;
  const c = candidates(db, articleOrId, variantId).find((x) => x.supplier_id === Number(supplierId));
  return c ? c.price : null;
}

/**
 * Vorschläge für eine Liste: je Position der günstigste Lieferant (gleiche Größe), mit Ersparnis.
 * Versandkosten und Mindestbestellwerte werden je Lieferant berücksichtigt: Ein neuer Lieferant lohnt
 * sich nur, wenn die Ersparnis aller dorthin wandernden Positionen seine Versandkosten übersteigt.
 */
function suggest(db, listId) {
  const L = require('./lists');
  const V = require('./variants');
  const list = L.loadList(db, listId);
  const day = today();
  const groups = new Map(list.supplier_groups.filter((g) => g.supplier_id).map((g) => [g.supplier_id, g]));
  const sup = new Map(db.all('SELECT id, name, min_order_value, shipping_cost FROM suppliers').map((s) => [s.id, s]));
  const out = [];
  let noData = 0;
  for (const it of list.items) {
    if (!it.article_id || it.qty_received > 0 || !(it.qty > 0)) continue;
    const a = db.get('SELECT id, name, supplier_id, price_net, pack_size, size_rule FROM articles WHERE id = ?', it.article_id);
    if (!a) continue;
    const cands = candidates(db, a, it.variant_id || 0, day);
    const others = cands.filter((c) => c.supplier_id !== it.supplier_id);
    const known = cands.find((c) => c.supplier_id === it.supplier_id);
    if (!others.length && !(known && known.price < it.unit_price_est - 0.004)) { noData++; continue; }
    const cur = Number(it.unit_price_est) || 0;
    // günstigster; bei Gleichstand bleibt der aktuelle Lieferant
    const best = cands.reduce((b, c) => (c.price < b.price - 0.004 || (Math.abs(c.price - b.price) <= 0.004 && c.supplier_id === it.supplier_id) ? c : b), cands[0]);
    const raw = cur > 0 ? round2((cur - best.price) * it.qty) : 0;
    // Tipp: andere Größe günstiger je Liter (nur Hinweis, wird nicht automatisch übernommen)
    let tip = null;
    try {
      const s = V.sizes(db, a.id, a);
      if (s.sizes.length > 1) {
        const mine = s.sizes.find((z) => z.id === (it.variant_id || 0));
        const myContent = mine && mine.content;
        if (myContent) {
          const myPl = best.price / myContent;
          for (const z of s.sizes) {
            if (z.id === (it.variant_id || 0) || !z.content) continue;
            const c = candidates(db, a, z.id, day)[0];
            if (c && c.price / z.content < myPl * 0.97 && (!tip || c.price / z.content < tip.per_liter)) {
              tip = { size: z.label, supplier_name: c.supplier_name, price: c.price, per_liter: round2(c.price / z.content), current_per_liter: round2(myPl) };
            }
          }
        }
      }
    } catch { /* Tipp ist optional */ }
    out.push({
      item_id: it.id, article_id: a.id, article_name: it.article_name, size: it.pack_size || null, qty: it.qty, unit_name: it.unit_name, unit_plural: it.unit_plural,
      current: { supplier_id: it.supplier_id, supplier_name: it.supplier_name || 'Ohne Lieferant', price: cur },
      best: { supplier_id: best.supplier_id, supplier_name: best.supplier_name, price: best.price, offer: best.offer, valid_until: best.valid_until, note: best.note },
      offers: cands.map((c) => ({ supplier_id: c.supplier_id, supplier_name: c.supplier_name, price: c.price, offer: c.offer, valid_until: c.valid_until, note: c.note, current: c.supplier_id === it.supplier_id })),
      saving: raw, move: best.supplier_id !== it.supplier_id, recommend: raw >= 0.01, warnings: [], tip,
    });
  }
  // Versand: neue Lieferanten nur, wenn sich das insgesamt lohnt
  const byTarget = new Map();
  for (const s of out.filter((x) => x.recommend && x.move)) {
    if (!byTarget.has(s.best.supplier_id)) byTarget.set(s.best.supplier_id, []);
    byTarget.get(s.best.supplier_id).push(s);
  }
  let newShipping = 0;
  for (const [sid, items] of byTarget) {
    if (groups.has(sid)) continue;
    const ship = (sup.get(sid) || {}).shipping_cost || 0;
    if (!ship) continue;
    const sum = items.reduce((t, s) => t + s.saving, 0);
    if (sum <= ship) {
      items.forEach((s) => { s.recommend = false; s.warnings.push(`Lohnt sich nicht: bei ${s.best.supplier_name} kämen ${ship.toFixed(2).replace('.', ',')} € Versand dazu.`); });
    } else {
      newShipping += ship;
      items.forEach((s) => s.warnings.push(`Inkl. ${ship.toFixed(2).replace('.', ',')} € Versand bei ${s.best.supplier_name} lohnt es sich trotzdem.`));
    }
  }
  // Mindestbestellwerte und frei werdende Versandkosten nach allen empfohlenen Wechseln
  const rec = out.filter((x) => x.recommend);
  const after = new Map([...groups].map(([sid, g]) => [sid, { total: g.est_total, items: g.items }]));
  for (const s of rec) {
    const from = s.current.supplier_id; const to = s.best.supplier_id;
    if (from && after.has(from)) { const g = after.get(from); g.total -= s.current.price * s.qty; if (s.move) g.items--; else g.total += s.best.price * s.qty; }
    if (s.move) { if (!after.has(to)) after.set(to, { total: 0, items: 0 }); const g = after.get(to); g.total += s.best.price * s.qty; g.items++; }
  }
  let savedShipping = 0;
  for (const [sid, g] of after) {
    const S = sup.get(sid) || {};
    if (g.items <= 0 && groups.has(sid)) { savedShipping += S.shipping_cost || 0; continue; }
    if (S.min_order_value > 0 && g.total < S.min_order_value) {
      const miss = (S.min_order_value - g.total).toFixed(2).replace('.', ',');
      for (const s of rec.filter((x) => x.best.supplier_id === sid || x.current.supplier_id === sid)) {
        s.warnings.push(`Mindestbestellwert bei ${S.name} danach nicht erreicht (es fehlen ${miss} €).`);
      }
    }
  }
  const goods = round2(rec.reduce((t, s) => t + s.saving, 0));
  out.sort((x, y) => (y.recommend - x.recommend) || y.saving - x.saving);
  return {
    list_id: list.id, editable: ['draft', 'ready'].includes(list.status), today: day, items: out, no_data: noData,
    totals: { goods_saving: goods, new_shipping: round2(newShipping), saved_shipping: round2(savedShipping), net_saving: round2(goods - newShipping + savedShipping), recommended: rec.length },
  };
}

/** Empfohlene Wechsel übernehmen (nur ausgewählte Positionen, Empfehlung wird frisch berechnet). */
function apply(db, user, can, listId, itemIds) {
  const L = require('./lists');
  const ids = new Set((Array.isArray(itemIds) ? itemIds : []).map(Number));
  const s = suggest(db, listId);
  let n = 0;
  db.transaction(() => {
    for (const x of s.items) {
      if (!ids.has(x.item_id) || x.best.price >= x.current.price - 0.004) continue;
      L.updateItem(db, user, can, listId, x.item_id, { supplier_id: x.best.supplier_id, refresh_price: true });
      n++;
    }
  });
  return { applied: n };
}

/** Für Artikel-Duplikat: Preise mitkopieren (Größen-IDs über die Zuordnung alt → neu). */
function copy(db, fromId, toId, variantMap = new Map()) {
  const t = new Date().toISOString();
  for (const r of db.all('SELECT * FROM supplier_prices WHERE article_id = ?', fromId)) {
    if (r.variant_id && !variantMap.has(r.variant_id)) continue;
    db.run('INSERT INTO supplier_prices(article_id, supplier_id, variant_id, price_net, valid_from, valid_until, note, updated_at) VALUES(?,?,?,?,?,?,?,?)',
      toId, r.supplier_id, r.variant_id ? variantMap.get(r.variant_id) : null, r.price_net, r.valid_from, r.valid_until, r.note, t);
  }
}

module.exports = { today, status, list, save, candidates, priceFor, suggest, apply, copy };
