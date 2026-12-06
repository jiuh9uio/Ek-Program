// Bandetiketten mit QR-Code für Brother P-touch (z. B. PT-E560BT): Vorschau, Drucker, Bandbreite, Probedruck.
import { post } from '../api.js';
import { esc, modal, toast } from '../ui.js';
import { tapeLabelHtml, autoLength, TAPE_CSS, TAPES, DEFAULT_TAPE } from '../tapelabel.js';

const KEY = 'ek.ptouch';
const load = () => { try { return { tape: DEFAULT_TAPE, len: 0, printer: '', flip: false, mm: true, area: true, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { tape: DEFAULT_TAPE, len: 0, printer: '', flip: false, mm: true, area: true }; } };
const save = (p) => { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* egal */ } };
const desk = window.ekDesktop;
const isBrother = (p) => /brother|p-?touch|\bpt-?[a-z]?\d/i.test(`${p.name} ${p.label}`);

function ensureCss() {
  if (document.getElementById('tape-css')) return;
  const st = document.createElement('style');
  st.id = 'tape-css';
  st.textContent = `${TAPE_CSS}
    .tape-prev { display: grid; gap: 10px; justify-items: center; padding: 14px; background: #e5e7eb; border-radius: 12px; overflow: auto; }
    .tape-prev .tape { zoom: 1.7; box-shadow: 0 2px 8px rgba(0,0,0,.18); border-radius: 1mm; }
    .tape-more { color: #475569; font-size: .9rem; }`;
  document.head.appendChild(st);
}

