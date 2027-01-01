# EK-Service – Einkaufs- und Bestandsmanagement für den Service

Einkaufs- und Bestandsmanagement für den **Servicebereich** eines Hotel- und Restaurantbetriebs.
Läuft als **eigenes Windows-Programm** mit eigenem Programmfenster, z. B. auf einem Dell-Rugged-Tablet oder -Laptop – ohne Browser, ohne Webseite, ohne Datenbankserver und ohne Internet.

> Ein Kücheneinkauf ist bewusst **nicht** umgesetzt. Die Datenbank trennt aber jeden Datensatz nach Bereich (`department`), und der Bereich `kueche` ist bereits angelegt (deaktiviert). Ein Küchenmodul kann deshalb später ohne Umbau ergänzt werden.

---

## Schnellstart auf dem Dell Rugged (Windows 10/11, 64 Bit)

Es gibt zwei gleichwertige Varianten:

- **`EK-Service-Setup-<Version>.exe` (Installer):** Doppelklick – EK-Service wird ohne weitere Fragen für den aktuellen Benutzer installiert (keine Admin-Rechte nötig) und startet sofort. Desktop-Verknüpfung, Startmenü-Eintrag und „EK-Service aktualisieren“ im Startmenü werden angelegt.
- **`EK-Service-Programm-<Version>.zip` (Programmordner):** ZIP entpacken, z. B. nach `C:\EK-Service-Programm\`, im Ordner `EK-Service` auf **`EK-Service.exe`** doppelklicken. Beim ersten Start werden Verknüpfungen auf dem Desktop und im Startmenü angelegt. Wichtig: den ganzen Ordner behalten, nicht nur die EXE herauskopieren.

Danach:

1. EK-Service öffnet sich als **normales Programmfenster** – keine Adressleiste, keine Tabs, kein Browser, kein Konsolenfenster. Fenster schließen = Programm beendet. Ein zweiter Doppelklick holt nur das offene Fenster nach vorne.
   - Windows SmartScreen meldet beim ersten Start eventuell „Unbekannter Herausgeber“, weil das Programm nicht signiert ist. Dann *Weitere Informationen → Trotzdem ausführen* wählen.
   - Die Firewall fragt **nicht** nach: EK-Service ist von außen nicht erreichbar.
2. **Daten der bisherigen Version übernehmen:** Findet EK-Service beim ersten Start einen alten Ordner `ek-data` (z. B. neben der alten `EK-Service.exe` in `C:\EK-Service\`, auf dem Desktop oder in *Downloads*), fragt es: *„Übernehmen“*, *„Anderen Ordner wählen …“* oder *„Neu beginnen“*. Die alten Dateien bleiben dabei unverändert.
3. **Keine Anmeldung nötig:** EK-Service startet direkt – auch nach langer Pause oder über Nacht offen gibt es kein Anmeldefenster. (Nur Handys/Tablets über den WLAN-Zugriff melden sich an, oder wenn in `config.json` `"autoLogin": false` steht: Benutzer `admin`, Passwort `admin`.)
4. Unter **Einstellungen → System** den Betriebsnamen eintragen. Zum Ausprobieren können dort Beispieldaten geladen werden.
5. Unter **Drucker** den Bondrucker anlegen und einen Testdruck auslösen.

Bedienung im Fenster: **F11** Vollbild, **Strg + / Strg − / Strg 0** Schrift größer/kleiner/normal (auch per Zwei-Finger-Zoom), **F5** neu laden.

Alle Daten liegen in **`%APPDATA%\EK-Service\daten`** (unter *Einstellungen → System* gibt es „Datenordner öffnen“):

- `ek-service.db`: Datenbank
- `backups\`: automatische Sicherungen
- `logs\ek-service.log`: Protokoll für die Fehlersuche

Die Daten bleiben bei Updates und auch beim Deinstallieren erhalten.

**Autostart (optional):** Mit `Win+R` → `shell:startup` den Autostart-Ordner öffnen und die Desktop-Verknüpfung dort hineinkopieren.

**Zugriff aus dem WLAN (optional, standardmäßig aus):** Normalerweise läuft EK-Service nur auf diesem Gerät. Unter *Einstellungen → Zugriff & System → Zugriff aus dem WLAN* stellst du **WLAN (https)** ein. Danach startet das Programm neu, und Handys und Tablets erreichen das ganze Programm verschlüsselt unter `https://<IP>:8080`; die Adressen stehen dort. Beim ersten Aufruf warnt der Browser einmal vor dem selbst erstellten Zertifikat: „Erweitert → Trotzdem fortfahren“. Die Windows-Firewall fragt einmalig nach, dort „Private Netzwerke“ erlauben. Die alte, unverschlüsselte Variante **WLAN (http)** gibt es weiterhin. Wer lieber direkt die Datei bearbeitet, trägt in der `config.json` im Datenordner `"lanAccess": true` ein, und für http zusätzlich `"lanHttps": false`. Für den Handy-Rundgang mit QR-Code braucht es das alles nicht, der hat seinen eigenen verschlüsselten Zugang.

**Aufbau des Programms** – vier Punkte im Menü:

| Menü | Inhalt |
|---|---|
| 🏠 **Start** | großer Knopf **„Einkauf starten“**, fertige und offene Listen, Hinweis auf knappe Artikel |
| 🛒 **Einkaufen** | Reiter *Einkaufslisten*, *Zählungen*, *Schnellmodus* |
| 📦 **Artikel** | Artikel anlegen und pflegen, Etiketten, Tabelle einfügen |
| ⚙️ **Einstellungen** | Reiter *Lieferanten*, *Kategorien & Lagerorte*, *Drucker*, *System* (E-Mail, Datensicherung, Updates), *Benutzer*, *Protokoll* |

---

## So läuft ein Einkauf (geführte Bestandszählung)

Der Ablauf funktioniert wie in Inventursystemen großer Firmen:

1. Auf der Startseite **„🛒 Einkauf starten“** antippen und bei **„Wo kaufst du ein?“** den Einkaufsort antippen, z. B. *Großmarkt* (oder *Überall*), dann **„Los geht’s“**. Mit einem gewählten Lieferanten gehst du einfach **alle seine Artikel** durch. Lagerort, Kategorie und MIN/MAX spielen dann keine Rolle. Unter *Weitere Optionen* kannst du bei *Überall* optional Lagerorte und Kategorien eingrenzen (nichts ändern heißt alles) oder eine Liste ohne Zählen anlegen.
2. Das System legt einen **Zählbeleg** (z. B. `INV-00001`) und eine leere **Einkaufsliste** (z. B. `EK-00002`) an.
3. Es führt dich in Laufwegreihenfolge Artikel für Artikel durchs Lager: *„Coca-Cola 0,2 l – Wie viele Kästen sind noch da?“*
4. Du tippst die Menge über den großen Ziffernblock ein, z. B. **2**. Das System zeigt sofort: **„🛒 Nachkaufen: 8 Kästen (auffüllen bis MAX 10)“**.
5. **„Speichern & weiter“** bucht den Bestand und setzt die 8 Kästen **automatisch auf die Einkaufsliste**. Danach kommt der nächste Artikel.
   - Die Menge lässt sich mit −/+ anpassen; eine manuelle Menge wird bei einer Nachzählung nicht überschrieben.
   - Schnelltasten: *Nichts mehr da (0)*, *Unverändert*, *Voll (MAX)*.
   - *Überspringen*: Der Artikel bleibt „nicht kontrolliert“ und wird **nicht** als 0 gewertet.
   - Was bereits auf einer anderen offenen Bestellung steht, wird abgezogen. So entstehen keine Doppelbestellungen.
6. Am Ende zeigt die Übersicht den Bestellvorschlag und die **Soll/Ist-Differenzen** zur letzten Zählung (Verbrauch/Schwund). Von dort geht es direkt zur Einkaufsliste mit Bondruck, PDF und Freigabe.

7. Zum Schluss **„✓ Fertigstellen“** drücken. Die Einkaufsliste wird einkaufsbereit, und es erscheinen vier große Knöpfe:
   - **📄 PDF ansehen**: öffnen, speichern, weiterleiten.
   - **🖨️ A4 drucken**: druckfertige A4-Seite mit Abhak-Kästchen. Der Windows-Druckdialog öffnet sich automatisch; Drucker auswählen, fertig.
   - **🧾 Bon drucken**: direkt auf den Bondrucker, ohne Dialog.
   - **✉️ E-Mail senden**: PDF als Anhang an Standard-Empfänger oder Lieferanten (mit einem Tipp hinzufügbar).

   Fertige Listen stehen **2 Tage** (einstellbar unter *Einstellungen → System*) auf der Startseite mit denselben Knöpfen. Danach verschwinden sie aus dieser Schnellansicht, bleiben aber dauerhaft unter *Einkaufslisten* gespeichert.

