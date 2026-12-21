'use strict';
const { notFound, conflict, unprocessable, forbidden, RawResponse } = require('../http/core');
const v = require('../http/validate');
const { audit, diff } = require('../services/audit');
const { loadArticles, loadArticle } = require('../services/articles');
const { round3 } = require('../services/stock');

const BASE_FIELDS = ['article_no', 'name', 'category_id', 'manufacturer', 'supplier_id', 'location_id', 'pack_size', 'unit_id', 'order_unit_id', 'units_per_order', 'min_order_qty', 'order_step', 'notes', 'active', 'sort_order'];
const MINMAX_FIELDS = ['min_stock', 'max_stock'];
const PRICE_FIELDS = ['price_net'];
const ALL_FIELDS = [...BASE_FIELDS, ...MINMAX_FIELDS, ...PRICE_FIELDS];

function refCheck(db, table, id, label) {
  if (id && !db.get(`SELECT id FROM ${table} WHERE id = ?`, id)) throw unprocessable(`${label}: Auswahl existiert nicht.`);
  return id;
}

function articleInput(db, body, before) {
  const src = { ...(before || {}), ...body };
  const a = {
    article_no: v.str(src.article_no, 'article_no', { required: true, max: 40, label: 'Artikelnummer' }),
    name: v.str(src.name, 'name', { required: true, max: 120, label: 'Artikelname' }),
    category_id: refCheck(db, 'categories', v.id(src.category_id, 'category_id', { label: 'Kategorie' }), 'Kategorie'),
    manufacturer: v.optStr(src.manufacturer, 'manufacturer', { max: 120, label: 'Hersteller' }),
    supplier_id: refCheck(db, 'suppliers', v.id(src.supplier_id, 'supplier_id', { label: 'Lieferant' }), 'Lieferant'),
    location_id: refCheck(db, 'locations', v.id(src.location_id, 'location_id', { label: 'Lagerort' }), 'Lagerort'),
    pack_size: v.optStr(src.pack_size, 'pack_size', { max: 60, label: 'Gebindegröße' }),
    unit_id: refCheck(db, 'units', v.id(src.unit_id, 'unit_id', { label: 'Mengeneinheit' }), 'Mengeneinheit'),
    order_unit_id: refCheck(db, 'units', v.id(src.order_unit_id, 'order_unit_id', { label: 'Bestelleinheit' }), 'Bestelleinheit'),
    units_per_order: v.num(src.units_per_order === undefined || src.units_per_order === '' || src.units_per_order === null ? 1 : src.units_per_order, 'units_per_order', { min: 0.001, max: 1e5, label: 'Inhalt je Bestelleinheit' }),
    price_net: v.num(src.price_net, 'price_net', { min: 0, max: 1e6, label: 'Einkaufspreis netto' }),
    min_stock: v.num(src.min_stock, 'min_stock', { min: 0, max: 1e6, label: 'Mindestbestand' }),
    max_stock: v.num(src.max_stock, 'max_stock', { min: 0, max: 1e6, label: 'Maximalbestand' }),
    min_order_qty: v.num(src.min_order_qty, 'min_order_qty', { min: 0, max: 1e6, label: 'Mindestbestellmenge' }),
    order_step: v.num(src.order_step === undefined || src.order_step === '' ? 1 : src.order_step, 'order_step', { min: 0.001, max: 1e6, label: 'Gebindeschritt' }),
    notes: v.optStr(src.notes, 'notes', { max: 2000, label: 'Bemerkungen' }),
    active: v.bool(src.active === undefined ? 1 : src.active) ? 1 : 0,
    sort_order: v.num(src.sort_order, 'sort_order', { integer: true, min: 0, max: 1e7, label: 'Sortierung' }),
  };
  if (a.max_stock > 0 && a.max_stock < a.min_stock) throw unprocessable('Der Maximalbestand muss größer oder gleich dem Mindestbestand sein.', { field: 'max_stock' });
  return a;
}

