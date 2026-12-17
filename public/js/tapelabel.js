// Bandetiketten für Brother P-touch (TZe-Band): QR-Code vorne, daneben „Artikel  MIN 3 · MAX 10“,
// darunter der Bereich (Lagerort) und die Einheit („Bar · pro Flasche“).
import { esc } from './ui.js';
import { qrSvg } from './qrcode.js';

// Bedruckbare Höhe je Bandbreite (mm) – Brother P-touch mit 180 dpi (z. B. PT-E560BT, PT-P710BT, PT-P750W)
export const TAPES = { 9: 7, 12: 9, 18: 14, 24: 18 };
export const DEFAULT_TAPE = 24;

const fmtN = (n) => String(Math.round(Number(n) * 100) / 100).replace('.', ',');

/** „pro Flasche · Kasten à 24“ */
export function unitText(l) {
  const parts = [];
  if (l.unit_name) parts.push(`pro ${l.unit_name}`);
  if (l.order_unit_name && Number(l.units_per_order) > 1) parts.push(`${l.order_unit_name} à ${fmtN(l.units_per_order)}`);
  return parts.join(' · ');
}

/** „MIN 3 · MAX 10“ – leer, wenn kein MAX gepflegt ist. */
export function minMaxText(l) {
  if (!(Number(l.max_stock) > 0)) return '';
  return `MIN ${fmtN(l.min_stock || 0)} · MAX ${fmtN(l.max_stock)}`;
}

/** Zweite Zeile: Bereich (Lagerort) und Einheit. */
export function subText(l, { showArea = true } = {}) {
  return [showArea ? l.location_name : '', unitText(l)].filter(Boolean).join(' · ');
}

// tight = „knapper Rand“: kaum Weiß vor dem QR-Code und hinter dem Text, Länge millimetergenau
const sizes = (tape, tight = false) => {
  const ph = TAPES[tape] || TAPES[DEFAULT_TAPE];
  return { ph, name: ph * 0.3, mm: ph * 0.22, sub: ph * 0.19, pad: tight ? 0.5 : 2 };
};

/** Textbreite in mm (echte Schrift per Canvas gemessen; Schätzung als Rückfall). */
let ctx = null;
function textMm(text, fontMm, weight) {
  try {
    ctx = ctx || document.createElement('canvas').getContext('2d');
    const px = (fontMm * 96) / 25.4;
    ctx.font = `${weight} ${px}px "Segoe UI", Arial, sans-serif`;
    return (ctx.measureText(text).width * 25.4) / 96;
  } catch { return text.length * fontMm * 0.55; }
}

/** Länge, die für alle gewählten Etiketten reicht (auf 5 mm gerundet, 30–100 mm; knapp: auf 1 mm, ab 15 mm). */
export function autoLength(labels, tape, { showMinMax = true, showArea = true, tight = false } = {}) {
  const z = sizes(tape, tight);
  let text = 0;
  for (const l of labels) {
    const name = String(l.name || '');
    let nameW = textMm(name, z.name, 800);
    if (nameW > 55) { // lange Namen zweizeilig: an einem Leerzeichen nahe der Mitte teilen
      const mid = name.length / 2;
      const cut = [...name].map((c, i) => (c === ' ' ? i : -1)).filter((i) => i > 0).sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))[0];
      if (cut) nameW = Math.max(textMm(name.slice(0, cut), z.name, 800), textMm(name.slice(cut + 1), z.name, 800));
    }
    const mm = showMinMax ? minMaxText(l) : '';
    if (mm) nameW += 2 + textMm(mm, z.mm, 800);
    text = Math.max(text, nameW, textMm(subText(l, { showArea }), z.sub, 400));
  }
  const two = labels.some((l) => l.code2);
  if (two) text += z.ph + 2.5; // zweiter QR-Code
  const max = two ? 150 : 100;
  if (tight) return Math.min(max, Math.max(15, Math.ceil(z.pad + z.ph + 2.5 + text * 1.03 + z.pad)));
  const len = z.pad + z.ph + 2.5 + text * 1.04 + z.pad + 1;
  return Math.min(max, Math.max(30, Math.ceil(len / 5) * 5));
}