**E-Mail einrichten (einmalig):** *Einstellungen → System → E-Mail-Versand*. Anbieter antippen (Gmail, Outlook/Microsoft 365, IONOS, Strato, GMX, WEB.DE, T-Online), dann Benutzer, Passwort und Absender eintragen und **„Test-E-Mail senden“**. Bei Gmail und Microsoft ist ein **App-Passwort** nötig, nicht das normale Passwort. Das Passwort wird in der lokalen Datenbank gespeichert und nie an die Oberfläche zurückgegeben.

**Sonderwünsche:** Vor dem Fertigstellen fragt das Programm: *„Noch Sonderwünsche?“*. Hier kommt alles hinein, was nicht in der Artikelliste steht: ein neuer Wein zum Probieren, Deko für eine Feier, ein Wunsch vom Küchenchef.

- Eintragen: Bezeichnung, Menge, Einheit, Lieferant (optional), Preis (optional) und Bemerkung. Mit „+ Hinzufügen & weiteren“ gehen mehrere nacheinander.
- Gibt es den Artikel schon, schlägt das Programm ihn beim Tippen vor. So entstehen keine Doppelungen.
- Sonderwünsche erscheinen auf Bon, A4, PDF und E-Mail unter **„Sonderwünsche“** und lassen sich wie jede Position abhaken und beim Wareneingang buchen. Sie haben keine Bestandsführung und keine MIN/MAX-Grenze.
- In jeder Einkaufsliste gibt es zusätzlich **„✍️ + Sonderwunsch“**.
- **Kommt der neue Wein gut an:** In der Liste auf **„→ Artikel“** tippen. Er wird ein fester Artikel mit MIN/MAX; alternativ wird er einem vorhandenen Artikel zugeordnet.

Mit Tastatur geht es noch schneller: Zahl tippen und *Enter* drücken. Alle Zählbelege bleiben unter **Bestandszählungen** nachvollziehbar und lassen sich als CSV exportieren.

## Artikel nach Kategorien

Unter **Artikel** erscheinen zuerst die Kategorien als Kacheln (Alkoholfreie Getränke, Bier, Wein, Spirituosen …). Jede Kachel zeigt, wie viele Artikel darin sind und wie viele nachgekauft werden müssen. Wenn du eine Kachel antippst, siehst du nur diese Artikel. **← Alle Kategorien** bringt dich zurück. Die Suche und die Filter durchsuchen weiterhin alle Artikel. Über *Alle Artikel* bekommst du die komplette Liste.

**Alle Artikel zurücksetzen** steht unten in der Übersicht und ist nur für Administratoren. Damit fängst du mit der Artikelliste von vorne an. Gelöscht werden alle Artikel mit Barcodes, Einkaufslisten, Zählungen und Bestandshistorie. Kategorien, Lieferanten, Lagerorte, Benutzer, Drucker und Einstellungen bleiben erhalten. Vorher legt das Programm automatisch eine Sicherung an. Nach dem Löschen kannst du es mit **Rückgängig machen** sofort wiederherstellen, und später geht das über *Einstellungen → Datensicherung*. Willst du nur einzelne Fehler zurückholen, stellst du dort eine Sicherung von vorher wieder her.

## Artikel schnell anlegen (viele auf einmal)

*Artikel →* **„Schnell anlegen“** – für die Ersteinrichtung oder wenn viel Neues dazukommt. Oben einmal **Bereich (Lagerort)** und **Lieferant** für alle wählen (oder leer lassen), dann:

- **Aus Katalog ankreuzen:** suchen („cola“, „tonic“, „augustiner“) oder nach Kategorie filtern und einfach anhaken – Einheit und Gebinde (z. B. *Flasche · Kasten à 24*) kommen aus dem Katalog. Schon angelegte Artikel sind ausgegraut.
- **Eintippen / einfügen:** eine Zeile pro Artikel: *Name, Zähleinheit, Bestellt in, à, MIN, MAX*. Beim Tippen schlägt der Katalog vor und füllt Einheit und Gebinde aus; **Enter** springt ins nächste Feld, am Zeilenende kommt eine neue Zeile. Eine **Liste aus Excel oder Notizen** (ein Artikel pro Zeile, optional mit MIN und MAX daneben) einfach ins erste Namensfeld einfügen – sie wird auf Zeilen verteilt.
- **„… Artikel anlegen“** – fertig. Artikelnummern werden automatisch vergeben, fehlende Einheiten und Kategorien angelegt, doppelte Namen übersprungen. Danach z. B. unter *Einstellungen → Kategorien & Lagerorte* je Bereich die Etiketten drucken.

## Artikel anlegen mit Produktkatalog

Beim Anlegen eines Artikels einfach den Namen tippen, z. B. „cola“, „augustiner“ oder „monin vanille“. Der **eingebaute Produktkatalog** zeigt passende Vorschläge mit Größe und Gebinde, z. B. *Coca-Cola 1,0 l · Flasche · Kasten à 12*.

- Ein Tipp füllt **Name, Hersteller, Kategorie, Größe und Zähleinheit (Flasche, Dose, Fass …)** aus und wählt die typische **Bestelleinheit (Kasten/Karton)** vor.
- Unter **„Wie wird bestellt?“** lässt sich jederzeit umschalten: *einzeln* oder *Kasten à 24/20/12*, *Karton à 6/12/24* bzw. *anders …*. Damit schlägt die Zählung später ganze Kästen statt einzelner Flaschen vor.
- Gibt es den Artikel schon, warnt das Programm vor einer Doppelanlage. Die Artikelnummer wird automatisch vergeben, wenn das Feld leer bleibt.
- Der Katalog funktioniert offline und enthält rund 900 Einträge: Softdrinks, Wasser, Säfte, Bier, Wein, Sekt, Spirituosen, Liköre, Sirups, Cocktailzutaten, Kaffee/Tee, Verbrauchsmaterial und Reinigung.
- **Getränke-Datenbank** mit den Hausgetränken:
  - Die Weine der **Genossenschaftskellerei Heilbronn** (laut Weinpreisliste 2026) in 1,0 l, 0,75 l und 0,25 l, dazu Sekt, Secco, Glühwein und ZERO. Suche z. B. „heilbronn trollinger“.
  - **Prinz** Obstler und Alte Sorten, **Alde Gott** und **Lichtenauer** Wasser (Spritzig, Medium, Pur) mit 0,75 l im 12er-Kasten.
  - **Tippner** Pils, Hefeweizen und Kupfer als Fass, **Wernesgrüner** Pils und Alkoholfrei, **Paulaner** Hefe-Weißbier Alkoholfrei.
- Er enthält **typische Gebinde, aber bewusst keine Preise und keine EAN-Nummern**. Bitte mit dem eigenen Lieferanten abgleichen.
- Auch beim Sonderwunsch schlägt der Katalog Name und Einheit vor.
- Das Formular zeigt nur das Nötigste: **Name, Einheit, Wie wird bestellt?, MIN, MAX, Lieferant** (und Anfangsbestand). Kategorie, Lagerort, Preis, Barcodes, Bild und Bemerkungen stehen zugeklappt unter **„Weitere Angaben“**.

## Fassbier in Gläsern zählen

Ein Fass wird **nicht als „1 Fass“ gezählt, sondern in Ausschank-Portionen**.
- Beim Anlegen wählst du die **Fassgröße** (20, 30 oder 50 l) und die **Glasgröße** (0,2 bis 0,5 l oder Liter). Das Programm rechnet selbst um, z. B. *30 l in Gläsern à 0,4 l = 75 Gläser je Fass*.
- Bestand, MIN und MAX gelten dann in Gläsern. Nachgekauft wird trotzdem in ganzen Fässern.
- In „Schnell anlegen“ legt die Auswahl **„Fassbier zählen in …“** die Glasgröße für alle Fässer fest. Das Programm merkt sich die Auswahl.
- Beim Zählen gibt es **+¼, +½, +¾ und +1 Fass** als Tasten. Darunter steht z. B. „≈ 1,5 Fässer · 45 l“.

## MIN/MAX von Claude berechnen lassen und per Tabelle einfügen

1. **Artikel → „Tabelle einfügen (MIN/MAX)“** öffnen.
2. **„Anfrage für Claude kopieren“** antippen, optional nur für einen Lieferanten. Kopiert wird eine fertige Anfrage mit deinen aktuellen Artikeln als Tabelle.
3. Die Anfrage in Claude einfügen und kurz den Betrieb beschreiben (Öffnungstage, Gäste pro Woche, wie oft eingekauft wird, Verbrauch). Claude antwortet mit einer Tabelle mit MIN, MAX, Bestelleinheit (z. B. Karton à 6) usw.
4. Die Antwort-Tabelle in das Feld einfügen. Mitkopierter Text vor oder nach der Tabelle stört nicht. Es funktionieren auch Tabellen aus Excel und CSV.
5. **Vorschau**: Für jeden Artikel siehst du, was sich ändert (z. B. „MIN 2 → 3, MAX 6 → 12“), welche Artikel neu angelegt werden und welche Zeilen Fehler haben.
6. **Übernehmen**. Ab jetzt nutzt jede Bestandszählung diese Werte.

