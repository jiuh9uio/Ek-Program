// Lager: Bestandsübersicht mit Lagerwert, Lagerjournal, MHD-Chargen, Verbrauchsauswertung mit MIN/MAX-Vorschlägen.
import { get, post } from '../api.js';
import { feature } from '../app.js';
import { icon } from '../icons.js';
import { esc, fmtQty, fmtEur, fmtDate, fmtDateTime, statusBadge, STATUS, toast, modal, confirmDialog, debounce, matches, parseNum, emptyState, download, unitFor } from '../ui.js';

const unitOf = (qty, r) => esc(unitFor(qty, r.unit_name, r.unit_plural));
const TYPES = { count: ['Zählung', 'st-blue'], receipt: ['Wareneingang', 'st-green'], correction: ['Korrektur', 'st-yellow'] };
const typeBadge = (t) => `<span class="badge ${TYPES[t]?.[1] || ''}">${TYPES[t]?.[0] || esc(t)}</span>`;
const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const signed = (n) => (n === null || n === undefined ? '–' : `${n > 0 ? '+' : ''}${fmtQty(n)}`);

export function mhdBadge(days) {
  if (days === null || days === undefined) return '';
  if (days < 0) return `<span class="badge st-red">abgelaufen</span>`;
  if (days === 0) return '<span class="badge st-red">heute</span>';
  if (days <= 3) return `<span class="badge st-red">${days} ${days === 1 ? 'Tag' : 'Tage'}</span>`;
  if (days <= 14) return `<span class="badge st-yellow">${days} Tage</span>`;
  return `<span class="badge st-grey">${days} Tage</span>`;
}
const mhdText = (iso) => (iso ? iso.split('-').reverse().join('.') : '–');

