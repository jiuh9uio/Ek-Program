// Einstellungen → Handy-Zugang: QR-Code für Mitarbeiter-Handys, freigegebene Konten, Aushang drucken.
import { get, post, put } from '../api.js';
import { esc, toast, confirmDialog } from '../ui.js';
import { qrSvg } from '../qrcode.js';
import { icon } from '../icons.js';
import { ptouchDialog } from './ptouch.js';

export async function render(el) {
  let s = await get('/api/mobile/admin');
  let urlIdx = 0;

  const draw = () => {
    const url = s.urls[urlIdx] || s.urls[0] || '';
    const sel = s.users.filter((u) => u.selected);
    el.innerHTML = `<div class="grid-2 mobile-admin">
      <section class="card">
        <div class="card-head"><h2>${icon('phone')} Einkauf per Handy</h2>
          <span class="badge ${s.running ? 'st-green' : 'st-grey'}">${s.running ? 'aktiv' : 'aus'}</span></div>
        <label class="check big-check"><input type="checkbox" id="on" ${s.enabled ? 'checked' : ''}> Mitarbeiter dürfen sich mit dem Handy einwählen</label>
        <label class="check"><input type="checkbox" id="mm" ${s.show_minmax ? 'checked' : ''}> Nach dem Scannen MIN, MAX und Bestand anzeigen (mit Vorschlag bis MAX)</label>
        ${s.error ? `<p class="banner-warn">${icon('alert')} ${esc(s.error)}</p>` : ''}
        ${s.enabled && s.running && url ? `
          <div class="mobile-qr">${qrSvg(url, { size: '220px', quiet: 2 })}</div>
          <p class="center muted small">Mit der Handy-Kamera scannen. Das Handy muss im <b>selben WLAN</b> sein wie dieser PC.</p>
          ${s.urls.length > 1 ? `<label class="field"><span>Netzwerk-Adresse (falls der QR-Code nicht klappt, andere wählen)</span>
            <select id="addr">${s.urls.map((u, i) => `<option value="${i}" ${i === urlIdx ? 'selected' : ''}>${esc(s.addresses[i])}</option>`).join('')}</select></label>` : ''}
          <div class="btn-row">
            <button class="btn btn-primary" id="poster">${icon('printer')} Aushang drucken</button>
            <button class="btn" id="ptlogin">${icon('printer')} Login-Codes für P-touch</button>
            <button class="btn" id="reset">${icon('refresh')} Neuen QR-Code erzeugen</button>
          </div>
          <p class="muted small">Tipp: Aushang im Lager aufhängen oder mit „Login-Codes für P-touch“ kleine Etiketten für jedes Regal drucken. Wer den QR-Code hat, kann eines der freigegebenen Konten wählen – „Neuen QR-Code erzeugen“ macht den alten ungültig.</p>`
    : s.enabled && !url && !s.error ? `<p class="banner-warn">${icon('alert')} Dieser PC hat gerade keine WLAN-/Netzwerk-Verbindung.</p>` : ''}
        ${s.enabled ? '' : '<p class="muted">Eingeschaltet erscheint hier ein QR-Code. Mitarbeiter scannen ihn, wählen ihr Konto, scannen die Artikel-Etiketten, geben die Menge ein und schicken den Warenkorb ab. Die Einkaufsliste landet hier unter „Einkaufen“.</p>'}
        ${s.enabled ? `<div class="mobile-steps muted small"><b>Beim ersten Mal auf jedem Handy:</b> Der Browser warnt vor der Verbindung („nicht privat“), weil das Programm sein eigenes Sicherheitszertifikat benutzt.
          Android/Chrome: „Erweitert“ → „Weiter zu … (unsicher)“. iPhone/Safari: „Details einblenden“ → „diese Website besuchen“. Danach die Kamera erlauben – ab dann scannt das Handy live.<br>
          Windows fragt beim ersten Einschalten evtl. nach der Firewall: „Private Netzwerke“ erlauben.</div>` : ''}
      </section>
      <section class="card">
        <div class="card-head"><h2>Konten auf dem Handy</h2><span class="muted small">${sel.length} ausgewählt</span></div>
        <p class="muted small">Nur diese Konten stehen auf dem Handy zur Auswahl. Ein Passwort braucht man dort nicht.</p>
        <div class="user-picks">${s.users.map((u) => `<label class="check"><input type="checkbox" data-u="${u.id}" ${u.selected ? 'checked' : ''}> ${esc(u.display_name)}
          ${u.role === 'admin' ? '<small class="muted">(Administrator)</small>' : ''}</label>`).join('')}</div>
        <form id="add" class="add-staff"><input name="name" placeholder="Name, z. B. Anna" maxlength="80" autocomplete="off"><button class="btn">${icon('plus')} Mitarbeiter hinzufügen</button></form>
      </section>
    </div>`;

    el.querySelector('#on').addEventListener('change', (e) => save({ enabled: e.target.checked }));
    el.querySelector('#mm').addEventListener('change', (e) => save({ show_minmax: e.target.checked }));
    el.querySelectorAll('[data-u]').forEach((c) => c.addEventListener('change', () => save({ user_ids: [...el.querySelectorAll('[data-u]:checked')].map((x) => Number(x.dataset.u)) })));
    el.querySelector('#add').addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = e.target.name.value.trim();
      if (!name) return;
      try { s = await post('/api/mobile/admin/staff', { name }); toast(`${name} angelegt und freigegeben.`, 'success'); draw(); } catch (err) { toast(err.message, 'error'); }
    });
    const addr = el.querySelector('#addr');
    if (addr) addr.addEventListener('change', () => { urlIdx = Number(addr.value); draw(); });
    const reset = el.querySelector('#reset');
    if (reset) reset.addEventListener('click', async () => {
      if (!(await confirmDialog('Neuen QR-Code erzeugen? Der alte Aushang funktioniert danach nicht mehr, angemeldete Handys müssen neu scannen.', { ok: 'Neu erzeugen' }))) return;
      s = await post('/api/mobile/admin/reset-key', {}); toast('Neuer QR-Code erzeugt – Aushang neu drucken.', 'success'); draw();
    });
    const poster = el.querySelector('#poster');
    if (poster) poster.addEventListener('click', () => printPoster(url));
    el.querySelector('#ptlogin')?.addEventListener('click', () => ptouchDialog([], { title: 'Login-Codes drucken – Brother P-touch', login: { url, addr: urlIdx, device_name: s.device_name, peer_set: s.peer_set } }));
  };

  async function save(patch) {
    try { s = await put('/api/mobile/admin', patch); draw(); } catch (e) { toast(e.message, 'error'); draw(); }
  }
  draw();
}