Spalten werden über ihren Namen erkannt, z. B. *Artikel/Bezeichnung*, *MIN/Mindestbestand*, *MAX/Zielbestand*, *Lieferant/Einkaufsort*, *Bestelleinheit*, *Inhalt je Bestelleinheit/Stück pro Karton*, *EK netto*. Artikel werden über die Artikelnummer gefunden, sonst über den Namen. Leere Zellen ändern nichts.

## Bestelleinheiten (zählen in Flaschen, bestellen in Kartons)

Pro Artikel lassen sich eine **Bestelleinheit** und ihr **Inhalt** hinterlegen, z. B. *Karton à 6 Flaschen*. Gezählt wird weiter in Flaschen. Vorgeschlagen werden aber immer ganze Kartons: *„Nachkaufen: 2 Kartons (= 12 Flaschen)“*. Mit −/+ änderst du die Menge kartonweise oder trägst sie selbst ein. Bon und PDF drucken „2 Kartons“, darunter „= 12 Flaschen“.

**Einzeln oder im Gebinde – überall wählbar:**
- **Handy:** Nach dem Scannen gibt es oben den Umschalter **Flaschen | Kartons à 6**. Bei *Flaschen* springt der Knopf **„+ 1 Karton (6 Flaschen)“** gleich um 6 weiter. Unter der Zahl steht z. B. „= 1 Karton + 2 Flaschen“.
- **Liste am PC und Einkaufsmodus:** Unter der Menge wählst du, was −/+ verändert: **„± 1 Flasche“** oder **„± 1 Karton“**.
- **Zählung:** Bei der Nachkaufmenge stellst du um zwischen **einzeln** und **Karton à 6**.
- **Bon, PDF und E-Mail** drucken angebrochene Gebinde als **„1 Karton + 2 Flaschen“**, nicht als „1,333 Kartons“.

**Bestellart und Kategorie schnell umstellen:**
- In der **Artikelliste** gibt es die Spalten **Kategorie** und **„Bestellt in“** als Auswahl direkt in der Zeile, z. B. *einzeln*, *Karton à 6* oder *Kasten à 24*.
- Mehrere Artikel änderst du auf einmal: links anhaken, dann oben Kategorie, Bestellart und/oder Lagerort wählen und **Übernehmen**.
- **Spirituosen und Liköre** werden aus dem Katalog **einzeln** angelegt. Den Karton gibt es als Auswahl, er ist aber nicht vorgewählt. Softdrinks, Wasser und Bier kommen weiter im Kasten.

Die Verpackung ist nur die Einkaufseinheit. **Der Bestand zählt immer in einzelnen Flaschen.**
- **Zählen:** Die Taste **„+ 1 Kasten (20)“** zählt einen ganzen Kasten dazu. Unter der Zahl steht z. B. „= 2 Kästen + 7 Flaschen“.
- **Wareneingang:** Du trägst ein, was geliefert wurde, z. B. **„2 Kästen + 3 Flaschen“**. Gebucht werden 43 Flaschen.

## Abgleich mit einem anderen Gerät (holen / rüberschieben)

Wenn EK-Service auf zwei Rechnern läuft (z. B. Dell im Lager und PC im Büro), holst du auf dem Gerät, an dem du gerade sitzt, den Stand vom anderen oder schiebst deinen rüber. Das steht unter *Einstellungen → Abgleich mit anderem Gerät*.

1. **Gerät, das erreicht werden soll** (z. B. der Dell): „Zugriff aus dem WLAN“ auf **WLAN (https)** stellen und **Abgleich erlauben** anhaken. Danach stehen dort die Adresse und ein **Abgleich-Code**.
2. **Anderes Gerät:** Adresse und Code eintragen, dann *Speichern und verbinden*. Die Tabelle zeigt beide Stände nebeneinander: zuletzt geändert, Änderungen seit dem letzten Abgleich, Artikel, Listen. Darunter steht ein Tipp, welche Richtung passt.
3. **Von dort holen** ersetzt den Stand auf diesem Gerät. **Dorthin schieben** ersetzt den Stand auf dem anderen.

**Wenn „Das andere Gerät antwortet nicht“ erscheint:** Auf dem angesprochenen Gerät unter *Zugriff & System* auf **Firewall freigeben** drücken. Windows fragt dabei nach Administrator-Rechten. Wurde die Firewall-Abfrage beim ersten Start weggeklickt, sperrt Windows das Programm sonst still. Steht das WLAN dort als „Öffentlich“, muss es in den Windows-Einstellungen auf „Privat“ umgestellt werden.

Übertragen wird beim Holen/Schieben immer der **komplette** Datenstand, also Artikel, Listen, Bestände und Benutzer. Wer auf beiden Geräten gleichzeitig ändert, wird gewarnt, weil die Seite, die überschrieben wird, ihre Änderungen verliert. Vor jedem Überschreiben legt das Programm auf der betroffenen Seite automatisch eine Sicherung an. Gerätename, Abgleich-Einstellungen, Handy-Zugang und Zertifikat bleiben auf jedem Gerät erhalten, ebenso die Anmeldungen. Beide Geräte sollten dieselbe EK-Service-Version haben; ist das andere neuer, bittet das Programm zuerst um ein Update. Die Verbindung läuft verschlüsselt. Das Zertifikat des anderen Geräts wird beim ersten Kontakt gemerkt, ein anderes wird später abgelehnt.

### Artikel zusammenführen (nichts wird überschrieben)

Wurden auf beiden Geräten neue Artikel angelegt, ohne dazwischen abzugleichen, hilft **Artikel zusammenführen** im selben Bereich. Zuerst kommt eine Vorschau: welche Artikel hierher kommen, welche zum anderen Gerät gehen und wie viele auf beiden gleich sind. Danach hat jedes Gerät alle Artikel.

- Artikel werden über den **Namen** erkannt (Groß-/Kleinschreibung und doppelte Leerzeichen egal). Vorhandene Artikel werden nicht verändert. Bestände, Einkaufslisten, Nachfüll-Wünsche und Bilder bleiben auf jedem Gerät, wie sie sind.
- **Gleicher Artikel, verschiedene Nummern** (z. B. auf dem PC gedruckt, auf dem iPad nochmal angelegt): Der Artikel bekommt auf jedem Gerät die Nummer vom anderen dazu. Jedes schon gedruckte Etikett funktioniert dann auf beiden Geräten, nichts muss überklebt werden.
- **Gleiche Nummer, verschiedene Artikel:** Jedes Gerät zählt seine Etiketten-Nummern (EK000123) selbst hoch, deshalb kann dieselbe Nummer auf beiden Geräten an verschiedene Artikel vergeben sein. Die Nummer behält der Artikel, dessen Etikett **schon gedruckt** ist. Sind beide gedruckt, behält sie das ältere Etikett. Der andere Artikel bekommt auf beiden Geräten eine neue Nummer (EK9…). In der Vorschau kannst du das je Nummer mit einem Tipp umstellen. War das umnummerierte Etikett noch nie gedruckt, muss nichts überklebt werden. Sonst öffnet *Etiketten neu drucken* danach direkt den P-touch-Dialog, und die neue Nummer gilt auf beiden Geräten.
- Ab Version 1.5.57 merkt sich das Programm bei jedem Etikettendruck, welche Nummer gedruckt wurde. Ältere Nummern gelten als gedruckt.
- Strichcodes vom Hersteller (EAN), die auf dem anderen Gerät schon zu einem anderen Artikel gehören, werden nicht übernommen, nur gemeldet.
- Vorher wird auf beiden Geräten automatisch gesichert. Beide Geräte brauchen mindestens Version 1.5.57.

## Lieferscheine (z. B. Bierfässer)

Unter **Einkaufen → Lieferscheine** gibt es ein einfaches Formular zum Ausdrucken: Wie viele **neue Fässer** sind gekommen, wie viel **Leergut** ging zurück?

- **Neuer Lieferschein:** Datum und Lieferant (aus der Liste oder frei eingetragen, z. B. „Brauerei …“) angeben. Positionen kommen über *Artikel hinzufügen* (Fässer stehen oben) oder als *Eigener Posten* (z. B. „CO2-Flasche 10 kg“) dazu. Je Position gibt es „Neu erhalten“ und „Leergut zurück“ mit −/+. Unten stehen die Summen.
- Ein neuer Lieferschein übernimmt die Positionen des letzten, mit Menge 0. Du musst nur noch die Zahlen eintragen.
- **Drucken:** *A4 drucken* (Formular mit Unterschriftsfeldern „Übergeben“ und „Erhalten“) oder *Bon* auf dem Bondrucker. Jeder Lieferschein bekommt eine Nummer (LS-00001 …) und lässt sich später wieder öffnen, ändern und nachdrucken.
- Der Lieferschein ist nur ein Formular: Er **verändert keinen Bestand**.

