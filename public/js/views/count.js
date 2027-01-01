// Geführte Bestandszählung (Inventur): Artikel für Artikel zählen → Nachkaufmenge automatisch auf die Einkaufsliste.
import { packText, packSteps } from '../packs.js';
import { get, post } from '../api.js';
import { esc, fmtQty, fmtEur, fmtDateTime, unitFor, parseNum, toast, confirmDialog, emptyState, download, orderText } from '../ui.js';
import { navigate } from '../app.js';
import { newListWizard } from './newlist.js';
import { shareButtons, bindShare } from './share.js';
import { pushScanHandler } from '../scanner.js';
import { resolveCode } from './scanhelp.js';
import { matches, modal } from '../ui.js';
import { extraDialog } from './extras.js';
import { sound, haptic, pop, floatText, confetti, celebrate, checkAchievements, prefs as rwPrefs } from '../reward.js';
import { icon } from '../icons.js';

const MILESTONES = [[25, 'trend', 'Ein Viertel geschafft!'], [50, 'zap', 'Halbzeit!'], [75, 'target', 'Endspurt – drei Viertel geschafft!']];
const COMBOS = { 5: '5 in Folge!', 10: '10 in Folge – starkes Tempo!', 20: '20 in Folge – Zählmaschine!', 40: '40 in Folge – unglaublich!' };

