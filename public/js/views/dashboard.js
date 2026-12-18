// Startseite (schlicht): großer Knopf „Einkauf starten“, fertige und offene Listen, kurzer Hinweis auf knappe Artikel.
import { get } from '../api.js';
import { esc, fmtEur, fmtQty, fmtDateTime, listBadge, emptyState, unitFor } from '../ui.js';
import { newListWizard, startRound } from './newlist.js';
import { shareButtons, bindShare } from './share.js';
import { greeting } from '../reward.js';
import { state } from '../app.js';
import { icon } from '../icons.js';

export async function render(el, { can }) {
  const draw = async () => {
    const [d, fin, mhd] = await Promise.all([get('/api/dashboard?period=1'), get('/api/lists-finished').catch(() => ({ lists: [], days: 2 })),
      get('/api/warehouse/mhd-warnings').catch(() => ({ items: [], expired: 0, soon: 0 }))]);
    const refill = await get('/api/refills/count').catch(() => ({ open: 0 }));
    const rounds = can('list.create') && can('stock.count') ? await get('/api/rounds').catch(() => []) : [];
    const c = d.counts;
    const open = [...d.open_lists, ...d.open_orders];
    const low = c.below + c.at_min;
    const name = state.autoLogin ? '' : state.user.display_name;

    el.innerHTML = `<div class="start">
      <section class="start-hero">
        <h2>${esc(name ? greeting(name) : greeting('').replace(/,\s*!/, '!'))}</h2>
        ${can('list.create') ? `<button class="start-btn" id="start" type="button"><span>${icon('cart', { size: 52, cls: 'ico-thin' })}</span><strong>Einkauf starten</strong><small>Lager durchzählen – die Einkaufsliste entsteht automatisch</small></button>` : ''}
        ${rounds.length ? `<div class="start-rounds">${rounds.map((r) => `<button type="button" class="round-btn" data-round="${r.id}">${icon('play', { size: 14 })} ${esc(r.name)}</button>`).join('')}</div>` : ''}
        ${low ? `<a class="start-hint" href="#/articles">${icon('alert')} <b>${low}</b> Artikel ${low === 1 ? 'ist' : 'sind'} knapp – ansehen →</a>` : (c.articles ? `<p class="start-ok">${icon('check-circle')} Alles ausreichend vorrätig</p>` : '')}
        ${refill.open ? `<a class="start-hint" href="#/refills">${icon('refresh')} <b>${refill.open}</b> ${refill.open === 1 ? 'Nachfüll-Wunsch' : 'Nachfüll-Wünsche'} offen – ansehen →</a>` : ''}
        ${mhd.items.length ? `<a class="start-mhd ${mhd.expired ? 'bad' : ''}" href="#/mhd">${icon('calendar')} ${mhd.expired ? `<b>${mhd.expired}</b> MHD abgelaufen` : ''}${mhd.expired && mhd.soon ? ' · ' : ''}${mhd.soon ? `<b>${mhd.soon}</b> MHD bald fällig` : ''} – zuerst verbrauchen →
          <ul>${mhd.items.slice(0, 5).map((b) => `<li>${esc(b.article_name)}: ${fmtQty(b.qty)} ${esc(unitFor(b.qty, b.unit_name, b.unit_plural))} · MHD ${b.best_before.split('-').reverse().join('.')}${b.days_left < 0 ? ' (abgelaufen)' : b.days_left === 0 ? ' (heute)' : ` (${b.days_left} ${b.days_left === 1 ? 'Tag' : 'Tage'})`}</li>`).join('')}</ul></a>` : ''}
      </section>

      ${fin.lists.length ? `<section class="card"><h2>Fertige Einkaufslisten</h2>
        ${fin.lists.map((l) => `<div class="finished-row">
          <a class="finished-info" href="#/lists/${l.id}"><strong>${esc(l.title || l.number)}</strong>
            <small class="muted">${fmtDateTime(l.ready_at)} · ${l.positions} Positionen${l.est_total ? ` · ca. ${fmtEur(l.est_total)}` : ''}</small></a>
          ${shareButtons(l.id, { big: false })}</div>`).join('')}</section>` : ''}

      <section class="card"><h2>Offene Listen</h2>
        ${open.length ? `<ul class="list-links">${open.map((l) => `<li><a href="#/lists/${l.id}"><strong>${esc(l.title || l.number)}</strong> ${listBadge(l.status)}<span class="grow"></span><span>${l.positions} Pos.</span></a></li>`).join('')}</ul>`
          : emptyState('Keine offenen Listen.', 'list')}
      </section>
    </div>`;
    el.querySelector('#start')?.addEventListener('click', newListWizard);
    el.querySelectorAll('[data-round]').forEach((b) => b.addEventListener('click', () => startRound(rounds.find((r) => r.id === Number(b.dataset.round)))));
    bindShare(el, { onDone: () => draw() });
  };

  await draw();
  const t = setInterval(() => { if (!document.hidden && !document.querySelector('.modal-backdrop')) draw().catch(() => {}); }, 60000);
  return { destroy() { clearInterval(t); } };
}
