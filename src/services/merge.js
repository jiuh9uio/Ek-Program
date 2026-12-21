'use strict';
/**
 * Artikel zweier Geräte zusammenführen (statt den ganzen Datenstand zu überschreiben).
 *
 *  - Gleicher Artikel = gleicher Name (Groß-/Kleinschreibung und Leerzeichen egal).
 *  - Fehlt ein Artikel auf einer Seite, wird er dort angelegt – mit seinen Codes (QR-Code auf dem Etikett).
 *  - Gibt es denselben Artikel auf beiden Seiten mit unterschiedlichen Codes, bekommt er die fehlenden dazu.
 *  - Ist eine eigene Nummer auf beiden Geräten an VERSCHIEDENE Artikel vergeben (beide haben unabhängig
 *    hochgezählt), behält sie der Artikel, dessen Etikett schon gedruckt ist (bei beiden: das ältere).
 *    Der andere bekommt auf beiden Geräten eine neue, freie Nummer – so muss man möglichst wenig überkleben.
 *    In der Vorschau lässt sich das je Nummer umstellen (keep).
 *  - Bestände, Listen und Einstellungen bleiben auf jedem Gerät, wie sie sind.
 */
const { unprocessable } = require('../http/core');
const { audit } = require('./audit');

const norm = (s) => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
const up = (s) => String(s ?? '').trim().toUpperCase();

/** Alle aktiven (nicht archivierten) Artikel mit Stammdaten als Namen und ihren Codes. */
function exportArticles(db) {
  const rows = db.all(`SELECT a.id, a.article_no, a.name, a.manufacturer, a.pack_size, a.price_net, a.min_stock, a.max_stock, a.min_order_qty, a.order_step,
      a.units_per_order, a.notes, a.active, a.size_rule, c.name AS category, l.name AS location, u.name AS unit, u.plural AS unit_plural,
      ou.name AS order_unit, ou.plural AS order_unit_plural, s.name AS supplier
    FROM articles a LEFT JOIN categories c ON c.id = a.category_id LEFT JOIN locations l ON l.id = a.location_id
    LEFT JOIN units u ON u.id = a.unit_id LEFT JOIN units ou ON ou.id = a.order_unit_id LEFT JOIN suppliers s ON s.id = a.supplier_id
    WHERE a.archived = 0 AND a.department = 'service' ORDER BY a.id`);
  const codes = new Map();
  for (const c of db.all("SELECT ac.article_id, ac.code, ac.kind, ac.note, ac.created_at, ac.printed_at FROM article_codes ac JOIN articles a ON a.id = ac.article_id WHERE a.department = 'service' ORDER BY ac.id")) {
    if (!codes.has(c.article_id)) codes.set(c.article_id, []);
    codes.get(c.article_id).push({ code: c.code, kind: c.kind, note: c.note, created_at: c.created_at, printed_at: c.printed_at || null });
  }
  // auch archivierte Artikel belegen Nummern und Codes
  const taken = db.all(`SELECT article_no AS v FROM articles WHERE department = 'service'
    UNION SELECT code FROM article_codes`).map((r) => up(r.v));
  const vars = new Map();
  for (const x of db.all("SELECT av.article_id, av.label, av.content, av.price_net FROM article_variants av JOIN articles a ON a.id = av.article_id WHERE a.department = 'service' ORDER BY av.sort_order, av.id")) {
    if (!vars.has(x.article_id)) vars.set(x.article_id, []);
    vars.get(x.article_id).push({ label: x.label, content: x.content, price_net: x.price_net });
  }
  const prices = new Map();
  for (const x of db.all(`SELECT sp.article_id, s.name AS supplier, av.label AS size, sp.price_net, sp.valid_from, sp.valid_until, sp.note
      FROM supplier_prices sp JOIN suppliers s ON s.id = sp.supplier_id LEFT JOIN article_variants av ON av.id = sp.variant_id
      JOIN articles a ON a.id = sp.article_id WHERE a.department = 'service' ORDER BY sp.id`)) {
    if (!prices.has(x.article_id)) prices.set(x.article_id, []);
    prices.get(x.article_id).push({ supplier: x.supplier, size: x.size || null, price_net: x.price_net, valid_from: x.valid_from, valid_until: x.valid_until, note: x.note });
  }
  return { articles: rows.map(({ id, ...r }) => ({ ...r, codes: codes.get(id) || [], variants: vars.get(id) || [], prices: prices.get(id) || [] })), taken };
}

