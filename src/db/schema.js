'use strict';
/**
 * Datenbankschema als fortlaufende Migrationen.
 * "department" trennt Fachbereiche: aktuell nur 'service'. Ein späteres
 * Küchenmodul erhält einen eigenen Bereich ('kueche') ohne Schemaänderung.
 */
module.exports = [
  // ---------- Migration 1: Grundschema ----------
  `
  CREATE TABLE settings (
    key   TEXT PRIMARY KEY,
    value TEXT
  );

  CREATE TABLE counters (
    name  TEXT PRIMARY KEY,
    value INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE departments (
    code   TEXT PRIMARY KEY,
    name   TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE users (
    id            INTEGER PRIMARY KEY,
    username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name  TEXT NOT NULL,
    role          TEXT NOT NULL CHECK (role IN ('admin','service')),
    pass_hash     TEXT NOT NULL,
    permissions   TEXT NOT NULL DEFAULT '[]',
    active        INTEGER NOT NULL DEFAULT 1,
    failed_logins INTEGER NOT NULL DEFAULT 0,
    locked_until  TEXT,
    created_at    TEXT NOT NULL,
    updated_at    TEXT NOT NULL,
    last_login_at TEXT
  );

  CREATE TABLE sessions (
    token        TEXT PRIMARY KEY,
    user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at   TEXT NOT NULL,
    expires_at   TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    user_agent   TEXT
  );

  CREATE TABLE categories (
    id         INTEGER PRIMARY KEY,
    department TEXT NOT NULL DEFAULT 'service' REFERENCES departments(code),
    name       TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    active     INTEGER NOT NULL DEFAULT 1,
    UNIQUE (department, name)
  );

  CREATE TABLE locations (
    id         INTEGER PRIMARY KEY,
    department TEXT NOT NULL DEFAULT 'service' REFERENCES departments(code),
    name       TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    active     INTEGER NOT NULL DEFAULT 1,
    UNIQUE (department, name)
  );

  CREATE TABLE units (
    id         INTEGER PRIMARY KEY,
    name       TEXT NOT NULL UNIQUE,
    plural     TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE suppliers (
    id              INTEGER PRIMARY KEY,
    name            TEXT NOT NULL UNIQUE,
    customer_no     TEXT,
    contact_person  TEXT,
    phone           TEXT,
    email           TEXT,
    order_days      TEXT NOT NULL DEFAULT '',
    delivery_days   TEXT NOT NULL DEFAULT '',
    min_order_value REAL NOT NULL DEFAULT 0,
    shipping_cost   REAL NOT NULL DEFAULT 0,
    notes           TEXT,
    active          INTEGER NOT NULL DEFAULT 1,
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL
  );

  CREATE TABLE articles (
    id                INTEGER PRIMARY KEY,
    department        TEXT NOT NULL DEFAULT 'service' REFERENCES departments(code),
    article_no        TEXT NOT NULL,
    name              TEXT NOT NULL,
    category_id       INTEGER REFERENCES categories(id),
    manufacturer      TEXT,
    supplier_id       INTEGER REFERENCES suppliers(id),
    location_id       INTEGER REFERENCES locations(id),
    pack_size         TEXT,
    unit_id           INTEGER REFERENCES units(id),
    price_net         REAL NOT NULL DEFAULT 0,
    min_stock         REAL NOT NULL DEFAULT 0,
    max_stock         REAL NOT NULL DEFAULT 0,
    current_stock     REAL,                 -- NULL = nie kontrolliert (nicht 0!)
    stock_checked_at  TEXT,
    stock_checked_by  INTEGER REFERENCES users(id),
    check_result      TEXT,                 -- 'counted' | 'ok'
    check_note        TEXT,
    unavailable_since TEXT,
    min_order_qty     REAL NOT NULL DEFAULT 0,
    order_step        REAL NOT NULL DEFAULT 1,
    notes             TEXT,
    image             TEXT,
    active            INTEGER NOT NULL DEFAULT 1,
    archived          INTEGER NOT NULL DEFAULT 0,
    sort_order        INTEGER NOT NULL DEFAULT 0,
    created_at        TEXT NOT NULL,
    updated_at        TEXT NOT NULL,
    UNIQUE (department, article_no),
    CHECK (min_stock >= 0 AND max_stock >= 0 AND order_step > 0 AND min_order_qty >= 0 AND price_net >= 0)
  );
  CREATE INDEX idx_articles_dep ON articles(department, archived, active);

  CREATE TABLE purchase_lists (
    id          INTEGER PRIMARY KEY,
    number      TEXT NOT NULL UNIQUE,
    department  TEXT NOT NULL DEFAULT 'service' REFERENCES departments(code),
    title       TEXT,
    status      TEXT NOT NULL DEFAULT 'draft'
                CHECK (status IN ('draft','ready','ordered','partial','delivered','closed','cancelled')),
    note        TEXT,
    created_by  INTEGER REFERENCES users(id),
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL,
    ready_at    TEXT,
    approved_by INTEGER REFERENCES users(id),
    ordered_at  TEXT,
    delivered_at TEXT,
    closed_at   TEXT,
    closed_by   INTEGER REFERENCES users(id),
    cancelled_at TEXT,
    actual_cost REAL,
    version     INTEGER NOT NULL DEFAULT 1
  );
  CREATE INDEX idx_lists_status ON purchase_lists(department, status);

  CREATE TABLE purchase_items (
    id                INTEGER PRIMARY KEY,
    list_id           INTEGER NOT NULL REFERENCES purchase_lists(id) ON DELETE CASCADE,
    article_id        INTEGER NOT NULL REFERENCES articles(id),
    qty               REAL NOT NULL CHECK (qty > 0),
    qty_received      REAL NOT NULL DEFAULT 0 CHECK (qty_received >= 0),
    unit_price_est    REAL NOT NULL DEFAULT 0,
    unit_price_actual REAL,
    supplier_id       INTEGER REFERENCES suppliers(id),
    note              TEXT,
    purchased         INTEGER NOT NULL DEFAULT 0,
    source            TEXT NOT NULL DEFAULT 'manual',
    added_by          INTEGER REFERENCES users(id),
    created_at        TEXT NOT NULL,
    updated_at        TEXT NOT NULL,
    UNIQUE (list_id, article_id)            -- doppelte Artikel werden zusammengeführt
  );
  CREATE INDEX idx_items_article ON purchase_items(article_id);

  CREATE TABLE list_events (
    id        INTEGER PRIMARY KEY,
    list_id   INTEGER NOT NULL REFERENCES purchase_lists(id) ON DELETE CASCADE,
    at        TEXT NOT NULL,
    user_id   INTEGER,
    user_name TEXT,
    action    TEXT NOT NULL,
    details   TEXT
  );
  CREATE INDEX idx_list_events ON list_events(list_id);

  CREATE TABLE stock_movements (
    id          INTEGER PRIMARY KEY,
    article_id  INTEGER NOT NULL REFERENCES articles(id),
    at          TEXT NOT NULL,
    user_id     INTEGER,
    type        TEXT NOT NULL CHECK (type IN ('count','receipt','correction')),
    qty_before  REAL,
    qty_after   REAL,
    delta       REAL,
    unit_price  REAL,
    supplier_id INTEGER,
    list_id     INTEGER,
    note        TEXT
  );
  CREATE INDEX idx_mov_article ON stock_movements(article_id, at);
  CREATE INDEX idx_mov_type ON stock_movements(type, at);

  CREATE TABLE printers (
    id              INTEGER PRIMARY KEY,
    name            TEXT NOT NULL UNIQUE,
    protocol        TEXT NOT NULL CHECK (protocol IN ('escpos_tcp','epos_http','windows_raw')),
    host            TEXT,
    port            INTEGER,
    windows_name    TEXT,
    paper_width     INTEGER NOT NULL DEFAULT 80,
    chars_per_line  INTEGER NOT NULL DEFAULT 48,
    codepage        TEXT NOT NULL DEFAULT 'cp858',
    auto_cut        INTEGER NOT NULL DEFAULT 1,
    is_default      INTEGER NOT NULL DEFAULT 0,
    active          INTEGER NOT NULL DEFAULT 1,
    last_status     TEXT,
    last_status_at  TEXT,
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL
  );

  CREATE TABLE print_jobs (
    id           INTEGER PRIMARY KEY,
    printer_id   INTEGER REFERENCES printers(id) ON DELETE SET NULL,
    printer_name TEXT,
    list_id      INTEGER REFERENCES purchase_lists(id) ON DELETE SET NULL,
    kind         TEXT NOT NULL,
    title        TEXT,
    status       TEXT NOT NULL CHECK (status IN ('ok','error')),
    error        TEXT,
    user_id      INTEGER,
    user_name    TEXT,
    at           TEXT NOT NULL,
    doc          TEXT NOT NULL
  );
  CREATE INDEX idx_print_jobs_list ON print_jobs(list_id);

  CREATE TABLE audit_log (
    id        INTEGER PRIMARY KEY,
    at        TEXT NOT NULL,
    user_id   INTEGER,
    user_name TEXT,
    action    TEXT NOT NULL,
    entity    TEXT,
    entity_id INTEGER,
    details   TEXT
  );
  CREATE INDEX idx_audit_at ON audit_log(at);
  `,
  // ---------- Migration 2: Bestandszählungen (Inventurbelege) ----------
  `
  CREATE TABLE stock_counts (
    id           INTEGER PRIMARY KEY,
    number       TEXT NOT NULL UNIQUE,
    department   TEXT NOT NULL DEFAULT 'service' REFERENCES departments(code),
    list_id      INTEGER REFERENCES purchase_lists(id) ON DELETE SET NULL,
    status       TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','completed')),
    scope        TEXT,
    created_by   INTEGER REFERENCES users(id),
    created_at   TEXT NOT NULL,
    completed_at TEXT,
    completed_by INTEGER REFERENCES users(id)
  );

  CREATE TABLE stock_count_items (
    id           INTEGER PRIMARY KEY,
    count_id     INTEGER NOT NULL REFERENCES stock_counts(id) ON DELETE CASCADE,
    article_id   INTEGER NOT NULL REFERENCES articles(id),
    seq          INTEGER NOT NULL,
    expected_qty REAL,                      -- letzter bekannter Bestand (Soll) beim Start
    counted_qty  REAL,                      -- NULL = (noch) nicht gezählt
    counted_at   TEXT,
    counted_by   INTEGER REFERENCES users(id),
    skipped      INTEGER NOT NULL DEFAULT 0,
    order_qty    REAL,
    UNIQUE (count_id, article_id)
  );
  CREATE INDEX idx_count_items ON stock_count_items(count_id, seq);
  `,
  // ---------- Migration 3: Bestelleinheit (z. B. zählen in Flaschen, bestellen in Kartons) ----------
  `
  ALTER TABLE articles ADD COLUMN order_unit_id INTEGER REFERENCES units(id);
  ALTER TABLE articles ADD COLUMN units_per_order REAL NOT NULL DEFAULT 1 CHECK (units_per_order > 0);
  `,
  // ---------- Migration 4: Barcodes / QR-Codes / eigene Etiketten-Codes je Artikel ----------
  `
  CREATE TABLE article_codes (
    id         INTEGER PRIMARY KEY,
    article_id INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
    code       TEXT NOT NULL UNIQUE COLLATE NOCASE,
    kind       TEXT NOT NULL DEFAULT 'other' CHECK (kind IN ('ean','own','case','other')),
    note       TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX idx_article_codes_article ON article_codes(article_id);
  `,
  // ---------- Migration 5: Sonderwünsche (freie Positionen ohne Artikel, z. B. neuer Wein zum Probieren) ----------
  `
  CREATE TABLE purchase_items_neu (
    id                INTEGER PRIMARY KEY,
    list_id           INTEGER NOT NULL REFERENCES purchase_lists(id) ON DELETE CASCADE,
    article_id        INTEGER REFERENCES articles(id),
    free_name         TEXT,
    free_unit         TEXT,
    qty               REAL NOT NULL CHECK (qty > 0),
    qty_received      REAL NOT NULL DEFAULT 0 CHECK (qty_received >= 0),
    unit_price_est    REAL NOT NULL DEFAULT 0,
    unit_price_actual REAL,
    supplier_id       INTEGER REFERENCES suppliers(id),
    note              TEXT,
    purchased         INTEGER NOT NULL DEFAULT 0,
    source            TEXT NOT NULL DEFAULT 'manual',
    added_by          INTEGER REFERENCES users(id),
    created_at        TEXT NOT NULL,
    updated_at        TEXT NOT NULL,
    UNIQUE (list_id, article_id),
    CHECK (article_id IS NOT NULL OR (free_name IS NOT NULL AND length(trim(free_name)) > 0))
  );
  INSERT INTO purchase_items_neu (id, list_id, article_id, qty, qty_received, unit_price_est, unit_price_actual, supplier_id, note, purchased, source, added_by, created_at, updated_at)
    SELECT id, list_id, article_id, qty, qty_received, unit_price_est, unit_price_actual, supplier_id, note, purchased, source, added_by, created_at, updated_at FROM purchase_items;
  DROP TABLE purchase_items;
  ALTER TABLE purchase_items_neu RENAME TO purchase_items;
  CREATE INDEX idx_items_article ON purchase_items(article_id);
  CREATE INDEX idx_items_list ON purchase_items(list_id);
  `,
  // ---------- Migration 6: Chargen mit Mindesthaltbarkeitsdatum (MHD) ----------
  `
  CREATE TABLE stock_batches (
    id           INTEGER PRIMARY KEY,
    article_id   INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
    qty_received REAL NOT NULL CHECK (qty_received > 0),
    qty          REAL NOT NULL CHECK (qty >= 0),          -- noch vorhandene Menge (FIFO nach MHD abgebaut)
    best_before  TEXT NOT NULL,                           -- JJJJ-MM-TT
    received_at  TEXT NOT NULL,
    list_id      INTEGER REFERENCES purchase_lists(id) ON DELETE SET NULL,
    note         TEXT,
    status       TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','used','disposed')),
    closed_at    TEXT,
    created_by   INTEGER REFERENCES users(id)
  );
  CREATE INDEX idx_batches_open ON stock_batches(status, best_before);
  CREATE INDEX idx_batches_article ON stock_batches(article_id, status);
  `,
  // ---------- Migration 7: Bestellweg je Lieferant, feste Einkaufsrunden ----------
  `
  ALTER TABLE suppliers ADD COLUMN order_via TEXT NOT NULL DEFAULT 'print' CHECK (order_via IN ('email','print','none'));
  UPDATE suppliers SET order_via = 'email' WHERE email IS NOT NULL AND trim(email) <> '';
  CREATE TABLE purchase_rounds (
    id           INTEGER PRIMARY KEY,
    department   TEXT NOT NULL DEFAULT 'service' REFERENCES departments(code),
    name         TEXT NOT NULL,
    supplier_ids TEXT NOT NULL DEFAULT '[]',
    location_ids TEXT NOT NULL DEFAULT '[]',
    category_ids TEXT NOT NULL DEFAULT '[]',
    only_due     INTEGER NOT NULL DEFAULT 0,
    only_minmax  INTEGER NOT NULL DEFAULT 1,
    sort_order   INTEGER NOT NULL DEFAULT 0,
    created_at   TEXT NOT NULL,
    UNIQUE (department, name)
  );
  `,
  // ---------- Migration 8: Sitzungsart (Handy-Zugang per QR-Code) ----------
  `
  ALTER TABLE sessions ADD COLUMN kind TEXT NOT NULL DEFAULT 'app';
  `,
  // ---------- Migration 9: Handy mit einer Einkaufsliste am PC koppeln ----------
  `
  ALTER TABLE sessions ADD COLUMN list_id INTEGER REFERENCES purchase_lists(id) ON DELETE CASCADE;
  `,
  // ---------- Migration 10: Kategorie „Kaffee- und Tischzubehör“ (Zuckersticks, Kekse, Servietten …) ----------
  // Nur bei bestehenden Datenbanken (neue bekommen sie über die Grundeinstellungen). Passende Artikel
  // aus „Kaffee und Tee“ und „Verbrauchsmaterialien“ werden mit umsortiert.
  `
  INSERT OR IGNORE INTO categories(department, name, sort_order)
    SELECT 'service', 'Kaffee- und Tischzubehör', COALESCE((SELECT sort_order FROM categories WHERE department = 'service' AND name = 'Kaffee und Tee'), 90) + 5
    WHERE EXISTS (SELECT 1 FROM departments WHERE code = 'service');
  UPDATE articles SET category_id = (SELECT id FROM categories WHERE department = 'service' AND name = 'Kaffee- und Tischzubehör')
    WHERE EXISTS (SELECT 1 FROM categories WHERE department = 'service' AND name = 'Kaffee- und Tischzubehör')
      AND category_id IN (SELECT id FROM categories WHERE department = 'service' AND name IN ('Kaffee und Tee', 'Verbrauchsmaterialien'))
      AND (lower(name) LIKE '%zucker%stick%' OR lower(name) LIKE '%süßstoff%' OR lower(name) LIKE '%serviette%'
        OR lower(name) LIKE '%kaffeegebäck%' OR lower(name) LIKE '%keks%' OR lower(name) LIKE '%amarettini%'
        OR lower(name) LIKE '%kaffeesahne%' OR lower(name) LIKE '%kondensmilch%' OR lower(name) LIKE '%würfelzucker%'
        OR lower(name) LIKE '%portion%');
  `,
  // ---------- Migration 11: Housekeeping und Nachfüllen (z. B. Sprühflaschen aus Konzentrat) ----------
  `
  INSERT OR IGNORE INTO categories(department, name, sort_order)
    SELECT 'service', 'Housekeeping', COALESCE((SELECT sort_order FROM categories WHERE department = 'service' AND name = 'Reinigungsmittel'), 120) + 5
    WHERE EXISTS (SELECT 1 FROM departments WHERE code = 'service');
  -- Artikel, für die man „Nachfüllen“ anfordern kann; source = woraus nachgefüllt wird (Konzentrat)
  CREATE TABLE refill_items (
    article_id INTEGER PRIMARY KEY REFERENCES articles(id) ON DELETE CASCADE,
    source_id  INTEGER REFERENCES articles(id) ON DELETE SET NULL,
    per_source REAL CHECK (per_source IS NULL OR per_source > 0),   -- Nachfüllungen je Einheit der Quelle
    created_at TEXT NOT NULL
  );
  CREATE TABLE refill_requests (
    id           INTEGER PRIMARY KEY,
    article_id   INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
    qty          REAL NOT NULL DEFAULT 1 CHECK (qty > 0),
    note         TEXT,
    status       TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','done','cancelled')),
    requested_by INTEGER REFERENCES users(id),
    requested_at TEXT NOT NULL,
    done_by      INTEGER REFERENCES users(id),
    done_at      TEXT,
    source_used  REAL
  );
  CREATE INDEX idx_refill_status ON refill_requests(status, requested_at);
  `,
  // ---------- Migration 12: Wann wurde das Etikett zu einem Code gedruckt? (fürs Zusammenführen zweier Geräte) ----------
  // Ältere eigene Codes entstanden nur beim Etikettendruck – sie gelten als gedruckt.
  `
  ALTER TABLE article_codes ADD COLUMN printed_at TEXT;
  UPDATE article_codes SET printed_at = created_at WHERE kind = 'own';
  `,
  // ---------- Migration 13: Mehrere Flaschengrößen je Artikel (z. B. Aperol 0,7 / 1 / 1,5 l) mit Auswahl-Regel ----------
  // Der Artikel (und sein QR-Code) bleibt derselbe; die Größe wird erst beim Einkauf gewählt.
  `
  CREATE TABLE article_variants (
    id         INTEGER PRIMARY KEY,
    article_id INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
    label      TEXT NOT NULL,
    content    REAL CHECK (content IS NULL OR content > 0),   -- Liter bzw. kg je Gebinde (für den Preis je Liter)
    price_net  REAL CHECK (price_net IS NULL OR price_net >= 0),
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  CREATE INDEX idx_variants_article ON article_variants(article_id);
  ALTER TABLE articles ADD COLUMN size_rule TEXT NOT NULL DEFAULT 'main' CHECK (size_rule IN ('main','cheapest'));
  ALTER TABLE purchase_items ADD COLUMN variant_id INTEGER REFERENCES article_variants(id) ON DELETE SET NULL;
  ALTER TABLE purchase_items ADD COLUMN variant_label TEXT;
  `,
  // ---------- Migration 14: Preise je Lieferant und befristete Angebote (für den „Smarten Einkauf“) ----------
  // Preis je Mengeneinheit des Artikels (z. B. je Flasche), netto – wie articles.price_net. variant_id NULL = Hauptgröße.
  // valid_until NULL = Dauerpreis; sonst Angebot bis einschließlich diesem Tag (YYYY-MM-DD, Ortszeit).
  `
  CREATE TABLE supplier_prices (
    id          INTEGER PRIMARY KEY,
    article_id  INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
    supplier_id INTEGER NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
    variant_id  INTEGER REFERENCES article_variants(id) ON DELETE CASCADE,
    price_net   REAL NOT NULL CHECK (price_net >= 0),
    valid_from  TEXT,
    valid_until TEXT,
    note        TEXT,
    updated_at  TEXT NOT NULL
  );
  CREATE INDEX idx_supplier_prices_article ON supplier_prices(article_id);
  `,
  // ---------- Migration 15: Lieferscheine (z. B. Bierfässer: neu erhalten / Leergut zurück) ----------
  // Nur ein Formular zum Ausfüllen und Drucken – bucht keinen Bestand.
  `
  CREATE TABLE delivery_notes (
    id            INTEGER PRIMARY KEY,
    number        TEXT NOT NULL UNIQUE,
    date          TEXT NOT NULL,
    supplier_id   INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
    supplier_name TEXT,
    note          TEXT,
    created_by    INTEGER REFERENCES users(id),
    created_at    TEXT NOT NULL,
    updated_at    TEXT NOT NULL
  );
  CREATE TABLE delivery_note_items (
    id          INTEGER PRIMARY KEY,
    note_id     INTEGER NOT NULL REFERENCES delivery_notes(id) ON DELETE CASCADE,
    article_id  INTEGER REFERENCES articles(id) ON DELETE SET NULL,
    name        TEXT NOT NULL,
    unit        TEXT,
    qty_in      REAL NOT NULL DEFAULT 0 CHECK (qty_in >= 0),
    qty_out     REAL NOT NULL DEFAULT 0 CHECK (qty_out >= 0),
    sort_order  INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX idx_dn_items ON delivery_note_items(note_id);
  `,
];
