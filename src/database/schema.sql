








CREATE TABLE IF NOT EXISTS categories (
  id   INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS suppliers (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL,
  contact    TEXT,
  address    TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS products (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  sku            TEXT NOT NULL UNIQUE,
  name           TEXT NOT NULL,
  category_id    INTEGER REFERENCES categories(id),
  unit_price     REAL NOT NULL DEFAULT 0,
  purchase_price REAL          DEFAULT 0,
  stock_qty      REAL NOT NULL DEFAULT 0,
  sold_quantity  REAL NOT NULL DEFAULT 0,
  barcode        TEXT,
  image_url      TEXT,
  reorder_level  REAL NOT NULL DEFAULT 5,
  created_at     TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS purchases (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  supplier_id  INTEGER REFERENCES suppliers(id),
  purchased_at TEXT NOT NULL DEFAULT (datetime('now')),
  total        REAL NOT NULL DEFAULT 0,
  notes        TEXT
);

CREATE TABLE IF NOT EXISTS purchase_items (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  purchase_id INTEGER NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
  product_id  INTEGER NOT NULL REFERENCES products(id),
  qty         REAL NOT NULL,
  unit_cost   REAL NOT NULL,
  line_total  REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS sales (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  sold_at        TEXT NOT NULL DEFAULT (datetime('now')),
  total          REAL NOT NULL DEFAULT 0,
  payment_method TEXT,
  notes          TEXT
);

CREATE TABLE IF NOT EXISTS sale_items (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  sale_id    INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id),
  qty        REAL NOT NULL,
  unit_price REAL NOT NULL,
  line_total REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS credit_accounts (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_name TEXT NOT NULL,
  phone         TEXT,
  amount_due    REAL NOT NULL DEFAULT 0,
  notes         TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS expenses (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  title    TEXT NOT NULL,
  amount   REAL NOT NULL,
  category TEXT,
  date     TEXT NOT NULL DEFAULT (datetime('now')),
  notes    TEXT
);

-- ✅ جدول الإتلاف — ضياع / صدقة / تلف
CREATE TABLE IF NOT EXISTS wastage (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id),
  qty        REAL NOT NULL,
  reason     TEXT,
  unit_cost  REAL NOT NULL DEFAULT 0,
  total_cost REAL NOT NULL DEFAULT 0,
  wasted_at  TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

-- ============================================================
--  Indexes
-- ============================================================

CREATE INDEX IF NOT EXISTS idx_expenses_date           ON expenses(date);
CREATE INDEX IF NOT EXISTS idx_products_category       ON products(category_id);
CREATE INDEX IF NOT EXISTS idx_products_barcode        ON products(barcode);
CREATE INDEX IF NOT EXISTS idx_sale_items_sale         ON sale_items(sale_id);
CREATE INDEX IF NOT EXISTS idx_sales_sold_at           ON sales(sold_at);
CREATE INDEX IF NOT EXISTS idx_purchase_items_purchase ON purchase_items(purchase_id);
CREATE INDEX IF NOT EXISTS idx_purchases_supplier      ON purchases(supplier_id);
CREATE INDEX IF NOT EXISTS idx_wastage_product         ON wastage(product_id);
CREATE INDEX IF NOT EXISTS idx_wastage_date            ON wastage(wasted_at);

-- ============================================================
--  البيانات الافتراضية
-- ============================================================

INSERT OR IGNORE INTO categories (id, name) VALUES
  (1, 'حلويات شرقية'), (2, 'حلويات غربية'), (3, 'كيك ومناسبات'),
  (4, 'مشروبات'), (5, 'طلبيات خاصة');

INSERT OR IGNORE INTO suppliers (id, name) VALUES (1, 'مورد مواد أولية');

INSERT OR IGNORE INTO settings (key, value) VALUES
  ('store_name',          'Patisserie Gourmand'),
  ('store_phone',         '0662-38-12-03'),
  ('footer_message',      'شكراً لزيارتكم'),
  ('font_size',           'medium'),
  ('currency',            'DA'),
  ('theme',               'light'),
  ('low_stock_threshold', '5');

UPDATE settings SET value = 'Patisserie Gourmand'                  WHERE key = 'store_name';
UPDATE settings SET value = '0662-38-12-03'                       WHERE key = 'store_phone';
UPDATE settings SET value = 'شكراً لزيارتكم'                      WHERE key = 'footer_message';
UPDATE settings SET value = 'medium'                              WHERE key = 'font_size';
UPDATE settings SET value = 'DA'                                  WHERE key = 'currency';