## Mehrere Flaschengrößen je Artikel (Aperol, Lillet …)

Manche Ware gibt es im Laden in mehreren Größen, z. B. Aperol 0,7 / 1 / 1,5 l. Der Artikel und sein QR-Code bleiben **einer**, die Größe wählst du erst beim Einkauf.

- **Einrichten:** Artikel öffnen → *Weitere Angaben* → **Flaschengrößen & Regel**. Die Hauptgröße ist die „Gebindegröße“ mit dem Einkaufspreis des Artikels. Weitere Größen mit Preis dazu eintragen, oder *Größen aus dem Katalog übernehmen*.
- **Regel:** *Immer die Hauptgröße* oder *Die günstigste* (niedrigster Preis je Liter). „Günstigste“ rechnet nur mit Größen, bei denen ein Preis steht (mindestens zwei, sonst gilt die Hauptgröße). Der Inhalt wird aus der Bezeichnung gelesen („1,5 l“, „700 ml“).
- **Am Handy:** Nach dem Scannen stehen die Größen mit Preis und Preis je Liter zur Wahl. Die Regel wählt eine vor, der günstigste hat eine Markierung. Frei umwählen geht immer.
- **Auf der Liste:** Die gewählte Größe steht beim Artikel (statt der Hauptgröße) und der Preis ist der dieser Größe, auch in PDF, A4 und Bon. Pro Artikel gilt **eine Größe je Liste**: Wählst du eine andere, ersetzt sie die alte.
- **Mengen:** Die Menge zählt Flaschen, egal welche Größe. Bestand, MIN/MAX und „schon bestellt“ rechnen nicht auf Liter um. Bei Größen außer der Hauptgröße gibt es keine Karton-Umschaltung.
- **Am PC:** In der Einkaufsliste steht bei solchen Artikeln eine Größenauswahl. Beim Umstellen zieht der Preis der Größe mit.
- *Artikel zusammenführen* und *Duplizieren* nehmen Größen und Regel mit. Im **CSV-Export/-Import** stehen sie in den Spalten „Weitere Größen“ (z. B. `1 l=12,50 | 1,5 l=21`) und „Größen-Regel“ (`Hauptgröße` oder `Günstigste`). Fehlt die Spalte beim Import, bleiben die Größen, wie sie sind. Ist sie leer, werden die weiteren Größen gelöscht.

## Smarter Einkauf: Angebote vergleichen („kauf da“)

Beispiel Cola: Beim Stammlieferanten kostet die Flasche 1,49 €, Getränke Hans hat diese Woche ein Angebot für 1,09 €. Das Programm rechnet aus, wo du kaufen solltest.

- **Preise eintragen:** Artikel öffnen → *Weitere Angaben* → **Preise je Lieferant & Angebote**. Je Zeile kommen hier der Lieferant, die Größe (falls mehrere), der Preis je Einheit netto (wie der Einkaufspreis), *Angebot ab/bis* und eine Notiz („Prospekt KW 52“) hinein. Ohne „bis“ gilt der Preis dauerhaft. Beim Stammlieferanten gilt ohne Eintrag der Einkaufspreis des Artikels. Oben steht, wer heute am günstigsten ist.
- **Regeln:**
  - Ein laufendes Angebot schlägt beim selben Lieferanten den Dauerpreis.
  - Abgelaufene oder noch nicht begonnene Angebote zählen nicht. „Bis“ gilt einschließlich des Tages.
  - Verglichen wird dieselbe Größe. Ist eine andere Größe je Liter günstiger, erscheint ein Tipp.
- **Auf der Liste:** Der Knopf **Smarter Einkauf** zeigt je Position den günstigsten Lieferanten, die Ersparnis und alle bekannten Preise. Häkchen setzen, dann *Ausgewählte übernehmen*: Lieferant und Preis der Position werden umgestellt. Danach bestellst du wie gewohnt je Lieferant.
- **Versand und Mindestbestellwert** sind berücksichtigt:
  - Ein Lieferant, der noch nicht auf der Liste steht, wird nur empfohlen, wenn die Ersparnis seine Versandkosten übersteigt.
  - Wird ein Mindestbestellwert danach nicht erreicht, steht ein Hinweis dabei.
- Stellst du in der Liste von Hand einen anderen Lieferanten ein, zieht der dort hinterlegte Preis automatisch mit.
- **Wichtig:** Es gibt **keine automatische Preisabfrage aus dem Internet**. Preise und Angebote (z. B. aus dem Prospekt) trägst du selbst ein. *Duplizieren* und *Artikel zusammenführen* nehmen sie mit.

## Anmeldungen im Protokoll (mit Gerät)

Jede Anmeldung steht unter *Einrichtung → Protokoll* mit Name, Uhrzeit und **Gerät**: „Anmeldung“, „Anmeldung (Handy)“, „Anmeldung (automatisch beim Start)“ und „Anmeldung fehlgeschlagen“.

- **Am Programm selbst:** „dieses Gerät (Büro-PC)“, also der Gerätename aus dem Abgleich bzw. der Rechnername.
- **Am Handy:** Den echten Namen („Annas iPhone“) gibt ein Browser nicht heraus. Deshalb kann man auf der Kontoauswahl am Handy einmal **Name dieses Handys** eintragen (z. B. „Dienst-iPhone Bar“). Das Handy merkt sich den Namen. Ohne Namen steht der Gerätetyp da (iPhone, iPad, Android mit Modell).
- **Andere Browser im WLAN:** Gerätetyp und IP-Adresse.

## Mit Windows starten

*Einstellungen → Mit Windows starten* (Schalter): EK-Service öffnet sich dann automatisch, sobald der Rechner hochgefahren und du angemeldet bist. Der Schalter erscheint nur in der installierten Windows-Version, nicht im Browser. Wieder ausschalten geht an derselben Stelle, oder in Windows unter *Einstellungen → Apps → Autostart*.

## Updates – automatisch im Programm

EK-Service sucht **beim Start und alle 6 Stunden** selbst nach einer neuen Version. Ein Link ist nicht nötig. Gibt es eine, erscheint oben ein blauer Hinweis:

> ⬆️ Neue Version 1.5.23 ist da (du hast 1.5.20). **[Jetzt aktualisieren]** [Später]

*Jetzt aktualisieren* → kurz bestätigen („Was ist neu?“ lässt sich aufklappen) → EK-Service lädt die Version mit Fortschrittsanzeige herunter, prüft die Prüfsumme, schließt sich, spielt das Update ein und **startet von selbst neu**. Vorher werden Datenbank und alte Version gesichert; bei einem Fehler bleibt der alte Stand erhalten. Von Hand geht es unter **System → Programm-Update → „Nach Updates suchen“**.

- Die neuen Versionen kommen von der Projektseite auf GitHub (*Releases*). Jeder erfolgreiche Windows-Build wird dort mit fortlaufender Versionsnummer veröffentlicht, nachdem er auf einem Windows-Server installiert und getestet wurde. Die drei neuesten Versionen bleiben stehen.
- **Kleine Update-Pakete:** Ändert sich nur das Programm selbst (nicht die Electron-Laufzeit), lädt EK-Service nur ein Paket von etwa 1–2 MB statt des ganzen Installers (rund 113 MB). Das Paket liegt in `%APPDATA%\EK-Service\update-pakete`. Vor dem Umschalten wird die Datenbank gesichert. Startet die neue Version nicht sauber, nimmt EK-Service beim nächsten Start automatisch wieder die installierte Version und bietet stattdessen das große Update an. Notfalls hilft der Start mit `--ohne-paket`. Wichtig: Das erste Update, das den Paket-Lader mitbringt, kommt noch einmal als großer Download.
- Installierte Version → es wird der Installer eingespielt; Programmordner-Version → das ZIP.
- Ohne Internet: Hinweis kommt einfach nicht, EK-Service läuft normal weiter.
- Abschalten oder eigene Quelle (z. B. NAS): `config.json` im Datenordner mit `{ "updateCheck": false }` bzw. `{ "updateUrl": "https://…/latest.json" }`. Format: `{ "version": "1.6.0", "notes": "…", "zip": { "url": "…", "sha256": "…" }, "setup": { "url": "…" } }`.

### Update von Hand (EK-Service-Update.bat)

Die Update-Datei **`EK-Service-Update.bat`** liegt im Programmordner; bei der installierten Variante gibt es dafür im Startmenü den Eintrag **„EK-Service aktualisieren“**. Doppelklick, und das Update läuft geführt:

