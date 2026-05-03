const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

// For development/demonstration, we'll use a database in the project root
const dbPath = path.join(__dirname, 'supermarket.db');
const schemaPath = path.join(__dirname, 'src', 'database', 'schema.sql');

console.log(`Target database: ${dbPath}`);

const db = new Database(dbPath);

// Initialize schema if settings table doesn't exist
try {
  const tableCheck = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='settings'").get();
  if (!tableCheck) {
    console.log('Initializing database schema...');
    const schema = fs.readFileSync(schemaPath, 'utf8');
    db.exec(schema);
  }
} catch (err) {
  console.error('Error checking/initializing schema:', err.message);
}

// Default values from the user command
const settings = {
  theme: 'patisserie-warm',
  store_name: 'Patisserie Délices',
  dashboard_layout: 'full-dashboard',
  included_charts: 'sales_7_days, top_products',
  pos_layout: 'touch-grid',
  pos_item_style: 'large-card',
  pos_show_images: 'true'
};

const stmt = db.prepare(`
  INSERT INTO settings (key, value) VALUES (?, ?)
  ON CONFLICT(key) DO UPDATE SET value = excluded.value
`);

const insertMany = db.transaction((data) => {
  for (const [k, v] of Object.entries(data)) {
    stmt.run(k, v);
    console.log(`Set ${k} = ${v}`);
  }
});

try {
  insertMany(settings);
  console.log('Layout applied successfully!');
} catch (err) {
  console.error('Failed to apply layout:', err.message);
} finally {
  db.close();
}
