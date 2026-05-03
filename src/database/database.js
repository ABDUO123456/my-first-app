const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

let db;

/**
 * Migrations — تُضاف الأعمدة الناقصة تلقائياً عند كل تشغيل
 * آمنة تماماً: إذا كان العمود موجوداً تُتجاهل بصمت
 */
function migrateDatabase(database) {
  const columnMigrations = [
    { table: 'products', column: 'reorder_level',  sql: 'ALTER TABLE products ADD COLUMN reorder_level  REAL NOT NULL DEFAULT 5' },
    { table: 'products', column: 'sold_quantity',  sql: 'ALTER TABLE products ADD COLUMN sold_quantity  REAL NOT NULL DEFAULT 0' },
    { table: 'products', column: 'barcode',        sql: 'ALTER TABLE products ADD COLUMN barcode        TEXT'                    },
    { table: 'products', column: 'purchase_price', sql: 'ALTER TABLE products ADD COLUMN purchase_price REAL          DEFAULT 0' },
    { table: 'products', column: 'image_url',      sql: 'ALTER TABLE products ADD COLUMN image_url      TEXT'                    },
  ];

  for (const { table, column, sql } of columnMigrations) {
    const cols  = database.prepare(`PRAGMA table_info(${table})`).all();
    const names = new Set(cols.map((c) => c.name));
    if (!names.has(column)) {
      database.exec(sql);
      console.log(`✅ Migration: أُضيف العمود "${column}" إلى جدول "${table}"`);
    }
  }

  // ✅ جداول جديدة — آمنة مع IF NOT EXISTS
  database.exec(`
    CREATE TABLE IF NOT EXISTS wastage (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL REFERENCES products(id),
      qty        REAL NOT NULL,
      reason     TEXT,
      unit_cost  REAL NOT NULL DEFAULT 0,
      total_cost REAL NOT NULL DEFAULT 0,
      wasted_at  TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    CREATE INDEX IF NOT EXISTS idx_wastage_product ON wastage(product_id);
    CREATE INDEX IF NOT EXISTS idx_wastage_date    ON wastage(wasted_at);

    CREATE TABLE IF NOT EXISTS raw_materials (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      name         TEXT NOT NULL,
      unit         TEXT,
      stock_qty    REAL NOT NULL DEFAULT 0,
      unit_cost    REAL NOT NULL DEFAULT 0,
      notes        TEXT,
      purchased_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      created_at   TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    CREATE INDEX IF NOT EXISTS idx_raw_materials_name ON raw_materials(name);
  `);
  console.log('✅ Migration: جداول wastage و raw_materials جاهزة');
}

function initDatabase(electronApp) {
  const userData = electronApp.getPath('userData');
  const dbPath   = path.join(userData, 'supermarket.db');

  db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout  = 5000');

  // تطبيق الـ Schema الأساسي
  const schemaPath = path.join(__dirname, 'schema.sql');
  const schema     = fs.readFileSync(schemaPath, 'utf8');
  db.exec(schema);

  // تطبيق الـ Migrations (أعمدة + جداول جديدة)
  migrateDatabase(db);
}

function getDb() {
  if (!db) throw new Error('Database not initialized');
  return db;
}

module.exports = { initDatabase, getDb };