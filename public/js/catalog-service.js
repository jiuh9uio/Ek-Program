// Produktkatalog, Teil 3: Service-Bedarf (Kaffee & Tee, Milch, Sirup, Bar, Verbrauchsmaterial, Reinigung)
// und einige regionale Getränke. Gebinde sind typische Gastro-Größen – bitte mit dem Lieferanten abgleichen.
// Format wie catalog.js: [Name, Hersteller, Kategorie, [[Größe, Einheit, [[Bestelleinheit, Inhalt], …]], …]]

const AFG = 'Alkoholfreie Getränke'; const BIER = 'Bier'; const LIK = 'Liköre';
const COCK = 'Cocktailzutaten'; const SIR = 'Sirup'; const KAF = 'Kaffee und Tee';
const HK = 'Housekeeping'; const VER = 'Verbrauchsmaterialien'; const ZUB = 'Kaffee- und Tischzubehör'; const REI = 'Reinigungsmittel';

const BOHNE = ['1 kg', 'Packung', [['Karton', 6]]];
const TEE25 = ['25 Stk.', 'Packung', [['Karton', 6]]];
const TEE100 = ['100 Stk.', 'Packung', []];
const MILCH = ['1,0 l', 'Packung', [['Karton', 12]]];
const BARISTA = ['1,0 l', 'Packung', [['Karton', 6]]];
const SIR07 = ['0,7 l', 'Flasche', [['Karton', 6]]];
const SIR10 = ['1,0 l', 'Flasche', [['Karton', 6]]];
const B05 = ['0,5 l', 'Flasche', [['Kasten', 20]]];
const B033 = ['0,33 l', 'Flasche', [['Kasten', 24]]];
const F30 = ['30 l', 'Fass', []];
const F50 = ['50 l', 'Fass', []];
const W075 = ['0,75 l', 'Flasche', [['Kasten', 12]]];
const W025 = ['0,25 l', 'Flasche', [['Kasten', 24]]];
const L1 = ['1,0 l', 'Flasche', [['Karton', 6]]];
const K5 = ['5 l', 'Kanister', []];
const K10 = ['10 l', 'Kanister', []];

