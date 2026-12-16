// Abgleich mit einem anderen EK-Service-Gerät: Stand vergleichen, holen oder rüberschieben.
import { get, put, post } from '../api.js';
import { esc, fmtDateTime, toast, confirmDialog } from '../ui.js';
import { icon } from '../icons.js';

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
      <p class="muted small">Zwei EK-Service-Geräte, z. B. der Dell im Lager und der PC im Büro: Auf dem Gerät, an dem du gerade sitzt, holst du den Stand vom anderen oder schiebst deinen rüber. Überschrieben wird immer der <b>komplette</b> Datenstand: Artikel, Listen, Bestände, Benutzer. Vorher legt das Programm automatisch eine Sicherung an.</p>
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