/** Entfernt Felder, für die der Benutzer keine Rechte hat (oder wirft Fehler bei Änderung). */
function enforceFieldPerms(ctx, input, before) {
  const can = ctx.can;
  const check = (fields, perm, what) => {
    if (can(perm)) return;
    for (const f of fields) {
      const old = before ? before[f] : (['order_step', 'units_per_order', 'active'].includes(f) ? 1 : f.endsWith('_id') || ['manufacturer', 'pack_size', 'notes'].includes(f) ? null : 0);
      if (String(input[f] ?? '') !== String(old ?? '')) throw forbidden(`Keine Berechtigung, ${what} zu ändern.`);
    }
  };
  check(MINMAX_FIELDS, 'minmax.manage', 'MIN/MAX-Bestände');
  check(PRICE_FIELDS, 'prices.manage', 'Einkaufspreise');
  check(BASE_FIELDS.filter((f) => f !== 'sort_order'), 'articles.manage', 'Artikelstammdaten');
}

// ---------- CSV ----------
const CSV_COLS = [
  ['article_no', 'Artikelnummer'], ['name', 'Artikelname'], ['category', 'Kategorie'], ['manufacturer', 'Hersteller'],
  ['supplier', 'Lieferant'], ['location', 'Lagerort'], ['pack_size', 'Gebindegröße'], ['unit', 'Mengeneinheit'], ['order_unit', 'Bestelleinheit'], ['units_per_order', 'Inhalt je Bestelleinheit'],
  ['price_net', 'EK netto'], ['min_stock', 'MIN'], ['max_stock', 'MAX'], ['current_stock', 'Ist-Bestand'],
  ['min_order_qty', 'Mindestbestellmenge'], ['order_step', 'Gebindeschritt'], ['notes', 'Bemerkungen'], ['active', 'Aktiv'],
  ['sizes', 'Weitere Größen'], ['size_rule', 'Größen-Regel'],
];
// Weitere Größen als „1 l=12,50 | 1,5 l=21“ (| trennt, weil ; das CSV-Trennzeichen und , das Dezimalkomma ist)
const sizesText = (vars) => vars.map((x) => (x.price_net === null ? x.label : `${x.label}=${String(x.price_net).replace('.', ',')}`)).join(' | ');
function parseSizes(text) {
  return String(text || '').split('|').map((p) => p.trim()).filter(Boolean).map((p) => {
    const m = p.match(/^(.*?)\s*=\s*([\d.,]+)\s*(?:€|eur)?$/i);
    return m ? { label: m[1].trim(), price_net: m[2].replace(',', '.') } : { label: p, price_net: null };
  });
}
const RULE_TEXT = { main: 'Hauptgröße', cheapest: 'Günstigste' };
const ruleOf = (t) => (/^(günstig|guenstig|cheap|billig)/i.test(String(t || '').trim()) ? 'cheapest' : 'main');
const csvCell = (x) => {
  if (x === null || x === undefined) return '';
  let s = typeof x === 'number' ? String(x).replace('.', ',') : String(x);
  if (/^[=+\-@]/.test(s) && typeof x !== 'number') s = "'" + s; // Formel-Injektion in Excel verhindern
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
function parseCsv(text) {
  text = text.replace(/^﻿/, '');
  const sep = (text.split('\n')[0].match(/;/g) || []).length >= (text.split('\n')[0].match(/,/g) || []).length ? ';' : ',';
  const rows = []; let row = []; let cell = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c;
    } else if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim() !== ''));
}

// ---- Einheiten/Kategorien über den Namen finden oder anlegen (Schnell anlegen, Sammeländerung) ----
const PLURAL = { Flasche: 'Flaschen', Dose: 'Dosen', Kasten: 'Kästen', Karton: 'Kartons', Fass: 'Fässer', Packung: 'Packungen', Rolle: 'Rollen', Glas: 'Gläser', Kanister: 'Kanister', Beutel: 'Beutel', Stück: 'Stück', Liter: 'Liter', Kilogramm: 'Kilogramm', Tray: 'Trays', Box: 'Boxen', Sack: 'Säcke', Eimer: 'Eimer', Bund: 'Bund', Tüte: 'Tüten', Sixpack: 'Sixpacks' };
function unitByName(db, name, plural) {
  const n = String(name || '').trim().slice(0, 40);
  if (!n) return null;
  const u = db.get('SELECT id FROM units WHERE name = ? COLLATE NOCASE OR plural = ? COLLATE NOCASE', n, n);
  if (u) return u.id;
  const pl = String(plural || '').trim().slice(0, 40) || PLURAL[n] || n.replace(/^Glas /, 'Gläser ');
  return Number(db.run('INSERT INTO units(name, plural, sort_order) VALUES(?,?,999)', n, pl).lastInsertRowid);
}
function categoryByName(db, name) {
  const n = String(name || '').trim().slice(0, 80);
  if (!n) return null;
  const c = db.get("SELECT id FROM categories WHERE department = 'service' AND name = ? COLLATE NOCASE", n);
  if (c) return c.id;
  const s = (db.get("SELECT MAX(sort_order) AS m FROM categories WHERE department = 'service'").m || 0) + 10;
  return Number(db.run("INSERT INTO categories(department, name, sort_order) VALUES('service', ?, ?)", n, s).lastInsertRowid);
}