1. **[1] Update holen:** Einfach **Enter** – die neueste Version wird automatisch gefunden und geladen. Alternativ einen eigenen Link zur ZIP- oder Setup-Datei einfügen (Rechtsklick fügt ein); er wird gespeichert. Dropbox-, Google-Drive- und OneDrive-Teilen-Links werden automatisch in Direkt-Downloads umgewandelt.
2. **[2] Update aus heruntergeladener Datei:** ZIP/Setup einfach ins Fenster ziehen. Enter nimmt automatisch die neueste EK-Service-Datei aus dem Download-Ordner.
3. **[3] Vorherige Version wiederherstellen:** falls nach einem Update etwas nicht passt.
4. **[4] Desktop-Verknüpfung „EK-Service aktualisieren“** anlegen.

Die Datei erkennt selbst, was eingespielt wird:
- **Programmordner (ZIP):** ersetzt den Programmordner, alte Dateien werden entfernt. Die vorige Version wird in `alte-versionen\` gesichert.
- **Installer (EK-Service-Setup.exe):** installiert still über die vorhandene Installation.
- **Umstieg von der alten Einzel-EXE:** einfach die Update-Datei neben der alten `EK-Service.exe` mit dem neuen ZIP ausführen. Danach steht dort der neue Programmordner; die alte EXE liegt in `alte-versionen\`, beim ersten Start werden die Daten übernommen.

Bei jedem Update geschieht automatisch:
- Prüfung, ob der Download wirklich EK-Service ist und keine Webseite.
- Warten, bis EK-Service geschlossen ist (oder auf Nachfrage beenden).
- **Sicherung** der **Datenbank** (`backups\…_vorupdate.db`) und der alten Programmversion.
- Bei einem Fehler wird der alte Stand wiederhergestellt.
- Anzeige alte → neue Version, auf Wunsch Neustart.

Die Daten bleiben bei Updates unverändert; neue Programmversionen passen die Datenbank beim ersten Start automatisch an.

## Bestellen mit einem Knopf (je Lieferant per E-Mail oder Bon)

Beim **Lieferanten** einmal einstellen, wie die Bestellung rausgeht (*Einstellungen → Lieferanten → Lieferant antippen → „📤 Bestellung geht raus per …“*):
- **✉️ E-Mail** – der Lieferant bekommt nur seine Artikel als Text und als PDF (E-Mail-Versand vorher unter *Einstellungen → System* einrichten),
- **🧾 Bon drucken** – ein eigener Bon je Lieferant auf dem Bondrucker (auch per WLAN/Netzwerk), z. B. für den Großmarkt oder zum Telefonieren,
- **⏸️ Gar nicht senden**.

In der fertigen Einkaufsliste (oder auf der Startseite bei „Fertige Einkaufslisten“) auf **„📤 Bestellen“** tippen: Die Übersicht zeigt je Lieferant den Weg und mögliche Probleme (z. B. keine E-Mail-Adresse, kein Drucker, Mindestbestellwert). **„Jetzt bestellen“** schickt alles los. Sind alle Lieferanten erledigt, steht die Liste danach auf „Bestellt“; fehlgeschlagene lassen sich nach dem Beheben erneut schicken.

## Rundgang mit dem Handy (Handy scannt, PC sammelt und druckt)

Das Scan-Fenster am Handy hat ein neues Aussehen: Eckrahmen mit Scan-Linie, oben Schließen, Modus und Taschenlampe, unten die zuletzt gescannte Ware und **Code eintippen** (wenn ein Etikett beschädigt ist). Der Rahmen blitzt grün auf, sobald ein Code erkannt ist. In der Mengenabfrage gibt es oben eine **Schnellwahl** (1, 2, 3 … bzw. 1/2/3 Kästen), **+ und − lassen sich gedrückt halten**, und die **zuletzt gewählte Menge** je Artikel ist vorbelegt.

Beim Scannen piept es kurz, am Handy beim Erkennen eines QR-Codes in der Live-Kamera, am PC bei jedem Scan eines Handscanners. Das Handy muss dafür leise-Taste aus und Medienlautstärke an haben.

Am schnellsten erfasst du einen Einkauf so: Du gehst mit dem Handy herum, und am PC entsteht dabei die Liste.
1. Am PC **Einkauf starten → „Mit dem Handy scannen“** antippen. Das Programm legt eine neue Liste an und zeigt einen **QR-Code**. Bei einer offenen Liste geht das auch über den Knopf **„Handy verbinden“**.
2. Das Handy muss im selben WLAN sein. Scanne mit der Kamera den QR-Code. Die Seite öffnet sich, und die Kamera scannt sofort am Stück. Eine Kontoauswahl oder ein Passwort braucht es nicht: Das Handy schreibt unter deinem Namen in genau diese Liste.
3. Geh herum und scanne die Etiketten. Nach jedem Etikett fragt das Handy, wie viel. Die Menge steht sofort am PC, der live mitzählt („Verbunden: Pixel 7 · 12 Positionen“).
4. Wenn du einen Artikel nochmal scannst, kannst du die Menge ändern. Sie wird nicht doppelt gezählt.
5. Tippe auf dem Handy **„Fertig – am PC weiter“**. Am PC prüfst du die Liste und druckst sie als Bon, A4 oder PDF, oder du bestellst direkt.

Gut zu wissen:
- Der QR-Code gilt 15 Minuten, mehrere Handys können gleichzeitig mitscannen.
- „Handy trennen“ meldet alle Handys sofort ab.
- Sobald die Liste bestellt oder abgeschlossen ist, endet die Verbindung von selbst.
- Dafür muss der Mitarbeiter-Handyzugang unten nicht eingeschaltet sein.
- Beim ersten Mal warnt das Handy wegen des eigenen Zertifikats, siehe unten.

## Warnung „Diese Verbindung ist nicht privat“ abschalten

Das Handy verbindet sich verschlüsselt mit dem PC. Weil der PC sein Zertifikat selbst ausstellt, warnt der Browser beim ersten Mal. Für den Moment reicht *„diese Website besuchen“*. Dauerhaft weg bekommst du die Warnung so: Auf dem Handy erscheint unten der Knopf **„Warnung ‚nicht privat‘ abschalten“**. Er führt Schritt für Schritt durch die Einrichtung.

- **iPhone/iPad:** *Profil laden* → Einstellungen → *Profil geladen* → *Installieren*. Danach Einstellungen → Allgemein → Info → *Zertifikatsvertrauenseinstellungen* → „EK-Service Zertifizierungsstelle“ einschalten.
- **Android:** *Zertifikat laden* → Einstellungen → Sicherheit → Verschlüsselung und Anmeldedaten → *Zertifikat installieren* → *CA-Zertifikat*.

Das musst du nur einmal pro Handy machen. EK-Service hat eine eigene, gleichbleibende Zertifizierungsstelle. Das Server-Zertifikat stellt das Programm selbst neu aus, wenn sich die WLAN-Adresse des PCs ändert oder es abläuft, und das Handy vertraut ihm trotzdem weiter.

## Einkauf per Handy (Mitarbeiter scannen mit dem eigenen Handy)

Mitarbeiter brauchen keine App und kein Passwort – nur das Handy im **selben WLAN** wie der PC.

**Einrichten (einmal):** *Einstellungen → Handy-Zugang*
1. Häkchen **„Mitarbeiter dürfen sich mit dem Handy einwählen“** setzen. Windows fragt beim ersten Mal evtl. nach der Firewall → **„Private Netzwerke“ erlauben**.
2. Rechts die **Konten** anhaken, die auf dem Handy zur Auswahl stehen sollen – oder neue Mitarbeiter einfach mit Namen hinzufügen.
3. **„Aushang drucken“** und im Lager aufhängen (großer QR-Code mit Kurzanleitung).

**Beim ersten Mal auf jedem Handy:** Der Browser warnt („Verbindung nicht privat“), weil das Programm ein eigenes Sicherheitszertifikat benutzt – ohne verschlüsselte Verbindung erlauben Handys keine Live-Kamera. Android/Chrome: *Erweitert → Weiter zu … (unsicher)*, iPhone/Safari: *Details einblenden → diese Website besuchen*. Danach die **Kamera erlauben**.

**Auf dem Handy:** QR-Code scannen → **Namen antippen** → **„Einkauf starten“** – die Kamera geht sofort an und **scannt am Stück**: Etikett in den Rahmen halten → Menge eingeben (MIN, MAX und Bestand stehen dabei, Vorschlag bis MAX per Tipp) → **In den Warenkorb** → nächstes Etikett … → **Fertig** → **Bestätigen**. Im dunklen Lager hilft der Blitz-Knopf (Taschenlampe, falls das Handy es kann). Die Liste landet sofort im Programm unter *Einkaufen* (Titel „Handy: Name Datum“, Status *Einkaufsbereit*) und kann dort wie gewohnt bestellt werden; auf Wunsch druckt das Handy sie gleich als Bon. Statt scannen geht auch die Suche nach dem Namen.

**MIN/MAX auf dem Handy:** Nach dem Scannen zeigt das Handy erst einmal nur den Artikel und die Menge. MIN, MAX, Bestand und den Vorschlag „bis MAX“ zeigt es standardmäßig nicht, weil im Laden oft eine andere Größe gekauft wird als geplant. Unter *Einstellungen → Handy-Zugang* lässt sich das wieder einschalten.

**Sicherheit:** Der QR-Code enthält einen geheimen Schlüssel. Über das WLAN ist nur die Handy-Seite erreichbar – nicht das restliche Programm. **„Neuen QR-Code erzeugen“** macht den alten Aushang ungültig und meldet alle Handys ab; ein abgewähltes Konto kann sich nicht mehr einwählen.

## Nachfüllen (Housekeeping, z. B. Sprühflaschen aus Konzentrat)

Für Dinge, die nicht gekauft, sondern **aufgefüllt** werden (Sprühflasche Sanitärreiniger, Glasreiniger, Seifenspender …):

1. Am PC unter **Lager → Nachfüllen** den Artikel einrichten, z. B. „Sprühflasche Sanitärreiniger (aus Konzentrat)“. Freiwillig dazu: woraus nachgefüllt wird (z. B. „Taski Sani 100 5 l“) und wie oft 1 Einheit davon reicht (z. B. 1 Kanister → 200 Flaschen).
2. Das Housekeeping scannt den Handy-QR-Code (bzw. ein Login-Etikett), tippt **„Nachfüllen anfordern“**, wählt aus, was leer ist (oder scannt das Etikett der Flasche), gibt die Anzahl und optional den Ort an („Etage 2, Wagen 1“).
3. Am PC erscheint der Wunsch auf der Startseite und unter Lager → Nachfüllen. Nach dem Auffüllen **„Erledigt“** drücken. Ist der Bestand des Konzentrats gezählt, wird der Verbrauch dort abgebucht (steht im Journal). Mehrere Wünsche für denselben Artikel werden zusammengefasst.

Im Produktkatalog gibt es dafür die Kategorie **Housekeeping** mit üblichen Reinigern (Konzentrate und gebrauchsfertig), Tüchern im Farbsystem, Sprühflaschen, Hygiene- und Gästeartikeln.

## Feste Einkaufsrunden (z. B. „Service“, „Bar“)

Was zu einem Einkauf gehört, einmal festlegen: *Einkauf starten → Weitere Optionen* → Lieferant, Lagerorte und Kategorien wählen → **„⭐ Diese Auswahl als feste Runde speichern“** und einen Namen vergeben. Die Runden erscheinen danach als Knöpfe **direkt auf der Startseite** unter „Einkauf starten“ – antippen, und es geht sofort mit dem Durchzählen bzw. Scannen los. Löschen über das ✕ an der Runde im „Einkauf starten“-Fenster.

## Lager (Bestand, Journal, MHD, Auswertung)

Unter **🏬 Lager** arbeitet EK-Service wie eine kleine Warenwirtschaft:

- **Bestand:** alle Artikel mit Ist-Bestand, MIN/MAX, Ampel, nächstem MHD und **Lagerwert** (Ist × Einkaufspreis) samt Summe. Filter nach Lagerort, Kategorie und Status, CSV-Export. Ein Klick auf einen Artikel zeigt seine Bewegungen und offenen MHD-Chargen.
- **Journal:** jede Bestandsänderung lückenlos – Zählungen, Wareneingänge (mit Liste, Lieferant, Lieferschein) und Korrekturen (Bruch, Entsorgung) mit vorher/nachher, Differenz, Wert und Benutzer. Filter nach Zeitraum, Art und Suchbegriff, CSV-Export, Drucken/PDF.
- **MHD:** Beim **Wareneingang** kann je Position ein Mindesthaltbarkeitsdatum eingetragen werden (oder über „+ MHD erfassen“ für Ware, die schon im Lager ist). Auf der **Startseite** erscheint eine Warnung, sobald etwas abgelaufen ist oder innerhalb der Warnfrist (Standard **14 Tage**, *Einstellungen → System*) abläuft. Sinkt der gezählte Bestand, werden die Chargen automatisch nach dem Prinzip *was zuerst abläuft, zuerst* abgebaut. „Entsorgt“ bucht die Menge als Korrektur aus dem Bestand.
- **Auswertung** (Recht *Statistiken*): **Verbrauch** je Artikel aus den Zählungen (Bestand vorher − nachher; Wareneingänge zählen nicht als Verbrauch), Ø je Woche, Reichweite in Tagen, **Renner**, **Ladenhüter** (kein Verbrauch, aber Bestand = gebundenes Geld), Summe Bruch/Schwund und **Lagerwert-Verlauf**. Zeitraum 7/30/90 Tage oder 1 Jahr, CSV-Export.
- **📐 MIN/MAX aus Verbrauch vorschlagen:** rechnet mit dem echten Verbrauch und dem Einkaufsrhythmus (Standard alle **7 Tage**, *Einstellungen → System*): MIN = Verbrauch bis zum nächsten Einkauf + 20 % Puffer, MAX = MIN + ein Einkaufsrhythmus, aufgerundet auf ganze Bestelleinheiten. Werte prüfen, ggf. ändern, „Übernehmen“.

Je öfter gezählt wird (jeder „Einkauf starten“ ist eine Zählung), desto genauer werden Verbrauch und Vorschläge.

**Ausschalten:** *Einstellungen → System → 🏬 Lagerverwaltung*. „Lager-Menü anzeigen“ blendet den ganzen Menüpunkt aus (übrig bleibt der einfache Einkauf, Zählungen und Buchungen laufen im Hintergrund weiter und stehen beim Wiedereinschalten zur Verfügung). „MHD erfassen und warnen“ schaltet nur das MHD-Feld im Wareneingang und die Warnung auf der Startseite ab.

## Etiketten mit QR-Code (Brother P-touch, z. B. PT-E560BT)

Feste Regal-Etiketten zum Abscannen. Aufbau:

```
[QR]  Coca-Cola 0,2 l   [MIN 6 · MAX 24]
      Bar · pro Flasche · Kasten à 24