/** Wem gehört ein Code bzw. eine Artikelnummer auf dieser Seite? → normierter Artikelname */
function owners(exp) {
  const m = new Map();
  for (const a of exp.articles) {
    m.set(up(a.article_no), norm(a.name));
    for (const c of a.codes) m.set(up(c.code), norm(a.name));
  }
  return m;
}

/**
 * Plan berechnen (ohne etwas zu ändern). here/there = exportArticles() beider Seiten.
 * keep = { CODE: 'here' | 'there' } legt fest, wer eine doppelt vergebene Nummer behält.
 * @returns {{ toHere, toThere, same, recodes, reprint, clashes, doubles }}
 */
function plan(here, there, keep = {}) {
  const hereBy = new Map(here.articles.map((a) => [norm(a.name), a]));
  const thereBy = new Map(there.articles.map((a) => [norm(a.name), a]));
  const own = { here: owners(here), there: owners(there) };
  const taken = new Set([...here.taken, ...there.taken, ...own.here.keys(), ...own.there.keys()]);
  let n = 900000;
  const fresh = () => { while (taken.has(`EK${n}`)) n++; const c = `EK${n}`; taken.add(c); n++; return c; };

  const out = { toHere: [], toThere: [], same: 0, aliasHere: [], aliasThere: [], recodes: { here: [], there: [] }, reprint: [], doubles: [], clashes: [] };

  // Eigene Nummern, die auf beiden Seiten an verschiedene Artikel vergeben sind: wer behält sie?
  const ownCodes = (exp) => {
    const m = new Map();
    for (const a of exp.articles) for (const c of a.codes) if (c.kind === 'own') m.set(up(c.code), { name: a.name, ...c });
    return m;
  };
  const oc = { here: ownCodes(here), there: ownCodes(there) };
  const loses = new Set(); // 'here|CODE' = auf dieser Seite muss der Artikel die Nummer abgeben
  for (const [k, h] of oc.here) {
    const t = oc.there.get(k);
    if (!t || norm(t.name) === norm(h.name)) continue;
    let winner;
    let why;
    if (keep[k] === 'here' || keep[k] === 'there') { winner = keep[k]; why = 'gewählt'; } else if (!!h.printed_at !== !!t.printed_at) {
      winner = h.printed_at ? 'here' : 'there'; why = 'gedruckt';
    } else {
      winner = String(t.created_at || '') < String(h.created_at || '') ? 'there' : 'here'; why = h.printed_at ? 'älter' : 'keins gedruckt';
    }
    loses.add(`${winner === 'here' ? 'there' : 'here'}|${k}`);
    out.clashes.push({ code: h.code, keep: winner, why,
      here: { name: h.name, printed_at: h.printed_at || null }, there: { name: t.name, printed_at: t.printed_at || null } });
  }
  // Codes, die auf die andere Seite sollen: frei → mitnehmen, beim gleichen Artikel → schon da, sonst neu vergeben
  const route = (a, from, to) => {
    const codes = [];
    for (const c of a.codes) {
      const owner = own[to].get(up(c.code));
      if (!owner) { codes.push(c); continue; }
      if (owner === norm(a.name)) continue; // hat der Artikel dort schon
      // EAN vom Hersteller lässt sich nicht neu drucken → nur melden
      if (c.kind !== 'own') { out.doubles.push({ name: a.name, code: c.code, owner_there: owner, side: to }); continue; }
      // der Artikel drüben gibt die Nummer ab → diese hier darf mit
      if (loses.has(`${to}|${up(c.code)}`)) { codes.push(c); continue; }
      const f = fresh();
      out.recodes[from].push({ name: a.name, old: c.code, code: f });
      codes.push({ code: f, kind: 'own', note: `ersetzt ${c.code}` });
      out.reprint.push({ name: a.name, old: c.code, code: f, owner_there: owner, printed: !!c.printed_at, side: from });
    }
    return codes;
  };
  for (const a of there.articles) {
    const k = norm(a.name);
    if (hereBy.has(k)) { out.same++; const codes = route(a, 'there', 'here'); if (codes.length) out.aliasHere.push({ name: a.name, codes }); continue; }
    out.toHere.push({ ...a, codes: route(a, 'there', 'here') });
  }
  for (const a of here.articles) {
    const k = norm(a.name);
    if (thereBy.has(k)) { const codes = route(a, 'here', 'there'); if (codes.length) out.aliasThere.push({ name: a.name, codes }); continue; }
    out.toThere.push({ ...a, codes: route(a, 'here', 'there') });
  }
  return out;
}

