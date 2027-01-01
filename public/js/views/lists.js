// Einkaufslisten: Übersicht, Detail, Statusworkflow, Wareneingang, Druck & PDF, Historie.
import { hasPack, packText } from '../packs.js';
import { phoneLinkDialog } from './phonelink.js';
import { get, post, put, del } from '../api.js';
import { orderText, esc, fmtQty, fmtEur, fmtDateTime, unitFor, parseNum, listBadge, LIST_STATUS, toast, modal, confirmDialog, promptDialog, debounce, matches, options, emptyState, download } from '../ui.js';
import { pushScanHandler } from '../scanner.js';
import { resolveCode } from './scanhelp.js';
import { navigate, feature } from '../app.js';
import { newListWizard } from './newlist.js';
import { printBonDialog, pdfOptionsDialog, printA4, emailDialog, orderDialog } from './share.js';
import { extraDialog, convertDialog } from './extras.js';
import { sound, haptic, confetti, celebrate, checkAchievements } from '../reward.js';
import { icon } from '../icons.js';

export async function render(el, ctx) {
  if (ctx.params[0]) return renderDetail(el, ctx, Number(ctx.params[0]));
  return renderOverview(el, ctx);
}

// ======================= Übersicht =======================
const FILTERS = [
  ['open', 'Offen', 'draft,ready'], ['orders', 'Bestellt', 'ordered,partial'], ['delivered', 'Geliefert', 'delivered'],
  ['closed', 'Abgeschlossen', 'closed'], ['cancelled', 'Storniert', 'cancelled'], ['all', 'Alle', 'all'],
];

async function renderOverview(el, { can, setActions }) {
  let filter = sessionStorage.getItem('ek.lists.filter') || 'open';
  let q = '';
  const actions = setActions(can('list.create') ? `<button class="btn btn-primary" id="new-list">${icon('cart')} Einkauf starten</button>` : '');
  actions.querySelector('#new-list')?.addEventListener('click', () => newListWizard());

  el.innerHTML = `
    <div class="toolbar">
      <div class="chips">${FILTERS.map(([k, l]) => `<button class="chip ${k === filter ? 'on' : ''}" data-f="${k}">${l}</button>`).join('')}</div>
      <input type="search" class="search" id="q" placeholder="Nummer, Bezeichnung oder Artikel …">
    </div>
    <div id="lists"></div>`;
  const box = el.querySelector('#lists');

  const load = async () => {
    const st = FILTERS.find((f) => f[0] === filter)[2];
    const rows = await get(`/api/lists?status=${st}${q ? '&q=' + encodeURIComponent(q) : ''}`);
    if (!rows.length) { box.innerHTML = emptyState('Keine Einkaufslisten in dieser Ansicht.'); return; }
    box.innerHTML = `<div class="table-wrap"><table class="table table-click">
      <thead><tr><th>Nummer</th><th>Status</th><th>Bezeichnung</th><th>Erstellt</th><th class="num">Pos.</th><th class="num">Geschätzt</th><th class="num">Tatsächlich</th><th>Lieferanten</th><th class="num">Drucke</th></tr></thead>
      <tbody>${rows.map((l) => `<tr data-id="${l.id}">
        <td><strong>${esc(l.number)}</strong></td><td>${listBadge(l.status)}</td><td>${esc(l.title || '')}</td>
        <td>${fmtDateTime(l.created_at)}<br><small class="muted">${esc(l.created_by_name || '')}</small></td>
        <td class="num">${l.positions}</td><td class="num">${fmtEur(l.est_total)}</td>
        <td class="num">${l.actual_cost !== null ? fmtEur(l.actual_cost) : l.actual_goods ? fmtEur(l.actual_goods) : '–'}</td>
        <td><small>${esc(l.suppliers || '')}</small></td><td class="num">${l.print_count}</td></tr>`).join('')}</tbody></table></div>`;
  };
  box.addEventListener('click', (e) => { const tr = e.target.closest('tr[data-id]'); if (tr) navigate(`/lists/${tr.dataset.id}`); });
  el.querySelectorAll('[data-f]').forEach((b) => b.addEventListener('click', () => {
    filter = b.dataset.f; sessionStorage.setItem('ek.lists.filter', filter);
    el.querySelectorAll('[data-f]').forEach((x) => x.classList.toggle('on', x === b)); load();
  }));
  el.querySelector('#q').addEventListener('input', debounce((e) => { q = e.target.value.trim(); load(); }, 250));
  await load();
}

