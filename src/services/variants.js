'use strict';
/**
 * Flaschengrößen je Artikel: derselbe Artikel (und QR-Code), aber im Laden gibt es z. B. Aperol in 0,7 / 1 / 1,5 l.
 * Der Artikel selbst ist die Hauptgröße (pack_size, price_net); weitere Größen stehen in article_variants.
 * Regel: 'main' = Hauptgröße vorwählen, 'cheapest' = die Größe mit dem niedrigsten Preis je Liter (nur wenn
 * mindestens zwei Größen einen Preis haben, sonst Hauptgröße). Beim Einkauf lässt sich immer frei wählen.
 */
const { notFound, unprocessable } = require('../http/core');
const { audit } = require('./audit');

const round2 = (n) => Math.round(n * 100) / 100;
const round4 = (n) => Math.round(n * 10000) / 10000;

/** „0,7 l“, „6 x 0,33 l“, „700 ml“, „5 kg“ → Inhalt EINES Gebindes in l bzw. kg (sonst null). */
function parseContent(text) {
  const m = String(text ?? '').toLowerCase().replace(',', '.').match(/(\d+(?:\.\d+)?)\s*(l|ml|cl|kg|g)\b(?!.*\d+(?:\.\d+)?\s*(?:l|ml|cl|kg|g)\b)/);
  if (!m) return null;
  const n = Number(m[1]);
  const f = { l: 1, cl: 0.01, ml: 0.001, kg: 1, g: 0.001 }[m[2]];
  return n > 0 ? round4(n * f) : null;
}

const entry = (o) => ({ ...o, per_liter: o.price > 0 && o.content > 0 ? round2(o.price / o.content) : null });

/** Alle Größen eines Artikels inkl. Hauptgröße (id 0) und der nach Regel vorgewählten. */
function sizes(db, articleId, article = null) {
  const a = article || db.get('SELECT id, pack_size, price_net, size_rule FROM articles WHERE id = ?', articleId);
  if (!a) throw notFound('Artikel nicht gefunden.');
  const vars = db.all('SELECT id, label, content, price_net FROM article_variants WHERE article_id = ? ORDER BY sort_order, id', a.id);
  const list = [entry({ id: 0, label: a.pack_size || 'Standard', content: parseContent(a.pack_size), price: a.price_net || 0, main: true }),
    ...vars.map((x) => entry({ id: x.id, label: x.label, content: x.content || parseContent(x.label), price: x.price_net || 0, main: false }))];
  let pick = 0;
  if (a.size_rule === 'cheapest') {
    const priced = list.filter((x) => x.per_liter !== null);
    if (priced.length >= 2) pick = priced.reduce((b, x) => (x.per_liter < b.per_liter ? x : b)).id;
  }
  return { rule: a.size_rule || 'main', sizes: list, pick, cheapest: list.filter((x) => x.per_liter !== null).length >= 2 ? list.filter((x) => x.per_liter !== null).reduce((b, x) => (x.per_liter < b.per_liter ? x : b)).id : null };
}

/** Größen und Regel setzen (ersetzt die weiteren Größen komplett). */
function save(db, user, articleId, { rule, variants } = {}) {
  const a = db.get('SELECT id, name FROM articles WHERE id = ?', articleId);
  if (!a) throw notFound('Artikel nicht gefunden.');
  if (!['main', 'cheapest'].includes(rule)) throw unprocessable('Regel: „Hauptgröße“ oder „Günstigste Größe“.');
  const list = Array.isArray(variants) ? variants : [];
  if (list.length > 12) throw unprocessable('Höchstens 12 weitere Größen.');
  const t = new Date().toISOString();
  db.transaction(() => {
    db.run('UPDATE articles SET size_rule = ?, updated_at = ? WHERE id = ?', rule, t, a.id);
    const keep = [];
    list.forEach((x, i) => {
      const label = String(x.label ?? '').trim().slice(0, 40);
      if (!label) throw unprocessable('Jede Größe braucht eine Bezeichnung, z. B. „1,5 l“.');
      const price = x.price_net === null || x.price_net === undefined || x.price_net === '' ? null : Number(String(x.price_net).replace(',', '.'));
      if (price !== null && !(price >= 0)) throw unprocessable(`Preis bei „${label}“ ist ungültig.`);
      const cont = x.content === null || x.content === undefined || x.content === '' ? parseContent(label) : Number(String(x.content).replace(',', '.'));
      if (cont !== null && !(cont > 0)) throw unprocessable(`Inhalt bei „${label}“ ist ungültig.`);
      const id = Number(x.id) || 0;
      if (id && db.get('SELECT 1 AS x FROM article_variants WHERE id = ? AND article_id = ?', id, a.id)) {
        db.run('UPDATE article_variants SET label = ?, content = ?, price_net = ?, sort_order = ? WHERE id = ?', label, cont, price, i, id);
        keep.push(id);
      } else {
        keep.push(Number(db.run('INSERT INTO article_variants(article_id, label, content, price_net, sort_order, created_at) VALUES(?,?,?,?,?,?)', a.id, label, cont, price, i, t).lastInsertRowid));
      }
    });
    db.run(`DELETE FROM article_variants WHERE article_id = ?${keep.length ? ` AND id NOT IN (${keep.map(() => '?').join(',')})` : ''}`, a.id, ...keep);
  });
  audit(db, user, 'Artikel: Größen geändert', 'article', a.id, { artikel: a.name, regel: rule, groessen: list.length });
  return sizes(db, a.id);
}

/** Eine gewählte Größe eines Artikels (id 0 = Hauptgröße) → { id|null, label, price } oder Fehler. */
function resolve(db, articleId, variantId) {
  const s = sizes(db, articleId);
  const x = s.sizes.find((z) => z.id === Number(variantId));
  if (!x) throw unprocessable('Diese Größe gibt es bei dem Artikel nicht (mehr).');
  return { id: x.id || null, label: x.main ? null : x.label, price: x.price > 0 ? x.price : null, main: x.main };
}

module.exports = { parseContent, sizes, save, resolve };