```

- **vorne der QR-Code**, dahinter der **Artikel** und **MIN / MAX** – so weiß man auch beim Ausfüllen von Hand, wie viel ungefähr da sein soll (MIN/MAX ist auf etwa **eine Woche** ausgelegt, siehe *Lager → MIN/MAX-Vorschlag*, Einkaufsrhythmus 7 Tage),
- **darunter der Bereich** (Lagerort, z. B. *Bar*, *Kühlhaus*, *Servicestation*) und die Einheit.
- MIN/MAX und Bereich lassen sich im Druckdialog unter *„Auf dem Etikett“* abschalten. Artikel ohne MAX bekommen kein MIN/MAX aufgedruckt.

**Lager einrichten:** *Einstellungen → Kategorien & Lagerorte* – die Lagerorte sind die Bereiche (Reihenfolge = Laufweg). Hinter jedem Bereich druckt **🏷️** die Etiketten aller Artikel dieses Bereichs auf einmal, also Bereich für Bereich beschriften.

**Einmal einrichten:** Den P-touch per **USB-Kabel** an den Dell anschließen und den **Windows-Druckertreiber von Brother** installieren (support.brother.com → Modell eingeben → Downloads → „Druckertreiber“). Danach erscheint er in EK-Service automatisch als Drucker. Die Bluetooth-Verbindung des Geräts ist meist nur für die Handy-App gedacht.

**Drucken:**
- Einzeln: Artikel öffnen → **„🏷️ Etikett mit QR-Code drucken (P-touch)“**.
- Viele auf einmal: *Artikel* → **„🏷️ Etiketten“** → Format *Brother P-touch* (ggf. vorher filtern, z. B. nach Lagerort).
- Im Dialog: Bandbreite wählen (steht auf der Kassette, am besten **18 oder 24 mm**), Länge *Automatisch* lassen, zuerst **„Probedruck (1 Etikett)“**, dann **„Drucken“**. EK-Service merkt sich Drucker und Band.
- Kommt das Etikett quer oder abgeschnitten heraus: unter *Erweitert* **„Ausrichtung umkehren“** anhaken und noch einmal den Probedruck machen.
- Artikel ohne Code bekommen beim ersten Druck automatisch einen eigenen Code (z. B. `EK000012`), der im QR-Code steckt.

**Scannen:** Mit einem Handscanner (USB/Bluetooth im Tastatur-Modus) oder dem eingebauten Scanner des Geräts:
- **beim Zählen** → springt direkt zum Artikel, danach geht es mit „Weiter“ in der normalen Reihenfolge weiter,
- **in einer offenen Einkaufsliste** → fragt nach der Menge und setzt den Artikel auf die Liste; steht er schon drauf, wird die Zeile angesprungen und gelb markiert,
- **sonst überall** → öffnet den Artikel.

**Weniger leeres Band:**
- Unter **„Leerer Rand an den Enden“** gibt es **„Knapp“**. Dann ist vor dem QR-Code und hinter dem Text fast kein Weiß mehr, und die Länge wird auf den Millimeter genau berechnet statt auf 5 mm aufgerundet. Feste Längen gibt es jetzt ab 20 mm.
- Druckst du mehrere Etiketten zusammen, bekommen alle die Länge des längsten. Kurze Namen lieber zusammen drucken, z. B. je Lagerort.
- Vor dem **ersten** Etikett schiebt der P-touch selbst ca. 2–2,5 cm Band vor, weil das Messer hinter dem Druckkopf sitzt. Das lässt sich nicht abschalten. Druckst du alle Etiketten in einem Durchgang, gibt es dieses Stück nur einmal. Mit **Kettendruck** in den Druckeinstellungen des Brother-Treibers wird es beim nächsten Druck mitbenutzt.

## Barcodes, QR-Codes & Etiketten

**Codes je Artikel:** Im Artikel (Artikel → antippen → „🏷️ Barcodes / QR-Codes“) lassen sich beliebig viele Codes hinterlegen. Beispiele:

- EAN der Flasche, EAN des Kartons
- eigener Etiketten-Code: „Eigenen Code erzeugen“ ergibt z. B. `EK000007`

Einfach in das Feld scannen oder eintippen. Ein Code gehört immer genau zu einem Artikel; die Artikelnummer funktioniert zusätzlich als Code. Bei EAN-Codes wird die Prüfziffer kontrolliert. Codes lassen sich auch über *Tabelle einfügen* importieren (Spalte *EAN*, *Barcode* oder *Code*).

**Scanner:** Jeder Barcode- oder QR-Scanner im Tastatur-Modus funktioniert: USB, Bluetooth oder eingebaut wie beim Dell Rugged. Das Programm erkennt einen Scan am Tempo, ein Eingabefeld muss dafür nicht angeklickt sein.

- **Bestandszählung:** Der Scan springt sofort zum Artikel (Hinweis „📷 Gescannt – danach geht es weiter mit …“).
  - Nach **„Speichern & weiter“** setzt die Zählung dort fort, wo die normale Reihenfolge stand.
  - Ist der Artikel nicht Teil der Zählung, wird er auf Wunsch hinzugefügt.
  - Ohne Scanner: Code oder Namen ins Feld „📷 Scannen oder Code/Name“ tippen.
- **Einkaufsmodus:** Der Scan springt zur Artikelkarte, das Eingabefeld ist sofort bereit.
- **Artikel:** Der Scan öffnet den Artikel. Ein unbekannter Code bietet „Neuen Artikel anlegen“ oder „Vorhandenem Artikel zuordnen“.
- **Unbekannte Codes** können Administratoren direkt beim Scannen einem Artikel zuordnen; ab dann werden sie erkannt.

**Etiketten drucken:** *Artikel → „🏷️ Etiketten“* oder direkt im Artikel.

- A4-Bögen 3 × 8 (Avery Zweckform L7159) oder 2 × 7 (L7163). Bereits benutzte Etiketten auf angebrochenen Bögen lassen sich überspringen.
- Oder einzeln auf den Bondrucker, mit Schnitt nach jedem Etikett.
- Artikel ohne Code bekommen automatisch einen eigenen Code.
- Gedruckt wird ein Code-128-Barcode, den Barcode- und QR-Scanner lesen. Sehr lange Codes druckt der Bondrucker als QR-Code.
- Im Druckdialog „Ränder: Keine / 100 %“ wählen.

## Belohnungen & Effekte (standardmäßig aus)

Damit die Bedienung schlicht bleibt, sind Konfetti, Abzeichen, „Erfolge“ und Töne **ausgeschaltet**. Einschalten unten links unter **„✨ Anzeige & Effekte“**. Dann gibt es:

- **Sofort-Feedback:** sanfte Töne, kurze Vibration auf Handy/Tablet, kleine Animationen beim Zählen, Abhaken, Speichern, Drucken und Mailen.
- **Zählung:** Fortschrittsbalken mit „+1 ✓“, Meilensteine (¼, Halbzeit, Endspurt), Serien („🔥 10 in Folge“), Konfetti bei „Alles gezählt“ und beim Fertigstellen.
- **Erfolgsbilanz** nach jeder Zählung: Anzahl, Dauer, Ø Sekunden pro Artikel, geschätzte gesparte Zeit (≈ 30 s je Artikel für Liste schreiben und Mengen ausrechnen).
- **Meine Erfolge:** Level von *Neuling* bis *Inventur-Großmeister*, Erfahrungspunkte und 13 Abzeichen (z. B. *Erste Zählung*, *Vollständig*, *Blitzzähler*, *Dranbleiber*), jeweils mit Freischalt-Feier.
- „Bewegung reduzieren“ des Betriebssystems wird automatisch beachtet.
- **Bewusst ohne** Ranglisten zwischen Mitarbeitern und ohne Druck- oder Verlustmeldungen: Erfolge sind persönlich, die Lagergesundheit gehört dem ganzen Team.

## Funktionen

| Bereich | Umfang |
|---|---|
| **Artikel** | Alle geforderten Felder inklusive Bild (Kamera/Datei, wird automatisch verkleinert). Anlegen, Bearbeiten, Duplizieren, Archivieren/Wiederherstellen, Aktiv/Inaktiv, Löschen (nur ohne Historie). Sortieren nach jeder Spalte sowie manuelle Reihenfolge (= Laufweg im Lager). CSV-Export und -Import (Excel), Bestandskorrektur mit Pflichtgrund, Bewegungshistorie |
| **Kategorien, Lagerorte, Einheiten** | Frei konfigurierbar und sortierbar, Einheiten mit Ein- und Mehrzahl („1 Flasche / 3 Flaschen“) |
| **MIN/MAX** | Bestellempfehlung, sobald *Ist-Bestand + bereits bestellt ≤ MIN*: auffüllen bis MAX, aufgerundet auf Gebindeschritt und Mindestbestellmenge. Offene Mengen aus allen Listen werden abgezogen (Schutz vor Doppelbestellungen). MAX ist ein Zielwert: Mit Berechtigung darf er überschritten werden, Servicemitarbeiter werden serverseitig begrenzt |
| **Statusfarben** | 🟢 ausreichend · 🟡 MIN erreicht · 🔴 unter MIN · ⚪ nicht kontrolliert (oder Kontrolle älter als X Tage) · 🔵 Nachbestellung ausgelöst |
| **Einkaufsmodus** | Touch-optimiert mit großer Checkbox, MIN/MAX, Ist-Bestand und Bestellmenge mit ± sowie automatischer Empfehlung, außerdem „Bestand ausreichend“, „Nicht verfügbar“ und Bemerkung. Zwei Arbeitsweisen: **Schnellauswahl** und **Bestandskontrolle**. Sortierung nach Lagerort, Kategorie oder Lieferant; Suche; Filter (Bedarf, nicht kontrolliert, auf der Liste). Jede Eingabe wird sofort gespeichert; bei Funkloch wird automatisch erneut gesendet. Mit *Enter* springt der Cursor zum nächsten Artikel. **Nicht kontrollierte Artikel werden nie als Bestand 0 behandelt** |
| **Einkaufslisten** | Positionen hinzufügen und entfernen, Mengen ändern, als eingekauft abhaken. Speichern, abschließen, erneut öffnen, nach Lieferant/Kategorie/Lagerort gruppieren. Doppelte Artikel werden automatisch zusammengeführt (auch ganze Listen). Geschätzte Preise und Gesamtkosten inklusive Versand, Warnung bei Mindestbestellwert, PDF (A4 quer mit Abhak-Kästchen), Bondruck (auch ein Bon je Lieferant). **Smarter Einkauf**: Angebote der Lieferanten vergleichen und mit einem Klick dort kaufen, wo es am günstigsten ist |
| **Status-Workflow** | Entwurf → Einkaufsbereit → Bestellt (Freigabe nur Admin) → Teilweise/Vollständig geliefert → Abgeschlossen; Storniert. Erneutes Öffnen ist möglich |
| **Wareneingang** | Gelieferte Mengen und tatsächliche Preise erfassen, optional mit MHD. Die Mengen werden dem Bestand zugebucht, Korrekturen sind möglich, der neue Einkaufspreis kann optional übernommen werden |
| **Lager** | Bestandsübersicht mit Lagerwert, Lagerjournal aller Bewegungen, MHD-Chargen mit Warnung und FIFO-Abbau, Verbrauchsauswertung (Renner, Ladenhüter, Lagerwert-Verlauf), MIN/MAX-Vorschläge aus dem Verbrauch |
| **Historie** | Eindeutige Nummer (EK-00001), Ersteller, Mengen, Lieferanten, geschätzte und tatsächliche Kosten, Status, vollständiger Änderungsverlauf, Druckhistorie mit Nachdruck |
| **Lieferanten** | Alle geforderten Felder, Bestell- und Liefertage, Mindestbestellwert, Versandkosten, Artikelzuordnung |
| **Start** | Artikel unter und am MIN, nicht kontrolliert, offene Listen und Bestellungen, ausstehende Lieferungen, geschätztes Einkaufsvolumen, letzte Bestandskontrolle. Dazu monatliche Kosten sowie Kosten nach Kategorie und Lieferant, Lagerwert und Überbestände (gebundenes Kapital) |
| **Benutzer & Rechte** | Rollen Administrator und Servicemitarbeiter, Zusatzrechte einzeln vergebbar. Touch-Anmeldung mit PIN-Feld, Sperre nach 5 Fehlversuchen, mindestens ein Admin bleibt immer erhalten |
| **Protokoll** | Alle relevanten Änderungen mit Benutzer, Zeit und Vorher/Nachher-Werten |
| **Datensicherung** | Täglich automatisch (Rotation), manuell, Download, Wiederherstellung aus Liste oder Datei (vorher wird automatisch eine Sicherheitskopie angelegt), Integritätsprüfung |

### Rechte

| Recht | Service | Admin |
|---|:-:|:-:|
| Bestände kontrollieren, Artikel auswählen, Einkaufslisten erstellen | ✓ | ✓ |
| Bestellmengen ändern (bis MAX) | ✓ | ✓ |
| Einkaufsbons drucken / PDF | ✓ | ✓ |
| MAX überschreiten, Wareneingang, Freigabe/Abschluss | – | ✓ |
| Artikel, MIN/MAX, Preise, Lieferanten, Drucker, Benutzer, Statistik, System | – | ✓ |

Einzelne Admin-Rechte können auch Servicemitarbeitern gegeben werden (z. B. Wareneingang buchen).

---

## Bondrucker (80 mm, ESC/POS, Epson TM-m30II)

Der Druck geht **direkt aus dem EK-Service-Programm** an den Drucker. Weil ein Browser keine rohen Druckdaten an Netzwerkdrucker senden darf, übernimmt der eingebaute lokale Druckdienst diese Aufgabe. Es erscheint kein Druckdialog.

| Protokoll | Einsatz |
|---|---|
| **ESC/POS über Netzwerk** (RAW, Port 9100) | Empfohlen für TM-m30II und alle ESC/POS-Netzwerkdrucker. Echtzeitstatus per DLE EOT (Deckel offen, Papier leer/fast leer, offline) |
| **Epson ePOS-Print** (HTTP, Port 80) | Herstellerschnittstelle der TM-m30II mit detaillierter Statusrückmeldung. ePOS-Print muss in der Drucker-Weboberfläche aktiviert sein |
| **Windows-Drucker** (RAW) | USB- oder Bluetooth-Bondrucker mit installiertem Windows-Treiber. Druck über die Windows-Warteschlange ohne Dialog; „Drucker suchen“ listet die installierten Drucker |

Einstellbar sind außerdem Papierbreite (80/58 mm), Zeichen pro Zeile, Zeichensatz (PC858 mit € und Umlauten), automatischer Papierabschnitt, Standarddrucker und Aktiv/Inaktiv. Jeder Druck wird mit Erfolg oder Fehlermeldung protokolliert und kann erneut gedruckt werden, auch auf einem anderen Drucker.

**IP-Adresse der TM-m30II:** Drucker ausschalten, die Vorschubtaste gedrückt halten und einschalten. Der Statusbon zeigt die IP. Am besten im Router eine feste IP vergeben.

Beispielbon (Vorschau aus dem Druckdialog):
```
================================================
         S E R V I C E - E I N K A U F
               Hotel & Restaurant

