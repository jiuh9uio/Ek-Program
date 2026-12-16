'use strict';
/**
 * Gebinde-Aufteilung: 8 Flaschen bei Karton à 6 → 1 Karton + 2 Flaschen.
 * Fässer werden nicht aufgeteilt (1,5 Fässer bleibt 1,5 Fässer).
 */
const fmt = (n) => String(Math.round(n * 1000) / 1000).replace('.', ',');
const word = (n, one, many) => (Math.abs(n - 1) < 1e-9 ? one : (many || one)) || '';

/** null, wenn die Menge in ganzen Gebinden aufgeht (oder kein Gebinde hinterlegt ist), sonst { packs, rest }. */
function packSplit(qty, i) {
  const upo = Number(i.units_per_order) || 1;
  const q = Number(qty);
  if (!(upo > 1) || !i.order_unit_name || i.order_unit_name === 'Fass' || !Number.isFinite(q)) return null;
  const packs = Math.floor(q / upo + 1e-9);
  const rest = Math.round((q - packs * upo) * 1000) / 1000;
  return rest > 1e-9 ? { packs, rest } : null;
}

/** „1 Karton + 2 Flaschen“ bzw. „2 Flaschen“ – nur sinnvoll, wenn packSplit() etwas liefert. */
function mixedText(qty, i) {
  const s = packSplit(qty, i);
  if (!s) return null;
  const single = `${fmt(s.rest)} ${word(s.rest, i.unit_name, i.unit_plural)}`.trim();
  return s.packs ? `${s.packs} ${word(s.packs, i.order_unit_name, i.order_unit_plural)} + ${single}` : single;
}

module.exports = { packSplit, mixedText };
