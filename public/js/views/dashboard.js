// Startseite (schlicht): großer Knopf „Einkauf starten“, fertige und offene Listen, kurzer Hinweis auf knappe Artikel.
import { get } from '../api.js';
import { esc, fmtEur, fmtDateTime, listBadge, emptyState } from '../ui.js';
import { newListWizard } from './newlist.js';
import { shareButtons, bindShare } from './share.js';
import { greeting } from '../reward.js';
import { state } from '../app.js';

export async function render(el, { can }) {
  const draw = async () => {
    const [d, fin] = await Promise.all([get('/api/dashboard?period=1'), get('/api/lists-finished').catch(() => ({ lists: [], days: 2 }))]);
    const c = d.counts;
    const open = [...d.open_lists, ...d.open_orders];
    const low = c.below + c.at_min;
    const name = state.autoLogin ? '' : state.user.display_name;

    el.innerHTML = `<div class="start">
      <section class="start-hero">
        <h2>${esc(name ? greeting(name) : greeting('').replace(/,\s*!/, '!'))}</h2>
        ${can('list.create') ? `<button class="start-btn" id="start" type="button"><span>🛒</span><strong>Einkauf starten</strong><small>Lager durchzählen – die Einkaufsliste entsteht automatisch</small></button>` : ''}
        ${low ? `<a class="start-hint" href="#/articles">⚠️ <b>${low}</b> Artikel ${low === 1 ? 'ist' : 'sind'} knapp – ansehen →</a>` : (c.articles ? '<p class="start-ok">✅ Alles ausreichend vorrätig</p>' : '')}
      </section>

      ${fin.lists.length ? `<section class="card"><h2>✅ Fertige Einkaufslisten</h2>
        ${fin.lists.map((l) => `<div class="finished-row">
          <a class="finished-info" href="#/lists/${l.id}"><strong>${esc(l.title || l.number)}</strong>
            <small class="muted">${fmtDateTime(l.ready_at)} · ${l.positions} Positionen${l.est_total ? ` · ca. ${fmtEur(l.est_total)}` : ''}</small></a>
          ${shareButtons(l.id, { big: false })}</div>`).join('')}</section>` : ''}

      <section class="card"><h2>Offene Listen</h2>
        ${open.length ? `<ul class="list-links">${open.map((l) => `<li><a href="#/lists/${l.id}"><strong>${esc(l.title || l.number)}</strong> ${listBadge(l.status)}<span class="grow"></span><span>${l.positions} Pos.</span></a></li>`).join('')}</ul>`
          : emptyState('Keine offenen Listen.', '📝')}
      </section>
    </div>`;
    el.querySelector('#start')?.addEventListener('click', newListWizard);
    bindShare(el, { onDone: () => draw() });
  };

  await draw();
  const t = setInterval(() => { if (!document.hidden && !document.querySelector('.modal-backdrop')) draw().catch(() => {}); }, 60000);
  return { destroy() { clearInterval(t); } };
}