export const SERVICE = [
  // ================= Kaffee =================
  ['Lavazza Super Crema Bohnen', 'Lavazza', KAF, [BOHNE]],
  ['Lavazza Crema e Aroma Bohnen', 'Lavazza', KAF, [BOHNE]],
  ['Lavazza Gran Espresso Bohnen', 'Lavazza', KAF, [BOHNE]],
  ['Dallmayr Crema d’Oro Bohnen', 'Dallmayr', KAF, [BOHNE]],
  ['Dallmayr Espresso d’Oro Bohnen', 'Dallmayr', KAF, [BOHNE]],
  ['Tchibo Barista Caffè Crema Bohnen', 'Tchibo', KAF, [BOHNE]],
  ['Tchibo Barista Espresso Bohnen', 'Tchibo', KAF, [BOHNE]],
  ['Segafredo Intermezzo Bohnen', 'Segafredo', KAF, [BOHNE]],
  ['Melitta Café Crème Bohnen', 'Melitta', KAF, [BOHNE]],
  ['J.J. Darboven Caffè Crema Bohnen', 'J.J. Darboven', KAF, [BOHNE]],
  // Nespresso Professional (Gastro-Maschinen, Box à 50 Kapseln)
  ...['Ristretto Intense', 'Espresso Forte', 'Espresso Leggero', 'Espresso Decaffeinato', 'Lungo Forte', 'Lungo Leggero', 'Lungo Decaffeinato', 'Origin Brazil', 'Origin Guatemala', 'Origin India']
    .map((s) => [`Nespresso Professional ${s}`, 'Nespresso', KAF, [['50 Kapseln', 'Box', []]]]),
  // Nespresso Original (Haushaltsmaschinen, Stange à 10 Kapseln)
  ...['Ristretto', 'Arpeggio', 'Roma', 'Livanto', 'Volluto', 'Capriccio', 'Cosi', 'Arpeggio Decaffeinato', 'Volluto Decaffeinato', 'Vivalto Lungo', 'Fortissio Lungo']
    .map((s) => [`Nespresso ${s}`, 'Nespresso', KAF, [['10 Kapseln', 'Packung', [['Karton', 10]]]]]),
  // Jacobs Krönung als Portionspäckchen (für eine Kanne) und Zubehör für den Kaffeeservice
  ['Jacobs Krönung Portionspäckchen (Filterkaffee)', 'Jacobs', ZUB, [['70 g', 'Packung', [['Karton', 40]]]]],
  ['Jacobs Krönung Portionspäckchen (Filterkaffee) klein', 'Jacobs', ZUB, [['8 g', 'Packung', [['Karton', 50]]]]],
  ['Zuckersticks weiß (4 g)', '', ZUB, [['1000 Stk.', 'Karton', []]]],
  ['Süßstoff-Tabs Spender', '', ZUB, [['650 Stk.', 'Packung', []]]],
  ['Lotus Karamellgebäck einzeln verpackt', 'Lotus', ZUB, [['300 Stk.', 'Karton', []]]],
  ['Coppenrath Kaffeegebäck-Mischung einzeln verpackt', 'Coppenrath', ZUB, [['Karton', 'Karton', []]]],
  ['Schokotäfelchen zum Kaffee', '', ZUB, [['200 Stk.', 'Karton', []]]],
  ['Servietten 24 × 24 cm, 2-lagig (Kaffee)', '', ZUB, [['100 Stk.', 'Packung', [['Karton', 30]]]]],
  ['Servietten 40 × 40 cm, 3-lagig, weiß', '', ZUB, [['250 Stk.', 'Packung', [['Karton', 4]]]]],
  ['Duni Dunisoft Servietten 20 × 20 cm (Cocktail)', 'Duni', ZUB, [['180 Stk.', 'Packung', [['Karton', 10]]]]],
  ['Jacobs Krönung Filterkaffee gemahlen', 'Jacobs', KAF, [['500 g', 'Packung', [['Karton', 12]]]]],
  ['Filterkaffee Portionsbeutel (Kanne)', '', ZUB, [['Karton', 'Karton', []]]],
  ['Kaffeefilter Rundfilter', '', KAF, [['250 Stk.', 'Packung', []]]],
  ['Kaffeefilter Größe 1×4', '', KAF, [['100 Stk.', 'Packung', []]]],
  // ================= Tee =================
  ...['Earl Grey', 'English Breakfast', 'Darjeeling', 'Pfefferminze', 'Kamille', 'Grüner Tee Sencha', 'Jasmin', 'Rooibos', 'Früchtetee', 'Kräutertee', 'Ingwer-Zitrone', 'Chai']
    .map((s) => [`Ronnefeldt Teavelope ${s}`, 'Ronnefeldt', KAF, [TEE25]]),
  ...['Schwarzer Tee', 'Pfefferminze', 'Kamille', 'Grüner Tee', 'Früchtetee', 'Kräutertee', 'Fenchel', 'Rooibos']
    .map((s) => [`Teekanne Gastro ${s}`, 'Teekanne', KAF, [TEE100]]),
  ...['Earl Grey', 'English Breakfast', 'Darjeeling', 'Assam', 'Pfefferminze', 'Kamille', 'Grüner Tee', 'Grüner Tee Jasmin', 'Rooibos Vanille', 'Früchtetee Beeren', 'Kräutertee', 'Ingwer-Zitrone', 'Fenchel-Anis']
    .map((s) => [`Teekanne Premium ${s}`, 'Teekanne', KAF, [['20 Stk.', 'Packung', [['Karton', 12]]]]]),
  ...['Ostfriesen', 'Pfefferminze', 'Kamille', 'Früchte', 'Grüner Tee']
    .map((s) => [`Meßmer ${s}`, 'Meßmer', KAF, [TEE100]]),
  ['Loser Tee (Schwarz)', '', KAF, [['250 g', 'Packung', []]]],
  ['Teefilter (Papier)', '', KAF, [['100 Stk.', 'Packung', []]]],
  ['Frische Minze für Tee', '', KAF, [['1 Bund', 'Stück', []]]],
  ['Honig Portionen', '', ZUB, [['Karton', 'Karton', []]]],
  ['Zitronensaft Portionen', '', ZUB, [['Karton', 'Karton', []]]],
  // ================= Milch, Sahne, Zucker =================
  ['Weihenstephan H-Milch 3,5 %', 'Weihenstephan', KAF, [MILCH]],
  ['Weihenstephan H-Milch 1,5 %', 'Weihenstephan', KAF, [MILCH]],
  ['Weihenstephan Barista Milch', 'Weihenstephan', KAF, [MILCH]],
  ['Laktosefreie Milch 1,5 %', '', KAF, [MILCH]],
  ['Alpro Barista Hafer', 'Alpro', KAF, [BARISTA]],
  ['Alpro Barista Soja', 'Alpro', KAF, [BARISTA]],
  ['Alpro Barista Mandel', 'Alpro', KAF, [BARISTA]],
  ['Oatly Haferdrink Barista Edition', 'Oatly', KAF, [BARISTA]],
  ['Schlagsahne 30 %', '', KAF, [['1,0 l', 'Packung', [['Karton', 12]]], ['200 g', 'Packung', []]]],
  ['Sprühsahne', '', KAF, [['250 g', 'Dose', [['Karton', 6]]]]],
  ['Kaffeesahne 10 % Portionen (7,5 g)', '', ZUB, [['240 Stk.', 'Packung', []]]],
  ['Kondensmilch Portionen', '', ZUB, [['240 Stk.', 'Packung', []]]],
  ['Brauner Zucker Sticks', '', ZUB, [['Karton', 'Karton', []]]],
  ['Würfelzucker', '', ZUB, [['1 kg', 'Packung', []]]],
  ['Rohrzucker braun', '', KAF, [['1 kg', 'Packung', []]]],
  ['Trinkschokolade Pulver', '', KAF, [['1 kg', 'Packung', []]]],
  ['Chai Latte Pulver', '', KAF, [['1 kg', 'Packung', []]]],
  ['Kakaopulver zum Bestäuben', '', KAF, [['250 g', 'Packung', []]]],
  ['Amarettini (Portionen)', '', ZUB, [['Karton', 'Karton', []]]],
  ['Kaffeekekse einzeln verpackt', '', ZUB, [['Karton', 'Karton', []]]],
  // ================= Sirup =================
  ...['Mango', 'Maracuja', 'Himbeere', 'Kirsche', 'Gesalzenes Karamell', 'Schokolade', 'Mandel', 'Zimt-Apfel', 'Pumpkin Spice', 'Rhabarber', 'Waldmeister', 'Zuckersirup (Gomme)']
    .map((s) => [`Monin Sirup ${s}`, 'Monin', SIR, [SIR07]]),
  ...['Grenadine', 'Holunderblüte', 'Zuckersirup', 'Blue Curaçao', 'Waldmeister', 'Erdbeere', 'Mango', 'Maracuja', 'Pfirsich', 'Kokos', 'Vanille', 'Rosen']
    .map((s) => [`Riemerschmid Bar-Sirup ${s}`, 'Riemerschmid', SIR, [SIR07]]),
  ...['Vanille', 'Karamell', 'Haselnuss', 'Kokos', 'Lebkuchen', 'Spekulatius']
    .map((s) => [`1883 Maison Routin Sirup ${s}`, '1883 Maison Routin', SIR, [['1,0 l', 'Flasche', [['Karton', 6]]]]]),
  ['Monin Fruchtpüree Maracuja', 'Monin', SIR, [SIR10]],
  ['Monin Fruchtpüree Erdbeere', 'Monin', SIR, [SIR10]],
  ['Monin Fruchtpüree Mango', 'Monin', SIR, [SIR10]],
  ['Monin Fruchtpüree Himbeere', 'Monin', SIR, [SIR10]],
  // ================= Bar & Cocktail =================
  ['Angostura Orange Bitters', 'Angostura', COCK, [['0,1 l', 'Flasche', []]]],
  ['Peychaud’s Bitters', 'Peychaud’s', COCK, [['0,15 l', 'Flasche', []]]],
  ['Rose’s Lime Juice Cordial', 'Rose’s', COCK, [['1,0 l', 'Flasche', [['Karton', 6]]]]],
  ['Sodawasser', '', COCK, [['0,2 l', 'Flasche', [['Kasten', 24]]]]],
  ['Orangen (frisch)', '', COCK, [['1 kg', 'Kilogramm', []]]],
  ['Grapefruit (frisch)', '', COCK, [['1 kg', 'Kilogramm', []]]],
  ['Salatgurke (für Gin & Tonic)', '', COCK, [['Stück', 'Stück', []]]],
  ['Rosmarin (frisch)', '', COCK, [['1 Bund', 'Stück', []]]],
  ['Basilikum (frisch)', '', COCK, [['1 Topf', 'Stück', []]]],
  ['Himbeeren (TK)', '', COCK, [['1 kg', 'Beutel', []]]],
  ['Erdbeeren (TK)', '', COCK, [['1 kg', 'Beutel', []]]],
  ['Wacholderbeeren', '', COCK, [['100 g', 'Packung', []]]],
  ['Sternanis', '', COCK, [['100 g', 'Packung', []]]],
  ['Zimtstangen', '', COCK, [['100 g', 'Packung', []]]],
  ['Rohrzucker für den Glasrand', '', COCK, [['1 kg', 'Packung', []]]],
  ['Salz für den Glasrand', '', COCK, [['500 g', 'Packung', []]]],
  ['Cocktail-Oliven mit Stein', '', COCK, [['Glas', 'Stück', []]]],
  ['Silberzwiebeln', '', COCK, [['Glas', 'Stück', []]]],
  ['Eiweiß (pasteurisiert)', '', COCK, [['1 l', 'Packung', []]]],
  ['Klareis-Würfel (groß)', '', COCK, [['Beutel', 'Beutel', []]]],
  // Günstige Mixer der Marke „London“ (1-Liter-Flaschen, Pack à 6 – Gebinde bitte prüfen)
  ...['Tonic Water', 'Bitter Lemon', 'Ginger Ale', 'Wild Berry']
    .map((s) => [`London ${s}`, 'London', AFG, [['1,0 l', 'Flasche', [['Karton', 6]]]]]),
  ['Schweppes Russian Wild Berry', 'Schweppes', AFG, [['0,2 l', 'Flasche', [['Kasten', 24]]], ['1,0 l', 'Flasche', [['Karton', 6]]]]],
  ['Fever-Tree Premium Wild Berry', 'Fever-Tree', AFG, [['0,2 l', 'Flasche', [['Karton', 24]]]]],
  ['Fever-Tree Premium Ginger Ale', 'Fever-Tree', AFG, [['0,2 l', 'Flasche', [['Karton', 24]]]]],
  ['Thomas Henry Wild Berry', 'Thomas Henry', AFG, [['0,2 l', 'Flasche', [['Kasten', 24]]], ['0,75 l', 'Flasche', [['Kasten', 6]]]]],
  // Mischwodka (günstig, für Cocktails und Longdrinks)
  ['Gieroy Vodka (Lidl)', 'Lidl', COCK, [['0,7 l', 'Flasche', [['Karton', 6]]]]],
  ['Putinoff Vodka (Lidl)', 'Lidl', COCK, [['0,7 l', 'Flasche', [['Karton', 6]]]]],
  ['Rachmaninoff Vodka (Lidl)', 'Lidl', COCK, [['0,7 l', 'Flasche', [['Karton', 6]]], ['1,0 l', 'Flasche', [['Karton', 6]]]]],
  ['Polish Vodka (Aldi)', 'Aldi', COCK, [['0,7 l', 'Flasche', [['Karton', 6]]]]],
  ['Mischwodka Eigenmarke (Discounter)', '', COCK, [['0,7 l', 'Flasche', [['Karton', 6]]], ['1,0 l', 'Flasche', [['Karton', 6]]]]],
  ['Wodka Gorbatschow (Mischwodka)', 'Gorbatschow', COCK, [['1,5 l', 'Flasche', [['Karton', 6]]]]],
  // Cranberry für Cocktails (Cosmopolitan, Sea Breeze, Vodka Cranberry)
  ['Ocean Spray Cranberry Classic', 'Ocean Spray', COCK, [['1,0 l', 'Flasche', [['Karton', 8]]], ['0,2 l', 'Flasche', [['Kasten', 24]]]]],
  ['Cranberrysaft 100 % (Direktsaft)', '', COCK, [['1,0 l', 'Flasche', [['Karton', 6]]]]],
  // Aperitif alkoholfrei
  ['Crodino', 'Campari', AFG, [['0,1 l', 'Flasche', [['Karton', 24]]]]],
  ['Sanbitter Rosso', 'Sanpellegrino', AFG, [['0,1 l', 'Flasche', [['Karton', 24]]]]],
  ['Martini Vibrante (alkoholfrei)', 'Bacardi', AFG, [['0,75 l', 'Flasche', [['Karton', 6]]]]],
  ['Aperol 0.0 (alkoholfrei)', 'Campari', AFG, [['0,7 l', 'Flasche', [['Karton', 6]]]]],
  ['Lillet Rosé', 'Pernod Ricard', LIK, [['0,75 l', 'Flasche', [['Karton', 6]]]]],
  ['Lillet Rouge', 'Pernod Ricard', LIK, [['0,75 l', 'Flasche', [['Karton', 6]]]]],
  ['Martini Rosso', 'Bacardi', LIK, [['0,75 l', 'Flasche', [['Karton', 6]]], ['1,0 l', 'Flasche', [['Karton', 6]]]]],
  ['Martini Extra Dry', 'Bacardi', LIK, [['0,75 l', 'Flasche', [['Karton', 6]]], ['1,0 l', 'Flasche', [['Karton', 6]]]]],
  ['Noilly Prat Original Dry', 'Noilly Prat', LIK, [['0,75 l', 'Flasche', [['Karton', 6]]]]],
  ['Antica Formula Vermouth', 'Carpano', LIK, [['1,0 l', 'Flasche', [['Karton', 6]]]]],
  // ================= Regionale Getränke =================
  ['Haller Löwenbräu Pils', 'Haller Löwenbräu', BIER, [B05, B033, F30, F50]],
  ['Haller Löwenbräu Hefeweizen', 'Haller Löwenbräu', BIER, [B05, F30]],
  ['Haller Löwenbräu Export', 'Haller Löwenbräu', BIER, [B05]],
  ['Distelhäuser Pils', 'Distelhäuser', BIER, [B05, B033, F30, F50]],
  ['Distelhäuser Landbier', 'Distelhäuser', BIER, [B05]],
  ['Waldhaus Diplom Pils', 'Waldhaus', BIER, [B05, B033, F30]],
  ['Meckatzer Weiss-Gold', 'Meckatzer', BIER, [B05]],
  ['Härle Pils', 'Härle', BIER, [B05]],
  ['Zoller-Hof Pils', 'Zoller-Hof', BIER, [B05, F30]],
  ['Engel Kellerbier', 'Engelbräu', BIER, [B05]],
  ['Schussenrieder Original No. 1', 'Schussenrieder', BIER, [B05]],
  ['Bad Liebenzeller Mineralwasser Classic', 'Bad Liebenzeller', AFG, [W075, W025]],
  ['Bad Liebenzeller Mineralwasser Naturell', 'Bad Liebenzeller', AFG, [W075, W025]],
  ['Vöslauer Prickelnd', 'Vöslauer', AFG, [W075, W025]],
  ['Club-Mate', 'Loscher', AFG, [['0,5 l', 'Flasche', [['Kasten', 20]]], ['0,33 l', 'Flasche', [['Kasten', 24]]]]],
  ['afri cola', 'afri', AFG, [['0,2 l', 'Flasche', [['Kasten', 24]]], ['0,33 l', 'Flasche', [['Kasten', 24]]]]],
  // ================= Verbrauchsmaterial =================
  ['Duni Dunisoft Servietten 40 × 40 cm', 'Duni', ZUB, [['60 Stk.', 'Packung', [['Karton', 12]]]]],
  ['Duni Dunilin Servietten 40 × 40 cm', 'Duni', ZUB, [['50 Stk.', 'Packung', [['Karton', 12]]]]],
  ['Duni Zelltuch-Servietten 33 × 33 cm', 'Duni', ZUB, [['250 Stk.', 'Packung', [['Karton', 4]]]]],
  ['Mitteldecken Dunicel 84 × 84 cm', 'Duni', VER, [['20 Stk.', 'Packung', [['Karton', 5]]]]],
  ['Tischdecken-Rolle 1,18 × 25 m', '', VER, [['Rolle', 'Rolle', []]]],
  ['Tischläufer-Rolle 0,4 × 24 m', '', VER, [['Rolle', 'Rolle', []]]],
  ['Stumpenkerzen 60 × 100 mm', '', VER, [['Stück', 'Stück', [['Karton', 12]]]]],
  ['Maxi-Teelichter', '', VER, [['50 Stk.', 'Packung', []]]],
  ['Teelichter in Klarhülle (lange Brenndauer)', '', VER, [['100 Stk.', 'Packung', []]]],
  ['Stabfeuerzeug', '', VER, [['Stück', 'Stück', []]]],
  ['Strohhalme Glas/Edelstahl (Mehrweg)', '', VER, [['Stück', 'Stück', []]]],
  ['Strohhalme Papier, Jumbo (Cocktail)', '', VER, [['100 Stk.', 'Packung', []]]],
  ['Rührstäbchen Holz', '', VER, [['1000 Stk.', 'Packung', []]]],
  ['Bambus-Picker / Cocktailspieße 12 cm', '', VER, [['100 Stk.', 'Packung', []]]],
  ['To-go-Becher 0,3 l', '', VER, [['50 Stk.', 'Packung', [['Karton', 20]]]]],
  ['Deckel für To-go-Becher 0,3 l', '', VER, [['50 Stk.', 'Packung', [['Karton', 20]]]]],
  ['Bonrollen 57 mm (Thermo, EC-Gerät)', '', VER, [['Rolle', 'Rolle', [['Karton', 50]]]]],
  ['Brother TZe-251 Schriftband 24 mm schwarz/weiß', 'Brother', VER, [['8 m', 'Rolle', []]]],
  ['Brother TZe-241 Schriftband 18 mm schwarz/weiß', 'Brother', VER, [['8 m', 'Rolle', []]]],
  ['Brother TZe-231 Schriftband 12 mm schwarz/weiß', 'Brother', VER, [['8 m', 'Rolle', []]]],
  ['Gläsertücher / Poliertücher (Leinen)', '', VER, [['Stück', 'Stück', []]]],
  ['Mikrofasertücher', '', VER, [['10 Stk.', 'Packung', []]]],
  ['Spülschwämme', '', VER, [['10 Stk.', 'Packung', []]]],
  ['Papierhandtücher (Falthandtücher)', '', VER, [['Karton', 'Karton', []]]],
  ['Küchenrolle', '', VER, [['Rolle', 'Rolle', []]]],
  ['Frischhaltefolie 30 cm', '', VER, [['Rolle', 'Rolle', []]]],
  ['Alufolie 30 cm', '', VER, [['Rolle', 'Rolle', []]]],
  ['Müllbeutel 60 l', '', VER, [['Rolle', 'Rolle', []]]],
  ['Gefrierbeutel 3 l', '', VER, [['Rolle', 'Rolle', []]]],
  ['Pfandmarken / Wertmarken', '', VER, [['Stück', 'Stück', []]]],
  // ================= Reinigung =================
  ['Winterhalter Gläserspülmittel', 'Winterhalter', REI, [K10, K5]],
  ['Winterhalter Klarspüler', 'Winterhalter', REI, [K10, K5]],
  ['Entkalker (Spülmaschine/Kaffeemaschine)', '', REI, [K5, L1]],
  ['Reinigungstabletten Kaffeemaschine', '', REI, [['100 Stk.', 'Packung', []]]],
  ['Milchsystem-Reiniger (Kaffeemaschine)', '', REI, [L1]],
  ['Bierleitungsreiniger', '', REI, [K5]],
  ['Sanitärreiniger', '', REI, [L1]],
  ['Allzweckreiniger', '', REI, [L1, K5]],
  ['Bodenreiniger', '', REI, [K10]],
  ['Händedesinfektion', '', REI, [['0,5 l', 'Flasche', []], L1]],
  ['Handseife (Nachfüllung)', '', REI, [L1, K5]],
  ['Scheuermilch', '', REI, [['0,5 l', 'Flasche', []]]],

  // ================= Housekeeping =================
  // Konzentrate (Dosierung laut Etikett, meist 20–50 ml auf 1 l bzw. 500 ml Sprühflasche)
  ['Dr. Schnell Milizid Sanitärreiniger (Konzentrat)', 'Dr. Schnell', HK, [['1 l', 'Flasche', [['Karton', 6]]], ['10 l', 'Kanister', []]]],
  ['Dr. Schnell Forol Allzweckreiniger (Konzentrat)', 'Dr. Schnell', HK, [['1 l', 'Flasche', [['Karton', 6]]], ['10 l', 'Kanister', []]]],
  ['Dr. Schnell Floorex Bodenreiniger (Konzentrat)', 'Dr. Schnell', HK, [['10 l', 'Kanister', []]]],
  ['Taski Sprint 200 Allzweck-/Glasreiniger (Konzentrat)', 'Diversey', HK, [['1 l', 'Flasche', [['Karton', 6]]], ['5 l', 'Kanister', [['Karton', 2]]]]],
  ['Taski Sani 100 Sanitärreiniger (Konzentrat)', 'Diversey', HK, [['1 l', 'Flasche', [['Karton', 6]]], ['5 l', 'Kanister', [['Karton', 2]]]]],
  ['Taski Sani Calc Kalklöser (Konzentrat)', 'Diversey', HK, [['1 l', 'Flasche', [['Karton', 6]]], ['5 l', 'Kanister', [['Karton', 2]]]]],
  ['Taski Jontec 300 Bodenreiniger (Konzentrat)', 'Diversey', HK, [['5 l', 'Kanister', [['Karton', 2]]]]],
  ['Tana Sanet Zitrotan Sanitärreiniger (Konzentrat)', 'Tana', HK, [['1 l', 'Flasche', [['Karton', 6]]], ['10 l', 'Kanister', []]]],
  ['Tana Tanet SR 15 Allzweckreiniger (Konzentrat)', 'Tana', HK, [['1 l', 'Flasche', [['Karton', 6]]], ['10 l', 'Kanister', []]]],
  ['Glasreiniger (Konzentrat)', '', HK, [['1 l', 'Flasche', [['Karton', 6]]], ['5 l', 'Kanister', []]]],
  ['Desinfektionsreiniger Flächen (Konzentrat)', '', HK, [['1 l', 'Flasche', [['Karton', 6]]], ['5 l', 'Kanister', []]]],
  ['Dr. Becher Sanitärreiniger (Konzentrat)', 'Dr. Becher', HK, [['1 l', 'Flasche', []]]],
  ['Dr. Becher Glasflächen Reiniger', 'Dr. Becher', HK, [['500 ml', 'Flasche', []]]],
  ['Dr. Becher Multi Oberflächen Reiniger', 'Dr. Becher', HK, [['1 l', 'Flasche', []]]],
  ['Dr. Becher Wischpflege (Konzentrat)', 'Dr. Becher', HK, [['1 l', 'Flasche', []]]],
  ['Dr. Becher Küchen Reiniger (desinfizierend)', 'Dr. Becher', HK, [['1 l', 'Flasche', []]]],
  ['Dr. Becher Backofen- und Grillreiniger', 'Dr. Becher', HK, [['1 l', 'Flasche', []], ['5 l', 'Kanister', []]]],
  ['Dr. Becher Fritteusen Rein (Pulver)', 'Dr. Becher', HK, [['5 kg', 'Kilogramm', []]]],
  ['Dr. Becher Milchaufschäumer Reiniger', 'Dr. Becher', HK, [['1 l', 'Flasche', []]]],
  ['Kärcher SanitPro WC- und Grundreiniger CA 10 C (Konzentrat)', 'Kärcher', HK, [['1 l', 'Flasche', []]]],
  ['Kärcher SanitPro Unterhaltsreiniger CA 20 C (Konzentrat)', 'Kärcher', HK, [['1 l', 'Flasche', []]]],
  ['Kärcher SanitPro Unterhaltsreiniger CA 20 R (gebrauchsfertig)', 'Kärcher', HK, [['0,5 l', 'Flasche', [['Karton', 12]]]]],
  ['Kärcher SurfacePro Oberflächenreiniger CA 30 C (Konzentrat)', 'Kärcher', HK, [['1 l', 'Flasche', []]]],
  ['Kärcher SurfacePro Oberflächenreiniger CA 30 R (gebrauchsfertig)', 'Kärcher', HK, [['0,5 l', 'Flasche', [['Karton', 12]]]]],
  ['Kärcher SurfacePro Glasreiniger CA 40 R (gebrauchsfertig)', 'Kärcher', HK, [['0,5 l', 'Flasche', [['Karton', 12]]], ['5 l', 'Kanister', []], ['10 l', 'Kanister', []]]],
  ['Kärcher FloorPro Grundreiniger sauer RM 751', 'Kärcher', HK, [['10 l', 'Kanister', []]]],
  ['Kärcher SurfacePro Glasreiniger Glasal (Konzentrat)', 'Kärcher', HK, [['5 l', 'Kanister', []], ['10 l', 'Kanister', []]]],
  ['Kärcher SurfacePro Glas- und Oberflächenreiniger Sural (Konzentrat)', 'Kärcher', HK, [['10 l', 'Kanister', []]]],
  // Gebrauchsfertig
  ['WC-Reiniger Gel', '', HK, [['750 ml', 'Flasche', [['Karton', 12]]]]],
  ['Kalkreiniger Bad (Sprühflasche)', '', HK, [['750 ml', 'Flasche', [['Karton', 12]]]]],
  ['Glasreiniger (Sprühflasche)', '', HK, [['750 ml', 'Flasche', [['Karton', 12]]]]],
  ['Edelstahlpflege (Spray)', '', HK, [['500 ml', 'Dose', [['Karton', 12]]]]],
  ['Möbelpflege / Holzpolitur', '', HK, [['500 ml', 'Flasche', [['Karton', 12]]]]],
  ['Teppich-Fleckentferner', '', HK, [['500 ml', 'Flasche', [['Karton', 12]]]]],
  ['Schimmelentferner', '', HK, [['500 ml', 'Flasche', [['Karton', 12]]]]],
  ['Abflussreiniger', '', HK, [['1 l', 'Flasche', [['Karton', 12]]]]],
  ['Desinfektionstücher Flächen', '', HK, [['100 Stk.', 'Packung', [['Karton', 12]]]]],
  ['Raumspray / Lufterfrischer', '', HK, [['300 ml', 'Dose', [['Karton', 12]]]]],
  ['Textil-Geruchsentferner', '', HK, [['500 ml', 'Flasche', [['Karton', 12]]]]],
  ['WC-Duftspüler / Urinalsteine', '', HK, [['Packung', 'Packung', []]]],
  // Nachfüllen aus Konzentrat (im Programm unter Lager → Nachfüllen mit dem Konzentrat verknüpfen)
  ['Sprühflasche Sanitärreiniger (aus Konzentrat)', '', HK, [['500 ml', 'Flasche', []]]],
  ['Sprühflasche Allzweckreiniger (aus Konzentrat)', '', HK, [['500 ml', 'Flasche', []]]],
  ['Sprühflasche Glasreiniger (aus Konzentrat)', '', HK, [['500 ml', 'Flasche', []]]],
  ['Sprühflasche Desinfektion (aus Konzentrat)', '', HK, [['500 ml', 'Flasche', []]]],
  ['Wischwasser-Eimer Boden (aus Konzentrat)', '', HK, [['Eimer', 'Stück', []]]],
  ['Seifenspender Gästebad (Nachfüllung)', '', HK, [['Stück', 'Stück', []]]],
  // Zubehör fürs Housekeeping
  ['Sprühflasche leer mit Sprühkopf', '', HK, [['500 ml', 'Flasche', [['Karton', 10]]], ['1 l', 'Flasche', [['Karton', 10]]]]],
  ['Dosierpumpe für 5-/10-l-Kanister', '', HK, [['Stück', 'Stück', []]]],
  ['Mikrofasertücher rot (WC)', '', HK, [['10 Stk.', 'Packung', []]]],
  ['Mikrofasertücher gelb (Bad/Waschbecken)', '', HK, [['10 Stk.', 'Packung', []]]],
  ['Mikrofasertücher blau (Zimmer/Möbel)', '', HK, [['10 Stk.', 'Packung', []]]],
  ['Mikrofasertücher grün (Küche/Theke)', '', HK, [['10 Stk.', 'Packung', []]]],
  ['Glastuch Mikrofaser', '', HK, [['5 Stk.', 'Packung', []]]],
  ['Schwammtücher', '', HK, [['10 Stk.', 'Packung', []]]],
  ['Scheuerschwämme', '', HK, [['10 Stk.', 'Packung', []]]],
  ['Haushaltshandschuhe (Größe M/L)', '', HK, [['Paar', 'Stück', [['Packung', 10]]]]],
  ['Moppbezüge Mikrofaser 40 cm', '', HK, [['Stück', 'Stück', [['Packung', 10]]]]],
  ['Staubsaugerbeutel', '', HK, [['10 Stk.', 'Packung', []]]],
  ['WC-Bürste mit Halter', '', HK, [['Stück', 'Stück', []]]],
  ['Müllbeutel Bad 10 l', '', HK, [['Rolle', 'Rolle', [['Karton', 20]]]]],
  ['Müllbeutel Zimmer 30 l', '', HK, [['Rolle', 'Rolle', [['Karton', 20]]]]],
  ['Hygienebeutel (Damenhygiene)', '', HK, [['100 Stk.', 'Packung', []]]],
  ['Toilettenpapier 3-lagig', '', HK, [['8 Rollen', 'Packung', [['Karton', 9]]]]],
  ['Kosmetiktücher', '', HK, [['100 Stk.', 'Box', [['Karton', 36]]]]],
  ['Seife Flüssig (Nachfüllkanister)', '', HK, [['5 l', 'Kanister', []]]],
  // Gästeartikel (Zimmer)
  ['Duschgel/Shampoo Spender (Zimmer)', '', HK, [['300 ml', 'Flasche', [['Karton', 24]]]]],
  ['Gästeseife einzeln verpackt', '', HK, [['Stück', 'Stück', [['Karton', 50]]]]],
  ['Duschhauben', '', HK, [['Stück', 'Stück', [['Karton', 50]]]]],
  ['Zahnputz-Set (Gast)', '', HK, [['Stück', 'Stück', [['Karton', 50]]]]],
  ['Nähset (Gast)', '', HK, [['Stück', 'Stück', [['Karton', 50]]]]],
  ['Wäschebeutel (Gast)', '', HK, [['Stück', 'Stück', [['Karton', 50]]]]],
];