// ======================= Detail =======================
async function renderDetail(el, { can, setTitle, setActions }, id) {
  let list = await get(`/api/lists/${id}`);
  let groupBy = localStorage.getItem('ek.list.group') || 'supplier';
  const stepSingle = new Set(); // Positionen, bei denen −/+ einzeln (Flaschen) statt in Kästen/Kartons zählt
  let tab = 'items';
  let suppliers = [];
  let printers = [];
  try { suppliers = await get('/api/suppliers'); } catch { /* optional */ }
  try { printers = await get('/api/printers'); } catch { /* optional */ }

  const editable = () => ['draft', 'ready'].includes(list.status) || (['ordered', 'partial'].includes(list.status) && can('orders.approve'));
  const closedish = () => ['closed', 'cancelled'].includes(list.status);

  function renderActions() {
    const s = list.status;
    const b = [];
    if (['draft', 'ready'].includes(s) && can('list.create')) b.push(['phone', `${icon('phone')} Handy verbinden`, '']);
    if (s === 'draft' && can('list.create')) b.push(['ready', `${icon('check')} Fertigstellen`, 'btn-primary']);
    if (['draft', 'ready', 'ordered', 'partial'].includes(s) && can('print') && list.items.length) b.push(['order', `${icon('send')} Bestellen`, 'btn-primary']);
    if (['draft', 'ready'].includes(s) && can('orders.approve')) b.push(['ordered', 'Als bestellt markieren', '']);
    if (s === 'ready' && can('list.create')) b.push(['draft', 'Zurück zu Entwurf', '']);
    if (['ready', 'ordered', 'partial', 'delivered'].includes(s) && can('goods.receive')) b.push(['receive', 'Wareneingang', 'btn-primary']);
    if (['ready', 'ordered', 'partial', 'delivered'].includes(s) && can('orders.approve')) b.push(['closed', 'Abschließen', s === 'delivered' ? 'btn-primary' : '']);
    if (s === 'closed' && can('orders.approve')) b.push(['reopen', 'Erneut öffnen', '']);
    if (s === 'cancelled' && can('orders.approve')) b.push(['draft', 'Wiederherstellen', '']);
    if (can('print') && list.items.length) { b.push(['pdf', 'PDF', '']); b.push(['a4', 'A4', '']); b.push(['print', 'Bon', '']); b.push(['mail', 'E-Mail', '']); }
    if (['draft', 'ready'].includes(s) && can('list.create')) b.push(['cancelled', 'Stornieren', 'btn-danger-ghost']);
    else if (['ordered', 'partial'].includes(s) && can('orders.approve')) b.push(['cancelled', 'Stornieren', 'btn-danger-ghost']);
    const a = setActions(b.map(([k, l, c]) => `<button class="btn ${c}" data-a="${k}">${l}</button>`).join(''));
    a.querySelectorAll('[data-a]').forEach((btn) => btn.addEventListener('click', () => onAction(btn.dataset.a)));
  }

  async function reload(newList) { list = newList || await get(`/api/lists/${id}`); draw(); }

  async function onAction(a) {
    try {
      if (a === 'phone') return phoneLinkDialog(list, { onChange: () => reload(), onClose: () => reload() });
      if (a === 'order') return orderDialog(id, { onDone: () => reload() });
      if (a === 'print') return printBonDialog(id, { onDone: () => reload() });
      if (a === 'pdf') return pdfOptionsDialog(id);
      if (a === 'a4') return printA4(id);
      if (a === 'mail') return emailDialog(id, { onDone: () => reload() });
      if (a === 'receive') return receiveDialog();
      if (a === 'closed') return closeDialog();
      const labels = { ready: 'Liste fertigstellen? Sie ist dann einkaufsbereit und kann gedruckt oder per E-Mail versendet werden.', ordered: 'Bestellung freigeben und als bestellt markieren?', draft: 'Liste wieder als Entwurf öffnen?', reopen: 'Abgeschlossene Liste erneut öffnen?', cancelled: 'Liste wirklich stornieren? Die Mengen gelten dann nicht mehr als bestellt.' };
      if (!(await confirmDialog(labels[a], { danger: a === 'cancelled', ok: a === 'cancelled' ? 'Stornieren' : 'Bestätigen' }))) return;
      const r = await post(`/api/lists/${id}/status`, { status: a });
      r.warnings.forEach((w) => toast(w, 'warn', 7000));
      toast(`Status: ${LIST_STATUS[r.status].label}`, 'success');
      if (['ready', 'ordered', 'closed'].includes(r.status)) { sound.success(); haptic(15); }
      if (r.status === 'ready') { confetti({ amount: 80, duration: 1800 }); celebrate({ icon: 'check-circle', title: `Einkaufsliste ${r.list.number} ist fertig!`, text: 'Jetzt drucken oder per E-Mail versenden.' }); checkAchievements(); }
      if (r.status === 'closed') celebrate({ icon: 'folder', title: 'Erledigt & abgelegt', text: `${r.list.number} ist abgeschlossen.`, ms: 2200 });
      reload(r.list);
    } catch (e) { toast(e.message, 'error'); }
  }

  function supplierCards() {
    return `<div class="sup-cards">${list.supplier_groups.map((g) => {
      const s = suppliers.find((x) => x.id === g.supplier_id);
      return `<div class="sup-card ${g.below_min_order ? 'warn' : ''}">
        <div class="sup-card-head"><strong>${esc(g.supplier_name)}</strong><span>${g.items} Pos.</span></div>
        <div class="sup-card-val">${fmtEur(g.est_total)}</div>
        ${g.min_order_value > 0 ? `<div class="small ${g.below_min_order ? 'text-red' : 'muted'}">${g.below_min_order ? `${icon('alert', { size: 16 })} Mindestbestellwert ${fmtEur(g.min_order_value)} nicht erreicht – es fehlen ${fmtEur(g.missing_to_min)}` : `Mindestbestellwert ${fmtEur(g.min_order_value)} erreicht`}</div>` : ''}
        ${g.shipping_cost > 0 ? `<div class="small muted">Versand: ${fmtEur(g.shipping_cost)}</div>` : ''}
        ${s && (s.order_days || s.delivery_days) ? `<div class="small muted">Bestelltage: ${dayNames(s.order_days)} · Liefertage: ${dayNames(s.delivery_days)}</div>` : ''}
      </div>`;
    }).join('')}</div>`;
  }

  function itemsTable() {
    if (!list.items.length) return emptyState(list.status === 'draft' ? 'Noch keine Positionen. Artikel über „Artikel hinzufügen“, „Empfehlungen übernehmen“ oder den Einkaufsmodus aufnehmen.' : 'Keine Positionen.');
    const keyOf = (i) => groupBy === 'supplier' ? i.supplier_name || 'Ohne Lieferant' : groupBy === 'location' ? i.location_name || 'Ohne Lagerort' : i.category_name || 'Ohne Kategorie';
    const groups = new Map();
    for (const i of list.items) { const k = keyOf(i); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(i); }
    const ed = editable() && can('list.create');
    const showRecv = list.items.some((i) => i.qty_received > 0) || ['ordered', 'partial', 'delivered', 'closed'].includes(list.status);
    return `<div class="table-wrap"><table class="table items-table">
      <thead><tr><th title="eingekauft">✓</th><th>Artikel</th><th class="num">Menge</th><th>Lieferant</th><th>Lagerort</th><th class="num">EK netto</th><th class="num">Summe</th>${showRecv ? '<th class="num">Geliefert</th>' : ''}<th></th></tr></thead>
      ${[...groups.entries()].sort((a, b) => a[0].localeCompare(b[0], 'de')).map(([k, items]) => `
        <tbody><tr class="group-row"><td colspan="${showRecv ? 9 : 8}">${esc(k)} <small>(${items.length})</small></td></tr>
        ${items.map((i) => `<tr data-item="${i.id}" class="${i.purchased ? 'is-purchased' : ''}">
          <td><button class="tick ${i.purchased ? 'on' : ''}" data-i="purchased" ${closedish() || !(can('list.create') || can('print')) ? 'disabled' : ''} aria-label="eingekauft">${i.purchased ? '✓' : ''}</button></td>
          <td><strong>${esc(i.article_name)}</strong>${i.is_free ? ' <span class="pill pill-extra">Sonderwunsch</span>' : ''}<br><small class="muted">${esc([i.article_no, ed && i.sizes && !i.qty_received ? '' : i.pack_size].filter(Boolean).join(' · '))}</small>
            ${ed && i.sizes && !i.qty_received ? `<select class="input-sm size-sel" data-i="size" title="Flaschengröße">${i.sizes.map((z) => `<option value="${z.id}" ${z.id === (i.variant_id || 0) ? 'selected' : ''}>${esc(z.label)}</option>`).join('')}</select>` : ''}
            ${i.note ? `<div class="note-text">„${esc(i.note)}“</div>` : ''}${!i.is_free && !i.article_active ? '<div class="text-red small">Artikel inaktiv</div>' : ''}</td>
          <td class="num">${ed ? `<div class="stepper stepper-sm"><button data-i="qty-">−</button><input data-i="qty" inputmode="decimal" value="${fmtQty(i.qty)}"><button data-i="qty+">+</button></div>` : `<strong>${fmtQty(i.qty)}</strong>`}
            <small>${esc(unitFor(i.qty, i.unit_name, i.unit_plural))}</small>${orderText(i.qty, i).base || orderText(i.qty, i).whole ? `<div class="small text-blue"><b>${esc(orderText(i.qty, i).main)}</b></div>` : ''}
            ${ed && hasPack(i) && i.order_unit_name !== 'Fass' ? `<div class="seg seg-xs step-mode" title="Was −/+ verändert"><button data-i="sm-single" class="${stepSingle.has(i.id) ? 'on' : ''}">± 1 ${esc(i.unit_name || '')}</button><button data-i="sm-pack" class="${stepSingle.has(i.id) ? '' : 'on'}">± 1 ${esc(i.order_unit_name)}</button></div>` : ''}</td>
          <td>${ed ? `<select data-i="supplier">${options(suppliers.filter((s) => s.active || s.id === i.supplier_id), i.supplier_id, { empty: 'Ohne Lieferant' })}</select>` : esc(i.supplier_name || '–')}</td>
          <td>${esc(i.location_name || '–')}</td>
          <td class="num">${ed && can('prices.manage') ? `<input class="input-sm num" data-i="price" inputmode="decimal" value="${Number(i.unit_price_est).toFixed(2).replace('.', ',')}">` : fmtEur(i.unit_price_est)}</td>
          <td class="num">${fmtEur(i.est_total)}</td>
          ${showRecv ? `<td class="num ${i.qty_received >= i.qty ? 'text-green' : i.qty_received > 0 ? 'text-amber' : ''}">${fmtQty(i.qty_received)} / ${fmtQty(i.qty)}${i.unit_price_actual !== null ? `<br><small>${fmtEur(i.unit_price_actual)}</small>` : ''}</td>` : ''}
          <td class="row-actions">${i.is_free && !closedish() && can('articles.manage') ? '<button class="btn btn-sm" data-i="convert" title="Fest ins Sortiment übernehmen">→ Artikel</button>' : ''}${!closedish() && can('list.create') ? `<button class="btn-icon" data-i="note" title="Bemerkung" aria-label="Bemerkung">${icon('edit')}</button>` : ''}${ed && i.qty_received === 0 ? `<button class="btn-icon danger" data-i="remove" title="Entfernen" aria-label="Entfernen">${icon('trash')}</button>` : ''}</td>
        </tr>`).join('')}</tbody>`).join('')}
      <tfoot>
        <tr><td colspan="6" class="num">Warenwert netto (geschätzt)</td><td class="num">${fmtEur(list.totals.est_goods)}</td><td colspan="${showRecv ? 2 : 1}"></td></tr>
        ${list.totals.shipping ? `<tr><td colspan="6" class="num">Versandkosten</td><td class="num">${fmtEur(list.totals.shipping)}</td><td colspan="${showRecv ? 2 : 1}"></td></tr>` : ''}
        <tr class="total-row"><td colspan="6" class="num">Gesamtkosten geschätzt</td><td class="num">${fmtEur(list.totals.est_total)}</td><td colspan="${showRecv ? 2 : 1}"></td></tr>
        ${list.totals.actual_goods !== null || list.actual_cost !== null ? `<tr><td colspan="6" class="num">Tatsächliche Kosten</td><td class="num">${fmtEur(list.actual_cost ?? list.totals.actual_goods)}</td><td colspan="${showRecv ? 2 : 1}"></td></tr>` : ''}
      </tfoot></table></div>`;
  }

  function eventsHtml() {
    if (!list.events.length) return emptyState('Kein Verlauf.');
    return `<ul class="timeline">${list.events.map((e) => `<li><time>${fmtDateTime(e.at)}</time><strong>${esc(e.action)}</strong> <span class="muted">– ${esc(e.user_name || '')}</span>
      ${e.details ? `<div class="small muted">${esc(detailText(e.details))}</div>` : ''}</li>`).join('')}</ul>`;
  }

  function printsHtml() {
    if (!list.prints.length) return emptyState('Diese Liste wurde noch nicht gedruckt.', 'printer');
    return `<div class="table-wrap"><table class="table"><thead><tr><th>Zeit</th><th>Bon</th><th>Drucker</th><th>Benutzer</th><th>Status</th><th></th></tr></thead>
      <tbody>${list.prints.map((p) => `<tr><td>${fmtDateTime(p.at)}</td><td>${esc(p.title)}</td><td>${esc(p.printer_name || '')}</td><td>${esc(p.user_name || '')}</td>
        <td>${p.status === 'ok' ? '<span class="badge st-green">gedruckt</span>' : `<span class="badge st-red">Fehler</span><div class="small text-red">${esc(p.error)}</div>`}</td>
        <td>${can('print') ? `<button class="btn btn-sm" data-reprint="${p.id}">Erneut drucken</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
  }

  function draw() {
    setTitle(`Einkaufsliste ${list.number}`);
    renderActions();
    const ed = !closedish() && can('list.create');
    el.innerHTML = `
      <a href="#/lists" class="back">← Alle Einkaufslisten</a>
      <div class="list-head card">
        <div class="list-head-main">
          <div class="list-head-title">${listBadge(list.status)} ${list.count ? `<a class="pill" href="#/count/${list.count.id}">${icon('clipboard', { size: 14 })} Zählung ${esc(list.count.number)}${list.count.status === 'open' ? ' – weiterzählen' : ''}</a>` : ''} <span class="muted">erstellt ${fmtDateTime(list.created_at)} von ${esc(list.created_by_name || '–')}${list.ordered_at ? ` · bestellt ${fmtDateTime(list.ordered_at)}${list.approved_by_name ? ' (' + esc(list.approved_by_name) + ')' : ''}` : ''}${list.closed_at ? ` · abgeschlossen ${fmtDateTime(list.closed_at)}` : ''}</span></div>
          <form id="head-form" class="head-form">
            <label class="field"><span>Bezeichnung</span><input name="title" value="${esc(list.title || '')}" ${ed ? '' : 'disabled'}></label>
            <label class="field"><span>Hinweis</span><input name="note" value="${esc(list.note || '')}" ${ed ? '' : 'disabled'}></label>
            ${ed ? '<button class="btn" type="submit">Zwischenspeichern</button>' : ''}
          </form>
        </div>
        <div class="kpis">
          <div><span>Positionen</span><strong>${list.totals.positions}</strong></div>
          <div><span>Eingekauft</span><strong>${list.totals.purchased}/${list.totals.positions}</strong></div>
          <div><span>Geschätzt</span><strong>${fmtEur(list.totals.est_total)}</strong></div>
          ${list.totals.actual_goods !== null || list.actual_cost !== null ? `<div><span>Tatsächlich</span><strong>${fmtEur(list.actual_cost ?? list.totals.actual_goods)}</strong></div>` : ''}
        </div>
      </div>
      ${list.supplier_groups.length ? supplierCards() : ''}
      <div class="toolbar">
        <div class="seg">${[['items', `Positionen (${list.items.length})`], ['events', 'Verlauf'], ['prints', `Druckhistorie (${list.prints.length})`]].map(([k, l]) => `<button data-tab="${k}" class="${tab === k ? 'on' : ''}">${l}</button>`).join('')}</div>
        ${tab === 'items' ? `<label class="sel-inline">Gruppieren <select id="grp"><option value="supplier">nach Lieferant</option><option value="category">nach Kategorie</option><option value="location">nach Lagerort</option></select></label>` : ''}
        ${tab === 'items' && editable() && can('list.create') ? `<div class="btn-row">
          <button class="btn" id="add-art">+ Artikel hinzufügen</button>
          <button class="btn" id="add-extra">${icon('plus')} Sonderwunsch</button>
          ${list.status === 'draft' || list.status === 'ready' ? `<button class="btn" id="smart">${icon('sparkles')} Smarter Einkauf</button>` : ''}
          ${list.status === 'draft' ? '<button class="btn" id="add-rec">Empfehlungen übernehmen</button><button class="btn" id="merge">Listen zusammenführen</button><button class="btn" id="to-mode">Im Einkaufsmodus bearbeiten</button>' : ''}
        </div>` : ''}
      </div>
      <div id="tab-body">${tab === 'items' ? itemsTable() : tab === 'events' ? eventsHtml() : printsHtml()}</div>`;

    el.querySelector('#grp') && (el.querySelector('#grp').value = groupBy);
    el.querySelector('#grp')?.addEventListener('change', (e) => { groupBy = e.target.value; localStorage.setItem('ek.list.group', groupBy); draw(); });
    el.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { tab = b.dataset.tab; draw(); }));
    const hf = el.querySelector('#head-form');
    const saveHead = async (silent) => {
      try { list = await put(`/api/lists/${id}`, { title: hf.title.value, note: hf.note.value, version: list.version }); if (!silent) toast('Gespeichert.', 'success'); } catch (e) { toast(e.message, 'error'); }
    };
    hf.addEventListener('submit', (e) => { e.preventDefault(); saveHead(false).then(draw); });
    hf.querySelectorAll('input').forEach((i) => i.addEventListener('change', () => saveHead(true)));
    el.querySelector('#add-art')?.addEventListener('click', addArticleDialog);
    el.querySelector('#add-extra')?.addEventListener('click', async () => { if (await extraDialog(id, { supplierId: list.supplier_groups.length === 1 ? list.supplier_groups[0].supplier_id : null })) reload(); });
    el.querySelector('#add-rec')?.addEventListener('click', async () => {
      try { const r = await post(`/api/lists/${id}/recommendations`); toast(`${r.added} Empfehlung(en) übernommen.`, r.added ? 'success' : 'info'); reload(r.list); } catch (e) { toast(e.message, 'error'); }
    });
    el.querySelector('#merge')?.addEventListener('click', mergeDialog);
    el.querySelector('#smart')?.addEventListener('click', () => smartDialog(id, { canPrice: can('list.create'), onDone: (l) => reload(l) }));
    el.querySelector('#to-mode')?.addEventListener('click', async () => { await post(`/api/lists/${id}/activate`); navigate('/mode'); });
    el.querySelectorAll('[data-reprint]').forEach((b) => b.addEventListener('click', () => reprint(Number(b.dataset.reprint))));
    bindItems();
  }

  function bindItems() {
    const body = el.querySelector('#tab-body');
    const savers = new Map();
    const saveQty = (itemId, v) => {
      if (!savers.has(itemId)) savers.set(itemId, debounce(async (q) => {
        try { reload(await put(`/api/lists/${id}/items/${itemId}`, { qty: q })); } catch (e) { toast(e.message, 'error'); reload(); }
      }, 800));
      savers.get(itemId)(v);
    };
    body.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-i]');
      if (!b || b.tagName === 'INPUT' || b.tagName === 'SELECT') return;
      const tr = b.closest('tr[data-item]');
      const itemId = Number(tr.dataset.item);
      const item = list.items.find((i) => i.id === itemId);
      try {
        if (b.dataset.i === 'purchased') reload(await put(`/api/lists/${id}/items/${itemId}`, { purchased: !item.purchased }));
        else if (b.dataset.i === 'remove') {
          if (await confirmDialog(`„${item.article_name}“ aus der Liste entfernen?`, { danger: true, ok: 'Entfernen' })) reload(await del(`/api/lists/${id}/items/${itemId}`));
        } else if (b.dataset.i === 'convert') {
          if (await convertDialog(id, item)) reload();
        } else if (b.dataset.i === 'note') {
          const { promptDialog } = await import('../ui.js');
          const n = await promptDialog('Bemerkung zur Position:', { title: item.article_name, value: item.note || '' });
          if (n !== null) reload(await put(`/api/lists/${id}/items/${itemId}`, { note: n }));
        } else if (b.dataset.i === 'sm-single' || b.dataset.i === 'sm-pack') {
          if (b.dataset.i === 'sm-single') stepSingle.add(itemId); else stepSingle.delete(itemId);
          tr.querySelectorAll('[data-i^="sm-"]').forEach((x) => x.classList.toggle('on', x === b));
        } else if (b.dataset.i === 'qty-' || b.dataset.i === 'qty+') {
          const inp = tr.querySelector('[data-i="qty"]');
          const step = stepSingle.has(itemId) ? 1 : item.units_per_order > 1 && item.order_unit_name ? item.units_per_order : (item.order_step > 0 ? item.order_step : 1);
          const cur = parseNum(inp.value) || 0;
          const next = Math.round((cur + (b.dataset.i === 'qty+' ? step : -step)) * 1000) / 1000;
          if (next <= 0) { toast('Menge muss größer 0 sein – zum Entfernen den Papierkorb verwenden.', 'warn'); return; }
          inp.value = fmtQty(next);
          saveQty(itemId, next);
        }
      } catch (err) { toast(err.message, 'error'); }
    });
    body.addEventListener('input', (e) => {
      if (e.target.dataset.i !== 'qty') return;
      const v = parseNum(e.target.value);
      if (!(v > 0)) { e.target.classList.add('invalid'); return; }
      e.target.classList.remove('invalid');
      saveQty(Number(e.target.closest('tr').dataset.item), v);
    });
    body.addEventListener('change', async (e) => {
      const tr = e.target.closest('tr[data-item]');
      if (!tr) return;
      const itemId = Number(tr.dataset.item);
      try {
        if (e.target.dataset.i === 'supplier') reload(await put(`/api/lists/${id}/items/${itemId}`, { supplier_id: e.target.value || null }));
        if (e.target.dataset.i === 'size') reload(await put(`/api/lists/${id}/items/${itemId}`, { variant_id: Number(e.target.value) || 0 }));
        if (e.target.dataset.i === 'price') {
          const p = parseNum(e.target.value);
          if (!(p >= 0)) { toast('Ungültiger Preis.', 'error'); return; }
          reload(await put(`/api/lists/${id}/items/${itemId}`, { unit_price_est: p }));
        }
      } catch (err) { toast(err.message, 'error'); reload(); }
    });
  }

  async function addArticleDialog() {
    const arts = (await get('/api/articles')).filter((a) => a.active);
    const m = modal({
      title: 'Artikel hinzufügen', wide: true,
      body: `<input type="search" class="search" id="as" placeholder="Artikel suchen …">
        <div class="pick-list" id="al"></div>`,
    });
    const al = m.body.querySelector('#al');
    const draw2 = (q) => {
      const found = arts.filter((a) => !q || matches(`${a.name} ${a.article_no} ${a.supplier_name || ''} ${a.category_name || ''}`, q)).slice(0, 80);
      al.innerHTML = found.map((a) => {
        const inList = list.items.find((i) => i.article_id === a.id);
        const def = a.recommended || Math.max(a.order_step || 1, a.min_order_qty || 0);
        return `<div class="pick-row" data-id="${a.id}">
          <div><strong>${esc(a.name)}</strong><br><small class="muted">${esc([a.article_no, a.supplier_name, a.category_name].filter(Boolean).join(' · '))} · Ist ${a.current_stock === null ? '–' : fmtQty(a.current_stock)} · MIN ${fmtQty(a.min_stock)} / MAX ${fmtQty(a.max_stock)}${a.on_order ? ` · bestellt ${fmtQty(a.on_order)}` : ''}</small>
          ${inList ? `<div class="small text-amber">bereits auf dieser Liste (${fmtQty(inList.qty)}) – wird zusammengeführt</div>` : ''}</div>
          <input class="input-sm num" inputmode="decimal" value="${fmtQty(def)}" aria-label="Menge">
          <button class="btn btn-primary btn-sm" data-add>+</button></div>`;
      }).join('') || emptyState('Kein Artikel gefunden.');
    };
    draw2('');
    m.body.querySelector('#as').addEventListener('input', (e) => draw2(e.target.value));
    al.addEventListener('click', async (e) => {
      if (!e.target.closest('[data-add]')) return;
      const row = e.target.closest('.pick-row');
      const qty = parseNum(row.querySelector('input').value);
      if (!(qty > 0)) return toast('Bitte eine Menge > 0 eingeben.', 'error');
      try {
        const r = await post(`/api/lists/${id}/items`, { article_id: Number(row.dataset.id), qty });
        if (r.merged) toast('Position zusammengeführt (Menge addiert).', 'info');
        else toast('Hinzugefügt.', 'success');
        if (r.other_open.length) toast(`Achtung: auch auf ${r.other_open.map((l) => l.number).join(', ')} offen.`, 'warn');
        list = r.list; draw(); draw2(m.body.querySelector('#as').value);
      } catch (err) { toast(err.message, 'error'); }
    });
  }

  async function mergeDialog() {
    const others = (await get('/api/lists?status=draft,ready')).filter((l) => l.id !== id);
    if (!others.length) return toast('Keine weiteren offenen Listen zum Zusammenführen.', 'info');
    modal({
      title: 'Listen zusammenführen',
      body: `<p>Positionen der gewählten Liste werden in <strong>${esc(list.number)}</strong> übernommen. Doppelte Artikel werden addiert, die Quellliste wird storniert.</p>
        <label class="field"><span>Quellliste</span><select id="src">${others.map((l) => `<option value="${l.id}">${esc(l.number)} – ${esc(l.title || '')} (${l.positions} Pos., ${LIST_STATUS[l.status].label})</option>`).join('')}</select></label>`,
      actions: [{ label: 'Abbrechen' }, {
        label: 'Zusammenführen', cls: 'btn-primary', onClick: async (m) => {
          const r = await post(`/api/lists/${id}/merge`, { source_id: Number(m.body.querySelector('#src').value) });
          toast(`${r.merged} Position(en) zusammengeführt.`, 'success'); reload(r.list);
        },
      }],
    });
  }

  function receiveDialog() {
    const open = list.items;
    const mhdOn = feature(['warehouse', 'mhd']);
    const m = modal({
      title: `Wareneingang ${list.number}`, wide: true,
      body: `<p class="muted">Gelieferte Mengen erfassen. Sie werden dem Ist-Bestand zugebucht. Korrekturen sind mit negativen Werten möglich. ${mhdOn ? 'Bei verderblicher Ware das MHD eintragen – das Programm warnt dann rechtzeitig.' : ''}</p>
        <div class="btn-row"><button class="btn btn-sm" id="all-open">Alle offenen Mengen übernehmen</button><button class="btn btn-sm" id="all-zero">Alle auf 0</button></div>
        <div class="table-wrap"><table class="table"><thead><tr><th>Artikel</th><th class="num">Bestellt</th><th class="num">Bisher geliefert</th><th class="num">Jetzt geliefert</th><th class="num">EK netto tatsächlich</th>${mhdOn ? '<th title="Mindesthaltbarkeitsdatum – optional">MHD (optional)</th>' : ''}${can('prices.manage') ? '<th>Preis übernehmen</th>' : ''}</tr></thead>
        <tbody>${open.map((i) => `<tr data-item="${i.id}" data-open="${i.open_qty}"><td><strong>${esc(i.article_name)}</strong><br><small class="muted">${esc(i.supplier_name || '')}</small></td>
          <td class="num">${fmtQty(i.qty)} ${esc(unitFor(i.qty, i.unit_name, i.unit_plural))}${packText(i.qty, i) ? `<br><small class="muted">${esc(packText(i.qty, i))}</small>` : ''}</td><td class="num">${fmtQty(i.qty_received)}</td>
          <td class="num">${hasPack(i) ? `<div class="rcv-pack"><input class="input-sm num" data-r="pk" inputmode="decimal" aria-label="${esc(i.order_unit_plural || i.order_unit_name)}"><span>${esc(i.order_unit_plural || i.order_unit_name)}</span>${i.order_unit_name === 'Fass' ? '' : `<span>+</span><input class="input-sm num" data-r="loose" inputmode="decimal" aria-label="einzeln"><span>${esc(i.unit_plural || i.unit_name)}</span>`}</div><small class="muted rcv-sum"></small><input type="hidden" data-r="qty">` : '<input class="input-sm num" data-r="qty" inputmode="decimal">'}</td>
          <td class="num"><input class="input-sm num" data-r="price" inputmode="decimal" value="${Number(i.unit_price_actual ?? i.unit_price_est).toFixed(2).replace('.', ',')}"></td>
          ${mhdOn ? `<td>${i.article_id ? '<input class="input-sm mhd-in" data-r="mhd" type="date">' : ''}</td>` : ''}
          ${can('prices.manage') ? '<td class="center"><input type="checkbox" data-r="upd"></td>' : ''}</tr>`).join('')}</tbody></table></div>
        <label class="field"><span>Bemerkung (z. B. Lieferschein-Nr.)</span><input id="rnote"></label>`,
      actions: [{ label: 'Abbrechen' }, {
        label: 'Wareneingang buchen', cls: 'btn-primary', onClick: async (mm) => {
          const entries = [];
          for (const tr of mm.body.querySelectorAll('tr[data-item]')) {
            const qty = parseNum(tr.querySelector('[data-r="qty"]').value);
            const price = parseNum(tr.querySelector('[data-r="price"]').value);
            if (Number.isNaN(qty) || Number.isNaN(price)) throw new Error('Bitte gültige Zahlen eingeben.');
            const item = list.items.find((i) => i.id === Number(tr.dataset.item));
            const priceChanged = price !== null && Math.abs(price - (item.unit_price_actual ?? item.unit_price_est)) > 0.0001;
            const mhd = tr.querySelector('[data-r="mhd"]')?.value || null;
            if (mhd && !(qty > 0)) throw new Error(`${item.article_name}: MHD nur zusammen mit einer gelieferten Menge.`);
            if ((qty || 0) !== 0 || priceChanged) entries.push({ item_id: item.id, qty: qty || 0, unit_price_actual: price, update_price: !!tr.querySelector('[data-r="upd"]')?.checked, best_before: mhd });
          }
          if (!entries.length) throw new Error('Keine Mengen erfasst.');
          const r = await post(`/api/lists/${id}/receive`, { entries, note: mm.body.querySelector('#rnote').value });
          toast(`Wareneingang gebucht (${r.booked} Pos.). Status: ${LIST_STATUS[r.status].label}`, 'success');
          sound.success(); haptic(15);
          if (r.status === 'delivered') { confetti({ amount: 90 }); celebrate({ icon: 'inbox', title: 'Alles geliefert!', text: 'Der Bestand ist aufgefüllt.' }); }
          checkAchievements();
          reload(r.list);
        },
      }],
    });
    // Gebinde: eingegeben wird in Kästen/Fässern (+ einzelne), gebucht immer in der Zähleinheit
    const itemOf = (tr) => list.items.find((i) => i.id === Number(tr.dataset.item));
    const setRow = (tr, q) => {
      const it = itemOf(tr); const qi = tr.querySelector('[data-r="qty"]');
      if (!hasPack(it)) { qi.value = fmtQty(q); return; }
      const upo = Number(it.units_per_order); const keg = !tr.querySelector('[data-r="loose"]');
      const pk = keg ? Math.round((q / upo) * 1000) / 1000 : Math.trunc(q / upo + (q >= 0 ? 1e-9 : -1e-9));
      tr.querySelector('[data-r="pk"]').value = fmtQty(pk);
      if (!keg) tr.querySelector('[data-r="loose"]').value = fmtQty(Math.round((q - pk * upo) * 1000) / 1000);
      syncRow(tr);
    };
    const syncRow = (tr) => {
      const it = itemOf(tr); if (!hasPack(it)) return;
      const pk = parseNum(tr.querySelector('[data-r="pk"]').value) || 0;
      const lo = tr.querySelector('[data-r="loose"]') ? parseNum(tr.querySelector('[data-r="loose"]').value) || 0 : 0;
      const q = Math.round((pk * Number(it.units_per_order) + lo) * 1000) / 1000;
      tr.querySelector('[data-r="qty"]').value = Number.isNaN(q) ? 'x' : fmtQty(q);
      tr.querySelector('.rcv-sum').textContent = Number.isNaN(q) ? '' : `= ${fmtQty(q)} ${unitFor(q, it.unit_name, it.unit_plural)}`;
    };
    m.body.querySelectorAll('tr[data-item]').forEach((tr) => { setRow(tr, Math.max(0, Number(tr.dataset.open))); tr.addEventListener('input', () => syncRow(tr)); });
    m.body.querySelector('#all-open').addEventListener('click', () => m.body.querySelectorAll('tr[data-item]').forEach((tr) => setRow(tr, Math.max(0, Number(tr.dataset.open)))));
    m.body.querySelector('#all-zero').addEventListener('click', () => m.body.querySelectorAll('tr[data-item]').forEach((tr) => setRow(tr, 0)));
  }

  function closeDialog() {
    const openPos = list.items.filter((i) => i.open_qty > 0).length;
    modal({
      title: `Liste ${list.number} abschließen`,
      body: `${openPos ? `<p class="text-amber">${icon('alert', { size: 16 })} ${openPos} Position(en) sind noch nicht vollständig geliefert. Nach dem Abschluss gelten diese Mengen nicht mehr als bestellt.</p>` : '<p>Alle Positionen wurden geliefert.</p>'}
        <label class="field"><span>Tatsächliche Gesamtkosten laut Rechnung (optional, netto)</span><input id="ac" inputmode="decimal" placeholder="${(list.totals.actual_goods ?? list.totals.est_total).toFixed(2).replace('.', ',')}"></label>`,
      actions: [{ label: 'Abbrechen' }, {
        label: 'Abschließen', cls: 'btn-primary', onClick: async (m) => {
          const v = m.body.querySelector('#ac').value.trim();
          const ac = v ? parseNum(v) : null;
          if (Number.isNaN(ac)) throw new Error('Ungültiger Betrag.');
          const r = await post(`/api/lists/${id}/status`, { status: 'closed', actual_cost: ac });
          r.warnings.forEach((w) => toast(w, 'warn', 6000));
          toast('Liste abgeschlossen.', 'success'); reload(r.list);
        },
      }],
    });
  }

  async function reprint(jobId) {
    try {
      const r = await post(`/api/print-jobs/${jobId}/reprint`, {});
      if (r.status === 'ok') toast('Erneut gedruckt.', 'success'); else toast(`Druckfehler: ${r.error}`, 'error', 8000);
      reload();
    } catch (e) { toast(e.message, 'error'); }
  }

  draw();
  // „Einkauf starten → Mit dem Handy scannen“: Kopplungs-Dialog gleich öffnen
  try {
    if (sessionStorage.getItem('ek.openLink') === String(id)) { sessionStorage.removeItem('ek.openLink'); phoneLinkDialog(list, { onChange: () => reload(), onClose: () => reload() }); }
  } catch { /* egal */ }
  // Andere Geräte könnten parallel ändern → regelmäßig aktualisieren, wenn nichts fokussiert ist
  const timer = setInterval(async () => {
    if (document.hidden || document.querySelector('.modal-backdrop') || ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
    try {
      const fresh = await get(`/api/lists/${id}`, { quiet: true });
      if (fresh.version !== list.version) { list = fresh; draw(); }
    } catch { /* ignorieren */ }
  }, 30000);

  // QR-/Barcode scannen: Artikel auf der Liste anzeigen bzw. mit Menge hinzufügen
  const highlight = (itemId) => {
    const tr = el.querySelector(`tr[data-item="${itemId}"]`);
    if (!tr) return;
    tr.scrollIntoView({ behavior: 'smooth', block: 'center' });
    tr.classList.remove('scan-hit'); void tr.offsetWidth; tr.classList.add('scan-hit');
  };
  const popScan = pushScanHandler(async (code) => {
    if (document.querySelector('.modal-backdrop')) return;
    const art = await resolveCode(code);
    if (!art) return;
    sound.tick?.(); haptic(15);
    const on = list.items.find((i) => i.article_id === art.id);
    if (on) { if (tab !== 'items') { tab = 'items'; draw(); } highlight(on.id); toast(`${art.name}: steht schon drauf (${fmtQty(on.qty)} ${unitFor(on.qty, on.unit_name, on.unit_plural)})`, 'info'); return; }
    if (closedish() || !can('list.create') || !editable()) { toast(`„${art.name}“ steht nicht auf dieser Liste.`, 'info'); return; }
    let a = null;
    try { a = await get(`/api/articles/${art.id}`); } catch { /* Standardmenge */ }
    const def = a ? (a.recommended || (Number(a.units_per_order) > 1 ? a.units_per_order : Math.max(a.order_step || 1, a.min_order_qty || 0))) : 1;
    const unit = a ? (a.unit_plural || a.unit_name || 'Stück') : 'Stück';
    const v = await promptDialog(`Wie viel ${art.name}? (in ${unit})`, { title: 'Auf die Einkaufsliste', value: fmtQty(def), ok: 'Hinzufügen', inputmode: 'decimal' });
    if (v === null) return;
    const qty = parseNum(v);
    if (!(qty > 0)) return toast('Bitte eine Menge > 0 eingeben.', 'error');
    try {
      const r = await post(`/api/lists/${id}/items`, { article_id: art.id, qty });
      list = r.list; tab = 'items'; draw();
      const it = list.items.find((i) => i.article_id === art.id);
      if (it) highlight(it.id);
      toast(`${art.name} hinzugefügt.`, 'success');
    } catch (err) { toast(err.message, 'error'); }
  });
  return { destroy() { clearInterval(timer); popScan(); } };
}

const DAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
function dayNames(csv) { return csv ? csv.split(',').map((d) => DAYS[Number(d) - 1]).join(', ') : '–'; }

function detailText(d) {
  if (!d || typeof d !== 'object') return String(d ?? '');
  return Object.entries(d).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => {
    if (Array.isArray(v)) return `${k}: ${v.map((x) => (typeof x === 'object' ? Object.values(x).filter((y) => y !== null).join(' ') : x)).join('; ')}`;
    if (typeof v === 'object') return `${k}: ${v.von ?? '–'} → ${v.nach ?? '–'}`;
    return `${k}: ${v}`;
  }).join(' · ');
}
export { detailText };

/** Smarter Einkauf: je Position den günstigsten Lieferanten (laufende Angebote zuerst) vorschlagen – „kauf da“. */
async function smartDialog(listId, { canPrice, onDone }) {
  let s;
  try { s = await get(`/api/lists/${listId}/smart`); } catch (e) { toast(e.message, 'error'); return; }
  const deDate = (d) => (d ? d.split('-').reverse().join('.') : '');
  const pick = new Set(s.items.filter((x) => x.recommend).map((x) => x.item_id));
  const offerTxt = (o) => (o.offer ? ` <span class="pill pill-offer">Angebot${o.valid_until ? ' bis ' + deDate(o.valid_until) : ''}</span>` : '');
  const row = (x) => {
    const can = s.editable && canPrice && x.best.price < x.current.price - 0.004;
    return `<div class="smart-row ${x.recommend ? 'is-rec' : ''}">
      <label class="smart-check">${can ? `<input type="checkbox" data-pick="${x.item_id}" ${pick.has(x.item_id) ? 'checked' : ''}>` : ''}</label>
      <div class="smart-main">
        <div class="smart-title"><strong>${esc(x.article_name)}</strong>${x.size ? ` <small class="muted">${esc(x.size)}</small>` : ''} <small class="muted">· ${fmtQty(x.qty)} ${esc(unitFor(x.qty, x.unit_name, x.unit_plural))}</small></div>
        ${x.best.price < x.current.price - 0.004
    ? `<div class="smart-go">${x.move ? `Kauf bei <strong>${esc(x.best.supplier_name)}</strong>` : `Bleib bei <strong>${esc(x.best.supplier_name)}</strong> – dort gilt ein günstigerer Preis`}: ${fmtEur(x.best.price)} statt ${fmtEur(x.current.price)}${offerTxt(x.best)}${x.best.note ? ` <small class="muted">${esc(x.best.note)}</small>` : ''}</div>`
    : `<div class="smart-ok">${icon('check', { size: 14 })} ${esc(x.current.supplier_name)} ist schon am günstigsten.</div>`}
        <div class="smart-offers">${x.offers.map((o) => `<span class="${o.current ? 'cur' : ''}">${esc(o.supplier_name)} ${fmtEur(o.price)}${o.offer ? '*' : ''}</span>`).join('')}</div>
        ${x.warnings.map((w) => `<div class="small text-amber">${esc(w)}</div>`).join('')}
        ${x.tip ? `<div class="small text-blue">Tipp: ${esc(x.tip.size)} bei ${esc(x.tip.supplier_name)} kostet ${fmtEur(x.tip.per_liter)} je Liter statt ${fmtEur(x.tip.current_per_liter)} – Größe in der Liste umstellen.</div>` : ''}
      </div>
      <div class="smart-save ${x.saving > 0 ? 'text-green' : 'muted'}">${x.saving > 0 ? '− ' + fmtEur(x.saving) : '–'}</div>
    </div>`;
  };
  const t = s.totals;
  const body = `
    <p class="muted small">Verglichen werden die Preise, die du am Artikel unter „Preise je Lieferant &amp; Angebote“ eingetragen hast (gleiche Größe, Angebote nur solange sie gelten). Versandkosten und Mindestbestellwerte der Lieferanten sind berücksichtigt. Es gibt keine automatische Preisabfrage aus dem Internet.</p>
    ${s.items.length ? `<div class="smart-sum">
        <div><span>Ersparnis Ware</span><strong class="text-green">${fmtEur(t.goods_saving)}</strong></div>
        ${t.new_shipping ? `<div><span>zusätzlicher Versand</span><strong>+ ${fmtEur(t.new_shipping)}</strong></div>` : ''}
        ${t.saved_shipping ? `<div><span>entfallender Versand</span><strong class="text-green">− ${fmtEur(t.saved_shipping)}</strong></div>` : ''}
        <div><span>Unterm Strich</span><strong class="${t.net_saving > 0 ? 'text-green' : ''}">${fmtEur(t.net_saving)}</strong></div>
      </div>
      <div class="smart-list">${s.items.map(row).join('')}</div>
      <p class="muted small">* = Angebot</p>` : emptyState('Für die Positionen dieser Liste sind noch keine Preise anderer Lieferanten hinterlegt. Trag sie beim Artikel unter „Weitere Angaben → Preise je Lieferant & Angebote“ ein, z. B. Cola bei Metro und beim Getränkehändler.')}
    ${s.items.length && s.no_data ? `<p class="muted small">${s.no_data} weitere Position${s.no_data === 1 ? '' : 'en'} ohne Vergleichspreise.</p>` : ''}
    ${!s.editable ? '<p class="small text-amber">Die Liste ist schon bestellt – Vorschläge nur zur Info.</p>' : ''}`;
  const anyApply = s.editable && canPrice && s.items.some((x) => x.best.price < x.current.price - 0.004);
  const m = modal({
    title: 'Smarter Einkauf', wide: true, body,
    actions: [{ label: 'Schließen' }, ...(anyApply ? [{ label: 'Ausgewählte übernehmen', cls: 'btn-primary', icon: 'check', onClick: async () => {
      if (!pick.size) { toast('Nichts ausgewählt.', 'info'); return false; }
      const r = await post(`/api/lists/${listId}/smart`, { item_ids: [...pick] });
      toast(`${r.applied} Position${r.applied === 1 ? '' : 'en'} umgestellt – kauf da!`, 'success');
      onDone(r.list);
      return true;
    } }] : [])],
  });
  m.body.querySelectorAll('[data-pick]').forEach((c) => c.addEventListener('change', () => { if (c.checked) pick.add(Number(c.dataset.pick)); else pick.delete(Number(c.dataset.pick)); }));
}
