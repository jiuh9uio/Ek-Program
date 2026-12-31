// Druckfertiger Lieferschein (A4): Positionen mit „Neu erhalten“ und „Leergut zurück“, Unterschriften.
import { get } from './api.js';
import { esc, fmtQty, fmtDateTime } from './ui.js';

const id = Number(location.hash.replace('#', ''));
const deDate = (d) => (d ? d.split('-').reverse().join('.') : '');
document.getElementById('btn-print').addEventListener('click', () => window.print());
document.getElementById('btn-close').addEventListener('click', () => window.close());

(async () => {
  const page = document.getElementById('page');
  let dn; let me;
  try { [dn, me] = await Promise.all([get(`/api/delivery-notes/${id}`), get('/api/auth/me')]); } catch (e) {
    page.innerHTML = `<p>Lieferschein konnte nicht geladen werden: ${esc(e.message)}</p>`; return;
  }
  document.title = `Lieferschein ${dn.number}`;
  document.getElementById('info').textContent = `Lieferschein ${dn.number} · ${dn.items.length} Positionen`;
  page.innerHTML = `
    <div class="head"><div><h1>LIEFERSCHEIN</h1><div>${esc(me.company_name || '')}</div></div>
      <div class="no">${esc(dn.number)}<div class="sub">${deDate(dn.date)}</div></div></div>
    <div class="meta"><span><b>Datum:</b> ${deDate(dn.date)}</span>${dn.supplier_name ? `<span><b>Lieferant:</b> ${esc(dn.supplier_name)}</span>` : ''}<span><b>Positionen:</b> ${dn.items.length}</span></div>
    ${dn.note ? `<p class="note">Hinweis: ${esc(dn.note)}</p>` : ''}
    <table class="dn"><thead><tr><th style="width:8%">Pos.</th><th>Bezeichnung</th><th style="width:14%">Einheit</th><th class="num" style="width:16%">Neu erhalten</th><th class="num" style="width:16%">Leergut zurück</th></tr></thead>
      <tbody>${dn.items.map((i, n) => `<tr><td>${n + 1}</td><td><b>${esc(i.name)}</b></td><td>${esc(i.unit || '')}</td><td class="qty">${fmtQty(i.qty_in)}</td><td class="qty">${fmtQty(i.qty_out)}</td></tr>`).join('')}</tbody>
      <tfoot><tr class="tot"><td></td><td colspan="2"><b>Summe</b></td><td class="qty">${fmtQty(dn.totals.qty_in)}</td><td class="qty">${fmtQty(dn.totals.qty_out)}</td></tr></tfoot></table>
    <div class="sign"><div>Übergeben (Lieferant) / Datum</div><div>Erhalten / Datum</div></div>
    <div class="foot">EK-Service · gedruckt ${fmtDateTime(new Date().toISOString())} von ${esc(me.user.display_name)}</div>`;
  window.addEventListener('afterprint', () => setTimeout(() => window.close(), 300));
  setTimeout(() => window.print(), 400);
})();
