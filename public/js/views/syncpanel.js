// Abgleich mit einem anderen EK-Service-Gerät: Stand vergleichen, holen oder rüberschieben.
import { get, put, post } from '../api.js';
import { esc, fmtDateTime, toast, confirmDialog, modal } from '../ui.js';
import { icon } from '../icons.js';
import { ptouchDialog } from './ptouch.js';

export async function mountSync(card, { lanUrls = [], lanMode = 'off', lanIps = [], lanPort = 8080 } = {}) {
  let st = await get('/api/sync');
  let cmp = null; let cmpErr = '';

  const here = lanUrls.length ? lanUrls.map((u) => u.replace(/^https?:\/\//, '')) : lanIps.map((ip) => `${ip}:${lanPort}`);
  const when = (t) => (t ? fmtDateTime(t) : '–');

  function verdict() {
    if (!cmp) return '';
    const h = cmp.here; const t = cmp.there;
    if (cmp.last_at) {
      if (!h.changes_since && !t.changes_since) return '<p class="sync-v ok">Beide Geräte haben denselben Stand.</p>';
      if (h.changes_since && t.changes_since) return `<p class="sync-v warn"><b>Auf beiden Geräten wurde seit dem letzten Abgleich etwas geändert</b> (hier ${h.changes_since}, dort ${t.changes_since}). Welche Richtung du auch nimmst: Die Änderungen auf der überschriebenen Seite gehen verloren. Sie liegen aber in der automatischen Sicherung.</p>`;
      if (h.changes_since) return `<p class="sync-v">Hier hat sich seit dem letzten Abgleich etwas geändert (${h.changes_since}). Am besten jetzt <b>rüberschieben</b>.</p>`;
      return `<p class="sync-v">Auf „${esc(t.name)}“ hat sich seit dem letzten Abgleich etwas geändert (${t.changes_since}). Am besten jetzt <b>holen</b>.</p>`;
    }
    if (!h.articles && t.articles) return '<p class="sync-v">Dieses Gerät ist noch leer – am besten <b>holen</b>.</p>';
    if (h.articles && !t.articles) return '<p class="sync-v">Das andere Gerät ist noch leer – am besten <b>rüberschieben</b>.</p>';
    const newer = (h.last_change || '') > (t.last_change || '') ? 'hier' : 'dort';
    return `<p class="sync-v">Noch nie abgeglichen. Zuletzt geändert wurde <b>${newer}</b>.</p>`;
  }

  function draw() {
    const configured = st.peer_url && st.peer_key_set;
    card.innerHTML = `<div class="card-head"><h2>Abgleich mit anderem Gerät</h2>${st.last_at ? `<span class="badge st-green">zuletzt ${esc(fmtDateTime(st.last_at))} ${st.last_dir === 'pull' ? 'geholt' : 'geschoben'}</span>` : ''}</div>
      <p class="muted small">Zwei EK-Service-Geräte, z. B. der Dell im Lager und der PC im Büro: Auf dem Gerät, an dem du gerade sitzt, holst du den Stand vom anderen oder schiebst deinen rüber. Überschrieben wird immer der <b>komplette</b> Datenstand: Artikel, Listen, Bestände, Benutzer. Vorher legt das Programm automatisch eine Sicherung an. <b>Artikel zusammenführen</b> überschreibt dagegen nichts: Jedes Gerät bekommt nur die Artikel, die ihm fehlen.</p>
      <div class="sync-grid">
        <div>
          <h3>Dieses Gerät</h3>
          <label class="field"><span>Name</span><input id="sy-name" value="${esc(st.name)}" maxlength="60"></label>
          <label class="check"><input type="checkbox" id="sy-en" ${st.enabled ? 'checked' : ''}> <span><b>Abgleich erlauben</b><br><small class="muted">Das andere Gerät darf mit dem Code unten Daten holen und schicken.</small></span></label>
          ${st.enabled ? `<div class="sync-code">
              <div><small class="muted">Adresse</small><code>${here.length ? here.map(esc).join('<br>') : '–'}</code></div>
              <div><small class="muted">Abgleich-Code</small><code id="sy-key">${esc(st.key)}</code></div>
            </div>
            ${lanMode === 'off' ? '<p class="hint small">Diese Adresse funktioniert erst, wenn oben bei „Zugriff aus dem WLAN“ <b>WLAN (https)</b> eingeschaltet ist. Nur das Gerät, das <b>angesprochen</b> wird, braucht das – wer holt oder schiebt, nicht.</p>' : ''}
            <button class="btn btn-sm" id="sy-newkey">Neuen Code erzeugen</button>` : ''}
        </div>
        <div>
          <h3>Anderes Gerät</h3>
          <label class="field"><span>Adresse (steht dort unter „Abgleich mit anderem Gerät“)</span><input id="sy-url" placeholder="192.168.178.20:8080" value="${esc(st.peer_url.replace(/^https:\/\//, ''))}"></label>
          <label class="field"><span>Abgleich-Code von dort</span><input id="sy-pkey" placeholder="${st.peer_key_set ? '••••••• (gespeichert)' : 'Code eintippen'}" autocomplete="off"></label>
          <button class="btn" id="sy-save">Speichern und verbinden</button>
        </div>
      </div>
      ${configured ? `<div class="sync-cmp">${cmpErr ? `<p class="sync-v warn">${esc(cmpErr)}</p>` : cmp ? `
        <table class="table sync-table"><thead><tr><th></th><th>Dieses Gerät<br><small>${esc(cmp.here.name)}</small></th><th>Anderes Gerät<br><small>${esc(cmp.there.name)}</small></th></tr></thead><tbody>
          <tr><td>Zuletzt geändert</td><td>${when(cmp.here.last_change)}</td><td>${when(cmp.there.last_change)}</td></tr>
          ${cmp.last_at ? `<tr><td>Änderungen seit Abgleich</td><td>${cmp.here.changes_since}</td><td>${cmp.there.changes_since}</td></tr>` : ''}
          <tr><td>Artikel</td><td>${cmp.here.articles}</td><td>${cmp.there.articles}</td></tr>
          <tr><td>Einkaufslisten</td><td>${cmp.here.lists}</td><td>${cmp.there.lists}</td></tr>
          <tr><td>Version</td><td>${esc(cmp.here.version)}</td><td>${esc(cmp.there.version)}</td></tr>
        </tbody></table>${verdict()}` : '<p class="muted">Verbinde …</p>'}
        <div class="btn-row sync-btns">
          <button class="btn btn-lg" id="sy-pull" ${cmp ? '' : 'disabled'}>${icon('download')} Von dort holen</button>
          <button class="btn btn-lg" id="sy-push" ${cmp ? '' : 'disabled'}>${icon('upload')} Dorthin schieben</button>
          <button class="btn btn-lg btn-primary" id="sy-merge" ${cmp ? '' : 'disabled'}>${icon('refresh')} Artikel zusammenführen</button>
          <button class="btn btn-sm" id="sy-refresh">${icon('refresh', { size: 15 })} Neu vergleichen</button>
        </div></div>` : ''}`;
    bind();
  }

  async function compare() {
    if (!(st.peer_url && st.peer_key_set)) return;
    cmp = null; cmpErr = ''; draw();
    try { cmp = await get('/api/sync/compare'); } catch (e) { cmpErr = e.message; }
    draw();
  }
  const save = async (data) => { try { st = await put('/api/sync', data); return true; } catch (e) { toast(e.message, 'error'); return false; } };

  function bind() {
    const $ = (q) => card.querySelector(q);
    $('#sy-name').addEventListener('change', (e) => save({ name: e.target.value }).then(() => toast('Name gespeichert.', 'success')));
    $('#sy-en').addEventListener('change', async (e) => { if (await save({ enabled: e.target.checked })) draw(); });
    $('#sy-newkey')?.addEventListener('click', async () => {
      if (!(await confirmDialog('Der alte Code funktioniert danach nicht mehr – auf dem anderen Gerät muss der neue eingetragen werden.', { title: 'Neuen Code erzeugen', ok: 'Neuer Code' }))) return;
      if (await save({ new_key: true })) draw();
    });
    $('#sy-save').addEventListener('click', async () => {
      const data = { peer_url: $('#sy-url').value.trim() };
      const k = $('#sy-pkey').value.trim();
      if (k) data.peer_key = k;
      if (!data.peer_url) return toast('Bitte die Adresse des anderen Geräts eintragen.', 'error');
      if (!k && !st.peer_key_set) return toast('Bitte den Abgleich-Code vom anderen Gerät eintragen.', 'error');
      if (await save(data)) compare();
    });
    $('#sy-refresh')?.addEventListener('click', compare);
    $('#sy-pull')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      if (!(await confirmDialog(`Alle Daten auf DIESEM Gerät werden durch den Stand von „${cmp.there.name}“ ersetzt. Vorher wird hier automatisch gesichert.`, { title: 'Von dort holen', ok: 'Holen und ersetzen', danger: true }))) return;
      await run(btn, '/api/sync/pull', 'Daten geholt. Das Programm lädt neu …', true);
    });
    $('#sy-push')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      if (!(await confirmDialog(`Alle Daten auf „${cmp.there.name}“ werden durch den Stand von diesem Gerät ersetzt. Dort wird vorher automatisch gesichert.`, { title: 'Dorthin schieben', ok: 'Schieben und dort ersetzen', danger: true }))) return;
      await run(btn, '/api/sync/push', 'Daten rübergeschoben.', false);
    });
    $('#sy-merge')?.addEventListener('click', (e) => mergeDialog(e.currentTarget));
  }

  // Artikel beider Geräte zu einem gemeinsamen Bestand zusammenführen – ohne etwas zu überschreiben
  async function mergeDialog(btn) {
    const keep = {}; // Nummer → 'here' | 'there' (wer sie behält), sonst entscheidet das Programm
    const load = () => get(`/api/sync/merge${Object.keys(keep).length ? `?keep=${encodeURIComponent(JSON.stringify(keep))}` : ''}`);
    btn.disabled = true;
    let pv;
    try { pv = await load(); } catch (err) { toast(err.message, 'error'); btn.disabled = false; return; }
    btn.disabled = false;
    const peer = esc(pv.peer_name);
    const names = (list) => (list.length ? `<ul class="merge-list">${list.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : '');
    const nothing = !pv.to_here.length && !pv.to_there.length && !pv.codes_here && !pv.codes_there && !pv.reprint.length;
    const pr = (x) => (x.printed_at ? `<span class="badge st-green">gedruckt ${esc(fmtDateTime(x.printed_at))}</span>` : '<span class="badge">noch nicht gedruckt</span>');
    const why = { gedruckt: 'nur dieses Etikett ist gedruckt', 'älter': 'beide gedruckt – das ältere behält sie', 'keins gedruckt': 'keins gedruckt', gewählt: 'von dir gewählt' };
    const clashHtml = () => {
      const relabel = pv.reprint.filter((r) => r.printed);
      return `<div class="sync-v ${relabel.length ? 'warn' : ''}"><b>Gleiche QR-Nummer, verschiedene Artikel (${pv.clashes.length})</b><br>
        Beide Geräte haben ihre Nummern selbst hochgezählt. Wer die Nummer behält, braucht kein neues Etikett. Das Programm schlägt den Artikel vor, dessen Etikett schon gedruckt ist. Tippe auf die andere Seite, um es umzustellen.
        <table class="table merge-table"><thead><tr><th>Nummer</th><th>Dieses Gerät</th><th>„${peer}“</th></tr></thead><tbody>
        ${pv.clashes.map((c) => {
    const side = (s) => { const x = c[s]; const on = c.keep === s; return `<td><button type="button" class="merge-keep ${on ? 'on' : ''}" data-code="${esc(c.code)}" data-side="${s}">
              <b>${esc(x.name)}</b>${pr(x)}<small>${on ? `✓ behält ${esc(c.code)}` : 'bekommt neue Nummer'}</small></button></td>`; };
    return `<tr><td><code>${esc(c.code)}</code><br><small class="muted">${esc(why[c.why] || '')}</small></td>${side('here')}${side('there')}</tr>`;
  }).join('')}</tbody></table>
        ${relabel.length ? `<p><b>${relabel.length} Etikett${relabel.length === 1 ? '' : 'en'} danach neu drucken und überkleben:</b> ${relabel.map((r) => `${esc(r.name)} (${esc(r.old)} → ${esc(r.code)})`).join(', ')}</p>`
    : '<p><b>Kein Etikett muss überklebt werden.</b></p>'}</div>`;
    };
    const body = () => (nothing
      ? `<p class="sync-v ok">Beide Geräte kennen schon dieselben Artikel (${pv.same}). Es gibt nichts zusammenzuführen.</p>`
      : `<p class="muted small">Artikel werden über den <b>Namen</b> erkannt. Was auf einem Gerät fehlt, wird dort angelegt – vorhandene Artikel werden <b>nicht</b> verändert. Bestände, Einkaufslisten und Bilder bleiben je Gerät. Auf beiden Geräten wird vorher automatisch gesichert.</p>
        <div class="merge-sum">
          <div><b>${pv.to_here.length}</b><span>kommen hierher</span></div>
          <div><b>${pv.to_there.length}</b><span>gehen zu „${peer}“</span></div>
          <div><b>${pv.same}</b><span>auf beiden gleich</span></div>
        </div>
        ${pv.to_here.length ? `<details open><summary>Kommen auf dieses Gerät (${pv.to_here.length})</summary>${names(pv.to_here)}</details>` : ''}
        ${pv.to_there.length ? `<details ${pv.to_here.length ? '' : 'open'}><summary>Gehen zu „${peer}“ (${pv.to_there.length})</summary>${names(pv.to_there)}</details>` : ''}
        ${pv.codes_here || pv.codes_there ? `<p class="small">Gleiche Artikel mit verschiedenen Nummern bekommen die Nummer vom anderen Gerät dazu (${pv.codes_here} hier, ${pv.codes_there} dort). Alle schon gedruckten Etiketten funktionieren dann auf beiden Geräten.</p>` : ''}
        ${pv.clashes.length ? clashHtml() : ''}
        ${pv.doubles.length ? `<div class="sync-v warn"><b>Strichcode doppelt:</b> ${pv.doubles.map((d) => `${esc(d.code)} (${esc(d.name)})`).join(', ')} gehört auf dem anderen Gerät schon zu einem anderen Artikel. Dieser Code wird nicht übernommen – bitte von Hand prüfen.</div>` : ''}`);
    const m = modal({
      title: 'Artikel zusammenführen', wide: true, body: body(),
      actions: nothing ? [{ label: 'Schließen', cls: 'btn-primary' }] : [
        { label: 'Abbrechen' },
        {
          label: 'Jetzt zusammenführen', cls: 'btn-primary', icon: 'refresh',
          onClick: async () => {
            const res = await post('/api/sync/merge', { keep });
            mergeDone(res);
          },
        },
      ],
    });
    const bindKeep = () => m.body.querySelectorAll('.merge-keep').forEach((b) => b.addEventListener('click', async () => {
      if (b.classList.contains('on')) return;
      keep[b.dataset.code.toUpperCase()] = b.dataset.side;
      m.body.querySelectorAll('.merge-keep').forEach((x) => { x.disabled = true; });
      try { pv = await load(); } catch (err) { toast(err.message, 'error'); }
      m.body.innerHTML = body(); bindKeep();
    }));
    bindKeep();
  }

  function mergeDone(res) {
    const skipped = (res.here.skipped || []).length + (res.there.skipped || []).length;
    const reprint = res.reprint_ids || [];
    modal({
      title: 'Zusammengeführt',
      body: `<p class="sync-v ok">${res.here.added} Artikel hierher übernommen, ${res.there.added} zu „${esc(res.peer_name)}“ geschickt.</p>
        ${skipped ? `<p class="small muted">${skipped} Code(s) waren schon vergeben und wurden übersprungen.</p>` : ''}
        ${reprint.length ? `<p><b>Bitte ${reprint.length} Etikett${reprint.length === 1 ? '' : 'en'} neu drucken</b> und die alten im Regal überkleben – deren Nummer gilt nicht mehr. Die neue Nummer gilt auf beiden Geräten, einmal drucken reicht.</p>` : ''}`,
      actions: [
        ...(reprint.length ? [{ label: 'Etiketten neu drucken', icon: 'printer', cls: 'btn-primary', onClick: () => { setTimeout(() => ptouchDialog(reprint, { title: 'Neue Etiketten drucken' }), 0); } }] : []),
        { label: 'Fertig', cls: reprint.length ? '' : 'btn-primary' },
      ],
    });
    compare();
  }
  async function run(btn, url, msg, reload) {
    card.querySelectorAll('.sync-btns button').forEach((b) => { b.disabled = true; });
    btn.innerHTML = `${icon('refresh')} Läuft …`;
    try {
      await post(url, {});
      toast(msg, 'success');
      if (reload) { setTimeout(() => location.reload(), 900); return; }
      st = await get('/api/sync'); await compare();
    } catch (err) { toast(err.message, 'error'); draw(); }
  }

  draw();
  compare();
}