Datum: 25.11.2026 15:06
Mitarbeiter: Service
Liste: EK-00001

ALKOHOLFREIE GETRÄNKE
[ ] Coca-Cola 0,2 l                     8 Kästen
[ ] Fanta 0,2 l                         3 Kästen

SPIRITUOSEN
[ ] Aperol                            2 Flaschen
[ ] Bacardi Carta Blanca               1 Flasche
------------------------------------------------
Positionen: 4
================================================
```

---

## Technik

- **Programm:** Electron (eigenes Programmfenster mit eingebautem Chromium und Node.js 24). Der Fachkern läuft im Programm selbst und ist nur programmintern erreichbar (127.0.0.1, zufälliger Port); es gibt **keine Laufzeit-Abhängigkeiten** von Drittanbietern. Installer: NSIS (pro Benutzer, ohne Admin-Rechte).
- **Datenbank:** SQLite (in Node integriert) im WAL-Modus. Fremdschlüssel, CHECK-Constraints und Eindeutigkeiten sichern die Konsistenz, alle Buchungen laufen in Transaktionen, Schemaänderungen über versionierte Migrationen.
- **Sicherheit:** scrypt-Passwort-Hashes, HttpOnly/SameSite-Sitzungscookies, CSRF-Header, Content-Security-Policy, serverseitige Validierung und Rechteprüfung bei jedem Endpunkt, Schutz vor Formel-Injektion beim CSV-Export.
- **Oberfläche:** Vanilla-JavaScript-Module ohne Build-Schritt, responsiv (Tablet, Smartphone, PC), große Touchflächen.

```
src/
electron/              Programmfenster, Datenübernahme, Verknüpfungen, Selbsttest
  main.js              Start ohne Programmfenster (Entwicklung/Server)
  app.js               Zusammenbau (auch für Tests)
  auth.js              Passwörter, Sitzungen, Rechte
  db/                  Schema/Migrationen, Startdaten
  http/                Router, Server, Validierung
  services/            Fachlogik: stock (MIN/MAX), lists (Workflow, Wareneingang),
                       warehouse (Journal, Verbrauch, MHD), printing, dashboard, backup, audit
  print/               Bon-Layout + ESC/POS/ePOS, Transportwege, PDF-Generator
  routes/              REST-API
