'use strict';
/** Getränke-Katalog, Fass-Portionen und Gebinde-Umrechnung (Browser-Module, per import() geladen). */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const load = (f) => import(pathToFileURL(path.join(__dirname, '..', 'public', 'js', f)).href);

test('Katalog enthält die Hausgetränke', async () => {
  const { CATALOG } = await load('catalog.js');
  const has = (n) => assert.ok(CATALOG.find((e) => e.name === n), `fehlt: ${n}`);
  ['Heilbronn Trollinger trocken 1,0 l', 'Heilbronn Lemberger trocken 1,0 l', 'Prinz Obstler 38 % 1,0 l', 'Alde Gott Obstler 0,5 l',
    'Lichtenauer Mineralwasser Medium 0,75 l', 'Tippner Pils Fass 30 l', 'Tippner Hefeweizen Fass 50 l', 'Tippner Kupfer Fass 30 l',
    'Wernesgrüner Pils Legende 0,5 l', 'Wernesgrüner Alkoholfrei 0,5 l', 'Paulaner Hefe-Weißbier Alkoholfrei 0,5 l'].forEach(has);
  const names = CATALOG.map((e) => e.name.toLowerCase());
  assert.equal(new Set(names).size, names.length, 'keine doppelten Namen');
  assert.equal(CATALOG.find((e) => e.name === 'Tippner Kupfer Fass 30 l').keg, 30);
});

test('Fass in Portionen umrechnen', async () => {
  const { kegSetup, portionOf, portionUnit } = await load('catalog.js');
  assert.deepEqual(kegSetup(30, 0.5), { unit: 'Glas 0,5 l', unit_plural: 'Gläser 0,5 l', order_unit: 'Fass', units_per_order: 60 });
  assert.equal(kegSetup(50, 0.3).units_per_order, 166.667);
  assert.equal(kegSetup(20, 1).unit, 'Liter');
  assert.equal(portionOf('Glas 0,4 l'), 0.4);
  assert.equal(portionOf('Gläser 0,25 l'), 0.25);
  assert.equal(portionOf('Liter'), 1);
  assert.equal(portionOf('Flasche'), null);
  assert.equal(portionUnit(0.25).plural, 'Gläser 0,25 l');
});

test('Gebinde: Kästen + einzelne Flaschen, Fass in Bruchteilen', async () => {
  const { packText, packSteps, hasPack } = await load('packs.js');
  const kasten = { unit_name: 'Flasche', unit_plural: 'Flaschen', order_unit_name: 'Kasten', order_unit_plural: 'Kästen', units_per_order: 20 };
  assert.equal(packText(47, kasten), '= 2 Kästen + 7 Flaschen');
  assert.equal(packText(20, kasten), '= 1 Kasten');
  assert.equal(packText(5, kasten), '');
  assert.deepEqual(packSteps(kasten), [['1 Kasten', 20]]);
  const fass = { unit_name: 'Glas 0,5 l', unit_plural: 'Gläser 0,5 l', order_unit_name: 'Fass', order_unit_plural: 'Fässer', units_per_order: 60 };
  assert.equal(packText(90, fass), '≈ 1,5 Fässer · 45 l');
  assert.deepEqual(packSteps(fass).map((s) => s[1]), [15, 30, 45, 60]);
  assert.equal(hasPack({ units_per_order: 1, order_unit_name: 'Kasten' }), false);
});

test('Spirituosen werden einzeln vorgeschlagen, Karton nur als Auswahl', async () => {
  const { CATALOG, defaultOrder, describe } = await load('catalog.js');
  const gin = CATALOG.find((e) => e.category === 'Spirituosen' && e.orders.length);
  assert.equal(defaultOrder(gin), null);
  assert.match(describe(gin), /einzeln · auch Karton/);
  const cola = CATALOG.find((e) => /^Coca-Cola/.test(e.name) && e.orders.length);
  assert.equal(defaultOrder(cola).unit, cola.orders[0].unit);
});

test('Angebrochenes Gebinde: „1 Karton + 2 Flaschen“', async () => {
  const { mixedText, packSplit } = require('../src/services/packs');
  const i = { unit_name: 'Flasche', unit_plural: 'Flaschen', order_unit_name: 'Karton', order_unit_plural: 'Kartons', units_per_order: 6 };
  assert.equal(mixedText(8, i), '1 Karton + 2 Flaschen');
  assert.equal(mixedText(3, i), '3 Flaschen');
  assert.equal(mixedText(12, i), null, 'ganze Kartons bleiben „2 Kartons“');
  assert.equal(packSplit(45, { ...i, order_unit_name: 'Fass', units_per_order: 60 }), null, 'Fass wird nicht aufgeteilt');
});
