// Lager → Nachfüllen: offene Nachfüll-Wünsche (z. B. vom Housekeeping per Handy), erledigen, Nachfüll-Artikel einrichten.
import { get, post, put, del } from '../api.js';
import { esc, toast, fmtQty, fmtAgo, fmtDateTime, unitFor, emptyState, confirmDialog } from '../ui.js';
import { icon } from '../icons.js';

const qtyTxt = (n, unit, plural, x = '×') => `${fmtQty(n)} ${esc(unitFor(n, unit, plural) || x)}`.trim();

export async function render(el, { can }) {
  let articles = null;
  const draw = async () => {
    const d = await get('/api/refills');
    const manage = can('articles.manage');
    if (manage && !articles) articles = (await get('/api/articles').catch(() => [])).filter((a) => !a.archived);
    const configured = new Set(d.items.map((i) => i.id));
    const sourceTxt = (r) => (r.source_name ? `aus ${esc(r.source_name)}${r.source_stock !== null && r.source_stock !== undefined
      ? ` · Bestand ${qtyTxt(r.source_stock, r.source_unit, r.source_unit_plural, '')}${r.reach !== null && r.reach !== undefined ? ` · reicht für ca. ${r.reach}×` : ''}` : ' · Bestand nicht gezählt'}` : '');

    el.innerHTML = `<div class="grid-2 refill-page">
      <section class="card">
        <div class="card-head"><h2>${icon('refresh')} Nachfüllen – offen</h2><span class="badge ${d.open.length ? 'st-yellow' : 'st-green'}">${d.open.length}</span></div>
        ${d.open.length ? `<div class="refill-rows">${d.open.map((r) => `<div class="refill-row">
            <div class="refill-main"><strong>${esc(r.name)}</strong> <span class="refill-qty">${qtyTxt(r.qty, r.unit, r.unit_plural)}</span>
              <small class="muted">${esc([r.location, r.requested_by_name ? `von ${r.requested_by_name}` : '', fmtAgo(r.requested_at)].filter(Boolean).join(' · '))}</small>
              ${r.note ? `<small class="refill-note">${icon('alert', { size: 14 })} ${esc(r.note)}</small>` : ''}
              ${r.source_name ? `<small class="muted">${sourceTxt(r)}</small>` : ''}</div>
            ${can('stock.count') ? `<div class="refill-act"><button class="btn btn-primary btn-sm" data-done="${r.id}">${icon('check')} Erledigt</button>
              <button class="btn btn-sm" data-cancel="${r.id}">Verwerfen</button></div>` : ''}</div>`).join('')}</div>`
    : emptyState('Gerade muss nichts nachgefüllt werden.', 'check')}
        ${d.items.length ? `<div class="section-h" style="margin-top:14px">Nachfüllen anfordern</div>
          <div class="refill-chips">${d.items.map((i) => `<button class="btn btn-sm" data-req="${i.id}">${icon('plus', { size: 14 })} ${esc(i.name)}${i.open_qty ? ` <span class="badge st-yellow">${fmtQty(i.open_qty)}</span>` : ''}</button>`).join('')}</div>` : ''}
        <p class="muted small" style="margin-top:12px">Das Housekeeping fordert am Handy unter „Nachfüllen“ an (QR-Code vom Handy-Zugang). Beim Erledigen wird der Verbrauch am Konzentrat abgebucht, wenn dessen Bestand gezählt ist.</p>
      </section>

      <section class="card">
        <div class="card-head"><h2>Nachfüll-Artikel</h2><span class="muted small">${d.items.length}</span></div>
        ${d.items.length ? `<div class="table-wrap"><table class="table table-sm"><thead><tr><th>Artikel</th><th>Wird aufgefüllt aus</th><th class="num">je Einheit</th>${manage ? '<th></th>' : ''}</tr></thead><tbody>
          ${d.items.map((i) => `<tr><td><strong>${esc(i.name)}</strong>${i.location ? `<br><small class="muted">${esc(i.location)}</small>` : ''}</td>
            <td>${i.source_name ? `${esc(i.source_name)}${i.reach !== null ? `<br><small class="muted">reicht für ca. ${i.reach}×</small>` : ''}` : '<span class="muted">–</span>'}</td>
            <td class="num">${i.per_source ? `${fmtQty(i.per_source)}×` : '–'}</td>
            ${manage ? `<td class="num"><button class="btn-icon" data-edit="${i.id}" title="Ändern">${icon('pencil')}</button><button class="btn-icon" data-rm="${i.id}" title="Entfernen">${icon('trash')}</button></td>` : ''}</tr>`).join('')}
          </tbody></table></div>` : '<p class="muted">Noch keine. Zum Beispiel „Sprühflasche Sanitärreiniger“ anlegen und als Quelle das Konzentrat wählen.</p>'}
        ${manage ? `<form id="add" class="form-grid refill-form">
          <h3 id="form-title">Artikel zum Nachfüllen einrichten</h3>
          <label class="field"><span>Was wird nachgefüllt? (z. B. Sprühflasche, Seifenspender)</span><select name="article" required>
            <option value="">– Artikel wählen –</option>${articles.map((a) => `<option value="${a.id}">${esc(a.name)}${configured.has(a.id) ? ' ✓' : ''}</option>`).join('')}</select></label>
          <label class="field"><span>Woraus? (Konzentrat / Kanister, freiwillig)</span><select name="source">
            <option value="">– keine Abbuchung –</option>${articles.map((a) => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select></label>
          <label class="field"><span>Wie oft reicht 1 Einheit davon? (z. B. 1 Kanister → 200 Flaschen)</span><input name="per" inputmode="decimal" placeholder="z. B. 200"></label>
          <div class="btn-row"><button class="btn btn-primary" type="submit">${icon('check')} Speichern</button></div>
        </form>` : ''}
      </section>
    </div>
    ${d.done.length ? `<section class="card"><h2>Erledigt (letzte 14 Tage)</h2><div class="table-wrap"><table class="table table-sm"><tbody>
      ${d.done.map((r) => `<tr><td>${fmtDateTime(r.done_at || r.requested_at)}</td><td><strong>${esc(r.name)}</strong></td><td class="num">${qtyTxt(r.qty, r.unit, r.unit_plural)}</td>
        <td>${r.status === 'cancelled' ? '<span class="badge st-grey">verworfen</span>' : `<span class="badge st-green">nachgefüllt</span>`}${r.source_used ? ` <small class="muted">−${fmtQty(r.source_used)} ${esc(unitFor(r.source_used, r.source_unit, r.source_unit_plural))} ${esc(r.source_name || '')}</small>` : ''}</td>
        <td class="muted">${esc(r.done_by_name || '')}</td></tr>`).join('')}</tbody></table></div></section>` : ''}`;

    el.querySelectorAll('[data-done]').forEach((b) => b.addEventListener('click', async () => {
      b.disabled = true;
      try {
        const r = await post(`/api/refills/${b.dataset.done}/done`);
        toast(`${r.name} nachgefüllt${r.source_after !== null ? ` – ${r.source_name}: noch ${fmtQty(r.source_after)}` : ''}.`, 'success', 5000);
        draw();
      } catch (e) { b.disabled = false; toast(e.message, 'error'); }
    }));
    el.querySelectorAll('[data-cancel]').forEach((b) => b.addEventListener('click', async () => {
      if (!(await confirmDialog('Diesen Nachfüll-Wunsch verwerfen?', { ok: 'Verwerfen' }))) return;
      try { await post(`/api/refills/${b.dataset.cancel}/cancel`); draw(); } catch (e) { toast(e.message, 'error'); }
    }));
    el.querySelectorAll('[data-req]').forEach((b) => b.addEventListener('click', async () => {
      try { const r = await post('/api/refills', { article_id: Number(b.dataset.req), qty: 1 }); toast(`${r.name}: Nachfüllen angefordert.`, 'success'); draw(); } catch (e) { toast(e.message, 'error'); }
    }));
    el.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', async () => {
      const it = d.items.find((i) => i.id === Number(b.dataset.rm));
      if (!(await confirmDialog(`„${it.name}“ nicht mehr als Nachfüll-Artikel führen? Der Artikel selbst bleibt.`, { ok: 'Entfernen' }))) return;
      try { await del(`/api/refill-items/${it.id}`); draw(); } catch (e) { toast(e.message, 'error'); }
    }));
    const f = el.querySelector('#add');
    if (!f) return;
    el.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => {
      const it = d.items.find((i) => i.id === Number(b.dataset.edit));
      f.article.value = String(it.id); f.source.value = it.source_id ? String(it.source_id) : ''; f.per.value = it.per_source ? String(it.per_source).replace('.', ',') : '';
      f.querySelector('#form-title').textContent = `„${it.name}“ ändern`;
      f.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }));
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!f.article.value) return toast('Bitte einen Artikel wählen.', 'error');
      if (f.source.value && !f.per.value.trim()) return toast('Bitte angeben, wie oft 1 Einheit Konzentrat reicht.', 'error');
      try {
        await put(`/api/refill-items/${f.article.value}`, { source_id: f.source.value ? Number(f.source.value) : null, per_source: f.source.value ? f.per.value : null });
        toast('Gespeichert. Das Housekeeping kann jetzt am Handy nachfüllen lassen.', 'success', 5000);
        draw();
      } catch (err) { toast(err.message, 'error'); }
    });
  };
  await draw();
  const t = setInterval(() => { if (!document.hidden && !document.querySelector('.modal-backdrop') && !(el.querySelector('#add') && (el.querySelector('#add').article.value || el.querySelector('#add').per.value))) draw().catch(() => {}); }, 30000);
  return { destroy() { clearInterval(t); } };
}