/** Dialog öffnen; ids = Artikel-IDs. */
export async function ptouchDialog(ids, { title = 'Etiketten drucken – Brother P-touch' } = {}) {
  if (!ids.length) return toast('Keine Artikel ausgewählt.', 'info');
  ensureCss();
  let data;
  try { data = await post('/api/labels/data', { article_ids: ids }); } catch (e) { return toast(e.message, 'error'); }
  const p = load();
  let printers = [];
  if (desk && desk.printers) printers = await desk.printers();
  const brother = printers.find(isBrother);
  const chosen = printers.find((x) => x.name === p.printer) || brother || printers.find((x) => x.isDefault) || printers[0];

  const m = modal({
    title, wide: true,
    body: `<form id="pt" class="form-grid">
      <div class="tape-prev" id="prev"></div>
      ${desk && desk.printTape && printers.length ? `<label class="field"><span>Drucker</span><select name="printer">${printers.map((x) => `<option value="${esc(x.name)}" ${chosen && x.name === chosen.name ? 'selected' : ''}>${esc(x.label)}${isBrother(x) ? ' ✓' : ''}</option>`).join('')}</select></label>` : ''}
      ${desk && desk.printTape ? `${brother ? '' : '<p class="banner-warn" style="padding:8px 12px;border-radius:8px">Kein Brother-Drucker gefunden. Den P-touch per USB-Kabel anschließen und den Windows-Treiber von Brother installieren (support.brother.com → Modell eingeben → Downloads → „Druckertreiber“). Danach erscheint er hier.</p>'}` : ''}
      <div class="form-2col form-grid">
        <div class="field"><span>Bandbreite (steht auf der Bandkassette)</span><div class="seg" id="tapes">${Object.keys(TAPES).map((t) => `<button type="button" data-tape="${t}" class="${Number(t) === p.tape ? 'on' : ''}">${t} mm</button>`).join('')}</div></div>
        <label class="field"><span>Etikettenlänge</span><select name="len"></select></label>
        <label class="field"><span>Exemplare je Artikel</span><input name="copies" inputmode="numeric" value="1"></label>
        <div class="field"><span>Auf dem Etikett</span>
          <label class="check"><input type="checkbox" name="mm" ${p.mm ? 'checked' : ''}> MIN / MAX hinter dem Artikel</label>
          <label class="check"><input type="checkbox" name="area" ${p.area ? 'checked' : ''}> Bereich (Lagerort) darunter</label></div>
      </div>
      ${desk && desk.printTape ? `<details class="art-simple-more"><summary>Erweitert (falls das Etikett quer oder abgeschnitten herauskommt)</summary>
        <label class="check"><input type="checkbox" name="flip" ${p.flip ? 'checked' : ''}> Ausrichtung umkehren</label>
        <label class="check"><input type="checkbox" name="dialog"> Windows-Druckdialog anzeigen</label></details>` : ''}
      <p class="muted small">Der QR-Code enthält den Artikel-Code (z. B. EK000012). Scannen springt beim Zählen und in der Artikelliste direkt zum Artikel. Am besten liest sich 18- oder 24-mm-Band.</p>
    </form>`,
    actions: [{ label: 'Abbrechen' },
      { label: 'Probedruck (1 Etikett)', onClick: () => run(true).then(() => false) },
      { label: `${data.length === 1 ? 'Etikett' : `${data.length} Etiketten`} drucken`, icon: 'printer', cls: 'btn-primary', onClick: () => run(false) }],
  });
  const f = m.body.querySelector('#pt');
  let tape = TAPES[p.tape] ? p.tape : DEFAULT_TAPE;

  const opts = () => ({ showMinMax: f.mm.checked, showArea: f.area.checked });
  const fillLen = () => {
    const sel = f.len.value;
    const auto = autoLength(data, tape, opts());
    const choices = [[0, `Automatisch (${auto} mm)`], ...[30, 40, 50, 60, 70, 80, 100].map((v) => [v, `${v} mm`])];
    f.len.innerHTML = choices.map(([v, l]) => `<option value="${v}" ${String(v) === (sel || String(p.len || 0)) ? 'selected' : ''}>${l}</option>`).join('');
  };
  const curLen = () => Number(f.len.value) || autoLength(data, tape, opts());
  const draw = () => {
    const len = curLen();
    const show = data.slice(0, 3);
    m.body.querySelector('#prev').innerHTML = show.map((l) => tapeLabelHtml(l, { tape, len, ...opts() })).join('')
      + (data.length > show.length ? `<div class="tape-more">… und ${data.length - show.length} weitere</div>` : '');
  };
  m.body.querySelectorAll('[data-tape]').forEach((b) => b.addEventListener('click', () => {
    tape = Number(b.dataset.tape);
    m.body.querySelectorAll('[data-tape]').forEach((x) => x.classList.toggle('on', x === b));
    fillLen(); draw();
  }));
  f.len.addEventListener('change', draw);
  [f.mm, f.area].forEach((c) => c.addEventListener('change', () => { fillLen(); draw(); }));
  fillLen(); draw();

  async function run(test) {
    const len = curLen();
    const copies = test ? 1 : Math.max(1, Math.min(20, Number(f.copies.value) || 1));
    const useIds = test ? [data[0].id] : data.map((d) => d.id);
    const settings = { tape, len: Number(f.len.value) || 0, printer: f.printer ? f.printer.value : '', flip: f.flip ? f.flip.checked : false, mm: f.mm.checked, area: f.area.checked };
    save(settings);
    const url = `/labels.html#ids=${useIds.join(',')}&layout=tape&tape=${tape}&len=${len}&copies=${copies}&mm=${f.mm.checked ? 1 : 0}&area=${f.area.checked ? 1 : 0}`;
    if (!(desk && desk.printTape)) { // Browser: Druckfenster mit Dialog
      const w = window.open(url, '_blank', 'width=700,height=600');
      if (!w) toast('Das Druckfenster wurde blockiert – bitte Pop-ups erlauben.', 'error');
      return;
    }
    if (!settings.printer) throw new Error('Bitte einen Drucker wählen.');
    toast(test ? 'Probedruck wird gesendet …' : 'Etiketten werden gedruckt …', 'info');
    const r = await desk.printTape({ url, tape, len, printer: settings.printer, flip: settings.flip, dialog: f.dialog && f.dialog.checked });
    if (!r.ok) throw new Error(r.error || 'Druck fehlgeschlagen.');
    toast(test ? 'Probedruck gesendet. Passt alles? Dann „Drucken“.' : `${r.count} Etikett${r.count === 1 ? '' : 'en'} an ${settings.printer} gesendet.`, 'success', 6000);
  }
}