/** Ein Etikett als HTML (Breite = Länge auf dem Band, Höhe = Bandbreite). */
export function tapeLabelHtml(l, { tape = DEFAULT_TAPE, len = 50, showMinMax = true, showArea = true, tight = false } = {}) {
  const z = sizes(tape, tight);
  let qr = '';
  try { qr = qrSvg(l.code, { size: `${z.ph}mm`, quiet: 1 }); } catch { qr = ''; }
  let qr2 = '';
  if (l.code2) { try { qr2 = `<div class="tape-qr" style="width:${z.ph}mm;height:${z.ph}mm">${qrSvg(l.code2, { size: `${z.ph}mm`, quiet: 1 })}</div>`; } catch { qr2 = ''; } }
  const sub = subText(l, { showArea });
  const mm = showMinMax ? minMaxText(l) : '';
  return `<div class="tape" style="width:${len}mm;height:${tape}mm">
    <div class="tape-in" style="height:${z.ph}mm;padding:0 ${z.pad}mm">
      <div class="tape-qr" style="width:${z.ph}mm;height:${z.ph}mm">${qr}</div>${qr2}
      <div class="tape-txt">
        <div class="tape-row"><div class="tape-name" style="font-size:${z.name.toFixed(2)}mm">${esc(l.name)}</div>${mm ? `<div class="tape-mm" style="font-size:${z.mm.toFixed(2)}mm">${esc(mm)}</div>` : ''}</div>
        ${sub ? `<div class="tape-sub" style="font-size:${z.sub.toFixed(2)}mm">${esc(sub)}</div>` : ''}
      </div>
    </div></div>`;
}

/**
 * Login-Etiketten: gleicher QR-Code (Handy-Zugang), Beschriftung je Etikett z. B. der Regalname.
 * Mit url2 (zweites Gerät) bekommt jedes Etikett zwei QR-Codes: links dieses Gerät, rechts das andere.
 */
export function loginLabels(url, count, texts, { url2 = '', names = [] } = {}) {
  const lines = texts.map((t) => t.trim()).filter(Boolean).slice(0, 50);
  const list = lines.length ? lines : Array(Math.max(1, Math.min(50, Number(count) || 1))).fill('');
  if (url2) {
    const who = `links ${names[0] || 'Gerät 1'} · rechts ${names[1] || 'Gerät 2'}`;
    return list.map((t, i) => ({ id: i + 1, code: url, code2: url2, name: t || 'Handy-Login', location_name: who }));
  }
  return list.map((t, i) => ({ id: i + 1, code: url, name: 'Handy-Login', location_name: t || 'Einkauf per Handy' }));
}

/** Styles für Bildschirm-Vorschau und Druck (auch im Druckfenster genutzt). */
export const TAPE_CSS = `
.tape { position: relative; background: #fff; color: #000; overflow: hidden; display: flex; align-items: center; font-family: "Segoe UI", Arial, sans-serif; }
.tape-in { display: flex; align-items: center; gap: 2.5mm; width: 100%; }
.tape-qr { flex: none; } .tape-qr svg { display: block; }
.tape-txt { min-width: 0; flex: 1; display: flex; flex-direction: column; justify-content: center; }
.tape-name { font-weight: 800; line-height: 1.08; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; word-break: break-word; }
.tape-row { display: flex; align-items: baseline; gap: 2mm; min-width: 0; }
.tape-row .tape-name { min-width: 0; }
.tape-mm { flex: none; font-weight: 800; white-space: nowrap; border: .25mm solid #000; border-radius: .8mm; padding: 0 .8mm; line-height: 1.15; }
.tape-sub { line-height: 1.15; margin-top: .4mm; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
`;