public/                Oberfläche (SPA)
test/                  Automatisierte Tests
scripts/build-portable.js  Programmordner als ZIP
windows/               Update-Datei, Installer-Ergänzungen
```

### Entwickeln, testen, bauen

```bash
npm install
npm start                 # Programmfenster öffnen (Electron)
npm run server            # nur Kern ohne Fenster: http://localhost:8080
npm test                  # 121 Tests: Lieferscheine, Smarter Einkauf (Angebote je Lieferant, Versand, Mindestbestellwert), Größen in Liste/CSV/Duplikat, Gerät im Anmelde-Protokoll, Flaschengrößen, Artikel zweier Geräte zusammenführen, Nachfüllen (Housekeeping), Zertifikate fürs Handy, Abgleich zwischen zwei Geräten, WLAN per https, Artikel zurücksetzen, Sammeländerung/Bestellart, Gebinde-Aufteilung, Handy mit PC-Liste koppeln, Getränke-Katalog/Fass-Portionen/Gebinde, Artikel schnell anlegen, Handy-Einkauf, Bestellen je Lieferant, Runden, Berechnungen, Lager/MHD/Verbrauch, Bestandsbuchungen, Rechte, Druck (simulierte Drucker), PDF, Sicherung
npm run build:win         # → dist-app/EK-Service-Setup-<Version>.exe (Installer, unter Windows bauen)
npm run build:portable    # → dist-app/EK-Service-Programm-<Version>.zip (Programmordner, baubar unter Windows/Linux)
node scripts/make-icon.js # Programmsymbol assets/icon.ico aus assets/icon.svg neu erzeugen (benötigt Playwright)
```

Bei jedem Push baut der GitHub-Actions-Workflow `Windows-Programm bauen` Installer und Programmordner auf einem Windows-Server, installiert und startet beides dort zur Probe (Selbsttest mit Oberfläche und Datenbank), prüft die Update-Datei und stellt den Installer als Download-Artefakt bereit.

### Erweiterung um den Kücheneinkauf (später)

1. Bereich `kueche` in der Tabelle `departments` aktivieren.
2. Kategorien und Lagerorte mit `department = 'kueche'` anlegen. Die API akzeptiert dafür bereits `?department=…`.
3. In der Oberfläche einen Bereichsumschalter ergänzen. Listen bekommen dann automatisch ein eigenes Nummernpräfix (z. B. `KU-00001`).