/** Anteil für eine Seite: neue Artikel, zusätzliche Codes, ersetzte Codes. */
function part(p, side) {
  return { articles: side === 'here' ? p.toHere : p.toThere, alias: side === 'here' ? p.aliasHere : p.aliasThere, recodes: p.recodes[side] };
}

function refId(db, table, name, extra = {}) {
  if (!name) return null;
  const r = db.get(`SELECT id FROM ${table} WHERE name = ? COLLATE NOCASE${table === 'units' || table === 'suppliers' ? '' : " AND department = 'service'"}`, name);
  if (r) return r.id;
  const t = new Date().toISOString();
  if (table === 'units') return Number(db.run('INSERT INTO units(name, plural, sort_order) VALUES(?,?,999)', name, extra.plural || name).lastInsertRowid);
  if (table === 'suppliers') return Number(db.run('INSERT INTO suppliers(name, created_at, updated_at) VALUES(?,?,?)', name, t, t).lastInsertRowid);
  return Number(db.run(`INSERT INTO ${table}(department, name, sort_order) VALUES('service', ?, 999)`, name).lastInsertRowid);
}

/** Einen Anteil auf dieser Datenbank ausführen (hier oder auf dem anderen Gerät). */
function apply(db, user, { articles = [], alias = [], recodes = [] }) {
  if (!Array.isArray(articles) || !Array.isArray(alias) || !Array.isArray(recodes)) throw unprocessable('Ungültige Daten zum Zusammenführen.');
  const t = new Date().toISOString();
  const res = { added: 0, codes: 0, recoded: 0, skipped: [] };
  const byName = () => new Map(db.all("SELECT id, name FROM articles WHERE department = 'service' ORDER BY archived, id").map((a) => [norm(a.name), a.id]));
  const free = (code) => !db.get('SELECT 1 AS x FROM article_codes WHERE code = ? COLLATE NOCASE', code) && !db.get('SELECT 1 AS x FROM articles WHERE article_no = ? COLLATE NOCASE', code);
  const addCodes = (id, codes) => {
    for (const c of codes || []) {
      const code = String(c.code || '').trim().slice(0, 120);
      if (!code) continue;
      if (!free(code)) { if (!db.get('SELECT 1 AS x FROM article_codes WHERE code = ? COLLATE NOCASE AND article_id = ?', code, id)) res.skipped.push(code); continue; }
      const when = (x) => (typeof x === 'string' && /^\d{4}-\d\d-\d\d/.test(x) ? x.slice(0, 40) : null);
      db.run('INSERT INTO article_codes(article_id, code, kind, note, created_at, printed_at) VALUES(?,?,?,?,?,?)', id, code, ['ean', 'own', 'case', 'other'].includes(c.kind) ? c.kind : 'other',
        c.note ? String(c.note).slice(0, 200) : null, when(c.created_at) || t, when(c.printed_at));
      res.codes++;
    }
  };
  db.transaction(() => {
    // 1) ersetzte Codes: alter Code weg, neuer dran (Artikel stammt von diesem Gerät)
    let names = byName();
    for (const r of recodes) {
      const id = names.get(norm(r.name));
      if (!id) continue;
      db.run('DELETE FROM article_codes WHERE article_id = ? AND code = ? COLLATE NOCASE', id, r.old);
      addCodes(id, [{ code: r.code, kind: 'own', note: `ersetzt ${r.old}` }]);
      res.recoded++;
    }
    // 2) neue Artikel
    for (const a of articles) {
      if (!a || !String(a.name || '').trim()) continue;
      if (names.has(norm(a.name))) continue; // inzwischen vorhanden
      let no = String(a.article_no || '').trim().slice(0, 40);
      if (!no || !free(no)) {
        do { no = `A-${String(db.nextNumber('article_auto')).padStart(4, '0')}`; } while (!free(no));
      }
      const num = (x, d = 0) => (Number.isFinite(Number(x)) && Number(x) >= 0 ? Number(x) : d);
      const maxS = num(a.max_stock); const minS = Math.min(num(a.min_stock), maxS > 0 ? maxS : Infinity);
      const id = Number(db.run(`INSERT INTO articles(department, article_no, name, category_id, manufacturer, supplier_id, location_id, pack_size, unit_id, order_unit_id,
          units_per_order, price_net, min_stock, max_stock, min_order_qty, order_step, notes, active, created_at, updated_at)
        VALUES('service',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      no, String(a.name).trim().slice(0, 120), refId(db, 'categories', a.category), a.manufacturer || null, refId(db, 'suppliers', a.supplier),
      refId(db, 'locations', a.location), a.pack_size || null, refId(db, 'units', a.unit, { plural: a.unit_plural }), refId(db, 'units', a.order_unit, { plural: a.order_unit_plural }),
      num(a.units_per_order, 1) || 1, num(a.price_net), minS === Infinity ? 0 : minS, maxS, num(a.min_order_qty), num(a.order_step, 1) || 1, a.notes || null, a.active === 0 ? 0 : 1, t, t).lastInsertRowid);
      addCodes(id, a.codes);
      // weitere Flaschengrößen und Regel mitnehmen
      if (a.size_rule === 'cheapest') db.run("UPDATE articles SET size_rule = 'cheapest' WHERE id = ?", id);
      (Array.isArray(a.variants) ? a.variants : []).slice(0, 12).forEach((x, i) => {
        const label = String(x && x.label || '').trim().slice(0, 40);
        if (!label) return;
        const pos = (n) => (Number.isFinite(Number(n)) && Number(n) > 0 ? Number(n) : null);
        db.run('INSERT INTO article_variants(article_id, label, content, price_net, sort_order, created_at) VALUES(?,?,?,?,?,?)', id, label, pos(x.content),
          x.price_net === null || x.price_net === undefined ? null : Math.max(0, Number(x.price_net) || 0), i, t);
      });
      // Lieferantenpreise und Angebote mitnehmen (Lieferant über den Namen, Größe über die Bezeichnung)
      const vByLabel = new Map(db.all('SELECT id, label FROM article_variants WHERE article_id = ?', id).map((v) => [norm(v.label), v.id]));
      const isDate = (d) => (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null);
      (Array.isArray(a.prices) ? a.prices : []).slice(0, 60).forEach((x) => {
        const p = Number(x && x.price_net);
        if (!x || !x.supplier || !(p >= 0)) return;
        const vid = x.size ? vByLabel.get(norm(x.size)) : null;
        if (x.size && !vid) return;
        db.run('INSERT INTO supplier_prices(article_id, supplier_id, variant_id, price_net, valid_from, valid_until, note, updated_at) VALUES(?,?,?,?,?,?,?,?)',
          id, refId(db, 'suppliers', String(x.supplier).trim().slice(0, 120)), vid || null, p, isDate(x.valid_from), isDate(x.valid_until), x.note ? String(x.note).slice(0, 120) : null, t);
      });
      res.added++;
      names = byName();
    }
    // 3) zusätzliche Codes für Artikel, die es schon gibt
    for (const x of alias) {
      const id = names.get(norm(x.name));
      if (id) addCodes(id, x.codes);
    }
  });
  audit(db, user, 'Abgleich: Artikel zusammengeführt', 'system', null, res);
  return res;
}

module.exports = { exportArticles, plan, part, apply, norm };
