// „Handy verbinden“: QR-Code am PC → Handy scannt die Artikel-Etiketten → Positionen landen live in dieser Liste.
import { get, post, del } from '../api.js';
import { esc, modal, toast, orderText } from '../ui.js';
import { qrSvg } from '../qrcode.js';
import { icon } from '../icons.js';

const ADDR_KEY = 'ek.linkAddr';
const remembered = () => { try { return Number(localStorage.getItem(ADDR_KEY)) || 0; } catch { return 0; } };

/**
 * Dialog öffnen. `onChange` wird aufgerufen, sobald sich die Liste durch das Handy ändert (Liste im Hintergrund neu laden).
 */
export async function phoneLinkDialog(list, { onChange, onClose } = {}) {
  let link;
  try { link = await post('/api/mobile/link', { list_id: list.id }); } catch (e) { toast(e.message, 'error'); return; }
  let idx = Math.min(remembered(), Math.max(0, link.urls.length - 1));
  let rev = null; let timer = 0; let closed = false;

  const m = modal({
    title: `Handy verbinden · ${list.number}`, wide: true,
    body: `<div class="plink">
      <div class="plink-qr">
        <div id="pl-qr"></div>
        ${link.urls.length > 1 ? `<label class="field"><span>Netzwerk (falls das Handy nicht verbindet, anderes wählen)</span><select id="pl-addr">${link.urls.map((u, i) => `<option value="${i}" ${i === idx ? 'selected' : ''}>${esc(new URL(u).hostname)}</option>`).join('')}</select></label>` : ''}
      </div>
      <div class="plink-side">
        <ol class="plink-steps">
          <li>Handy ins <b>selbe WLAN</b> wie diesen PC.</li>
          <li>Mit der Handy-Kamera den QR-Code scannen.</li>
          <li>Rumgehen und die Etiketten an den Regalen scannen – Menge eingeben, fertig. Alles erscheint sofort hier.</li>
        </ol>
        <div id="pl-state" class="plink-state wait">${icon('phone')} Warte auf das Handy …</div>
        <div id="pl-items"></div>
        <details class="plink-help"><summary>Handy zeigt eine Warnung?</summary>
          <p class="muted small">Beim ersten Mal warnt der Browser („Verbindung nicht privat“), weil das Programm sein eigenes Zertifikat benutzt.
          Android/Chrome: „Erweitert“ → „Weiter zu … (unsicher)“. iPhone/Safari: „Details einblenden“ → „diese Website besuchen“. Danach die Kamera erlauben.
          Fragt Windows nach der Firewall: „Private Netzwerke“ erlauben.</p></details>
      </div>
    </div>`,
    actions: [
      { label: 'Handy trennen', cls: 'btn-danger-ghost', onClick: async () => { await del(`/api/mobile/link/${list.id}`); toast('Handy getrennt.', 'success'); } },
      { label: 'Fertig', cls: 'btn-primary' },
    ],
    onClose: () => { closed = true; clearTimeout(timer); if (onClose) onClose(); },
  });

  const drawQr = () => {
    const url = link.urls[idx];
    m.body.querySelector('#pl-qr').innerHTML = url ? `<div class="mobile-qr">${qrSvg(url, { size: '240px', quiet: 2 })}</div><p class="center muted small">Gültig 15 Minuten – danach den Dialog neu öffnen.</p>`
      : `<p class="banner-warn">${icon('alert')} Dieser PC hat gerade keine WLAN-/Netzwerk-Verbindung.</p>`;
  };
  drawQr();
  m.body.querySelector('#pl-addr')?.addEventListener('change', (e) => { idx = Number(e.target.value); try { localStorage.setItem(ADDR_KEY, String(idx)); } catch { /* egal */ } drawQr(); });

  const poll = async () => {
    if (closed) return;
    try {
      const s = await get(`/api/mobile/link/${list.id}/status`);
      const st = m.body.querySelector('#pl-state');
      if (s.phones.length) {
        st.className = 'plink-state on';
        st.innerHTML = `${icon('check')} Verbunden: ${esc(s.phones.map((p) => p.device).join(', '))} · ${s.positions} Position${s.positions === 1 ? '' : 'en'} auf der Liste`;
      } else {
        st.className = 'plink-state wait';
        st.innerHTML = `${icon('phone')} Warte auf das Handy …${s.positions ? ` · ${s.positions} Position${s.positions === 1 ? '' : 'en'} auf der Liste` : ''}`;
      }
      m.body.querySelector('#pl-items').innerHTML = s.recent.length ? `<div class="plink-h">Zuletzt erfasst</div><ul class="plink-list">${s.recent.map((r) => `<li><span>${esc(r.name)}</span><b>${esc(orderText(r.qty, r).main)}</b></li>`).join('')}</ul>` : '';
      if (rev !== null && s.rev !== rev && onChange) onChange();
      rev = s.rev;
    } catch (e) { if (e.status === 404) { m.close(); return; } }
    timer = setTimeout(poll, 2000);
  };
  poll();
  return m;
}