// ---------------------------------------------------------------- Bestand
export async function renderStock(el, { can, setActions }) {
  const mhdOn = feature('mhd');
  const [data, cats, locs] = await Promise.all([get('/api/warehouse/stock'), get('/api/categories'), get('/api/locations')]);
  const withValues = data.totals.value !== undefined;
  const f = { q: '', cat: '', loc: '', status: '', sort: 'name', dir: 1 };
  const acts = setActions('<button class="btn" id="csv">CSV-Export</button>');
  acts.querySelector('#csv').addEventListener('click', () => download('/api/warehouse/stock.csv'));

  const lowN = data.rows.filter((r) => ['below', 'at_min'].includes(r.status)).length;
  const mhdN = data.rows.filter((r) => r.mhd_days !== null && r.mhd_days <= 14).length;
  el.innerHTML = `
    <div class="kpi-grid">
      <div class="kpi kpi-neutral"><span>Artikel im Lager</span><strong>${data.totals.articles}</strong><small>${data.totals.unknown ? `${data.totals.unknown} noch nie gezählt` : 'alle gezählt'}</small></div>
      ${withValues ? `<div class="kpi kpi-blue"><span>Lagerwert (EK netto)</span><strong>${fmtEur(data.totals.value)}</strong><small>Ist-Bestand × Einkaufspreis</small></div>` : ''}
      <a class="kpi ${lowN ? 'kpi-red' : 'kpi-ok'}" href="#/stock" data-quick="low"><span>Knapp (≤ MIN)</span><strong>${lowN}</strong><small>Artikel nachkaufen</small></a>
      ${mhdOn ? `<a class="kpi ${mhdN ? 'kpi-yellow' : 'kpi-ok'}" href="#/mhd"><span>MHD bald fällig</span><strong>${mhdN}</strong><small>innerhalb von 14 Tagen</small></a>` : ''}
    </div>
    <div class="toolbar toolbar-wrap">
      <input type="search" class="search" id="q" placeholder="Artikel suchen …">
      <select id="loc"><option value="">Alle Lagerorte</option>${locs.map((l) => `<option value="${l.id}">${esc(l.name)}</option>`).join('')}</select>
      <select id="cat"><option value="">Alle Kategorien</option>${cats.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select>
      <select id="status"><option value="">Jeder Status</option><option value="low">Knapp (unter/auf MIN)</option>${Object.entries(STATUS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select>
    </div>
    <div id="tbl"></div>`;
  for (const k of ['cat', 'loc', 'status']) el.querySelector('#' + k).addEventListener('change', (e) => { f[k] = e.target.value; draw(); });
  el.querySelector('#q').addEventListener('input', debounce((e) => { f.q = e.target.value; draw(); }, 150));
  el.querySelector('[data-quick="low"]').addEventListener('click', (e) => { e.preventDefault(); f.status = 'low'; el.querySelector('#status').value = 'low'; draw(); });

  const COLS = [['name', 'Artikel'], ['location_name', 'Lagerort'], ['current_stock', 'Ist', 'num'], ['min_stock', 'MIN', 'num'], ['max_stock', 'MAX', 'num'], ['status', 'Status'], ...(mhdOn ? [['next_mhd', 'MHD']] : []),
    ...(withValues ? [['price_net', 'EK', 'num'], ['value', 'Lagerwert', 'num']] : [])];
  function draw() {
    let rows = data.rows.filter((r) => (!f.q || matches(`${r.name} ${r.article_no} ${r.category_name || ''}`, f.q))
      && (!f.cat || String(r.category_id) === f.cat) && (!f.loc || String(r.location_id) === f.loc)
      && (!f.status || (f.status === 'low' ? ['below', 'at_min'].includes(r.status) : r.status === f.status)));
    rows = rows.sort((a, b) => {
      const x = a[f.sort]; const y = b[f.sort];
      if (x === null || x === undefined) return 1; if (y === null || y === undefined) return -1;
      return (typeof x === 'number' ? x - y : String(x).localeCompare(String(y), 'de')) * f.dir;
    });
    const sum = rows.reduce((s, r) => s + (r.value || 0), 0);
    el.querySelector('#tbl').innerHTML = rows.length ? `<div class="table-wrap"><table class="table table-click">
      <thead><tr>${COLS.map(([k, l, c]) => `<th class="sortable ${c || ''}" data-sort="${k}">${l}${f.sort === k ? (f.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}</tr></thead>
      <tbody>${rows.map((r) => `<tr data-id="${r.id}">
        <td><strong>${esc(r.name)}</strong><br><small class="muted">${esc(r.article_no)}${r.category_name ? ` · ${esc(r.category_name)}` : ''}</small></td>
        <td>${esc(r.location_name || '–')}</td>
        <td class="num"><strong>${fmtQty(r.current_stock)}</strong> <small>${r.current_stock === null ? '' : unitOf(r.current_stock, r)}</small>${r.on_order ? `<br><small class="text-blue">+${fmtQty(r.on_order)} bestellt</small>` : ''}</td>
        <td class="num">${fmtQty(r.min_stock)}</td><td class="num">${fmtQty(r.max_stock)}</td>
        <td>${statusBadge(r.status)}</td>
        ${mhdOn ? `<td>${r.next_mhd ? `${mhdText(r.next_mhd)} ${r.mhd_days <= 14 ? mhdBadge(r.mhd_days) : ''}` : '<span class="muted">–</span>'}</td>` : ''}
        ${withValues ? `<td class="num">${fmtEur(r.price_net)}</td><td class="num">${r.value === null ? '–' : fmtEur(r.value)}</td>` : ''}
      </tr>`).join('')}</tbody>
      ${withValues ? `<tfoot><tr class="total-row"><td colspan="${COLS.length - 1}">Summe (${rows.length} Artikel)</td><td class="num"><strong>${fmtEur(sum)}</strong></td></tr></tfoot>` : ''}
      </table></div>` : emptyState('Keine Artikel für diese Auswahl.', 'package');
    el.querySelectorAll('[data-sort]').forEach((th) => th.addEventListener('click', () => {
      if (f.sort === th.dataset.sort) f.dir *= -1; else { f.sort = th.dataset.sort; f.dir = 1; }
      draw();
    }));
    el.querySelectorAll('tr[data-id]').forEach((tr) => tr.addEventListener('click', () => articleHistory(Number(tr.dataset.id), data.rows.find((r) => r.id === Number(tr.dataset.id)), can)));
  }
  draw();
}

/** Bewegungen und Chargen eines Artikels */
async function articleHistory(id, art, can) {
  const [j, b] = await Promise.all([get(`/api/warehouse/journal?article_id=${id}&limit=100`), get(`/api/warehouse/batches?article_id=${id}`)]);
  modal({
    title: `Journal: ${art.name}`, wide: true,
    body: `<p>Ist-Bestand: <strong>${fmtQty(art.current_stock)} ${art.current_stock === null ? '' : unitOf(art.current_stock, art)}</strong> · MIN ${fmtQty(art.min_stock)} · MAX ${fmtQty(art.max_stock)}</p>
      ${b.batches.length ? `<h3>Offene MHD-Chargen</h3><ul class="list-links">${b.batches.map((x) => `<li><span>${fmtQty(x.qty)} ${unitOf(x.qty, x)} · MHD ${mhdText(x.best_before)}</span><span class="grow"></span>${mhdBadge(x.days_left)}</li>`).join('')}</ul>` : ''}
      <h3>Letzte Bewegungen</h3>
      ${j.rows.length ? journalTable(j.rows, { article: false }) : emptyState('Noch keine Bewegungen.', 'list')}
      ${can('articles.manage') ? `<p class="mt"><a href="#/articles" class="link-btn">Artikel bearbeiten →</a></p>` : ''}`,
    actions: [{ label: 'Schließen' }],
  });
}

function journalTable(rows, { article = true } = {}) {
  const withValues = rows.some((r) => r.value !== undefined);
  return `<div class="table-wrap"><table class="table table-sm">
    <thead><tr><th>Zeitpunkt</th><th>Art</th>${article ? '<th>Artikel</th>' : ''}<th class="num">Vorher</th><th class="num">Nachher</th><th class="num">Differenz</th>${withValues ? '<th class="num">Wert</th>' : ''}<th>Benutzer</th><th>Beleg / Bemerkung</th></tr></thead>
    <tbody>${rows.map((r) => `<tr>
      <td>${fmtDateTime(r.at)}</td><td>${typeBadge(r.type)}</td>
      ${article ? `<td><strong>${esc(r.article_name)}</strong></td>` : ''}
      <td class="num">${fmtQty(r.qty_before)}</td><td class="num">${fmtQty(r.qty_after)}</td>
      <td class="num ${r.delta > 0 ? 'text-green' : r.delta < 0 ? 'text-red' : ''}"><strong>${signed(r.delta)}</strong> <small>${r.delta === null ? '' : unitOf(r.delta, r)}</small></td>
      ${withValues ? `<td class="num">${r.value === null || r.value === undefined ? '–' : fmtEur(r.value)}</td>` : ''}
      <td>${esc(r.user_name || '–')}</td>
      <td>${r.list_id ? `<a href="#/lists/${r.list_id}">${esc(r.list_number)}</a> ` : ''}${r.supplier_name ? `<small class="muted">${esc(r.supplier_name)}</small> ` : ''}${esc(r.note || '')}</td>
    </tr>`).join('')}</tbody></table></div>`;
}

// ---------------------------------------------------------------- Journal
export async function renderJournal(el, { setActions }) {
  const from = new Date(); from.setDate(from.getDate() - 30);
  const f = { from: isoDay(from), to: isoDay(new Date()), type: '', q: '' };
  const qs = () => new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const acts = setActions('<button class="btn" id="csv">CSV-Export</button><button class="btn" id="pdf">Drucken / PDF</button>');
  acts.querySelector('#csv').addEventListener('click', () => download(`/api/warehouse/journal.csv?${qs()}`));
  acts.querySelector('#pdf').addEventListener('click', () => window.print());
  el.innerHTML = `
    <div class="toolbar toolbar-wrap">
      <label class="sel-inline">Von <input type="date" id="from" value="${f.from}"></label>
      <label class="sel-inline">Bis <input type="date" id="to" value="${f.to}"></label>
      <select id="type"><option value="">Alle Bewegungen</option>${Object.entries(TYPES).map(([k, [l]]) => `<option value="${k}">${l}</option>`).join('')}</select>
      <input type="search" class="search" id="q" placeholder="Artikel, Liste, Bemerkung …">
    </div>
    <p class="muted small">Jede Bestandsänderung wird hier festgehalten: Zählungen, Wareneingänge und Korrekturen (Bruch, Entsorgung).</p>
    <div id="tbl"><div class="loading">Lädt …</div></div>`;
  const load = async () => {
    const j = await get(`/api/warehouse/journal?${qs()}`);
    const sumIn = j.rows.filter((r) => r.type === 'receipt').reduce((s, r) => s + (r.value || 0), 0);
    el.querySelector('#tbl').innerHTML = j.rows.length
      ? `<p><strong>${j.rows.length}${j.more ? '+' : ''}</strong> Bewegungen${j.rows[0].value !== undefined ? ` · Wareneingang ${fmtEur(sumIn)}` : ''}</p>${journalTable(j.rows)}${j.more ? '<p class="muted">Es werden die neuesten 500 Bewegungen gezeigt – Zeitraum eingrenzen oder CSV exportieren.</p>' : ''}`
      : emptyState('Keine Bewegungen im gewählten Zeitraum.', 'list');
  };
  for (const k of ['from', 'to', 'type']) el.querySelector('#' + k).addEventListener('change', (e) => { f[k] = e.target.value; load(); });
  el.querySelector('#q').addEventListener('input', debounce((e) => { f.q = e.target.value.trim(); load(); }, 250));
  await load();
}

// ---------------------------------------------------------------- MHD
export async function renderMhd(el, { can, setActions }) {
  let status = 'open';
  const acts = setActions(can('goods.receive') ? '<button class="btn btn-primary" id="add">+ MHD erfassen</button>' : '');
  acts.querySelector('#add')?.addEventListener('click', () => addBatchDialog(load));
  el.innerHTML = `
    <div class="toolbar"><div class="seg">${[['open', 'Im Lager'], ['disposed', 'Entsorgt'], ['used', 'Verbraucht']].map(([k, l]) => `<button data-st="${k}" class="${k === status ? 'on' : ''}">${l}</button>`).join('')}</div></div>
    <p class="muted small">Ware mit Mindesthaltbarkeitsdatum. Was zuerst abläuft, zuerst verbrauchen. Sinkt der gezählte Bestand, werden die Chargen automatisch in dieser Reihenfolge abgebaut.</p>
    <div id="tbl"><div class="loading">Lädt …</div></div>`;
  el.querySelectorAll('[data-st]').forEach((b) => b.addEventListener('click', () => {
    status = b.dataset.st; el.querySelectorAll('[data-st]').forEach((x) => x.classList.toggle('on', x === b)); load();
  }));
  async function load() {
    const r = await get(`/api/warehouse/batches?status=${status}`);
    const rows = r.batches;
    el.querySelector('#tbl').innerHTML = rows.length ? `<div class="table-wrap"><table class="table">
      <thead><tr><th>MHD</th><th>Artikel</th><th>Lagerort</th><th class="num">Menge</th><th>Eingang</th><th>Bemerkung</th>${status === 'open' && can('goods.receive') ? '<th></th>' : ''}</tr></thead>
      <tbody>${rows.map((b) => `<tr data-id="${b.id}" class="${status === 'open' && b.days_left < 0 ? 'row-expired' : ''}">
        <td><strong>${mhdText(b.best_before)}</strong> ${status === 'open' ? mhdBadge(b.days_left) : ''}</td>
        <td><strong>${esc(b.article_name)}</strong></td><td>${esc(b.location_name || '–')}</td>
        <td class="num">${fmtQty(status === 'open' ? b.qty : b.qty_received)} ${unitOf(status === 'open' ? b.qty : b.qty_received, b)}${status === 'open' && b.qty !== b.qty_received ? `<br><small class="muted">von ${fmtQty(b.qty_received)}</small>` : ''}</td>
        <td>${fmtDate(b.received_at)}${b.list_number ? `<br><small class="muted">${esc(b.list_number)}</small>` : ''}</td>
        <td>${esc(b.note || '')}${b.closed_at ? `<br><small class="muted">erledigt ${fmtDate(b.closed_at)}</small>` : ''}</td>
        ${status === 'open' && can('goods.receive') ? `<td class="row-actions"><button class="btn btn-sm btn-danger-ghost" data-a="dispose">Entsorgt</button><button class="btn btn-sm" data-a="close" title="Ist schon verbraucht">Verbraucht</button></td>` : ''}
      </tr>`).join('')}</tbody></table></div>`
      : emptyState(status === 'open' ? 'Keine Ware mit MHD erfasst. MHD lässt sich beim Wareneingang oder über „+ MHD erfassen“ eintragen.' : 'Nichts vorhanden.', 'calendar');
    el.querySelectorAll('tr[data-id] [data-a]').forEach((btn) => btn.addEventListener('click', async () => {
      const b = rows.find((x) => x.id === Number(btn.closest('tr').dataset.id));
      if (btn.dataset.a === 'close') {
        if (!(await confirmDialog(`„${b.article_name}“ (MHD ${mhdText(b.best_before)}) als verbraucht markieren? Der Bestand bleibt unverändert.`))) return;
        await post(`/api/warehouse/batches/${b.id}/close`); toast('Erledigt.', 'success'); load();
      } else disposeDialog(b, load);
    }));
  }
  await load();
}

function disposeDialog(b, done) {
  modal({
    title: `Entsorgen: ${b.article_name}`,
    body: `<form class="form-grid" id="df"><p>MHD ${mhdText(b.best_before)} · noch ${fmtQty(b.qty)} ${unitOf(b.qty, b)} im Lager.</p>
      <label class="field"><span>Entsorgte Menge</span><input name="qty" inputmode="decimal" value="${fmtQty(b.qty)}"></label>
      <label class="field"><span>Grund (optional)</span><input name="note" placeholder="z. B. abgelaufen, verdorben"></label>
      <p class="muted small">Der Bestand wird um diese Menge verringert und im Journal als Korrektur gebucht.</p></form>`,
    actions: [{ label: 'Abbrechen' }, {
      label: 'Entsorgung buchen', cls: 'btn-danger', onClick: async (m) => {
        const fm = m.body.querySelector('#df');
        const qty = parseNum(fm.qty.value);
        if (!(qty > 0)) throw new Error('Bitte eine Menge angeben.');
        const r = await post(`/api/warehouse/batches/${b.id}/dispose`, { qty, note: fm.note.value });
        toast(`${fmtQty(r.qty)} ${unitFor(r.qty, b.unit_name, b.unit_plural)} ${r.article} ausgebucht.`, 'success');
        done();
      },
    }],
  });
}

async function addBatchDialog(done) {
  const arts = (await get('/api/articles')).filter((a) => a.active && !a.archived);
  const m = modal({
    title: 'MHD erfassen',
    body: `<form class="form-grid" id="bf">
      <label class="field"><span>Artikel</span><input name="art" list="bf-arts" placeholder="Name eintippen …" autocomplete="off"><datalist id="bf-arts">${arts.map((a) => `<option value="${esc(a.name)}">`).join('')}</datalist></label>
      <div class="form-2col form-grid">
        <label class="field"><span>Menge</span><input name="qty" inputmode="decimal"></label>
        <label class="field"><span>Mindestens haltbar bis</span><input name="bb" type="date"></label>
      </div>
      <label class="field"><span>Bemerkung (optional)</span><input name="note"></label>
      <p class="muted small">Für Ware, die schon im Lager ist. Neue Lieferungen am besten direkt beim Wareneingang mit MHD buchen.</p></form>`,
    actions: [{ label: 'Abbrechen' }, {
      label: 'Speichern', cls: 'btn-primary', onClick: async (mm) => {
        const fm = mm.body.querySelector('#bf');
        const a = arts.find((x) => x.name === fm.art.value.trim());
        if (!a) throw new Error('Bitte einen Artikel aus der Liste wählen.');
        await post('/api/warehouse/batches', { article_id: a.id, qty: parseNum(fm.qty.value), best_before: fm.bb.value, note: fm.note.value });
        toast('MHD gespeichert.', 'success');
        done();
      },
    }],
  });
  m.body.querySelector('[name="art"]').focus();
}

// ---------------------------------------------------------------- Auswertung
export async function renderReport(el, { can, setActions }) {
  let days = Number(sessionStorage.getItem('ek.report.days')) || 30;
  const acts = setActions('<button class="btn" id="csv">CSV-Export</button>');
  acts.querySelector('#csv').addEventListener('click', () => download(`/api/warehouse/report.csv?days=${days}`));
  el.innerHTML = `<div class="toolbar"><span>Zeitraum:</span><div class="seg">${[[7, '7 Tage'], [30, '30 Tage'], [90, '90 Tage'], [365, '1 Jahr']].map(([d, l]) => `<button data-d="${d}" class="${d === days ? 'on' : ''}">${l}</button>`).join('')}</div>
    ${can('minmax.manage') ? `<span class="grow"></span><button class="btn btn-primary" id="sugg">${icon('ruler')} MIN/MAX aus Verbrauch vorschlagen</button>` : ''}</div>
    <div id="rep"><div class="loading">Lädt …</div></div>`;
  el.querySelectorAll('[data-d]').forEach((b) => b.addEventListener('click', () => {
    days = Number(b.dataset.d); sessionStorage.setItem('ek.report.days', days);
    el.querySelectorAll('[data-d]').forEach((x) => x.classList.toggle('on', x === b)); load();
  }));
  el.querySelector('#sugg')?.addEventListener('click', () => suggestDialog());

  async function load() {
    const r = await get(`/api/warehouse/report?days=${days}`);
    const t = r.totals;
    const maxTop = Math.max(1, ...r.tops.map((x) => x.consumption_value || 0));
    const maxH = Math.max(1, ...r.history.map((h) => h.value));
    el.querySelector('#rep').innerHTML = `
      <div class="kpi-grid">
        <div class="kpi kpi-blue"><span>Verbrauch (Wert)</span><strong>${fmtEur(t.consumption_value)}</strong><small>in ${days} Tagen, aus den Zählungen</small></div>
        <div class="kpi kpi-neutral"><span>Lagerwert heute</span><strong>${fmtEur(t.stock_value)}</strong><small>Ist-Bestand × EK netto</small></div>
        <div class="kpi ${t.corrections_value < 0 ? 'kpi-red' : 'kpi-ok'}"><span>Bruch / Schwund / Entsorgt</span><strong>${fmtEur(Math.abs(t.corrections_value))}</strong><small>Korrekturbuchungen</small></div>
        <div class="kpi ${r.flops.length ? 'kpi-yellow' : 'kpi-ok'}"><span>Ladenhüter</span><strong>${r.flops.length}</strong><small>${fmtEur(t.flop_value)} gebunden</small></div>
      </div>
      ${t.articles_with_data ? '' : '<p class="banner-warn" style="padding:10px 14px;border-radius:10px">Noch keine Zählungen vorhanden. Der Verbrauch ergibt sich aus der Differenz zwischen zwei Zählungen – nach dem nächsten Einkauf mit Zählung erscheinen hier Zahlen.</p>'}
      <div class="grid-2">
        <section class="card"><h2>Renner</h2><p class="muted small">Höchster Verbrauch (Wert) im Zeitraum</p>
          ${r.tops.length ? `<ul class="bars">${r.tops.map((x) => `<li><span class="bar-label" title="${esc(x.name)}">${esc(x.name)}</span>
            <span class="bar-track"><span class="bar-fill" style="width:${Math.round(((x.consumption_value || 0) / maxTop) * 100)}%"></span></span>
            <span class="bar-val">${fmtQty(x.consumption)} ${unitOf(x.consumption, x)}</span></li>`).join('')}</ul>` : emptyState('Noch kein Verbrauch ermittelt.', 'chart')}</section>
        <section class="card"><h2>Ladenhüter</h2><p class="muted small">Kein Verbrauch, aber Bestand vorhanden – bindet Geld</p>
          ${r.flops.length ? `<table class="table table-sm"><tbody>${r.flops.map((x) => `<tr><td>${esc(x.name)}</td><td class="num">${fmtQty(x.current_stock)} ${unitOf(x.current_stock, x)}</td><td class="num">${fmtEur(x.stock_value)}</td></tr>`).join('')}</tbody></table>` : emptyState('Keine Ladenhüter.', 'check-circle')}</section>
      </div>
      <section class="card mt"><h2>Lagerwert-Verlauf</h2><p class="muted small">Zu heutigen Einkaufspreisen, aus allen Lagerbewegungen zurückgerechnet</p>
        <div class="month-chart">${r.history.map((h) => `<div class="mc-col" title="${fmtDate(h.at)}: ${fmtEur(h.value)}"><span class="mc-val">${h.value >= 1000 ? `${Math.round(h.value / 100) / 10}k` : Math.round(h.value)}</span><span class="mc-bar" style="height:${Math.max(2, Math.round((h.value / maxH) * 100))}%"></span><span class="mc-lbl">${new Date(h.at).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })}</span></div>`).join('')}</div></section>
      <section class="card mt"><h2>Verbrauch je Artikel</h2>
        <div class="table-wrap"><table class="table table-sm"><thead><tr><th>Artikel</th><th class="num">Verbrauch</th><th class="num">Ø je Woche</th><th class="num">Wert</th><th class="num">Bruch/Korr.</th><th class="num">Eingang</th><th class="num">Bestand</th><th class="num">Reicht noch</th></tr></thead>
        <tbody>${r.rows.map((x) => `<tr class="${x.consumption === null ? 'row-muted' : ''}"><td>${esc(x.name)}</td>
          <td class="num">${x.consumption === null ? '<small class="muted">nie gezählt</small>' : `${fmtQty(x.consumption)} ${unitOf(x.consumption, x)}`}</td>
          <td class="num">${x.per_week === null ? '–' : fmtQty(Math.round(x.per_week * 10) / 10)}</td>
          <td class="num">${x.consumption_value === null ? '–' : fmtEur(x.consumption_value)}</td>
          <td class="num ${x.corrections < 0 ? 'text-red' : ''}">${x.corrections ? signed(x.corrections) : '–'}</td>
          <td class="num">${x.received ? fmtQty(x.received) : '–'}</td>
          <td class="num">${fmtQty(x.current_stock)}</td>
          <td class="num">${x.reach_days === null ? '–' : `${x.reach_days} Tage`}</td></tr>`).join('')}</tbody></table></div></section>`;
  }
  await load();
}

async function suggestDialog() {
  const r = await get('/api/warehouse/suggestions?days=60');
  if (!r.rows.length) {
    return modal({ title: 'MIN/MAX-Vorschläge', body: emptyState('Noch zu wenig Daten. Vorschläge gibt es, sobald Artikel über mindestens eine Woche zweimal gezählt wurden.', 'ruler'), actions: [{ label: 'OK' }] });
  }
  const changed = r.rows.filter((x) => x.changed);
  const m = modal({
    title: 'MIN/MAX aus dem echten Verbrauch', wide: true,
    body: `<p class="muted">Grundlage: Verbrauch der letzten ${r.days} Tage, Einkauf alle <b>${r.interval} Tage</b> (änderbar unter Einstellungen → System).
      MIN = Verbrauch bis zum nächsten Einkauf + 20 % Puffer, MAX = MIN + ein Einkaufsrhythmus.</p>
      <div class="table-wrap"><table class="table table-sm"><thead><tr><th><input type="checkbox" id="all" ${changed.length ? 'checked' : ''}></th><th>Artikel</th><th class="num">Ø je Woche</th><th class="num">MIN jetzt → neu</th><th class="num">MAX jetzt → neu</th></tr></thead>
      <tbody>${r.rows.map((x) => `<tr data-id="${x.id}" class="${x.changed ? '' : 'row-muted'}"><td><input type="checkbox" data-c ${x.changed ? 'checked' : ''}></td><td>${esc(x.name)}</td>
        <td class="num">${fmtQty(Math.round(x.per_week * 10) / 10)} ${unitOf(x.per_week, x)}</td>
        <td class="num">${fmtQty(x.min_stock)} → <input class="input-sm num" data-min value="${fmtQty(x.suggest_min)}" style="width:70px"></td>
        <td class="num">${fmtQty(x.max_stock)} → <input class="input-sm num" data-max value="${fmtQty(x.suggest_max)}" style="width:70px"></td></tr>`).join('')}</tbody></table></div>`,
    actions: [{ label: 'Abbrechen' }, {
      label: 'Ausgewählte übernehmen', cls: 'btn-primary', onClick: async (mm) => {
        const items = [...mm.body.querySelectorAll('tr[data-id]')].filter((tr) => tr.querySelector('[data-c]').checked)
          .map((tr) => ({ id: Number(tr.dataset.id), min: parseNum(tr.querySelector('[data-min]').value), max: parseNum(tr.querySelector('[data-max]').value) }));
        if (!items.length) throw new Error('Keine Artikel ausgewählt.');
        if (items.some((i) => Number.isNaN(i.min) || Number.isNaN(i.max) || i.min === null || i.max === null)) throw new Error('Bitte gültige Zahlen eingeben.');
        const res = await post('/api/warehouse/suggestions/apply', { items });
        toast(`MIN/MAX für ${res.updated} Artikel übernommen.`, 'success');
      },
    }],
  });
  m.body.querySelector('#all').addEventListener('change', (e) => m.body.querySelectorAll('[data-c]').forEach((c) => { c.checked = e.target.checked; }));
}