/** Zählbilanz: Dauer, Ø je Artikel, geschätzte Zeitersparnis. */
function countStats(c) {
  const times = c.items.filter((i) => i.counted_at).map((i) => Date.parse(i.counted_at)).sort((a, b) => a - b);
  if (!times.length) return null;
  const start = Math.min(Date.parse(c.created_at), times[0]);
  const secs = Math.max(1, Math.round((times.at(-1) - start) / 1000));
  const n = times.length;
  const fmt = (s) => (s >= 3600 ? `${Math.floor(s / 3600)} Std. ${Math.round((s % 3600) / 60)} Min.` : s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} Min.` : `${s} Sek.`);
  return { n, duration: fmt(secs), avg: Math.round(secs / n), saved: Math.round((n * 30) / 60) };
}

export async function render(el, ctx) {
  if (ctx.params[0]) return renderSession(el, ctx, Number(ctx.params[0]));
  return renderHistory(el, ctx);
}

// ---------------- Historie der Zählungen ----------------
async function renderHistory(el, { can, setActions }) {
  const a = setActions(can('list.create') ? `<button class="btn btn-primary" id="nl">${icon('cart')} Einkauf starten</button>` : '');
  a.querySelector('#nl')?.addEventListener('click', newListWizard);
  const rows = await get('/api/counts');
  el.innerHTML = `<p class="muted">Jede Einkaufsliste mit Bestandszählung erzeugt einen Zählbeleg. Gezählte Mengen, Soll/Ist-Differenzen und Bestellvorschläge bleiben dokumentiert.</p>
    ${rows.length ? `<div class="table-wrap"><table class="table table-click"><thead><tr><th>Zählung</th><th>Status</th><th>Gestartet</th><th class="num">Gezählt</th><th class="num">Differenzen</th><th class="num">Auf Liste</th><th>Einkaufsliste</th></tr></thead>
    <tbody>${rows.map((r) => `<tr data-id="${r.id}"><td><strong>${esc(r.number)}</strong></td>
      <td>${r.status === 'open' ? '<span class="badge st-yellow">läuft</span>' : '<span class="badge st-green">abgeschlossen</span>'}</td>
      <td>${fmtDateTime(r.created_at)}<br><small class="muted">${esc(r.created_by_name || '')}</small></td>
      <td class="num">${r.counted}/${r.total}</td><td class="num">${r.differences || 0}</td><td class="num">${r.on_list || 0}</td>
      <td>${r.list_id ? `<a href="#/lists/${r.list_id}">${esc(r.list_number)}</a>` : '–'}</td></tr>`).join('')}</tbody></table></div>`
    : emptyState('Noch keine Bestandszählungen. Starte mit „Neue Einkaufsliste“.', 'clipboard')}`;
  el.querySelectorAll('tr[data-id]').forEach((tr) => tr.addEventListener('click', (e) => { if (!e.target.closest('a')) navigate(`/count/${tr.dataset.id}`); }));
}

// ---------------- Zählbildschirm ----------------
function suggest(i, counted) {
  // gleiche Regel wie der Server: Ist + bereits bestellt ≤ MIN → auffüllen bis MAX (Gebindeschritt/Mindestmenge)
  if (counted === null || !(i.max_stock > 0) || i.unavailable_since) return 0;
  const eff = counted + (i.on_order || 0);
  if (eff > i.min_stock + 1e-9) return 0;
  // Fässer nur ganz (Zähleinheit Glas, Bestelleinheit Fass à n Gläser)
  const keg = i.order_unit_name === 'Fass' && Number(i.units_per_order) > 1;
  const step = keg ? Number(i.units_per_order) : i.step > 0 ? i.step : (i.order_step > 0 ? i.order_step : 1);
  let q = Math.ceil((i.max_stock - eff) / step - 1e-9) * step;
  if (q <= 0) return 0;
  if (i.min_order_qty > 0 && q < i.min_order_qty) q = Math.ceil(i.min_order_qty / step - 1e-9) * step;
  return Math.round(q * 1000) / 1000;
}

async function renderSession(el, { can, setTitle, setActions }, id) {
  let c = await get(`/api/counts/${id}`);
  let finishedDays = 2;
  try { finishedDays = (await get('/api/lists-finished', { quiet: true })).days; } catch { /* Standard */ }
  let cur = null;           // aktueller Artikel (Zählposition)
  let entry = '';           // eingegebene Menge (Text)
  let orderOverride = null; // manuell angepasste Bestellmenge
  let ordSingle = false;     // Nachkaufmenge einzeln (Flaschen) statt in Kästen/Kartons eingeben
  let showList = window.matchMedia('(min-width: 1100px)').matches;
  let summary = false;
  const coarse = window.matchMedia('(pointer: coarse)').matches;

  const firstOpen = (afterSeq = 0) => c.items.find((i) => i.state === 'open' && i.seq > afterSeq) || c.items.find((i) => i.state === 'open') || null;
  let resumeId = null;   // Artikel, bei dem die normale Reihenfolge nach einem Scan weitergeht
  let scannedId = null;
  const select = (item, { keepResume = false } = {}) => {
    if (!keepResume) { resumeId = null; scannedId = null; }
    cur = item; orderOverride = null; ordSingle = false;
    entry = item && item.counted_qty !== null ? fmtQty(item.counted_qty) : '';
    summary = !item;
    draw();
  };

  function header() {
    const s = c.summary;
    const pct = Math.round(((s.counted + s.skipped) / Math.max(1, s.total)) * 100);
    setTitle(`Bestandszählung ${c.number}`);
    const acts = setActions(`${c.status === 'open' ? `<button class="btn" id="sum">Übersicht</button><button class="btn btn-primary" id="done">${icon('check')} Fertigstellen</button>` : ''}<button class="btn" id="csv">CSV</button>`);
    acts.querySelector('#sum')?.addEventListener('click', () => select(null));
    acts.querySelector('#done')?.addEventListener('click', finish);
    acts.querySelector('#csv').addEventListener('click', () => download(`/api/counts/${id}/export.csv`));
    return `<div class="count-head">
      <div class="count-progress"><div class="count-progress-bar" style="width:${pct}%"></div></div>
      <div class="count-stats"><span><b>${s.counted}</b>/${s.total} gezählt</span>${s.skipped ? `<span>${s.skipped} übersprungen</span>` : ''}
        <span>${icon('cart', { size: 16 })} <b>${s.on_list}</b> auf <a href="#/lists/${c.list_id}">${esc(c.list_number || '')}</a> · ca. ${fmtEur(s.order_value)}</span>
        ${c.status !== 'open' ? '<span class="badge st-green">abgeschlossen</span>' : ''}
        ${c.status === 'open' ? '<input id="jump-q" class="input-sm jump-q" placeholder="Scannen oder Code/Name …" autocomplete="off">' : ''}
        <button class="btn btn-sm" id="toggle-list">${showList ? 'Zählliste ausblenden' : `${icon('list', { size: 16 })} Zählliste`}</button></div></div>`;
  }

  function countList() {
    let loc = null;
    return `<aside class="count-list"><ol>${c.items.map((i) => {
      const head = i.location_name !== loc ? `<li class="cl-head">${esc((loc = i.location_name) || 'Ohne Lagerort')}</li>` : '';
      const mark = i.state === 'counted' ? '✓' : i.state === 'skipped' ? '↷' : '○';
      return `${head}<li class="cl-row cl-${i.state} ${cur && cur.id === i.id ? 'cur' : ''}" data-jump="${i.id}"><span class="cl-ico">${mark}</span><span class="grow">${esc(i.name)}</span>
        <span class="cl-val">${i.state === 'counted' ? fmtQty(i.counted_qty) : ''}${i.order ? ` <b class="text-blue">+${esc(orderText(i.order.qty, i).main)}</b>` : ''}</span></li>`;
    }).join('')}</ol></aside>`;
  }

  function itemCard(i) {
    const unit = (q) => unitFor(q, i.unit_name, i.unit_plural);
    const counted = parseNum(entry);
    const valid = counted !== null && !Number.isNaN(counted) && counted >= 0;
    const auto = valid ? suggest(i, counted) : (i.counted_qty !== null ? (i.order ? i.order.qty : 0) : 0);
    const order = orderOverride !== null ? orderOverride : (i.order && (i.order.source !== 'count' || !valid) ? i.order.qty : auto);
    const ot = orderText(order, i);
    const packable = ot.upo > 1 && i.order_unit_name !== 'Fass';
    const single = packable && (ordSingle || ot.mixed);
    const idx = c.items.indexOf(i) + 1;
    const ro = c.status !== 'open';
    return `<section class="count-card">
      ${scannedId === i.id ? `<div class="scan-banner">${icon('scan', { size: 16 })} Gescannt${resumeId && c.items.find((x) => x.id === resumeId) ? ` – danach geht es weiter mit <b>${esc(c.items.find((x) => x.id === resumeId).name)}</b> <button type="button" class="link-btn" id="scan-back">jetzt zurück</button>` : ''}</div>` : ''}
      <div class="count-where">${icon('map-pin', { size: 16 })} ${esc(i.location_name || 'Ohne Lagerort')} <span class="muted">· Artikel ${idx} von ${c.items.length}</span></div>
      <div class="count-art">
        ${i.has_image ? `<img src="/api/articles/${i.article_id}/image" alt="">` : ''}
        <div><h2>${esc(i.name)}</h2><p class="muted">${esc([i.pack_size, i.article_no, i.supplier_name].filter(Boolean).join(' · '))}</p></div>
      </div>
      <div class="mcard-meta">
        <span class="minmax"><b>MIN</b> ${fmtQty(i.min_stock)}</span><span class="minmax"><b>MAX</b> ${fmtQty(i.max_stock)}</span>
        <span class="minmax"><b>LETZTER BESTAND</b> ${i.expected_qty === null ? 'unbekannt' : fmtQty(i.expected_qty)}</span>
        ${i.units_per_order > 1 && i.order_unit_name ? `<span class="minmax"><b>BESTELLT WIRD IN</b> ${esc(i.order_unit_name)} à ${fmtQty(i.units_per_order)} ${esc(i.unit_plural || '')}</span>` : ''}
        ${i.on_order > 0 ? `<span class="pill pill-blue">bereits bestellt: ${fmtQty(i.on_order)} (${esc(i.open_lists.map((l) => l.number).join(', '))})</span>` : ''}
        ${i.unavailable_since ? '<span class="pill pill-dark">als nicht verfügbar markiert</span>' : ''}
      </div>
      <div class="count-body"><div class="count-entry">
      <label class="count-q" for="cnt">Wie viele <b>${esc(i.unit_plural || 'Einheiten')}</b> sind noch da?</label>
      <div class="count-input">
        <button data-k="minus" ${ro ? 'disabled' : ''} aria-label="minus">−</button>
        <input id="cnt" value="${esc(entry)}" placeholder="?" autocomplete="off" ${coarse ? 'inputmode="none"' : 'inputmode="decimal"'} ${ro ? 'disabled' : ''}>
        <button data-k="plus" ${ro ? 'disabled' : ''} aria-label="plus">+</button>
      </div>
      <div class="pack-hint" id="pack-hint">${esc(packText(parseNum(entry), i))}</div>
      ${ro || !packSteps(i).length ? '' : `<div class="pack-steps"><span class="muted">dazu:</span>${packSteps(i).map(([t, n]) => `<button class="btn" data-pack="${n}">+ ${esc(t)} <small class="muted">(${fmtQty(n)})</small></button>`).join('')}</div>`}
      ${ro ? '' : `<div class="keypad">${['1', '2', '3', '4', '5', '6', '7', '8', '9', ',', '0', 'back'].map((k) => `<button data-k="${k}"${k === 'back' ? ' aria-label="Löschen"' : ''}>${k === 'back' ? icon('backspace', { size: 24 }) : k}</button>`).join('')}</div>
      <div class="btn-row center-row"><button class="btn" data-k="zero">Nichts mehr da (0)</button>${i.expected_qty !== null ? `<button class="btn" data-k="same">Unverändert (${fmtQty(i.expected_qty)})</button>` : ''}${i.max_stock > 0 ? `<button class="btn" data-k="full">Voll (${fmtQty(i.max_stock)})</button>` : ''}</div>`}
      </div><div class="count-side">
      <div class="count-result ${valid || i.counted_qty !== null ? (order > 0 ? 'need' : 'fine') : ''}">
        ${!valid && i.counted_qty === null ? '<span class="muted">Menge eingeben – das System berechnet die Nachkaufmenge.</span>'
    : `<div class="cr-text">${order > 0 ? `${icon('cart', { size: 16 })} Nachkaufen: <b>${esc(ot.main)}</b> ${ot.base ? `<span class="muted">${esc(ot.base)}</span>` : ''} <small class="muted">${orderOverride !== null || (i.order && i.order.source === 'manual') ? '(manuell angepasst)' : `(auffüllen bis MAX ${fmtQty(i.max_stock)})`}</small>`
      : `✓ Genug da – kein Einkauf nötig${i.on_order > 0 ? ' (Nachschub ist bereits bestellt)' : ''}${!(i.max_stock > 0) ? ' <small class="muted">(kein MAX hinterlegt)</small>' : ''}`}</div>
          ${can('list.create') && !ro ? `<div class="stepper stepper-order"><span class="stepper-label">Menge</span><button data-k="o-">−</button><input id="ord" inputmode="decimal" value="${order ? fmtQty(single ? order : ot.n) : ''}" placeholder="0"><button data-k="o+">+</button><span class="stepper-unit">${esc(single ? unit(order || 2) : ot.unit(ot.n || 2))}</span></div>
          ${packable ? `<div class="seg seg-sm order-mode"><button data-k="om-single" class="${single ? 'on' : ''}">einzeln (${esc(i.unit_plural || i.unit_name || '')})</button><button data-k="om-pack" class="${single ? '' : 'on'}">${esc(i.order_unit_plural || i.order_unit_name)} à ${fmtQty(ot.upo)}</button></div>` : ''}` : ''}`}
      </div>
      ${ro ? '' : `<div class="count-nav">
        <button class="btn btn-lg" data-k="prev">← Zurück</button>
        <button class="btn btn-lg" data-k="skip">Überspringen</button>
        <button class="btn btn-primary btn-lg grow" data-k="next" ${valid ? '' : 'disabled'}>Speichern &amp; weiter →</button>
      </div>`}
      </div></div>
    </section>`;
  }

  function summaryView() {
    const s = c.summary;
    const ordered = c.items.filter((i) => i.order);
    const diffs = c.items.filter((i) => i.difference !== null && Math.abs(i.difference) > 1e-9);
    const rest = c.items.filter((i) => i.state !== 'counted');
    return `<section class="card">
      <h2>${c.status === 'open' ? (s.open ? 'Zwischenstand' : 'Alle Artikel gezählt') : 'Zählung abgeschlossen'}</h2>
      <div class="kpis mt"><div><span>Gezählt</span><strong>${s.counted}/${s.total}</strong></div><div><span>Übersprungen</span><strong>${s.skipped}</strong></div>
        <div><span>Offen</span><strong>${s.open}</strong></div><div><span>Auf der Einkaufsliste</span><strong>${s.on_list}</strong></div><div><span>Geschätzt</span><strong>${fmtEur(s.order_value)}</strong></div></div>
      ${c.status === 'open' ? `<div class="btn-row mt">
        <button class="btn btn-primary btn-xl" id="fin">${icon('check', { size: 22 })} Fertigstellen</button>
        ${rest.length ? '<button class="btn btn-lg" id="cont">Offene/übersprungene weiterzählen</button>' : ''}
        <a class="btn btn-lg" href="#/lists/${c.list_id}">${icon('cart')} Einkaufsliste ${esc(c.list_number || '')} ansehen</a>
      </div>` : `<div class="done-box mt">
        ${rwPrefs().fun && countStats(c) ? `<div class="rw-stats"><div><span>Gezählt</span><b>${countStats(c).n} Artikel</b></div><div><span>Dauer</span><b>${countStats(c).duration}</b></div>
          <div><span>Ø pro Artikel</span><b>${countStats(c).avg < 1 ? "< 1" : countStats(c).avg} Sek.</b></div><div title="Schätzung: Liste schreiben und Mengen ausrechnen entfällt (≈ 30 Sekunden je Artikel)"><span>Zeit gespart (ca.)</span><b>${countStats(c).saved} Min.</b></div></div>` : ''}
        ${s.on_list ? `<p class="done-title">${icon('check-circle', { size: 22, cls: 'text-green' })} Einkaufsliste <b>${esc(c.list_number || '')}</b> ist fertig – ${s.on_list} Position${s.on_list === 1 ? '' : 'en'}, ca. ${fmtEur(s.order_value)}</p>
        <p class="muted">Sie steht ${finishedDays} Tag${finishedDays === 1 ? '' : 'e'} lang oben auf dem Dashboard und bleibt dauerhaft unter „Einkaufslisten“ gespeichert.</p>
        ${shareButtons(c.list_id)}
        <div class="btn-row mt"><a class="btn" href="#/lists/${c.list_id}">Einkaufsliste öffnen / bearbeiten</a><a class="btn" href="#/dashboard">Zum Dashboard</a></div>`
    : `<p class="done-title">${icon('check-circle', { size: 22, cls: 'text-green' })} Alles gezählt – es muss nichts nachgekauft werden.</p><div class="btn-row"><a class="btn" href="#/dashboard">Zum Dashboard</a></div>`}
      </div>`}
      ${c.status === 'open' && rest.length ? '<p class="muted small">Nicht gezählte Artikel bleiben „nicht kontrolliert“ – sie werden nicht als Bestand 0 gewertet.</p>' : ''}
    </section>
    ${c.status === 'open' || c.extras.length ? `<section class="card mt extras-card"><div class="card-head"><h2>Sonderwünsche &amp; Neues <small class="muted">(${c.extras.length})</small></h2>
      ${c.status === 'open' && can('list.create') ? '<button class="btn btn-primary" id="add-extra">+ Sonderwunsch</button>' : ''}</div>
      ${c.extras.length ? `<ul class="extras-list">${c.extras.map((x) => `<li><span class="grow"><strong>${esc(x.name)}</strong>${x.note ? ` <small class="muted">– ${esc(x.note)}</small>` : ''}${x.supplier_name ? `<br><small class="muted">${esc(x.supplier_name)}</small>` : ''}</span><b>${fmtQty(x.qty)} ${esc(x.unit || '')}</b></li>`).join('')}</ul>`
    : '<p class="muted">Etwas, das nicht in der Liste steht? Z. B. ein neuer Wein zum Probieren oder ein Wunsch vom Küchenchef – hier eintragen.</p>'}</section>` : ''}
    <div class="grid-2 mt">
      <section class="card"><h2>Bestellvorschlag (${ordered.length})</h2>${ordered.length ? `<table class="table table-sm"><thead><tr><th>Artikel</th><th class="num">Gezählt</th><th class="num">Nachkaufen</th></tr></thead>
        <tbody>${ordered.map((i) => `<tr data-jump="${i.id}"><td>${esc(i.name)}</td><td class="num">${i.counted_qty === null ? '–' : fmtQty(i.counted_qty)}</td><td class="num"><b>${esc(orderText(i.order.qty, i).main)}</b>${orderText(i.order.qty, i).base ? `<br><small class="muted">${esc(orderText(i.order.qty, i).base)}</small>` : ''}</td></tr>`).join('')}</tbody></table>` : emptyState('Nichts nachzukaufen.', 'check-circle')}</section>
      <section class="card"><h2>Soll/Ist-Differenzen (${diffs.length})</h2>${diffs.length ? `<table class="table table-sm"><thead><tr><th>Artikel</th><th class="num">Soll</th><th class="num">Ist</th><th class="num">Differenz</th></tr></thead>
        <tbody>${diffs.map((i) => `<tr data-jump="${i.id}"><td>${esc(i.name)}</td><td class="num">${fmtQty(i.expected_qty)}</td><td class="num">${fmtQty(i.counted_qty)}</td><td class="num ${i.difference < 0 ? 'text-red' : 'text-green'}">${i.difference > 0 ? '+' : ''}${fmtQty(i.difference)}</td></tr>`).join('')}</tbody></table>
        <p class="muted small">Soll = letzter bekannter Bestand beim Start der Zählung. Verbrauch seit der letzten Zählung erscheint als negative Differenz.</p>` : emptyState('Keine Differenzen zum letzten bekannten Bestand.', 'check-circle')}</section>
    </div>`;
  }

  function draw() {
    if (!cur && !summary) { const f = firstOpen(); if (f && c.status === 'open') { cur = f; entry = ''; } else summary = true; }
    el.innerHTML = `${header()}<div class="count-layout ${showList ? 'with-list' : ''}"><div class="count-main">${summary || !cur ? summaryView() : itemCard(cur)}</div>${showList ? countList() : ''}</div>`;
    bind();
    const inp = el.querySelector('#cnt');
    if (inp && !coarse) { inp.focus(); inp.select(); }
    el.querySelector('.cl-row.cur')?.scrollIntoView({ block: 'nearest' });
  }

  function refreshResult() {
    // nur Ergebnisbereich + Weiter-Button aktualisieren (Eingabefeld behält Fokus)
    const tmp = document.createElement('div');
    tmp.innerHTML = itemCard(cur);
    el.querySelector('.count-result').replaceWith(tmp.querySelector('.count-result'));
    const ph = el.querySelector('#pack-hint'); if (ph) ph.textContent = packText(parseNum(entry), cur);
    const next = el.querySelector('[data-k="next"]');
    const v = parseNum(entry);
    if (next) next.disabled = !(v !== null && !Number.isNaN(v) && v >= 0);
    bindResult();
  }

  let combo = 0; let lastSave = 0;
  function rewardCount(before, wasCounted) {
    const s = c.summary;
    const pct = (x) => Math.floor(((x.counted + x.skipped) / Math.max(1, x.total)) * 100);
    const p0 = pct(before); const p1 = pct(s);
    combo = Date.now() - lastSave < 45000 && !wasCounted ? combo + 1 : 1;
    lastSave = Date.now();
    sound.tick(); haptic(10);
    setTimeout(() => {
      pop(el.querySelector('.count-progress'));
      floatText(el.querySelector('.count-progress'), '+1 ✓');
    }, 30);
    if (p1 >= 100 && p0 < 100) {
      sound.milestone(); haptic([20, 30, 20]); confetti({ amount: 70, duration: 1800 });
      celebrate({ icon: 'check-circle', title: 'Alles gezählt!', text: 'Jetzt nur noch „Fertigstellen“ tippen.' });
    } else {
      const m = MILESTONES.find(([v]) => p0 < v && p1 >= v);
      if (m) { sound.milestone(); haptic([15, 25, 15]); celebrate({ icon: m[1], title: m[2], text: `${s.counted} von ${s.total} Artikeln gezählt`, ms: 2200 }); }
      else if (COMBOS[combo]) celebrate({ icon: 'flame', title: COMBOS[combo], ms: 1800 });
    }
  }

  async function save(body, advance) {
    try {
      const before = c.summary;
      const wasCounted = cur.state === 'counted';
      c = await post(`/api/counts/${id}/items/${cur.id}`, body, { quiet: true });
      if (body.counted_qty !== undefined) rewardCount(before, wasCounted);
      else if (body.skip) sound.soft();
      const updated = c.items.find((x) => x.id === cur.id);
      if (advance) {
        const resume = resumeId ? c.items.find((x) => x.id === resumeId && x.state === 'open') : null;
        select(resume || firstOpen(updated.seq));
      }
      else { cur = updated; draw(); }
    } catch (e) { toast(e.message, 'error'); }
  }

  let askedExtras = false;
  async function addExtras() {
    const sup = c.scope && c.scope.supplier_ids && c.scope.supplier_ids.length === 1 ? c.scope.supplier_ids[0] : null;
    await extraDialog(c.list_id, { supplierId: sup });
    c = await get(`/api/counts/${id}`);
    select(null);
  }

  async function finish() {
    // Vor dem Fertigstellen einmal nach Sonderwünschen fragen
    if (!askedExtras && c.status === 'open' && can('list.create')) {
      askedExtras = true;
      const choice = await new Promise((res) => modal({
        title: 'Noch Sonderwünsche?',
        body: `<p class="confirm-text">Soll noch etwas mit, das nicht in der Liste steht?</p><p class="muted">Z. B. ein neuer Wein zum Probieren, Deko für eine Feier oder ein Wunsch vom Küchenchef.${c.extras.length ? ` Bisher: ${c.extras.map((x) => esc(x.name)).join(', ')}.` : ''}</p>`,
        actions: [{ label: 'Nein, fertigstellen', value: 'no' }, { label: 'Sonderwunsch eintragen', cls: 'btn-primary', value: 'add' }],
        onClose: (v) => res(v),
      }));
      if (choice === null || choice === undefined) { askedExtras = false; return; }
      if (choice === 'add') { await addExtras(); toast('Wenn alles drin ist: „Fertigstellen“ tippen.', 'info'); return; }
    }
    const s = c.summary;
    const rest = s.open + s.skipped;
    if (rest && !(await confirmDialog(`${rest} Artikel wurden nicht gezählt und bleiben „nicht kontrolliert“. Trotzdem fertigstellen?`, { ok: 'Fertigstellen' }))) return;
    try {
      c = await post(`/api/counts/${id}/finish`);
      select(null);
      sound.fanfare(); haptic([30, 50, 30, 50, 60]); confetti();
      const st = countStats(c);
      await celebrate({ icon: 'trophy', big: true, title: c.summary.on_list ? `Einkaufsliste ${c.list_number} ist fertig!` : 'Zählung abgeschlossen – alles da!',
        text: st ? `${st.n} Artikel in ${st.duration} gezählt` : '' , ms: 2800 });
      checkAchievements();
    } catch (e) { toast(e.message, 'error'); }
  }

  function bindResult() {
    const ord = el.querySelector('#ord');
    if (!ord) return;
    const upo = el.querySelector('[data-k="om-single"].on') ? 1 : orderText(1, cur).upo;
    ord.addEventListener('input', () => { const v = parseNum(ord.value); if (v !== null && !Number.isNaN(v) && v >= 0) orderOverride = Math.round(v * upo * 1000) / 1000; else if (ord.value.trim() === '') orderOverride = 0; });
    ord.addEventListener('change', () => { if (cur.state === 'counted' && orderOverride !== null && parseNum(entry) === cur.counted_qty) save({ order_qty: orderOverride }, false); });
  }

  /** Zum Artikel springen; bei Scan merken, wo die normale Reihenfolge weitergeht. */
  function jumpTo(item, fromScan) {
    const keep = resumeId;
    const resume = fromScan && !summary && cur && cur.state === 'open' && cur.id !== item.id ? (keep || cur.id) : keep;
    select(item, { keepResume: true });
    resumeId = fromScan ? resume : null;
    scannedId = fromScan ? item.id : null;
    draw();
    if (fromScan) { sound.pop(); haptic(20); pop(el.querySelector('.count-card')); }
  }

  async function onScan(code) {
    if (c.status !== 'open') { toast('Die Zählung ist bereits abgeschlossen.', 'info'); return; }
    const art = await resolveCode(code, { preferIds: c.items.map((i) => i.article_id) });
    if (!art) return;
    let item = c.items.find((i) => i.article_id === art.id);
    if (!item) {
      if (!(await confirmDialog(`„${art.name}“ ist nicht in dieser Zählung. Jetzt hinzufügen und zählen?`, { ok: 'Hinzufügen' }))) return;
      try { c = await post(`/api/counts/${id}/add-article`, { article_id: art.id }); } catch (e) { toast(e.message, 'error'); return; }
      item = c.items.find((i) => i.id === c.added_item_id);
    }
    jumpTo(item, true);
  }

  function bind() {
    const jq = el.querySelector('#jump-q');
    jq?.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || !jq.value.trim()) return;
      e.preventDefault();
      const q = jq.value.trim(); jq.value = '';
      const hit = c.items.find((i) => matches(`${i.name} ${i.article_no}`, q));
      if (hit) jumpTo(hit, true); else onScan(q);
    });
    el.querySelector('#toggle-list')?.addEventListener('click', () => { showList = !showList; draw(); });
    el.querySelectorAll('[data-jump]').forEach((r) => r.addEventListener('click', () => select(c.items.find((x) => x.id === Number(r.dataset.jump)))));
    el.querySelector('#scan-back')?.addEventListener('click', () => select(c.items.find((x) => x.id === resumeId)));
    el.querySelector('#cont')?.addEventListener('click', () => { const r = c.items.find((i) => i.state !== 'counted'); select(r); });
    el.querySelector('#fin')?.addEventListener('click', finish);
    el.querySelector('#add-extra')?.addEventListener('click', addExtras);
    bindShare(el, { onDone: () => {} });
    const inp = el.querySelector('#cnt');
    if (inp) {
      inp.addEventListener('input', () => { entry = inp.value; orderOverride = null; refreshResult(); });
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); el.querySelector('[data-k="next"]')?.click(); } });
    }
    bindResult();
    el.querySelector('.count-card')?.addEventListener('click', (e) => {
      const pb = e.target.closest('[data-pack]');
      if (pb) {
        const c0 = parseNum(entry);
        entry = fmtQty((Number.isNaN(c0) || c0 === null ? 0 : c0) + Number(pb.dataset.pack)); orderOverride = null;
        if (inp) inp.value = entry;
        refreshResult(); return;
      }
      const b = e.target.closest('[data-k]');
      if (!b) return;
      const k = b.dataset.k;
      const setEntry = (v) => { entry = v; orderOverride = null; if (inp) inp.value = v; refreshResult(); };
      const cur0 = parseNum(entry);
      const step = cur.order_step > 0 ? cur.order_step : 1;
      if (/^[0-9]$/.test(k)) setEntry(entry + k);
      else if (k === ',') { if (!entry.includes(',')) setEntry((entry || '0') + ','); }
      else if (k === 'back') setEntry(entry.slice(0, -1));
      else if (k === 'plus') setEntry(fmtQty((Number.isNaN(cur0) || cur0 === null ? 0 : cur0) + 1));
      else if (k === 'minus') setEntry(fmtQty(Math.max(0, (Number.isNaN(cur0) || cur0 === null ? 1 : cur0) - 1)));
      else if (k === 'zero') setEntry('0');
      else if (k === 'same') setEntry(fmtQty(cur.expected_qty));
      else if (k === 'full') setEntry(fmtQty(cur.max_stock));
      else if (k === 'o-' || k === 'o+') {
        const o = el.querySelector('#ord');
        const one = !!el.querySelector('[data-k="om-single"].on');
        const upo = one ? 1 : orderText(1, cur).upo;
        const v = (parseNum(o.value) || 0) * upo;
        const st = one ? 1 : (cur.step > 0 ? cur.step : step);
        orderOverride = Math.max(0, Math.round((v + (k === 'o+' ? st : -st)) * 1000) / 1000);
        refreshResult();
        if (cur.state === 'counted' && parseNum(entry) === cur.counted_qty) save({ order_qty: orderOverride }, false);
      } else if (k === 'om-single' || k === 'om-pack') {
        ordSingle = k === 'om-single';
        if (!ordSingle) { // zurück auf ganze Gebinde: aufrunden
          const o = el.querySelector('#ord'); const q = parseNum(o.value) || 0; const u = orderText(1, cur).upo;
          if (q > 0) orderOverride = Math.ceil(q / u - 1e-9) * u;
        }
        refreshResult();
        if (orderOverride !== null && cur.state === 'counted' && parseNum(entry) === cur.counted_qty) save({ order_qty: orderOverride }, false);
      } else if (k === 'skip') save({ skip: true }, true);
      else if (k === 'prev') {
        const i = c.items.indexOf(cur);
        if (i > 0) select(c.items[i - 1]);
      } else if (k === 'next') {
        const v = parseNum(entry);
        if (v === null || Number.isNaN(v) || v < 0) return;
        const body = { counted_qty: v };
        if (orderOverride !== null) body.order_qty = orderOverride;
        save(body, true);
      }
    });
  }

  const popScan = pushScanHandler(onScan);
  draw();
  return { destroy() { popScan(); } };
}
