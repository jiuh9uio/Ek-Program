// Bandetiketten mit QR-Code für Brother P-touch (z. B. PT-E560BT): Vorschau, Drucker, Bandbreite, Probedruck.
import { get, post } from '../api.js';
import { esc, modal, toast } from '../ui.js';
import { tapeLabelHtml, autoLength, loginLabels, TAPE_CSS, TAPES, DEFAULT_TAPE } from '../tapelabel.js';

const KEY = 'ek.ptouch';
const load = () => { try { return { tape: DEFAULT_TAPE, len: 0, printer: '', flip: false, mm: true, area: true, edge: 'normal', ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { tape: DEFAULT_TAPE, len: 0, printer: '', flip: false, mm: true, area: true, edge: 'normal' }; } };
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

/** Dialog öffnen; ids = Artikel-IDs. Mit login = { url, addr, device_name, peer_set } stattdessen Login-Codes für den Handy-Zugang. */
export async function ptouchDialog(ids, { title = 'Etiketten drucken – Brother P-touch', login = null } = {}) {
  if (!login && !ids.length) return toast('Keine Artikel ausgewählt.', 'info');
  ensureCss();
  let data;
  let locations = [];
  let peer = null; let peerErr = ''; let who = 'self';
  let names = ['', ''];
  const mkLogin = (n, t) => (who === 'peer' ? loginLabels(peer.url, n, t)
    : who === 'both' ? loginLabels(login.url, n, t, { url2: peer.url, names })
      : loginLabels(login.url, n, t));
  if (login) {
    locations = await get('/api/locations').catch(() => []);
    if (login.peer_set) {
      try { peer = await get('/api/mobile/admin/peer'); who = 'both'; } catch (e) { peerErr = e.message; }
    }
    // Namen auf dem Etikett (z. B. „Tablet“, „Kasse“) – statt der Windows-Namen wie DESKTOP-QS29E5K
    let kept = {};
    try { kept = JSON.parse(localStorage.getItem('ek.loginNames') || '{}'); } catch { kept = {}; }
    names = [kept.self || login.device_name || 'dieses Gerät', (peer && (kept[peer.url] || peer.name)) || 'anderes Gerät'];
    data = mkLogin(1, []);
  } else {
    try { data = await post('/api/labels/data', { article_ids: ids }); } catch (e) { return toast(e.message, 'error'); }
  }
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
        ${login && login.peer_set ? `<div class="field" style="grid-column:1/-1"><span>Für welches Gerät?</span><div class="seg" id="who">
          <button type="button" data-who="self" class="${who === 'self' ? 'on' : ''}">Nur ${esc(login.device_name || 'dieses Gerät')}</button>
          <button type="button" data-who="peer" ${peer ? '' : 'disabled'}>Nur ${esc(peer ? peer.name : 'anderes Gerät')}</button>
          <button type="button" data-who="both" class="${who === 'both' ? 'on' : ''}" ${peer ? '' : 'disabled'}>Beide (2 QR-Codes)</button></div>
          <div class="form-2col form-grid" id="names" style="margin-top:8px;${who === 'both' ? '' : 'display:none'}">
            <label class="field"><span>Name links auf dem Etikett</span><input name="n1" maxlength="20" value="${esc(names[0])}"></label>
            <label class="field"><span>Name rechts auf dem Etikett</span><input name="n2" maxlength="20" value="${esc(names[1])}"></label></div>
          ${peerErr ? `<p class="muted small">Das andere Gerät ist gerade nicht erreichbar: ${esc(peerErr)}</p>` : '<p class="muted small">Mit „Beide“ hat jedes Etikett zwei QR-Codes. Das Handy scannt den Code des Geräts, das gerade an ist. Der Einkauf landet auf diesem Gerät. Kurze Namen wie „Tablet“ und „Kasse“ passen am besten.</p>'}</div>` : ''}
        ${login ? `<label class="field"><span>Wie viele Login-Codes?</span><input name="count" type="number" min="1" max="50" inputmode="numeric" value="1"></label>
        <div class="field" style="grid-column:1/-1"><span>Beschriftung je Etikett (freiwillig, eine Zeile = ein Etikett, z. B. „Regal Bar“)</span>
          <textarea name="texts" rows="4" placeholder="leer lassen = alle Etiketten „Einkauf per Handy“"></textarea>
          ${locations.length ? '<button type="button" class="btn btn-sm" id="locs">Lagerorte übernehmen (ein Etikett je Regal)</button>' : ''}</div>`
    : `<label class="field"><span>Exemplare je Artikel</span><input name="copies" inputmode="numeric" value="1"></label>
        <div class="field"><span>Auf dem Etikett</span>
          <label class="check"><input type="checkbox" name="mm" ${p.mm ? 'checked' : ''}> MIN / MAX hinter dem Artikel</label>
          <label class="check"><input type="checkbox" name="area" ${p.area ? 'checked' : ''}> Bereich (Lagerort) darunter</label></div>`}
        <div class="field"><span>Leerer Rand an den Enden</span><div class="seg" id="edges">
          <button type="button" data-edge="normal" class="${p.edge === 'tight' ? '' : 'on'}">Normal</button>
          <button type="button" data-edge="tight" class="${p.edge === 'tight' ? 'on' : ''}">Knapp (spart Band)</button></div></div>
      </div>
      <details class="art-simple-more"><summary>Am Bandanfang ist trotzdem ein langes leeres Stück?</summary>
        <p class="muted small">Das Stück vor dem <b>ersten</b> Etikett (ca. 2–2,5 cm) schiebt der P-touch selbst vor, weil das Messer ein Stück hinter dem Druckkopf sitzt. Das lässt sich am Gerät nicht abschalten. So bleibt es kurz:</p>
        <ul class="muted small"><li>Mehrere Etiketten <b>in einem Durchgang</b> drucken (alle anhaken, einmal „Drucken“). Dann gibt es den Vorlauf nur einmal.</li>
        <li>In Windows unter <i>Drucker → Brother … → Druckeinstellungen</i> den <b>Kettendruck</b> (Chain Print) einschalten. Dann wird der Vorlauf beim nächsten Druck mitbenutzt. Nach dem letzten Etikett am Gerät „Vorschub &amp; Schnitt“ drücken.</li>
        <li>Hier „Knapp“ wählen. Dann fällt der weiße Rand vor dem QR-Code und hinter dem Text weg.</li></ul></details>
      ${desk && desk.printTape ? `<details class="art-simple-more"><summary>Erweitert (falls das Etikett quer oder abgeschnitten herauskommt)</summary>
        <label class="check"><input type="checkbox" name="flip" ${p.flip ? 'checked' : ''}> Ausrichtung umkehren</label>
        <label class="check"><input type="checkbox" name="dialog"> Windows-Druckdialog anzeigen</label></details>` : ''}
      ${login ? `<p class="muted small">Der QR-Code meldet das Handy beim Einkauf per Handy an (wie der Aushang). Danach wählt man den eigenen Namen. Am besten 18- oder 24-mm-Band nehmen, auf schmalerem Band wird der Code zu klein zum Scannen. „Neuen QR-Code erzeugen“ macht auch diese Etiketten ungültig.</p>` : `<p class="muted small">Der QR-Code enthält den Artikel-Code (z. B. EK000012). Scannen springt beim Zählen und in der Artikelliste direkt zum Artikel. Am besten liest sich 18- oder 24-mm-Band.</p>`}
    </form>`,
    actions: [{ label: 'Abbrechen' },
      { label: 'Probedruck (1 Etikett)', onClick: () => run(true).then(() => false) },
      { label: login ? 'Login-Codes drucken' : `${data.length === 1 ? 'Etikett' : `${data.length} Etiketten`} drucken`, icon: 'printer', cls: 'btn-primary', onClick: () => run(false) }],
  });
  const f = m.body.querySelector('#pt');
  let tape = TAPES[p.tape] ? p.tape : DEFAULT_TAPE;

  let edge = p.edge === 'tight' ? 'tight' : 'normal';
  const opts = () => (login ? { showMinMax: false, showArea: true, tight: edge === 'tight' } : { showMinMax: f.mm.checked, showArea: f.area.checked, tight: edge === 'tight' });
  const texts = () => (login ? f.texts.value.split('\n').map((t) => t.trim()).filter(Boolean) : []);
  const fillLen = () => {
    const sel = f.len.value;
    const auto = autoLength(data, tape, opts());
    const choices = [[0, `Automatisch (${auto} mm)`], ...[20, 25, 30, 40, 50, 60, 70, 80, 100, 120, 150].map((v) => [v, `${v} mm`])];
    f.len.innerHTML = choices.map(([v, l]) => `<option value="${v}" ${String(v) === (sel || String(p.len || 0)) ? 'selected' : ''}>${l}</option>`).join('');
  };
  const curLen = () => Number(f.len.value) || autoLength(data, tape, opts());
  const draw = () => {
    const len = curLen();
    const show = data.slice(0, login && !texts().length ? 1 : 3);
    m.body.querySelector('#prev').innerHTML = show.map((l) => tapeLabelHtml(l, { tape, len, ...opts() })).join('')
      + (data.length > show.length ? `<div class="tape-more">… und ${data.length - show.length} weitere</div>` : '');
  };
  m.body.querySelectorAll('[data-tape]').forEach((b) => b.addEventListener('click', () => {
    tape = Number(b.dataset.tape);
    m.body.querySelectorAll('[data-tape]').forEach((x) => x.classList.toggle('on', x === b));
    fillLen(); draw();
  }));
  m.body.querySelectorAll('[data-edge]').forEach((b) => b.addEventListener('click', () => {
    edge = b.dataset.edge;
    m.body.querySelectorAll('[data-edge]').forEach((x) => x.classList.toggle('on', x === b));
    fillLen(); draw();
  }));
  f.len.addEventListener('change', draw);
  if (login) {
    const sync = () => {
      const t = texts();
      f.count.disabled = t.length > 0;
      if (t.length) f.count.value = String(Math.min(50, t.length));
      data = mkLogin(f.count.value, t);
      fillLen(); draw();
    };
    if (f.n1) {
      const rename = () => {
        names = [f.n1.value.trim() || 'Gerät 1', f.n2.value.trim() || 'Gerät 2'];
        try { localStorage.setItem('ek.loginNames', JSON.stringify({ self: f.n1.value.trim(), [peer ? peer.url : '-']: f.n2.value.trim() })); } catch { /* egal */ }
        sync();
      };
      f.n1.addEventListener('input', rename); f.n2.addEventListener('input', rename);
    }
    m.body.querySelectorAll('[data-who]').forEach((b) => b.addEventListener('click', () => {
      who = b.dataset.who;
      m.body.querySelector('#names').style.display = who === 'both' ? '' : 'none';
      m.body.querySelectorAll('[data-who]').forEach((x) => x.classList.toggle('on', x === b));
      sync();
    }));
    f.count.addEventListener('input', sync);
    f.texts.addEventListener('input', sync);
    m.body.querySelector('#locs')?.addEventListener('click', () => { f.texts.value = locations.map((l) => l.name).join('\n'); sync(); });
  } else [f.mm, f.area].forEach((c) => c.addEventListener('change', () => { fillLen(); draw(); }));
  fillLen(); draw();

  async function run(test) {
    const len = curLen();
    const settings = { ...p, tape, len: Number(f.len.value) || 0, printer: f.printer ? f.printer.value : '', flip: f.flip ? f.flip.checked : false, edge };
    if (!login) Object.assign(settings, { mm: f.mm.checked, area: f.area.checked });
    save(settings);
    let url;
    if (login) {
      const t = test ? texts().slice(0, 1) : texts();
      const n = test ? 1 : Math.max(1, Math.min(50, Number(f.count.value) || 1));
      url = `/labels.html#login=1&addr=${Number(login.addr) || 0}&n=${n}&who=${who}&n1=${encodeURIComponent(names[0])}&n2=${encodeURIComponent(names[1])}&t=${encodeURIComponent(JSON.stringify(t))}&layout=tape&tape=${tape}&len=${len}&edge=${edge}`;
    } else {
      const copies = test ? 1 : Math.max(1, Math.min(20, Number(f.copies.value) || 1));
      const useIds = test ? [data[0].id] : data.map((d) => d.id);
      url = `/labels.html#ids=${useIds.join(',')}&layout=tape&tape=${tape}&len=${len}&copies=${copies}&mm=${f.mm.checked ? 1 : 0}&area=${f.area.checked ? 1 : 0}&edge=${edge}`;
    }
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
