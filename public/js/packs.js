// Gebinde-Umrechnung: Bestand zählt immer in der Zähleinheit (Flasche, Glas 0,5 l …),
// Kästen/Kartons/Fässer sind nur die Verpackung, in der gekauft wird.
import { portionOf } from './catalog.js';

const fmt = (n) => (Math.round(n * 100) / 100).toLocaleString('de-DE', { maximumFractionDigits: 2 });
const isKeg = (i) => i && i.order_unit_name === 'Fass';
const pl = (n, one, many) => (n === 1 ? one : (many || one));

/** Hat der Artikel ein Gebinde (z. B. Kasten à 20)? */
export function hasPack(i) { return !!(i && i.order_unit_name && Number(i.units_per_order) > 1); }

/** Kurztext „= 3 Kästen + 7 Flaschen“ bzw. beim Fass „≈ 1,5 Fässer · 45 l“. Leer, wenn nichts umzurechnen ist. */
export function packText(qty, i) {
  const q = Number(qty);
  if (!hasPack(i) || !Number.isFinite(q) || q <= 0) return '';
  const upo = Number(i.units_per_order);
  if (isKeg(i)) {
    const p = portionOf(i.unit_name);
    const kegs = q / upo;
    return `≈ ${fmt(kegs)} ${pl(kegs, 'Fass', 'Fässer')}${p ? ` · ${fmt(q * p)} l` : ''}`;
  }
  const packs = Math.floor(q / upo + 1e-9);
  const rest = Math.round((q - packs * upo) * 1000) / 1000;
  if (!packs) return '';
  const pk = `${packs} ${pl(packs, i.order_unit_name, i.order_unit_plural)}`;
  return `= ${pk}${rest > 0 ? ` + ${fmt(rest)} ${pl(rest, i.unit_name, i.unit_plural)}` : ''}`;
}

/** Schnelltasten zum Dazuzählen: ganzer Kasten bzw. ¼ / ½ / ¾ / 1 Fass – Wert in Zähleinheiten. */
export function packSteps(i) {
  if (!hasPack(i)) return [];
  const upo = Number(i.units_per_order);
  const r = (n) => Math.round(n * 1000) / 1000;
  if (isKeg(i)) return [['¼ Fass', r(upo / 4)], ['½ Fass', r(upo / 2)], ['¾ Fass', r(upo * 3 / 4)], ['1 Fass', upo]];
  return [[`1 ${i.order_unit_name}`, upo]];
}