/** A4-Aushang mit großem QR-Code, über ein unsichtbares Druck-Fenster. */
function printPoster(url) {
  const company = document.querySelector('.brand small')?.textContent || '';
  const html = `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Einkauf per Handy</title><style>
    @page { size: A4; margin: 18mm; }
    body { font-family: "Segoe UI", Arial, sans-serif; color: #111; text-align: center; margin: 0; }
    h1 { font-size: 34pt; margin: 6mm 0 2mm; } .co { font-size: 14pt; color: #555; }
    .qr { width: 120mm; height: 120mm; margin: 10mm auto; } .qr svg { width: 100%; height: 100%; }
    ol { text-align: left; display: inline-block; font-size: 15pt; line-height: 1.7; margin: 0; }
    .foot { margin-top: 10mm; font-size: 10pt; color: #666; word-break: break-all; }
  </style></head><body>
    <div class="co">${esc(company)}</div>
    <h1>Einkauf per Handy</h1>
    <div class="qr">${qrSvg(url, { size: '100%', quiet: 2 })}</div>
    <ol><li>QR-Code mit der Handy-Kamera scannen (Handy im WLAN)</li><li>Eigenen Namen antippen</li><li>„Einkauf starten“ – Etiketten am Regal scannen, Menge eingeben</li><li>„Bestätigen“ – fertig</li></ol>
    <div class="foot">${esc(url.replace(/#.*$/, ''))}</div>
  </body></html>`;
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(f);
  f.srcdoc = html;
  f.onload = () => {
    try { f.contentWindow.focus(); f.contentWindow.print(); } catch { toast('Drucken nicht möglich.', 'error'); }
    setTimeout(() => f.remove(), 60000);
  };
}
