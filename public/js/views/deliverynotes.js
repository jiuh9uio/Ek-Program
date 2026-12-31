// Lieferscheine: einfaches Formular, z. B. für Bierfässer – neu erhalten / Leergut zurück. Bucht keinen Bestand.
import { get, post, put, del } from '../api.js';
import { esc, fmtQty, toast, modal, confirmDialog, matches, parseNum, emptyState } from '../ui.js';
import { navigate } from '../app.js';
import { icon } from '../icons.js';

const deDate = (d) => (d ? d.split('-').reverse().join('.') : '–');

export async function render(el, ctx) {
  if (ctx.params[0]) return renderEditor(el, ctx, ctx.params[0] === 'new' ? null : Number(ctx.params[0]));
  return renderOverview(el, ctx);
}

async function renderOverview(el, { can, setActions }) {
  const rows = await get('/api/delivery-notes');
  const mayEdit = can('list.create') || can('goods.receive');
  const a = setActions(mayEdit ? `<button class="btn btn-primary" id="dn-new">${icon('plus')} Neuer Lieferschein</button>` : '');
  a.querySelector('#dn-new')?.addEventListener('click', () => navigate('/delivery/new'));
  el.innerHTML = `
    <p class="muted">Lieferscheine zum Ausdrucken, z. B. für Bierfässer: wie viele neue Fässer gekommen sind und wie viel Leergut zurückging. Der Bestand wird dabei nicht verändert.</p>
    ${rows.length ? `<div class="table-wrap"><table class="table">
      <thead><tr><th>Nr.</th><th>Datum</th><th>Lieferant</th><th class="num">Neu erhalten</th><th class="num">Leergut zurück</th><th>Erstellt von</th></tr></thead>
      <tbody>${rows.map((r) => `<tr class="clickable" data-id="${r.id}"><td><strong>${esc(r.number)}</strong></td><td>${deDate(r.date)}</td><td>${esc(r.supplier_name || '–')}</td>
        <td class="num">${fmtQty(r.qty_in)}</td><td class="num">${fmtQty(r.qty_out)}</td><td><small>${esc(r.created_by_name || '')}</small></td></tr>`).join('')}</tbody></table></div>`
    : emptyState('Noch keine Lieferscheine. Über „Neuer Lieferschein“ anlegen.', 'file')}`;
  el.querySelectorAll('tr[data-id]').forEach((tr) => tr.addEventListener('click', () => navigate(`/delivery/${tr.dataset.id}`)));
}

