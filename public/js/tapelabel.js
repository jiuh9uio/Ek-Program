// Bandetiketten für Brother P-touch (TZe-Band): QR-Code links, rechts Artikelname und Einheit („pro Flasche“).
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

const sizes = (tape) => {
  const ph = TAPES[tape] || TAPES[DEFAULT_TAPE];
  return { ph, name: ph * 0.3, sub: ph * 0.19, pad: 2 };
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

/** Länge, die für alle gewählten Etiketten reicht (auf 5 mm gerundet, 30–100 mm). */
export function autoLength(labels, tape) {
  const z = sizes(tape);
  let text = 0;
  for (const l of labels) {
    const name = String(l.name || '');
    let nameW = textMm(name, z.name, 800);
    if (nameW > 55) { // lange Namen zweizeilig: an einem Leerzeichen nahe der Mitte teilen
      const mid = name.length / 2;
      const cut = [...name].map((c, i) => (c === ' ' ? i : -1)).filter((i) => i > 0).sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))[0];
      if (cut) nameW = Math.max(textMm(name.slice(0, cut), z.name, 800), textMm(name.slice(cut + 1), z.name, 800));
    }
    text = Math.max(text, nameW, textMm(unitText(l), z.sub, 400));
  }
  const len = z.pad + z.ph + 2.5 + text * 1.04 + z.pad + 1;
  return Math.min(100, Math.max(30, Math.ceil(len / 5) * 5));
}

/** Ein Etikett als HTML (Breite = Länge auf dem Band, Höhe = Bandbreite). */
export function tapeLabelHtml(l, { tape = DEFAULT_TAPE, len = 50 } = {}) {
  const z = sizes(tape);
  let qr = '';
  try { qr = qrSvg(l.code, { size: `${z.ph}mm`, quiet: 1 }); } catch { qr = ''; }
  const sub = unitText(l);
  return `<div class="tape" style="width:${len}mm;height:${tape}mm">
    <div class="tape-in" style="height:${z.ph}mm;padding:0 ${z.pad}mm">
      <div class="tape-qr" style="width:${z.ph}mm;height:${z.ph}mm">${qr}</div>
      <div class="tape-txt">
        <div class="tape-name" style="font-size:${z.name.toFixed(2)}mm">${esc(l.name)}</div>
        ${sub ? `<div class="tape-sub" style="font-size:${z.sub.toFixed(2)}mm">${esc(sub)}</div>` : ''}
      </div>
    </div></div>`;
}

/** Styles für Bildschirm-Vorschau und Druck (auch im Druckfenster genutzt). */
export const TAPE_CSS = `
.tape { position: relative; background: #fff; color: #000; overflow: hidden; display: flex; align-items: center; font-family: "Segoe UI", Arial, sans-serif; }
.tape-in { display: flex; align-items: center; gap: 2.5mm; width: 100%; }
.tape-qr { flex: none; } .tape-qr svg { display: block; }
.tape-txt { min-width: 0; flex: 1; display: flex; flex-direction: column; justify-content: center; }
.tape-name { font-weight: 800; line-height: 1.08; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; word-break: break-word; }
.tape-sub { line-height: 1.15; margin-top: .4mm; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
`;
