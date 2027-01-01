// Assistent "Neue Einkaufsliste": geführte Bestandszählung (empfohlen), Empfehlungen oder leere Liste.
import { get, post, del } from '../api.js';
import { esc, modal, toast, promptDialog, confirmDialog } from '../ui.js';
import { navigate, can } from '../app.js';
import { icon } from '../icons.js';

/** Feste Runde starten (Zählung mit gespeicherter Auswahl). */
export async function startRound(r) {
  try {
    const c = await post(`/api/rounds/${r.id}/start`);
    toast(`${r.name}: ${c.items.length} Artikel durchgehen.`, 'success');
    navigate(`/count/${c.id}`);
  } catch (e) { toast(e.message, 'error'); }
}

export async function newListWizard() {
  const counting = can('stock.count') && can('list.create');
  let locs = []; let cats = []; let sups = []; let rounds = [];
  if (counting) [locs, cats, sups, rounds] = await Promise.all([get('/api/locations'), get('/api/categories'), get('/api/suppliers'), get('/api/rounds').catch(() => [])]);
  sups = sups.filter((s) => s.active && s.article_count > 0);
  const chips = (rows, name) => rows.filter((r) => r.active && r.article_count > 0).map((r) => `<label class="chip-check"><input type="checkbox" name="${name}" value="${r.id}" checked><span>${esc(r.name)} <small>${r.article_count}</small></span></label>`).join('');

  const m = modal({
    title: 'Einkauf starten', wide: true,
    body: `<form id="wf" class="form-grid">
      ${can('list.create') ? `<button type="button" class="phone-start" id="phone-start">${icon('phone', { size: 28 })}<span><strong>Mit dem Handy scannen</strong><small>QR-Code am PC scannen, dann rumgehen und die Etiketten scannen – alles landet hier auf der Liste.</small></span></button>` : ''}
      ${counting && rounds.length ? `<div class="field"><span>Deine Einkaufsrunden – antippen und los</span><div class="round-tiles">${rounds.map((r) => `<span class="round-tile"><button type="button" class="round-btn" data-round="${r.id}">${icon('play', { size: 14 })} ${esc(r.name)}</button><button type="button" class="round-del" data-del-round="${r.id}" title="Runde löschen" aria-label="Runde löschen">${icon('x', { size: 14 })}</button></span>`).join('')}</div></div>
        <p class="muted small">… oder neu auswählen:</p>` : ''}
      ${counting ? `<div class="field"><span>Wo kaufst du ein?</span><div class="sup-tiles">
          <label class="sup-tile"><input type="radio" name="sup" value="" checked><span><strong>Überall</strong><small>alle Artikel</small></span></label>
          ${sups.map((s) => `<label class="sup-tile"><input type="radio" name="sup" value="${s.id}"><span><strong>${esc(s.name)}</strong><small>${s.article_count} Artikel</small></span></label>`).join('')}
        </div></div>
        <p class="muted small">Du wirst Artikel für Artikel gefragt, wie viel noch da ist. Was fehlt, kommt automatisch auf die Liste.</p>` : ''}
      <details class="art-simple-more" ${counting ? '' : 'open'}><summary>Weitere Optionen</summary>
        <div class="wiz-options">
          ${counting ? `<label class="wiz-opt"><input type="radio" name="mode" value="count" checked><span><strong>Mit Bestandszählung <em>empfohlen</em></strong></span></label>` : ''}
          <label class="wiz-opt"><input type="radio" name="mode" value="rec" ${counting ? '' : 'checked'}><span><strong>Ohne Zählen</strong><small>Alles übernehmen, was laut letztem Bestand knapp ist.</small></span></label>
          <label class="wiz-opt"><input type="radio" name="mode" value="empty"><span><strong>Leere Liste</strong><small>Artikel selbst hinzufügen.</small></span></label>
        </div>
        <label class="field"><span>Bezeichnung (optional)</span><input name="title" placeholder="z. B. Wocheneinkauf"></label>
        ${counting ? `<div class="count-opts">
          <div class="loc-cat">
          <p class="muted small">Optional – nichts ändern heißt: alles. Bei gewähltem Lieferanten werden einfach alle seine Artikel durchgegangen.</p>
          <div class="field"><span>Nur bestimmte Lagerorte? <button type="button" class="link-btn" data-all="loc">alle/keine</button></span><div class="chip-checks">${chips(locs, 'loc')}</div></div>
          <div class="field"><span>Nur bestimmte Kategorien? <button type="button" class="link-btn" data-all="cat">alle/keine</button></span><div class="chip-checks">${chips(cats, 'cat')}</div></div>
          </div>
          <label class="check"><input type="checkbox" name="only_due"> Nur fällige Artikel (nicht aktuell gezählt oder knapp)</label>
          <label class="check"><input type="checkbox" name="only_minmax"> Nur Artikel mit hinterlegtem MIN/MAX</label>
          <button type="button" class="btn" id="save-round">${icon('star')} Diese Auswahl als feste Runde speichern</button>
        </div>` : ''}
      </details>
    </form>`,
    actions: [{ label: 'Abbrechen' }, {
      label: 'Los geht’s', cls: 'btn-primary btn-lg', onClick: async (mm) => {
        const mode = mm.body.querySelector('input[name=mode]:checked').value;
        const f = mm.body.querySelector('#wf');
        if (mode === 'count') {
          const sel = (n) => [...f.querySelectorAll(`input[name=${n}]`)];
          const pick = (n) => { const all = sel(n); const on = all.filter((x) => x.checked).map((x) => Number(x.value)); return !on.length || on.length === all.length ? [] : on; }; // nichts gewählt = alles
          const c = await post('/api/counts', { title: f.title.value, ...selection(f, pick) });
          toast(`Zählung ${c.number} gestartet – ${c.items.length} Artikel.`, 'success');
          navigate(`/count/${c.id}`);
        } else {
          const l = await post('/api/lists', { title: f.title.value, with_recommendations: mode === 'rec' });
          toast(`Liste ${l.number} angelegt (${l.items.length} Positionen).`, 'success');
          navigate(`/lists/${l.id}`);
        }
      },
    }],
  });
  function selection(f, pick) {
    const supId = Number(f.querySelector('input[name=sup]:checked')?.value) || null;
    // Lieferant gewählt → einfach alle seine Artikel durchgehen, Lagerorte/Kategorien spielen keine Rolle
    return { supplier_ids: supId ? [supId] : [], location_ids: supId ? [] : pick('loc'), category_ids: supId ? [] : pick('cat'), only_due: f.only_due.checked, only_minmax: f.only_minmax.checked };
  }
  m.body.querySelector('#phone-start')?.addEventListener('click', async (e) => {
    e.currentTarget.disabled = true;
    try {
      const day = new Date().toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
      const l = await post('/api/lists', { title: m.body.querySelector('#wf').title.value || `Rundgang mit Handy ${day}` });
      m.close();
      try { sessionStorage.setItem('ek.openLink', String(l.id)); } catch { /* egal */ }
      navigate(`/lists/${l.id}`);
    } catch (err) { e.currentTarget.disabled = false; toast(err.message, 'error'); }
  });
  m.body.querySelectorAll('[data-round]').forEach((b) => b.addEventListener('click', () => { m.close(); startRound(rounds.find((r) => r.id === Number(b.dataset.round))); }));
  m.body.querySelectorAll('[data-del-round]').forEach((b) => b.addEventListener('click', async () => {
    const r = rounds.find((x) => x.id === Number(b.dataset.delRound));
    if (!(await confirmDialog(`Runde „${r.name}“ löschen?`, { danger: true, ok: 'Löschen' }))) return;
    try { await del(`/api/rounds/${r.id}`); b.closest('.round-tile').remove(); toast('Runde gelöscht.', 'success'); } catch (e) { toast(e.message, 'error'); }
  }));
  m.body.querySelector('#save-round')?.addEventListener('click', async () => {
    const f = m.body.querySelector('#wf');
    try {
      const sel = (n) => [...f.querySelectorAll(`input[name=${n}]`)];
      const pick = (n) => { const all = sel(n); const on = all.filter((x) => x.checked).map((x) => Number(x.value)); return !on.length || on.length === all.length ? [] : on; }; // nichts gewählt = alles
      const data = selection(f, pick);
      const name = await promptDialog('Wie soll die Runde heißen? (z. B. Service, Bar, Getränke Huber)', { title: 'Feste Einkaufsrunde', value: f.title.value, ok: 'Speichern' });
      if (!name) return;
      await post('/api/rounds', { name, ...data });
      toast(`Runde „${name}“ gespeichert – sie steht jetzt auf der Startseite.`, 'success');
    } catch (e) { toast(e.message, 'error'); }
  });
  const sync = () => {
    const c = m.body.querySelector('.count-opts'); if (c) c.hidden = m.body.querySelector('input[name=mode]:checked').value !== 'count';
    const lc = m.body.querySelector('.loc-cat'); if (lc) lc.hidden = !!Number(m.body.querySelector('input[name=sup]:checked')?.value);
  };
  m.body.querySelectorAll('input[name=sup]').forEach((r) => r.addEventListener('change', sync));
  m.body.querySelectorAll('input[name=mode]').forEach((r) => r.addEventListener('change', sync));
  m.body.querySelectorAll('[data-all]').forEach((b) => b.addEventListener('click', () => {
    const boxes = [...m.body.querySelectorAll(`input[name=${b.dataset.all}]`)];
    const on = !boxes.every((x) => x.checked);
    boxes.forEach((x) => { x.checked = on; });
  }));
  sync();
}