async function renderEditor(el, { can, setTitle, setActions }, id) {
  const mayEdit = can('list.create') || can('goods.receive');
  const [dn, sups] = await Promise.all([id ? get(`/api/delivery-notes/${id}`) : get('/api/delivery-notes/template'), get('/api/suppliers').catch(() => [])]);
  let articles = null;
  const st = {
    date: dn.date, supplier_id: dn.supplier_id || 0, supplier_name: dn.supplier_name && !dn.supplier_id ? dn.supplier_name : '', note: dn.note || '',
    items: dn.items.map((i) => ({ article_id: i.article_id, name: i.name, unit: i.unit || '', qty_in: i.qty_in, qty_out: i.qty_out })),
  };
  let dirty = false;
  setTitle(id ? `Lieferschein ${dn.number}` : 'Neuer Lieferschein');

  const actions = () => {
    const b = [];
    if (mayEdit) b.push(`<button class="btn btn-primary" data-a="save">${icon('check')} Speichern</button>`);
    if (id) b.push(`<button class="btn" data-a="a4">${icon('printer')} A4 drucken</button>`);
    if (id && can('print')) b.push(`<button class="btn" data-a="bon">${icon('receipt')} Bon</button>`);
    if (id && mayEdit) b.push('<button class="btn btn-danger-ghost" data-a="del">Löschen</button>');
    const a = setActions(b.join(''));
    a.querySelectorAll('[data-a]').forEach((x) => x.addEventListener('click', () => onAction(x.dataset.a)));
  };

  async function save() {
    const body = { ...st, supplier_id: st.supplier_id || null, supplier_name: st.supplier_id ? null : st.supplier_name };
    const r = id ? await put(`/api/delivery-notes/${id}`, body) : await post('/api/delivery-notes', body);
    dirty = false;
    return r;
  }

  async function onAction(a) {
    try {
      if (a === 'save') {
        const r = await save();
        toast(`Lieferschein ${r.number} gespeichert.`, 'success');
        if (!id) navigate(`/delivery/${r.id}`);
      } else if (a === 'a4') {
        if (dirty && mayEdit) await save();
        const w = window.open(`/lieferschein.html#${id}`, '_blank', 'width=900,height=1000');
        if (!w) toast('Das Druckfenster wurde blockiert – bitte Pop-ups für EK-Service erlauben.', 'error');
      } else if (a === 'bon') {
        if (dirty && mayEdit) await save();
        bonDialog(id);
      } else if (a === 'del') {
        if (await confirmDialog(`Lieferschein ${dn.number} wirklich löschen?`, { danger: true, ok: 'Löschen' })) { await del(`/api/delivery-notes/${id}`); toast('Gelöscht.', 'success'); navigate('/delivery'); }
      }
    } catch (e) { toast(e.message, 'error'); }
  }

  const ro = mayEdit ? '' : 'disabled';
  function draw() {
    actions();
    const t = st.items.reduce((s, i) => ({ qin: s.qin + (Number(i.qty_in) || 0), qout: s.qout + (Number(i.qty_out) || 0) }), { qin: 0, qout: 0 });
    el.innerHTML = `
      <a href="#/delivery" class="back">← Alle Lieferscheine</a>
      <div class="card dn-head">
        <label class="field"><span>Datum</span><input type="date" id="dn-date" value="${esc(st.date)}" ${ro}></label>
        <label class="field"><span>Lieferant</span><select id="dn-sup" ${ro}><option value="0">– anderer / keiner –</option>
          ${sups.filter((s) => s.active || s.id === st.supplier_id).map((s) => `<option value="${s.id}" ${s.id === st.supplier_id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
        ${st.supplier_id ? '' : `<label class="field"><span>Name (frei)</span><input id="dn-supname" value="${esc(st.supplier_name)}" placeholder="z. B. Brauerei …" ${ro}></label>`}
        <label class="field dn-note"><span>Hinweis</span><input id="dn-note" value="${esc(st.note)}" placeholder="optional" ${ro}></label>
      </div>
      <div class="table-wrap"><table class="table dn-table">
        <thead><tr><th>Position</th><th>Einheit</th><th class="num">Neu erhalten</th><th class="num">Leergut zurück</th><th></th></tr></thead>
        <tbody>${st.items.length ? st.items.map((i, n) => `<tr data-n="${n}">
          <td><input data-f="name" value="${esc(i.name)}" placeholder="Bezeichnung" ${ro}>${i.article_id ? '<small class="muted">aus Artikeln</small>' : '<small class="muted">eigener Posten</small>'}</td>
          <td><input data-f="unit" class="dn-unit" value="${esc(i.unit)}" placeholder="z. B. Fass" ${ro}></td>
          <td class="num">${stepper('qty_in', i.qty_in)}</td>
          <td class="num">${stepper('qty_out', i.qty_out)}</td>
          <td>${mayEdit ? `<button class="btn-icon danger" data-del="${n}" aria-label="Position entfernen">${icon('trash')}</button>` : ''}</td></tr>`).join('')
    : `<tr><td colspan="5" class="muted">Noch keine Positionen – Artikel oder eigenen Posten hinzufügen.</td></tr>`}</tbody>
        <tfoot><tr class="total-row"><td colspan="2" class="num">Summe</td><td class="num" id="sum-in">${fmtQty(t.qin)}</td><td class="num" id="sum-out">${fmtQty(t.qout)}</td><td></td></tr></tfoot>
      </table></div>
      ${mayEdit ? `<div class="btn-row mt"><button class="btn" id="add-art">${icon('package')} Artikel hinzufügen</button><button class="btn" id="add-free">${icon('plus')} Eigener Posten</button></div>` : ''}`;
    bind();
  }
  const stepper = (f, v) => (mayEdit
    ? `<div class="stepper stepper-sm"><button type="button" data-step="${f}" data-d="-1">−</button><input data-f="${f}" inputmode="decimal" value="${fmtQty(v)}"><button type="button" data-step="${f}" data-d="1">+</button></div>`
    : `<strong>${fmtQty(v)}</strong>`);
  const updateSums = () => {
    const t = st.items.reduce((s, i) => ({ qin: s.qin + (Number(i.qty_in) || 0), qout: s.qout + (Number(i.qty_out) || 0) }), { qin: 0, qout: 0 });
    el.querySelector('#sum-in').textContent = fmtQty(t.qin); el.querySelector('#sum-out').textContent = fmtQty(t.qout);
  };

  function bind() {
    const set = (k, v) => { st[k] = v; dirty = true; };
    el.querySelector('#dn-date')?.addEventListener('change', (e) => set('date', e.target.value));
    el.querySelector('#dn-sup')?.addEventListener('change', (e) => { set('supplier_id', Number(e.target.value) || 0); draw(); });
    el.querySelector('#dn-supname')?.addEventListener('input', (e) => set('supplier_name', e.target.value));
    el.querySelector('#dn-note')?.addEventListener('input', (e) => set('note', e.target.value));
    el.querySelectorAll('tr[data-n] input[data-f]').forEach((inp) => inp.addEventListener('input', () => {
      const it = st.items[Number(inp.closest('tr').dataset.n)];
      const f = inp.dataset.f;
      if (f === 'qty_in' || f === 'qty_out') {
        const v = inp.value.trim() === '' ? 0 : parseNum(inp.value);
        inp.classList.toggle('invalid', !(v >= 0));
        if (v >= 0) it[f] = v;
        updateSums();
      } else it[f] = inp.value;
      dirty = true;
    }));
    el.querySelectorAll('[data-step]').forEach((b) => b.addEventListener('click', () => {
      const tr = b.closest('tr'); const it = st.items[Number(tr.dataset.n)];
      const f = b.dataset.step;
      it[f] = Math.max(0, Math.round(((Number(it[f]) || 0) + Number(b.dataset.d)) * 1000) / 1000);
      tr.querySelector(`input[data-f="${f}"]`).value = fmtQty(it[f]);
      dirty = true; updateSums();
    }));
    el.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => { st.items.splice(Number(b.dataset.del), 1); dirty = true; draw(); }));
    el.querySelector('#add-free')?.addEventListener('click', () => {
      st.items.push({ article_id: null, name: '', unit: 'Fass', qty_in: 0, qty_out: 0 }); dirty = true; draw();
      el.querySelector(`tr[data-n="${st.items.length - 1}"] input[data-f="name"]`)?.focus();
    });
    el.querySelector('#add-art')?.addEventListener('click', pickArticle);
  }

  async function pickArticle() {
    if (!articles) {
      try { articles = (await get('/api/articles')).filter((x) => x.active); } catch (e) { toast(e.message, 'error'); return; }
    }
    const isKeg = (x) => x.order_unit_name === 'Fass' || x.unit_name === 'Fass' || /fass|keg/i.test(x.name || '');
    const sorted = [...articles].sort((x, y) => (isKeg(y) - isKeg(x)) || x.name.localeCompare(y.name, 'de'));
    const m = modal({
      title: 'Artikel hinzufügen',
      body: '<input type="search" id="pk-q" class="search" placeholder="Suchen, z. B. Pils" autocomplete="off"><div id="pk-list" class="pick-list mt"></div>',
      actions: [{ label: 'Fertig' }],
    });
    const q = m.body.querySelector('#pk-q'); const box = m.body.querySelector('#pk-list');
    const drawList = () => {
      const found = sorted.filter((x) => !q.value || matches(`${x.name} ${x.article_no || ''}`, q.value)).slice(0, 60);
      box.innerHTML = found.length ? found.map((x) => `<button type="button" class="pick-row" data-id="${x.id}"><div><strong>${esc(x.name)}</strong>${isKeg(x) ? ' <span class="pill">Fass</span>' : ''}<br><small class="muted">${esc([x.article_no, x.pack_size].filter(Boolean).join(' · '))}</small></div>${icon('plus')}</button>`).join('') : '<p class="muted">Nichts gefunden.</p>';
      box.querySelectorAll('[data-id]').forEach((b) => b.addEventListener('click', () => {
        const x = articles.find((y) => y.id === Number(b.dataset.id));
        const name = x.pack_size && !x.name.includes(x.pack_size) ? `${x.name} ${x.pack_size}` : x.name;
        st.items.push({ article_id: x.id, name, unit: isKeg(x) ? 'Fass' : (x.unit_name || ''), qty_in: 0, qty_out: 0 });
        dirty = true; draw();
        toast(`${x.name} hinzugefügt.`, 'success', 1500);
      }));
    };
    q.addEventListener('input', drawList); drawList(); q.focus();
  }

  draw();
  return { destroy() { /* nichts zu tun */ } };
}

async function bonDialog(id) {
  let printers = [];
  try { printers = (await get('/api/printers')).filter((p) => p.active); } catch (e) { toast(e.message, 'error'); return; }
  if (!printers.length) { toast('Kein Bondrucker eingerichtet (unter „Drucker“ anlegen).', 'error'); return; }
  modal({
    title: 'Lieferschein als Bon drucken',
    body: `<label class="field"><span>Drucker</span><select id="bon-p">${printers.map((p) => `<option value="${p.id}" ${p.is_default ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>`,
    actions: [{ label: 'Abbrechen' }, {
      label: 'Drucken', cls: 'btn-primary', icon: 'printer', onClick: async (m) => {
        const r = await post(`/api/delivery-notes/${id}/print`, { printer_id: Number(m.body.querySelector('#bon-p').value) });
        if (r.status === 'ok') toast('Bon gedruckt.', 'success'); else toast(`Druckfehler: ${r.error}`, 'error', 7000);
      },
    }],
  });
}
