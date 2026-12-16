'use strict';
/**
 * „Bestellen“ mit einem Knopf: Jeder Lieferant bekommt seine Positionen auf dem eingestellten Weg –
 * per E-Mail (PDF + Text) oder als eigener Bon auf dem (WLAN-)Bondrucker. „Ohne Lieferant“ wird gedruckt.
 */
const L = require('./lists');
const M = require('./mail');
const P = require('./printing');
const receipt = require('../print/receipt');
const { listPdf } = require('../print/pdf');
const { audit } = require('./audit');
const { mixedText } = require('./packs');
const { unprocessable } = require('../http/core');

const VIA_LABELS = { email: 'E-Mail', print: 'Bon drucken', none: 'Nicht senden' };
const fmtN = (n) => String(Math.round(n * 1000) / 1000).replace('.', ',');

function qtyText(i) {
  const mixed = mixedText(i.qty, i);
  if (mixed) return mixed;
  const upo = Number(i.units_per_order) || 1;
  if (upo > 1 && i.order_unit_name) return `${fmtN(i.qty / upo)} ${i.qty / upo === 1 ? i.order_unit_name : (i.order_unit_plural || i.order_unit_name)}`;
  return `${fmtN(i.qty)} ${(i.qty === 1 ? i.unit_name : i.unit_plural) || i.unit_name || i.free_unit || ''}`.trim();
}

/** Teil-Liste nur mit den Positionen eines Lieferanten (für PDF/E-Mail). */
function subset(list, g) {
  const key = g.supplier_id || 0;
  const items = list.items.filter((i) => (i.supplier_id || 0) === key);
  const goods = items.reduce((s, i) => s + i.est_total, 0);
  const ship = g.supplier_id ? g.shipping_cost : 0;
  return { ...list, items, supplier_groups: [g], totals: { ...list.totals, positions: items.length, est_goods: goods, shipping: ship, est_total: goods + ship, actual_goods: null }, actual_cost: null };
}

function plan(db, listId) {
  const list = L.loadList(db, listId);
  const cfg = M.mailConfig(db);
  const mailReady = !!(cfg.host && cfg.from);
  const printer = db.get('SELECT id, name FROM printers WHERE is_default = 1 AND active = 1') || db.get('SELECT id, name FROM printers WHERE active = 1 ORDER BY id LIMIT 1') || null;
  const groups = list.supplier_groups.map((g) => {
    const s = g.supplier_id ? db.get('SELECT id, name, email, customer_no, order_via FROM suppliers WHERE id = ?', g.supplier_id) : null;
    const via = s ? s.order_via : 'print';
    let problem = null;
    if (via === 'email' && !s.email) problem = 'Keine E-Mail-Adresse beim Lieferanten hinterlegt.';
    else if (via === 'email' && !mailReady) problem = 'E-Mail-Versand ist noch nicht eingerichtet (Einstellungen → System).';
    else if (via === 'print' && !printer) problem = 'Kein Bondrucker eingerichtet (Einstellungen → Drucker).';
    return {
      key: g.supplier_id || 0, supplier_id: g.supplier_id, supplier_name: g.supplier_name, via, via_label: VIA_LABELS[via],
      email: s ? s.email : null, customer_no: s ? s.customer_no : null, positions: g.items, est_total: g.est_total,
      below_min_order: g.below_min_order, min_order_value: g.min_order_value, problem,
      lines: list.items.filter((i) => (i.supplier_id || 0) === (g.supplier_id || 0)).map((i) => `${i.article_name}: ${qtyText(i)}`),
    };
  });
  return { list_id: list.id, number: list.number, status: list.status, mail_ready: mailReady, printer: printer ? printer.name : null, groups };
}

/**
 * Bestellungen verschicken. keys: Lieferanten (supplier_id, 0 = ohne) – leer = alle außer „Nicht senden“.
 * Liefert je Lieferant ok/Fehler; sind alle erfolgreich, wird die Liste auf „Bestellt“ gesetzt.
 */
async function send(db, user, can, listId, { keys = null, note = '' } = {}) {
  const p = plan(db, listId);
  const list = L.loadList(db, listId);
  if (!list.items.length) throw unprocessable('Die Liste enthält keine Positionen.');
  if (['closed', 'cancelled'].includes(list.status)) throw unprocessable('Die Liste ist abgeschlossen.');
  const want = keys ? new Set(keys.map(Number)) : null;
  const todo = p.groups.filter((g) => (want ? want.has(g.key) : g.via !== 'none') && g.via !== 'none');
  if (!todo.length) throw unprocessable('Nichts zu senden.');
  const company = db.getSetting('company_name', '');
  const cfg = M.mailConfig(db);
  const results = [];
  let printer = null;
  for (const g of todo) {
    if (g.problem) { results.push({ key: g.key, supplier_name: g.supplier_name, via: g.via, ok: false, error: g.problem }); continue; }
    const grp = list.supplier_groups.find((x) => (x.supplier_id || 0) === g.key);
    try {
      if (g.via === 'email') {
        const part = subset(list, grp);
        const pdf = listPdf(part, { company, groupBy: 'category', userName: user.display_name, showPrices: false });
        const subject = `Bestellung${g.customer_no ? ` Kd.-Nr. ${g.customer_no}` : ''}${company ? ` – ${company}` : ''} (${list.number})`;
        const text = [`Guten Tag,`, '', `wir bestellen${g.customer_no ? ` (Kundennummer ${g.customer_no})` : ''}:`, '',
          ...g.lines.map((l) => `- ${l}`), '', note ? `${note}\n` : '', `Vielen Dank und viele Grüße`, company].filter((x) => x !== null).join('\n').replace(/\n{3,}/g, '\n\n').trim();
        const r = await M.sendMail(cfg, { to: g.email, subject, text, attachments: [{ filename: `Bestellung_${list.number}_${g.supplier_name.replace(/[^\wäöüÄÖÜß-]+/g, '_')}.pdf`, content: pdf, contentType: 'application/pdf' }] });
        L.logEvent(db, listId, user, 'Bestellung per E-Mail', { lieferant: g.supplier_name, an: r.to.join(', ') });
        results.push({ key: g.key, supplier_name: g.supplier_name, via: 'email', ok: true, to: g.email });
      } else {
        printer = printer || P.getPrinter(db, null);
        const doc = receipt.buildListDoc(list, { width: printer.chars_per_line, company, userName: user.display_name, groupBy: 'category', supplierId: g.key, supplierName: g.supplier_name });
        const r = await P.printDoc(db, user, printer, doc, { kind: 'supplier', title: `Lieferant ${g.supplier_name}`, listId });
        results.push({ key: g.key, supplier_name: g.supplier_name, via: 'print', ok: r.status === 'ok', error: r.error || undefined, printer: printer.name });
      }
    } catch (e) {
      results.push({ key: g.key, supplier_name: g.supplier_name, via: g.via, ok: false, error: e.message });
    }
  }
  let status = list.status;
  const allOk = results.every((r) => r.ok);
  const complete = p.groups.filter((g) => g.via !== 'none').every((g) => results.some((r) => r.key === g.key && r.ok));
  if (allOk && complete && ['draft', 'ready'].includes(list.status) && can('orders.approve')) {
    status = L.changeStatus(db, user, can, listId, 'ordered').status;
  }
  audit(db, user, 'Bestellung verschickt', 'list', listId, { nummer: list.number, ergebnisse: results.map((r) => `${r.supplier_name}: ${r.ok ? 'ok' : r.error}`) });
  return { results, all_ok: allOk, complete, status };
}

module.exports = { plan, send, VIA_LABELS };
