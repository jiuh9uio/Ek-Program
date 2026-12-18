// A4-Etikettenbögen mit Code-128-Barcode (Avery Zweckform L7159 3×8, L7163 2×7)
// und Bandetiketten mit QR-Code für Brother P-touch (layout=tape).
import { get, post } from './api.js';
import { esc } from './ui.js';
import { svg } from './code128.js';
import { tapeLabelHtml, autoLength, loginLabels, TAPE_CSS, TAPES, DEFAULT_TAPE } from './tapelabel.js';

const LAYOUTS = {
  '3x8': { cols: 3, rows: 8, w: 63.5, h: 33.9, left: 7.2, top: 12.9, gapX: 2.5, gapY: 0 },
  '2x7': { cols: 2, rows: 7, w: 99.1, h: 38.1, left: 4.65, top: 15.15, gapX: 2.5, gapY: 0 },
};
const params = new URLSearchParams(location.hash.replace(/^#/, ''));
const ids = (params.get('ids') || '').split(',').map(Number).filter(Boolean);
const L = LAYOUTS[params.get('layout')] || LAYOUTS['3x8'];
const layoutKey = LAYOUTS[params.get('layout')] ? params.get('layout') : '3x8';
const copiesN = Math.max(1, Math.min(50, Number(params.get('copies')) || 1));
const skip = Math.max(0, Number(params.get('skip')) || 0);
const showMinMax = params.get('minmax') === '1';

document.getElementById('btn-print').addEventListener('click', () => window.print());
document.getElementById('btn-close').addEventListener('click', () => window.close());

(async () => {
  const root = document.getElementById('sheets');
  let data;
  if (params.get('login') === '1') { // Login-Codes für den Handy-Zugang (gleicher QR-Code, Beschriftung je Etikett)
    try {
      const s = await get('/api/mobile/admin');
      const url = s.enabled && s.running ? (s.urls[Number(params.get('addr')) || 0] || s.urls[0]) : '';
      if (!url) throw new Error('Einkauf per Handy ist nicht eingeschaltet oder der PC hat kein Netzwerk.');
      let texts = [];
      try { texts = JSON.parse(params.get('t') || '[]'); } catch { texts = []; }
      const who = params.get('who') || 'self';
      const peer = who === 'self' ? null : await get('/api/mobile/admin/peer');
      const t = Array.isArray(texts) ? texts.map(String) : [];
      data = who === 'peer' ? loginLabels(peer.url, params.get('n'), t)
        : who === 'both' ? loginLabels(url, params.get('n'), t, { url2: peer.url, names: [params.get('n1') || s.device_name, params.get('n2') || peer.name] })
          : loginLabels(url, params.get('n'), t);
    } catch (e) { root.innerHTML = `<p style="padding:20px">${esc(e.message)}</p>`; window.__labelsError = e.message; return; }
    return renderTape(root, data, { showMinMax: false, showArea: true });
  }
  try { data = await post('/api/labels/data', { article_ids: ids, printed: true }); } catch (e) { root.innerHTML = `<p style="padding:20px">${esc(e.message)}</p>`; window.__labelsError = e.message; return; }
  if (params.get('layout') === 'tape') return renderTape(root, data);
  const labels = [...Array(skip).fill(null), ...data.flatMap((d) => Array(copiesN).fill(d))];
  const perSheet = L.cols * L.rows;
  const sheets = Math.ceil(labels.length / perSheet);
  document.getElementById('info').textContent = `${data.length} Artikel · ${labels.length - skip} Etiketten · ${sheets} Bogen (${layoutKey === '3x8' ? 'L7159, 3×8' : 'L7163, 2×7'})`;
  let html = '';
  for (let s = 0; s < sheets; s++) {
    html += `<section class="sheet l${layoutKey}">`;
    for (let k = 0; k < perSheet; k++) {
      const l = labels[s * perSheet + k];
      const col = k % L.cols; const row = Math.floor(k / L.cols);
      const style = `left:${L.left + col * (L.w + L.gapX)}mm;top:${L.top + row * (L.h + L.gapY)}mm;width:${L.w}mm;height:${L.h}mm`;
      if (!l) { html += `<div class="label empty" style="${style}"></div>`; continue; }
      let bc = '';
      try { bc = svg(l.code, { height: 40, module: 1.4, quiet: 8, fontSize: 10 }); } catch { bc = `<div class="sub">${esc(l.code)}</div>`; }
      html += `<div class="label" style="${style}"><div class="name">${esc(l.name)}</div>
        <div class="sub">${esc([l.pack_size, l.location_name].filter(Boolean).join(' · '))}${showMinMax && l.max_stock > 0 ? ` · MIN ${l.min_stock} / MAX ${l.max_stock}` : ''}</div>${bc}</div>`;
    }
    html += '</section>';
  }
  root.innerHTML = html;
  setTimeout(() => window.print(), 500);
})();

/** Brother P-touch: ein Etikett je Seite, Seitengröße = Länge × Bandbreite. */
function renderTape(root, data, fixed = null) {
  const tape = TAPES[Number(params.get('tape'))] ? Number(params.get('tape')) : DEFAULT_TAPE;
  const opts = { showMinMax: params.get('mm') !== '0', showArea: params.get('area') !== '0', ...(fixed || {}), tight: params.get('edge') === 'tight' };
  const copies = fixed ? 1 : copiesN;
  const len = Number(params.get('len')) || autoLength(data, tape, opts);
  const labels = data.flatMap((d) => Array(copies).fill(d));
  const st = document.createElement('style');
  st.textContent = `${TAPE_CSS}
    @page { size: ${len}mm ${tape}mm; margin: 0; }
    .tape { margin: 10px auto; box-shadow: 0 2px 10px rgba(0,0,0,.2); }
    @media print { .tape { margin: 0; box-shadow: none; page-break-after: always; break-after: page; } .tape:last-child { page-break-after: auto; break-after: auto; } }`;
  document.head.appendChild(st);
  document.querySelector('.hint').textContent = `Brother P-touch: Band ${tape} mm, Etikettenlänge ${len} mm. Im Druckdialog den P-touch-Drucker wählen und „Ränder: Keine“.`;
  document.getElementById('info').textContent = `${fixed ? 'Login-Codes' : `${data.length} Artikel`} · ${labels.length} Bandetikett${labels.length === 1 ? '' : 'en'} (${tape} mm × ${len} mm)`;
  root.innerHTML = labels.map((l) => tapeLabelHtml(l, { tape, len, ...opts })).join('');
  window.__labelsReady = { count: labels.length, tape, len };
  if (params.get('auto') !== '0') setTimeout(() => window.print(), 500);
}
