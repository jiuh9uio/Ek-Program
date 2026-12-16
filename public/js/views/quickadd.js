// Artikel schnell anlegen: viele auf einmal – aus dem Katalog ankreuzen oder als Liste eintippen/einfügen.
import { get, post } from '../api.js';
import { esc, modal, toast, parseNum } from '../ui.js';
import { CATALOG, describe, defaultOrder, kegSetup, PORTIONS, defaultPortion, rememberPortion } from '../catalog.js';
import { icon } from '../icons.js';

const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
const byName = new Map(CATALOG.map((e) => [norm(e.name), e]));

/** Katalogeintrag → Artikeldaten (erste Bestelleinheit vorgewählt). */
let portion = defaultPortion();
const fromCatalog = (e) => ({
  name: e.name, manufacturer: e.maker, category: e.category, pack_size: /^\d/.test(e.size) ? e.size : null, unit: e.unit,
  order_unit: defaultOrder(e) ? defaultOrder(e).unit : null, units_per_order: defaultOrder(e) ? defaultOrder(e).per : 1,
  // Fass: gezählt wird in Gläsern (Portionen), bestellt im Fass
  ...(e.keg ? kegSetup(e.keg, portion) : {}),
});

export async function quickAddDialog({ onDone } = {}) {
  const [locations, suppliers, units, existing] = await Promise.all([get('/api/locations'), get('/api/suppliers'), get('/api/units'), get('/api/articles?archived=all')]);
  const have = new Set(existing.filter((a) => !a.archived).map((a) => norm(a.name)));
  const picked = new Set();
  let mode = 'catalog';
  const cats = [...new Set(CATALOG.map((e) => e.category))];

  const m = modal({
    title: 'Artikel schnell anlegen', wide: true,
    body: `<div class="qa">
      <div class="seg qa-mode"><button type="button" data-mode="catalog" class="on">${icon('list')} Aus Katalog ankreuzen</button><button type="button" data-mode="type">${icon('edit')} Eintippen / einfügen</button></div>
      <div class="qa-common form-2col form-grid">
        <label class="field"><span>Bereich (Lagerort) für alle</span><select id="qa-loc"><option value="">– später –</option>${locations.filter((l) => l.active).map((l) => `<option value="${l.id}">${esc(l.name)}</option>`).join('')}</select></label>
        <label class="field"><span>Lieferant für alle</span><select id="qa-sup"><option value="">– später –</option>${suppliers.filter((s) => s.active !== 0).map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></label>
        <label class="field"><span>Fassbier zählen in</span><select id="qa-portion">${PORTIONS.map((p) => `<option value="${p}" ${p === portion ? 'selected' : ''}>${p === 1 ? 'Litern' : `Gläsern à ${String(p).replace('.', ',')} l`}</option>`).join('')}</select></label>
      </div>
      <div id="qa-catalog">
        <div class="qa-filter"><label class="search-box">${icon('search')}<input data-scan-accept id="qa-q" type="search" placeholder="Suchen, z. B. cola, tonic, augustiner …" autocomplete="off"></label>
          <select id="qa-cat"><option value="">Alle Kategorien</option>${cats.map((c) => `<option>${esc(c)}</option>`).join('')}</select></div>
        <div class="qa-list" id="qa-list"></div>
      </div>
      <div id="qa-type" hidden>
        <p class="muted small">Name tippen – Vorschläge aus dem Katalog füllen Einheit und Gebinde aus. <b>Enter</b> springt weiter, am Zeilenende kommt eine neue Zeile.
          Eine Liste aus Excel oder Notizen (ein Artikel pro Zeile, optional mit MIN und MAX daneben) einfach ins erste Namensfeld einfügen.</p>
        <div class="table-wrap"><table class="table qa-grid"><thead><tr><th>Artikel</th><th>Zähleinheit</th><th>Bestellt in</th><th>à</th><th>MIN</th><th>MAX</th><th></th></tr></thead><tbody id="qa-rows"></tbody></table></div>
        <button type="button" class="btn btn-sm" id="qa-add">${icon('plus')} Zeile</button>
        <datalist id="qa-dl">${CATALOG.map((e) => `<option value="${esc(e.name)}">${esc(describe(e))}</option>`).join('')}</datalist>
        <datalist id="qa-units">${units.map((u) => `<option value="${esc(u.name)}">`).join('')}</datalist>
      </div>
    </div>`,
    actions: [{ label: 'Abbrechen' }, { label: 'Anlegen', cls: 'btn-primary', icon: 'check', onClick: () => save() }],
  });
  const B = m.body;
  const saveBtn = m.el.querySelector('.modal-foot .btn-primary');

  // ---------------- Katalog ----------------
  const list = B.querySelector('#qa-list');
  const drawCatalog = () => {
    const words = norm(B.querySelector('#qa-q').value).split(' ').filter(Boolean);
    const cat = B.querySelector('#qa-cat').value;
    const rows = CATALOG.map((e, i) => ({ e, i })).filter(({ e }) => (!cat || e.category === cat) && words.every((w) => norm(`${e.name} ${e.maker} ${e.category}`).includes(w)));
    let html = ''; let last = '';
    for (const { e, i } of rows.slice(0, 400)) {
      if (e.category !== last) { html += `<div class="qa-cat">${esc(e.category)}</div>`; last = e.category; }
      const dup = have.has(norm(e.name));
      html += `<label class="qa-item ${dup ? 'dup' : ''}"><input type="checkbox" data-i="${i}" ${picked.has(i) ? 'checked' : ''} ${dup ? 'disabled' : ''}>
        <span class="grow"><b>${esc(e.name)}</b> <small class="muted">${esc(describe(e))}</small></span>${dup ? '<small class="muted">schon angelegt</small>' : ''}</label>`;
    }
    list.innerHTML = html || '<p class="muted" style="padding:12px">Nichts gefunden – dann unter „Eintippen“ frei anlegen.</p>';
    list.querySelectorAll('[data-i]').forEach((c) => c.addEventListener('change', () => { const i = Number(c.dataset.i); if (c.checked) picked.add(i); else picked.delete(i); count(); }));
  };
  B.querySelector('#qa-portion').addEventListener('change', (e) => {
    portion = Number(e.target.value); rememberPortion(portion);
    // schon ausgefüllte Fass-Zeilen im Tipp-Modus neu berechnen
    tbody.querySelectorAll('tr').forEach((tr) => { const c = tr.dataset.cat && JSON.parse(tr.dataset.cat); if (c && c.order_unit === 'Fass') { tr.querySelector('.qa-unit').value = ''; tr.querySelector('.qa-ou').value = ''; fill(tr); } });
  });
  B.querySelector('#qa-q').addEventListener('input', drawCatalog);
  B.querySelector('#qa-cat').addEventListener('change', drawCatalog);

  // ---------------- Eintippen ----------------
  const tbody = B.querySelector('#qa-rows');
  const rowHtml = (d = {}) => `<tr>
    <td><input data-scan-accept class="qa-name" list="qa-dl" value="${esc(d.name || '')}" placeholder="z. B. Coca-Cola 0,2 l"></td>
    <td><input data-scan-accept class="qa-unit" list="qa-units" value="${esc(d.unit || '')}" placeholder="Stück"></td>
    <td><input data-scan-accept class="qa-ou" list="qa-units" value="${esc(d.order_unit || '')}" placeholder="einzeln"></td>
    <td><input data-scan-accept class="qa-per" inputmode="decimal" value="${d.units_per_order > 1 ? d.units_per_order : ''}" placeholder="–"></td>
    <td><input data-scan-accept class="qa-min" inputmode="decimal" value="${esc(d.min ?? '')}"></td>
    <td><input data-scan-accept class="qa-max" inputmode="decimal" value="${esc(d.max ?? '')}"></td>
    <td><button type="button" class="btn-icon" data-rm aria-label="Zeile entfernen">${icon('x')}</button></td></tr>`;
  const addRow = (d, focus = true) => {
    tbody.insertAdjacentHTML('beforeend', rowHtml(d));
    const tr = tbody.lastElementChild;
    wire(tr);
    if (focus) tr.querySelector('.qa-name').focus();
    count();
    return tr;
  };
  const fill = (tr) => {
    const e = byName.get(norm(tr.querySelector('.qa-name').value));
    if (!e) return;
    const d = fromCatalog(e);
    tr.dataset.cat = JSON.stringify(d);
    if (d.order_unit === 'Fass') { tr.querySelector('.qa-unit').value = d.unit; tr.querySelector('.qa-ou').value = 'Fass'; tr.querySelector('.qa-per').value = String(d.units_per_order).replace('.', ','); }
    if (!tr.querySelector('.qa-unit').value) tr.querySelector('.qa-unit').value = d.unit || '';
    if (!tr.querySelector('.qa-ou').value && d.order_unit) { tr.querySelector('.qa-ou').value = d.order_unit; tr.querySelector('.qa-per').value = d.units_per_order; }
  };
  function wire(tr) {
    const name = tr.querySelector('.qa-name');
    name.addEventListener('change', () => { fill(tr); count(); });
    name.addEventListener('input', () => { if (byName.has(norm(name.value))) fill(tr); count(); });
    // Liste einfügen: eine Zeile je Artikel, Spalten per Tab/Semikolon: Name, MIN, MAX
    name.addEventListener('paste', (ev) => {
      const text = (ev.clipboardData || window.clipboardData).getData('text');
      if (!/\n/.test(text.trim())) return;
      ev.preventDefault();
      const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      let cur = tr;
      lines.forEach((l, k) => {
        const [n, mi, ma] = l.split(/\t|;/).map((x) => x.trim());
        const target = k === 0 ? cur : addRow({}, false);
        target.querySelector('.qa-name').value = n.replace(/^[-*•\d.)\s]+(?=\D)/, '');
        if (mi) target.querySelector('.qa-min').value = mi;
        if (ma) target.querySelector('.qa-max').value = ma;
        fill(target); cur = target;
      });
      addRow({}, true);
    });
    tr.querySelector('[data-rm]').addEventListener('click', () => { tr.remove(); if (!tbody.children.length) addRow({}); count(); });
    tr.querySelectorAll('input').forEach((inp, idx, all) => inp.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Enter') return;
      ev.preventDefault();
      if (idx === 0) fill(tr);
      if (idx < all.length - 1 && !(idx === 0 && ev.ctrlKey)) { all[idx + 1].focus(); all[idx + 1].select && all[idx + 1].select(); return; }
      const next = tr.nextElementSibling;
      if (next) next.querySelector('.qa-name').focus(); else addRow({});
    }));
  }
  B.querySelector('#qa-add').addEventListener('click', () => addRow({}));

  // ---------------- gemeinsam ----------------
  const typed = () => [...tbody.querySelectorAll('tr')].map((tr) => {
    const name = tr.querySelector('.qa-name').value.trim();
    if (!name) return null;
    const cat = tr.dataset.cat ? JSON.parse(tr.dataset.cat) : {};
    const per = parseNum(tr.querySelector('.qa-per').value);
    const ou = tr.querySelector('.qa-ou').value.trim();
    const mi = tr.querySelector('.qa-min').value.trim(); const ma = tr.querySelector('.qa-max').value.trim();
    return {
      ...(cat.name && norm(cat.name) === norm(name) ? cat : {}), name,
      unit: tr.querySelector('.qa-unit').value.trim() || cat.unit || 'Stück',
      unit_plural: cat.unit_plural && tr.querySelector('.qa-unit').value.trim() === cat.unit ? cat.unit_plural : undefined,
      order_unit: ou && per > 1 ? ou : null, units_per_order: ou && per > 1 ? per : 1,
      min_stock: mi === '' ? 0 : parseNum(mi), max_stock: ma === '' ? 0 : parseNum(ma),
    };
  }).filter(Boolean);
  const items = () => (mode === 'catalog' ? [...picked].map((i) => fromCatalog(CATALOG[i])) : typed());
  function count() {
    const n = items().length;
    saveBtn.lastChild.textContent = n ? ` ${n} Artikel anlegen` : ' Anlegen';
    saveBtn.disabled = !n;
  }

  B.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => {
    mode = b.dataset.mode;
    B.querySelectorAll('[data-mode]').forEach((x) => x.classList.toggle('on', x === b));
    B.querySelector('#qa-catalog').hidden = mode !== 'catalog';
    B.querySelector('#qa-type').hidden = mode !== 'type';
    if (mode === 'type' && !tbody.children.length) addRow({}); else if (mode === 'type') tbody.querySelector('.qa-name').focus();
    count();
  }));

  async function save() {
    const list2 = items();
    if (!list2.length) { toast('Noch kein Artikel ausgewählt.', 'info'); return false; }
    const loc = Number(B.querySelector('#qa-loc').value) || null;
    const sup = Number(B.querySelector('#qa-sup').value) || null;
    const r = await post('/api/articles/quick', { items: list2.map((d) => ({ ...d, location_id: loc, supplier_id: sup })) });
    toast(`${r.created.length} Artikel angelegt${r.skipped.length ? ` · ${r.skipped.length} gab es schon` : ''}.`, 'success', 5000);
    if (onDone) onDone(r);
    return true;
  }

  drawCatalog();
  count();
}