module.exports = function register(router) {
  router.get('/api/articles', {}, ({ db, query }) => loadArticles(db, {
    department: query.department || 'service',
    includeArchived: query.archived === '1' || query.archived === 'all',
  }).filter((a) => query.archived === '1' ? a.archived : query.archived === 'all' ? true : !a.archived));

  router.get('/api/articles/export.csv', { perm: 'articles.manage' }, ({ db }) => {
    const rows = loadArticles(db, { includeArchived: false });
    const lines = [CSV_COLS.map((c) => c[1]).join(';')];
    const vars = new Map();
    for (const x of db.all('SELECT article_id, label, price_net FROM article_variants ORDER BY sort_order, id')) {
      if (!vars.has(x.article_id)) vars.set(x.article_id, []);
      vars.get(x.article_id).push(x);
    }
    for (const a of rows) {
      const m = { ...a, category: a.category_name, supplier: a.supplier_name, location: a.location_name, unit: a.unit_name, order_unit: a.order_unit_name, active: a.active ? 'ja' : 'nein',
        sizes: sizesText(vars.get(a.id) || []), size_rule: RULE_TEXT[a.size_rule] || RULE_TEXT.main };
      lines.push(CSV_COLS.map(([k]) => csvCell(m[k])).join(';'));
    }
    return new RawResponse('﻿' + lines.join('\r\n'), 'text/csv; charset=utf-8', `artikel_${new Date().toISOString().slice(0, 10)}.csv`);
  });

  router.post('/api/articles/import', { perm: ['articles.manage'] }, ({ db, user, body, can }) => {
    if (typeof body.csv !== 'string' || !body.csv.trim()) throw unprocessable('Keine CSV-Daten.');
    const rows = parseCsv(body.csv);
    if (rows.length < 2) throw unprocessable('Die CSV-Datei enthält keine Datenzeilen.');
    const header = rows[0].map((h) => h.trim().toLowerCase());
    const idx = {};
    for (const [k, label] of CSV_COLS) {
      const i = header.findIndex((h) => h === label.toLowerCase() || h === k);
      if (i >= 0) idx[k] = i;
    }
    if (idx.article_no === undefined || idx.name === undefined) throw unprocessable('Spalten "Artikelnummer" und "Artikelname" sind erforderlich.');
    const lookup = (table, name, extra = '') => {
      if (!name) return null;
      const r = db.get(`SELECT id FROM ${table} WHERE name = ? COLLATE NOCASE ${extra}`, name);
      if (r) return r.id;
      if (table === 'units') return Number(db.run('INSERT INTO units(name, plural, sort_order) VALUES(?,?,999)', name, name).lastInsertRowid);
      if (table === 'suppliers') { const t = new Date().toISOString(); return Number(db.run('INSERT INTO suppliers(name, created_at, updated_at) VALUES(?,?,?)', name, t, t).lastInsertRowid); }
      return Number(db.run(`INSERT INTO ${table}(department, name, sort_order) VALUES('service', ?, 999)`, name).lastInsertRowid);
    };
    const errors = []; let created = 0; let updated = 0;
    db.transaction(() => {
      rows.slice(1).forEach((r, n) => {
        const get = (k) => (idx[k] === undefined ? undefined : (r[idx[k]] ?? '').trim());
        try {
          db.transaction(() => {
            const no = get('article_no');
            const before = db.get("SELECT * FROM articles WHERE department = 'service' AND article_no = ?", no);
            const body2 = {};
            for (const k of ['article_no', 'name', 'manufacturer', 'pack_size', 'price_net', 'min_stock', 'max_stock', 'min_order_qty', 'order_step', 'units_per_order', 'notes']) {
              const val = get(k); if (val !== undefined) body2[k] = val.replace(/^'/, '');
            }
            if (get('active') !== undefined) body2.active = !/^(nein|no|0|false|inaktiv)$/i.test(get('active'));
            if (get('category') !== undefined) body2.category_id = lookup('categories', get('category'), "AND department = 'service'");
            if (get('supplier') !== undefined) body2.supplier_id = lookup('suppliers', get('supplier'));
            if (get('location') !== undefined) body2.location_id = lookup('locations', get('location'), "AND department = 'service'");
            if (get('unit') !== undefined) body2.unit_id = lookup('units', get('unit'));
            if (get('order_unit') !== undefined) body2.order_unit_id = get('order_unit') ? lookup('units', get('order_unit')) : null;
            const a = articleInput(db, body2, before);
            enforceFieldPerms({ can }, a, before);
            const t = new Date().toISOString();
            if (before) {
              db.run(`UPDATE articles SET ${ALL_FIELDS.map((f) => `${f} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, ...ALL_FIELDS.map((f) => a[f]), t, before.id);
              updated++;
            } else {
              db.run(`INSERT INTO articles(department, ${ALL_FIELDS.join(',')}, created_at, updated_at) VALUES('service', ${ALL_FIELDS.map(() => '?').join(',')}, ?, ?)`, ...ALL_FIELDS.map((f) => a[f]), t, t);
              created++;
            }
            // Größen nur anfassen, wenn die Spalte da ist (fehlt = unverändert, leer = keine weiteren Größen)
            if (get('sizes') !== undefined || get('size_rule') !== undefined) {
              const art = db.get("SELECT id, size_rule FROM articles WHERE department = 'service' AND article_no = ?", a.article_no);
              const have = db.all('SELECT id, label, price_net FROM article_variants WHERE article_id = ? ORDER BY sort_order, id', art.id);
              const want = get('sizes') === undefined ? have : parseSizes(get('sizes').replace(/^'/, ''));
              const rule = get('size_rule') === undefined || get('size_rule') === '' ? art.size_rule : ruleOf(get('size_rule'));
              const key = (l) => l.map((x) => `${String(x.label).trim().toLowerCase()}=${x.price_net === null || x.price_net === '' ? '' : Number(x.price_net)}`).join('|');
              if (key(want) !== key(have) || rule !== art.size_rule) {
                const byLabel = new Map(have.map((x) => [x.label.trim().toLowerCase(), x.id]));
                VA.save(db, user, art.id, { rule, variants: want.map((x) => ({ id: byLabel.get(String(x.label).trim().toLowerCase()) || 0, label: x.label, price_net: x.price_net })) });
              }
            }
          });
        } catch (e) { errors.push(`Zeile ${n + 2}: ${e.message}`); }
      });
    });
    audit(db, user, 'Artikel importiert (CSV)', 'article', null, { neu: created, aktualisiert: updated, fehler: errors.length });
    return { created, updated, errors };
  });

  // Eingefügte Tabelle (z. B. von Claude berechnete MIN/MAX) – erst Vorschau, dann übernehmen
  router.post('/api/articles/paste-import', { perm: ['articles.manage', 'minmax.manage'] }, ({ db, user, body, can }) => {
    if (typeof body.text !== 'string' || !body.text.trim()) throw unprocessable('Bitte eine Tabelle einfügen.');
    if (body.text.length > 2_000_000) throw unprocessable('Die Tabelle ist zu groß.');
    const { importTable } = require('../services/tableimport');
    return importTable(db, user, can, body.text, { dryRun: body.apply !== true, createNew: body.create_new !== false && can('articles.manage') });
  });

  // Vorlage/Anfrage für Claude: aktuelle Artikel als Markdown-Tabelle
  router.get('/api/articles/claude-template', { perm: ['articles.manage', 'minmax.manage'] }, ({ db, query }) => {
    let rows = loadArticles(db, { includeInactive: false });
    if (query.supplier_id) rows = rows.filter((a) => String(a.supplier_id) === String(query.supplier_id));
    const esc = (s) => String(s ?? '').replace(/\|/g, '/');
    const head = '| Artikelnummer | Artikelname | Lieferant | Kategorie | Lagerort | Zähleinheit | Bestelleinheit | Inhalt je Bestelleinheit | MIN | MAX | EK netto |';
    const sep = '|---|---|---|---|---|---|---|---|---|---|---|';
    const lines = rows.map((a) => `| ${esc(a.article_no)} | ${esc(a.name)} | ${esc(a.supplier_name)} | ${esc(a.category_name)} | ${esc(a.location_name)} | ${esc(a.unit_plural || a.unit_name)} | ${esc(a.order_unit_name)} | ${a.units_per_order > 1 ? String(a.units_per_order).replace('.', ',') : ''} | ${String(a.min_stock).replace('.', ',')} | ${String(a.max_stock).replace('.', ',')} | ${String(a.price_net).replace('.', ',')} |`);
    return { markdown: [head, sep, ...lines].join('\n'), count: rows.length };
  });

  const VA = require('../services/variants');
  router.get('/api/articles/:id/sizes', {}, ({ db, params }) => VA.sizes(db, Number(params.id)));
  router.get('/api/articles/:id/prices', {}, ({ db, params }) => require('../services/offers').list(db, Number(params.id)));
  router.put('/api/articles/:id/prices', { perm: ['articles.manage', 'prices.manage'] }, ({ db, user, params, body }) => require('../services/offers').save(db, user, Number(params.id), body.rows));
  router.put('/api/articles/:id/sizes', { perm: ['articles.manage', 'prices.manage'] }, ({ db, user, params, body }) => VA.save(db, user, Number(params.id), body));
  router.get('/api/articles/:id', {}, ({ db, params }) => {
    const a = loadArticle(db, Number(params.id));
    if (!a) throw notFound('Artikel nicht gefunden.');
    a.movements = db.all(`SELECT m.*, u.display_name AS user_name, pl.number AS list_number FROM stock_movements m
      LEFT JOIN users u ON u.id = m.user_id LEFT JOIN purchase_lists pl ON pl.id = m.list_id
      WHERE m.article_id = ? ORDER BY m.id DESC LIMIT 50`, a.id);
    return a;
  });

  router.get('/api/articles/:id/image', {}, ({ db, params }) => {
    const r = db.get('SELECT image FROM articles WHERE id = ?', params.id);
    if (!r || !r.image) throw notFound('Kein Bild.');
    const m = /^data:([^;]+);base64,(.*)$/.exec(r.image);
    return new RawResponse(Buffer.from(m[2], 'base64'), m[1]);
  });

  router.post('/api/articles', { perm: 'articles.manage' }, (ctx) => {
    const { db, user, body } = ctx;
    if (!String(body.article_no ?? '').trim()) {
      let no;
      do { no = `A-${String(db.nextNumber('article_auto')).padStart(4, '0')}`; } while (db.get('SELECT id FROM articles WHERE article_no = ? COLLATE NOCASE', no));
      body.article_no = no;
    }
    const a = articleInput(db, body, null);
    enforceFieldPerms(ctx, a, null);
    const image = v.image(body.image, 'image');
    const t = new Date().toISOString();
    const id = Number(db.run(`INSERT INTO articles(department, ${ALL_FIELDS.join(',')}, image, created_at, updated_at) VALUES(?, ${ALL_FIELDS.map(() => '?').join(',')}, ?, ?, ?)`,
      body.department || 'service', ...ALL_FIELDS.map((f) => a[f]), image ?? null, t, t).lastInsertRowid);
    // optional: Anfangsbestand
    if (body.current_stock !== undefined && body.current_stock !== null && body.current_stock !== '') {
      const s = v.num(body.current_stock, 'current_stock', { min: 0, max: 1e6, label: 'Ist-Bestand' });
      db.run("UPDATE articles SET current_stock = ?, stock_checked_at = ?, stock_checked_by = ?, check_result = 'counted' WHERE id = ?", s, t, user.id, id);
      db.run("INSERT INTO stock_movements(article_id, at, user_id, type, qty_before, qty_after, delta, note) VALUES(?,?,?,'count',NULL,?,NULL,'Anfangsbestand')", id, t, user.id, s);
    }
    audit(db, user, 'Artikel angelegt', 'article', id, { nummer: a.article_no, name: a.name });
    return loadArticle(db, id);
  });

  /**
   * Schnell anlegen: viele Artikel auf einmal (aus dem Katalog angekreuzt oder als Liste getippt).
   * Einheiten/Kategorien werden über den Namen gefunden bzw. angelegt; vorhandene Namen werden übersprungen.
   */
  router.post('/api/articles/quick', { perm: 'articles.manage' }, (ctx) => {
    const { db, user, body } = ctx;
    if (!Array.isArray(body.items) || !body.items.length) throw unprocessable('Keine Artikel angegeben.');
    if (body.items.length > 1000) throw unprocessable('Höchstens 1000 Artikel auf einmal.');
    const t = new Date().toISOString();
    const unitId = (name, plural) => unitByName(db, name, plural);
    const catId = (name) => categoryByName(db, name);
    const created = []; const skipped = [];
    db.transaction(() => {
      for (const [i, it] of body.items.entries()) {
        const name = String(it.name ?? '').trim();
        if (!name) continue;
        if (db.get("SELECT id FROM articles WHERE department = 'service' AND name = ? COLLATE NOCASE AND archived = 0", name)) { skipped.push(name); continue; }
        let no;
        do { no = `A-${String(db.nextNumber('article_auto')).padStart(4, '0')}`; } while (db.get('SELECT id FROM articles WHERE article_no = ? COLLATE NOCASE', no));
        const upo = Number(it.units_per_order) > 1 ? Number(it.units_per_order) : 1;
        let a;
        try {
          a = articleInput(db, {
            article_no: no, name, manufacturer: it.manufacturer || null, pack_size: it.pack_size || null,
            category_id: it.category_id || catId(it.category), unit_id: it.unit_id || unitId(it.unit || 'Stück', it.unit_plural),
            order_unit_id: upo > 1 ? (it.order_unit_id || unitId(it.order_unit)) : null, units_per_order: upo,
            location_id: it.location_id || null, supplier_id: it.supplier_id || null,
            min_stock: it.min_stock === '' ? null : it.min_stock, max_stock: it.max_stock === '' ? null : it.max_stock,
          }, null);
        } catch (e) { throw unprocessable(`Zeile ${i + 1} („${name}“): ${e.message}`); }
        const id = Number(db.run(`INSERT INTO articles(department, ${ALL_FIELDS.join(',')}, created_at, updated_at) VALUES('service', ${ALL_FIELDS.map(() => '?').join(',')}, ?, ?)`,
          ...ALL_FIELDS.map((f) => a[f]), t, t).lastInsertRowid);
        created.push({ id, name });
      }
      if (created.length) audit(db, user, 'Artikel schnell angelegt', 'article', null, { anzahl: created.length, artikel: created.map((c) => c.name).slice(0, 50) });
    });
    return { created, skipped };
  });

  /**
   * Sammeländerung: Kategorie, Lagerort, Lieferant und/oder Bestellart für viele Artikel auf einmal.
   * order_unit: '' = einzeln bestellen, sonst Name der Bestelleinheit (z. B. „Karton“) mit units_per_order.
   */
  router.post('/api/articles/bulk', { perm: 'articles.manage' }, ({ db, user, body }) => {
    const ids = [...new Set((Array.isArray(body.ids) ? body.ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
    if (!ids.length) throw unprocessable('Keine Artikel ausgewählt.');
    if (ids.length > 2000) throw unprocessable('Zu viele Artikel auf einmal.');
    const set = []; const vals = []; const what = {};
    const ref = (key, table, label) => {
      if (body[key] === undefined) return;
      const v = body[key] === null || body[key] === '' ? null : Number(body[key]);
      if (v !== null && !db.get(`SELECT id FROM ${table} WHERE id = ?`, v)) throw unprocessable(`${label} nicht gefunden.`);
      set.push(`${key} = ?`); vals.push(v); what[label] = v;
    };
    ref('category_id', 'categories', 'Kategorie');
    ref('location_id', 'locations', 'Lagerort');
    ref('supplier_id', 'suppliers', 'Lieferant');
    if (body.category !== undefined && body.category_id === undefined) { const c = categoryByName(db, body.category); set.push('category_id = ?'); vals.push(c); what.Kategorie = body.category; }
    if (body.order_unit !== undefined) {
      const ou = String(body.order_unit || '').trim();
      const per = Number(String(body.units_per_order ?? '').replace(',', '.'));
      if (ou && !(per > 1 && per <= 10000)) throw unprocessable('Bitte angeben, wie viele Einheiten in einer Bestelleinheit sind (mehr als 1).');
      if (ou) { set.push('order_unit_id = ?', 'units_per_order = ?'); vals.push(unitByName(db, ou), per); what.Bestellart = `${ou} à ${per}`; } else { set.push('order_unit_id = NULL', 'units_per_order = 1'); what.Bestellart = 'einzeln'; }
    }
    if (!set.length) throw unprocessable('Nichts zu ändern.');
    const t = new Date().toISOString();
    db.transaction(() => {
      for (const id of ids) db.run(`UPDATE articles SET ${set.join(', ')}, updated_at = ? WHERE id = ?`, ...vals, t, id);
      audit(db, user, 'Artikel gesammelt geändert', 'article', null, { anzahl: ids.length, ...what });
    });
    return { updated: ids.length };
  });

  router.put('/api/articles/:id', { perm: ['articles.manage', 'minmax.manage', 'prices.manage'] }, (ctx) => {
    const { db, user, body, params } = ctx;
    const before = db.get('SELECT * FROM articles WHERE id = ?', params.id);
    if (!before) throw notFound('Artikel nicht gefunden.');
    const a = articleInput(db, body, before);
    enforceFieldPerms(ctx, a, before);
    const image = v.image(body.image, 'image');
    if (image !== undefined && !ctx.can('articles.manage')) throw forbidden();
    const t = new Date().toISOString();
    db.transaction(() => {
      db.run(`UPDATE articles SET ${ALL_FIELDS.map((f) => `${f} = ?`).join(', ')}${image !== undefined ? ', image = ?' : ''}, updated_at = ? WHERE id = ?`,
        ...ALL_FIELDS.map((f) => a[f]), ...(image !== undefined ? [image] : []), t, before.id);
      // Preisänderung in offene Entwurfslisten übernehmen
      if (a.price_net !== before.price_net) {
        db.run(`UPDATE purchase_items SET unit_price_est = ? WHERE article_id = ? AND list_id IN (SELECT id FROM purchase_lists WHERE status IN ('draft','ready'))`, a.price_net, before.id);
      }
      const changes = diff(before, a, ALL_FIELDS);
      if (image !== undefined && image !== before.image) changes.bild = image ? 'geändert' : 'entfernt';
      if (Object.keys(changes).length) audit(db, user, 'Artikel geändert', 'article', before.id, { name: a.name, ...changes });
    });
    return loadArticle(db, before.id);
  });

  router.post('/api/articles/:id/duplicate', { perm: 'articles.manage' }, ({ db, user, params }) => {
    const src = db.get('SELECT * FROM articles WHERE id = ?', params.id);
    if (!src) throw notFound('Artikel nicht gefunden.');
    let no = `${src.article_no}-K`;
    for (let i = 2; db.get('SELECT id FROM articles WHERE department = ? AND article_no = ?', src.department, no); i++) no = `${src.article_no}-K${i}`;
    const t = new Date().toISOString();
    const id = Number(db.run(`INSERT INTO articles(department, ${ALL_FIELDS.join(',')}, image, created_at, updated_at) VALUES(?, ${ALL_FIELDS.map(() => '?').join(',')}, ?, ?, ?)`,
      src.department, ...ALL_FIELDS.map((f) => (f === 'article_no' ? no : f === 'name' ? `${src.name} (Kopie)` : src[f])), src.image, t, t).lastInsertRowid);
    // Flaschengrößen, Regel und Lieferantenpreise mitkopieren
    db.run('UPDATE articles SET size_rule = ? WHERE id = ?', src.size_rule || 'main', id);
    const vmap = new Map();
    for (const x of db.all('SELECT * FROM article_variants WHERE article_id = ? ORDER BY sort_order, id', src.id)) {
      vmap.set(x.id, Number(db.run('INSERT INTO article_variants(article_id, label, content, price_net, sort_order, created_at) VALUES(?,?,?,?,?,?)', id, x.label, x.content, x.price_net, x.sort_order, t).lastInsertRowid));
    }
    require('../services/offers').copy(db, src.id, id, vmap);
    audit(db, user, 'Artikel dupliziert', 'article', id, { quelle: src.article_no, neu: no });
    return loadArticle(db, id);
  });

  router.post('/api/articles/:id/archive', { perm: 'articles.manage' }, ({ db, user, params, body }) => {
    const a = db.get('SELECT * FROM articles WHERE id = ?', params.id);
    if (!a) throw notFound('Artikel nicht gefunden.');
    const archived = body.archived === false ? 0 : 1;
    if (archived) {
      const open = db.get(`SELECT COUNT(*) AS n FROM purchase_items pi JOIN purchase_lists pl ON pl.id = pi.list_id
        WHERE pi.article_id = ? AND pl.status IN ('draft','ready','ordered','partial')`, a.id).n;
      if (open) throw conflict(`"${a.name}" ist noch auf ${open} offenen Einkaufsliste(n). Bitte zuerst dort entfernen oder die Listen abschließen.`);
    }
    db.run('UPDATE articles SET archived = ?, updated_at = ? WHERE id = ?', archived, new Date().toISOString(), a.id);
    audit(db, user, archived ? 'Artikel archiviert' : 'Artikel wiederhergestellt', 'article', a.id, { name: a.name });
    return { ok: true };
  });

  router.post('/api/articles/reorder', { perm: 'articles.manage' }, ({ db, user, body }) => {
    if (!Array.isArray(body.ids)) throw unprocessable('ids fehlt.');
    db.transaction(() => body.ids.forEach((id, i) => db.run('UPDATE articles SET sort_order = ? WHERE id = ?', (i + 1) * 10, Number(id))));
    audit(db, user, 'Artikelreihenfolge geändert', 'article', null, { anzahl: body.ids.length });
    return { ok: true };
  });

  router.delete('/api/articles/:id', { perm: 'articles.manage' }, ({ db, user, params }) => {
    const a = db.get('SELECT * FROM articles WHERE id = ?', params.id);
    if (!a) throw notFound('Artikel nicht gefunden.');
    const used = db.get('SELECT (SELECT COUNT(*) FROM purchase_items WHERE article_id = ?) + (SELECT COUNT(*) FROM stock_movements WHERE article_id = ?) AS n', a.id, a.id).n;
    if (used) throw conflict('Der Artikel hat eine Einkaufs- bzw. Bestandshistorie und kann nur archiviert werden.');
    db.run('DELETE FROM articles WHERE id = ?', a.id);
    audit(db, user, 'Artikel gelöscht', 'article', a.id, { nummer: a.article_no, name: a.name });
    return { ok: true };
  });

  // Manuelle Bestandskorrektur (z. B. Bruch, Inventur) durch Administratoren
  router.post('/api/articles/:id/correct-stock', { perm: 'articles.manage' }, ({ db, user, params, body }) => {
    const a = db.get('SELECT * FROM articles WHERE id = ?', params.id);
    if (!a) throw notFound('Artikel nicht gefunden.');
    const stock = v.num(body.stock, 'stock', { nullable: true, min: 0, max: 1e6, label: 'Bestand' });
    const note = v.str(body.note, 'note', { required: true, max: 300, label: 'Grund' });
    const t = new Date().toISOString();
    db.run("UPDATE articles SET current_stock = ?, stock_checked_at = CASE WHEN ? IS NULL THEN NULL ELSE ? END, stock_checked_by = ?, check_result = CASE WHEN ? IS NULL THEN NULL ELSE 'counted' END, updated_at = ? WHERE id = ?",
      stock, stock, t, user.id, stock, t, a.id);
    db.run("INSERT INTO stock_movements(article_id, at, user_id, type, qty_before, qty_after, delta, note) VALUES(?,?,?,'correction',?,?,?,?)",
      a.id, t, user.id, a.current_stock, stock, stock === null || a.current_stock === null ? null : round3(stock - a.current_stock), note);
    audit(db, user, 'Bestand korrigiert', 'article', a.id, { name: a.name, von: a.current_stock, nach: stock, grund: note });
    return loadArticle(db, a.id);
  });
};

module.exports.articleInput = articleInput;
module.exports.enforceFieldPerms = enforceFieldPerms;
module.exports.ALL_FIELDS = ALL_FIELDS;
