function getSetting(db, key, fallback) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row && row.value != null && row.value !== '' ? row.value : fallback;
}

// ============================================================
//  Migrations
// ============================================================
function runMigrations(db) {
  const colMigrations = [
    `ALTER TABLE products ADD COLUMN sold_quantity  REAL NOT NULL DEFAULT 0`,
    `ALTER TABLE products ADD COLUMN barcode        TEXT`,
    `ALTER TABLE products ADD COLUMN purchase_price REAL DEFAULT 0`,
    `ALTER TABLE products ADD COLUMN image_url      TEXT`,
  ];
  for (const sql of colMigrations) {
    try { db.prepare(sql).run(); }
    catch (e) { if (!e.message.includes('duplicate column name')) throw e; }
  }

  // جدول الإتلاف — localtime ✅
  db.exec(`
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
  `);

  // جدول المواد الخام — localtime ✅
  db.exec(`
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
}

function runDispatch(getDb, channel, args = []) {
  const db = getDb();

  switch (channel) {

    // ──────────────────────────────────────────────────────
    //  SETTINGS
    // ──────────────────────────────────────────────────────
    case 'settings:getAll': {
      const rows = db.prepare('SELECT key, value FROM settings').all();
      const out = {};
      for (const r of rows) out[r.key] = r.value;
      return out;
    }
    case 'settings:patch': {
      const partial = args[0];
      const stmt = db.prepare(
        `INSERT INTO settings (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`
      );
      db.transaction(() => {
        for (const [k, v] of Object.entries(partial || {})) {
          if (v === undefined || v === null) continue;
          stmt.run(String(k), String(v));
        }
      })();
      return { ok: true };
    }

    // ──────────────────────────────────────────────────────
    //  DASHBOARD
    // ──────────────────────────────────────────────────────
    case 'dashboard:stats': {
      const thr = Number(getSetting(db, 'low_stock_threshold', '10')) || 10;
      const productsCount = db.prepare('SELECT COUNT(*) AS n FROM products').get().n;
      const lowStock = db.prepare('SELECT COUNT(*) AS n FROM products WHERE stock_qty >= 0 AND stock_qty < ?').get(thr).n;
      const today = db.prepare(
        `SELECT COUNT(*) AS c, COALESCE(SUM(total),0) AS revenue
         FROM sales WHERE date(sold_at,'localtime')=date('now','localtime')`
      ).get();
      const monthly = db.prepare(
        `SELECT COALESCE(SUM(total),0) AS revenue
         FROM sales WHERE strftime('%Y-%m',sold_at,'localtime')=strftime('%Y-%m','now','localtime')`
      ).get();
      const expToday     = db.prepare(`SELECT COALESCE(SUM(amount),0) AS v FROM expenses WHERE date(date,'localtime')=date('now','localtime')`).get().v;
      const wasteToday   = db.prepare(`SELECT COALESCE(SUM(total_cost),0) AS v FROM wastage WHERE date(wasted_at)=date('now','localtime')`).get().v;
      const expMonthly   = db.prepare(`SELECT COALESCE(SUM(amount),0) AS v FROM expenses WHERE strftime('%Y-%m',date,'localtime')=strftime('%Y-%m','now','localtime')`).get().v;
      const wasteMonthly = db.prepare(`SELECT COALESCE(SUM(total_cost),0) AS v FROM wastage WHERE strftime('%Y-%m',wasted_at)=strftime('%Y-%m','now','localtime')`).get().v;
      const expensesToday   = expToday   + wasteToday;
      const expensesMonthly = expMonthly + wasteMonthly;
      return {
        productsCount, lowStock,
        salesToday: today.c, revenueToday: today.revenue, revenueMonthly: monthly.revenue,
        expensesToday, expensesMonthly,
        netToday: today.revenue - expensesToday, netMonthly: monthly.revenue - expensesMonthly,
        lowStockThreshold: thr
      };
    }

    case 'dashboard:overview': {
      const thr = Number(getSetting(db, 'low_stock_threshold', '10')) || 10;
      const productsCount = db.prepare('SELECT COUNT(*) AS n FROM products').get().n;
      const lowStock = db.prepare('SELECT COUNT(*) AS n FROM products WHERE stock_qty >= 0 AND stock_qty < ?').get(thr).n;
      const today = db.prepare(
        `SELECT COUNT(*) AS c, COALESCE(SUM(total),0) AS revenue
         FROM sales WHERE date(sold_at,'localtime')=date('now','localtime')`
      ).get();
      const monthly = db.prepare(
        `SELECT COALESCE(SUM(total),0) AS revenue
         FROM sales WHERE strftime('%Y-%m',sold_at,'localtime')=strftime('%Y-%m','now','localtime')`
      ).get();
      const expToday     = db.prepare(`SELECT COALESCE(SUM(amount),0) AS v FROM expenses WHERE date(date,'localtime')=date('now','localtime')`).get().v;
      const wasteToday   = db.prepare(`SELECT COALESCE(SUM(total_cost),0) AS v FROM wastage WHERE date(wasted_at)=date('now','localtime')`).get().v;
      const expMonthly   = db.prepare(`SELECT COALESCE(SUM(amount),0) AS v FROM expenses WHERE strftime('%Y-%m',date,'localtime')=strftime('%Y-%m','now','localtime')`).get().v;
      const wasteMonthly = db.prepare(`SELECT COALESCE(SUM(total_cost),0) AS v FROM wastage WHERE strftime('%Y-%m',wasted_at)=strftime('%Y-%m','now','localtime')`).get().v;
      const expensesToday   = expToday   + wasteToday;
      const expensesMonthly = expMonthly + wasteMonthly;
      const recentSales = db.prepare(`SELECT id,sold_at,total,payment_method FROM sales ORDER BY sold_at DESC LIMIT 8`).all();
      const topProducts = db.prepare(
        `SELECT p.name,SUM(si.line_total) AS revenue,SUM(si.qty) AS units
         FROM sale_items si JOIN products p ON p.id=si.product_id GROUP BY p.id ORDER BY revenue DESC LIMIT 5`
      ).all();
      const raw = db.prepare(
        `SELECT date(sold_at,'localtime') AS d,SUM(total) AS revenue FROM sales
         WHERE date(sold_at,'localtime')>=date('now','localtime','-6 days') GROUP BY date(sold_at,'localtime')`
      ).all();
      const map = new Map(raw.map(r => [r.d, r.revenue]));
      const chart7 = [];
      for (let i = 6; i >= 0; i--) {
        const row = db.prepare(`SELECT date('now','localtime',?) AS d`).get(`-${i} days`);
        chart7.push({ day: row.d, revenue: Number(map.get(row.d) || 0) });
      }
      return {
        stats: {
          productsCount, lowStock,
          salesToday: today.c, revenueToday: today.revenue, revenueMonthly: monthly.revenue,
          expensesToday, expensesMonthly,
          netToday: today.revenue - expensesToday, netMonthly: monthly.revenue - expensesMonthly,
          lowStockThreshold: thr
        },
        recentSales, topProducts, chart7
      };
    }

    // ──────────────────────────────────────────────────────
    //  FINANCIALS
    // ──────────────────────────────────────────────────────
    case 'financials:summary': {
      const salesToday = db.prepare(
        `SELECT COALESCE(SUM(total),0) AS v FROM sales WHERE date(sold_at,'localtime')=date('now','localtime')`
      ).get().v;
      const salesMonthly = db.prepare(
        `SELECT COALESCE(SUM(total),0) AS v FROM sales WHERE strftime('%Y-%m',sold_at,'localtime')=strftime('%Y-%m','now','localtime')`
      ).get().v;
      const expToday     = db.prepare(`SELECT COALESCE(SUM(amount),0) AS v FROM expenses WHERE date(date,'localtime')=date('now','localtime')`).get().v;
      const wasteToday   = db.prepare(`SELECT COALESCE(SUM(total_cost),0) AS v FROM wastage WHERE date(wasted_at)=date('now','localtime')`).get().v;
      const expMonthly   = db.prepare(`SELECT COALESCE(SUM(amount),0) AS v FROM expenses WHERE strftime('%Y-%m',date,'localtime')=strftime('%Y-%m','now','localtime')`).get().v;
      const wasteMonthly = db.prepare(`SELECT COALESCE(SUM(total_cost),0) AS v FROM wastage WHERE strftime('%Y-%m',wasted_at)=strftime('%Y-%m','now','localtime')`).get().v;
      const expensesToday   = expToday   + wasteToday;
      const expensesMonthly = expMonthly + wasteMonthly;

      // تفصيل مصاريف اليوم: expenses + wastage
      const expDetail = db.prepare(
        `SELECT title, category, amount FROM expenses
         WHERE date(date,'localtime')=date('now','localtime') ORDER BY date DESC`
      ).all();
      const wasteDetail = db.prepare(
        `SELECT 'اتلاف: '||p.name AS title, 'اتلاف / ضياع' AS category, w.total_cost AS amount
         FROM wastage w JOIN products p ON p.id=w.product_id
         WHERE date(w.wasted_at)=date('now','localtime')`
      ).all();

      return {
        salesToday, salesMonthly,
        expensesToday, expensesMonthly,
        netToday:   salesToday   - expensesToday,
        netMonthly: salesMonthly - expensesMonthly,
        detail: [...expDetail, ...wasteDetail]
      };
    }

    // ──────────────────────────────────────────────────────
    //  REPORTS
    // ──────────────────────────────────────────────────────
    case 'reports:salesInRange': {
      const f = String(args[0] || '').slice(0, 10);
      const t = String(args[1] || '').slice(0, 10);
      if (!f || !t) return [];
      return db.prepare(
        `SELECT id,sold_at,total,payment_method,notes FROM sales
         WHERE date(sold_at,'localtime') BETWEEN ? AND ? ORDER BY sold_at DESC`
      ).all(f, t);
    }
    case 'reports:salesCsv': {
      const f = String(args[0] || '').slice(0, 10);
      const t = String(args[1] || '').slice(0, 10);
      const rows = db.prepare(
        `SELECT id,sold_at,total,payment_method,notes FROM sales
         WHERE date(sold_at,'localtime') BETWEEN ? AND ? ORDER BY sold_at DESC`
      ).all(f, t);
      const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
      return ['\ufeffid,sold_at,total,payment_method,notes',
        ...rows.map(r => [r.id,r.sold_at,r.total,r.payment_method||'',r.notes||''].map(esc).join(','))
      ].join('\n');
    }
    case 'reports:purchasesInRange': {
      const f = String(args[0] || '').slice(0, 10);
      const t = String(args[1] || '').slice(0, 10);
      if (!f || !t) return [];
      return db.prepare(
        `SELECT p.id,p.purchased_at,p.total,p.notes,s.name AS supplier_name
         FROM purchases p LEFT JOIN suppliers s ON s.id=p.supplier_id
         WHERE date(p.purchased_at,'localtime') BETWEEN ? AND ? ORDER BY p.purchased_at DESC`
      ).all(f, t);
    }
    case 'reports:purchasesCsv': {
      const f = String(args[0] || '').slice(0, 10);
      const t = String(args[1] || '').slice(0, 10);
      const rows = db.prepare(
        `SELECT p.id,p.purchased_at,p.total,p.notes,s.name AS supplier_name
         FROM purchases p LEFT JOIN suppliers s ON s.id=p.supplier_id
         WHERE date(p.purchased_at,'localtime') BETWEEN ? AND ? ORDER BY p.purchased_at DESC`
      ).all(f, t);
      const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
      return ['\ufeffid,purchased_at,total,supplier_name,notes',
        ...rows.map(r => [r.id,r.purchased_at,r.total,r.supplier_name||'',r.notes||''].map(esc).join(','))
      ].join('\n');
    }

    // ──────────────────────────────────────────────────────
    //  PRODUCTS
    // ──────────────────────────────────────────────────────
    case 'products:exportCsv': {
      const rows = db.prepare(
        `SELECT p.sku,p.name,c.name AS category,p.unit_price,p.stock_qty,p.reorder_level,p.barcode
         FROM products p LEFT JOIN categories c ON c.id=p.category_id ORDER BY p.name`
      ).all();
      const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
      return ['\ufeffsku,name,category,unit_price,stock_qty,reorder_level,barcode',
        ...rows.map(r => [r.sku,r.name,r.category||'',r.unit_price,r.stock_qty,r.reorder_level,r.barcode||''].map(esc).join(','))
      ].join('\n');
    }
    case 'products:list': {
      return db.prepare(
        `SELECT p.*, c.name AS category_name FROM products p
         LEFT JOIN categories c ON c.id=p.category_id ORDER BY p.name`
      ).all();
    }
    case 'products:search': {
      const q     = args[0];
      const term  = `%${String(q || '').trim()}%`;
      const exact = String(q || '').trim();
      return db.prepare(
        `SELECT p.*, c.name AS category_name FROM products p
         LEFT JOIN categories c ON c.id=p.category_id
         WHERE p.name LIKE ? OR p.sku LIKE ? OR (p.barcode IS NOT NULL AND p.barcode=?)
         ORDER BY (p.barcode=?) DESC, p.name LIMIT 80`
      ).all(term, term, exact || null, exact || '');
    }
    case 'products:add': {
      const row  = args[0];
      const info = db.prepare(
        `INSERT INTO products (sku,name,category_id,unit_price,purchase_price,stock_qty,barcode,reorder_level,image_url)
         VALUES (@sku,@name,@category_id,@unit_price,@purchase_price,@stock_qty,@barcode,@reorder_level,@image_url)`
      ).run({
        sku:            row.sku,
        name:           row.name,
        category_id:    row.category_id ?? null,
        unit_price:     Number(row.unit_price)     || 0,
        purchase_price: Number(row.purchase_price) || 0,
        stock_qty:      Number(row.stock_qty)      || 0,
        barcode:        row.barcode    ?? null,
        reorder_level:  Number(row.reorder_level) >= 0 ? Number(row.reorder_level) : 5,
        image_url:      row.image_url  ?? null
      });
      return { id: info.lastInsertRowid };
    }
    case 'products:update': {
      const row = args[0];
      db.prepare(
        `UPDATE products SET sku=@sku,name=@name,category_id=@category_id,
          unit_price=@unit_price,purchase_price=@purchase_price,
          stock_qty=@stock_qty,barcode=@barcode,reorder_level=@reorder_level,image_url=@image_url
         WHERE id=@id`
      ).run({
        id:             row.id,
        sku:            row.sku,
        name:           row.name,
        category_id:    row.category_id ?? null,
        unit_price:     Number(row.unit_price)     || 0,
        purchase_price: Number(row.purchase_price) || 0,
        stock_qty:      Number(row.stock_qty)      || 0,
        barcode:        row.barcode    ?? null,
        reorder_level:  Number(row.reorder_level) >= 0 ? Number(row.reorder_level) : 5,
        image_url:      row.image_url  ?? null
      });
      return { ok: true };
    }
    case 'products:remove': {
      const id = args[0];
      try {
        db.prepare('DELETE FROM products WHERE id=?').run(id);
        return { ok: true };
      } catch (e) {
        if (String(e.message).includes('FOREIGN KEY') || String(e.code) === 'SQLITE_CONSTRAINT_FOREIGNKEY')
          return { ok: false, error: 'لا يمكن الحذف: الصنف مرتبط بفواتير سابقة' };
        throw e;
      }
    }

    // ──────────────────────────────────────────────────────
    //  WASTAGE — الإفلات ✅ localtime مصلح
    // ──────────────────────────────────────────────────────
    case 'wastage:add': {
      const { product_id, qty, reason } = args[0];
      const pid = Number(product_id);
      const q   = Number(qty);
      if (!pid || !(q > 0)) return { ok: false, error: 'بيانات غير صالحة' };
      const p = db.prepare('SELECT id,name,stock_qty,purchase_price FROM products WHERE id=?').get(pid);
      if (!p) return { ok: false, error: 'المنتج غير موجود' };
      if (p.stock_qty < q) return { ok: false, error: `الكمية المتاحة: ${p.stock_qty}` };
      const unit_cost  = Number(p.purchase_price) || 0;  // سعر الشراء
      const total_cost = q * unit_cost;
      db.transaction(() => {
        // ✅ نحفظ wasted_at بتوقيت محلي صريح
        db.prepare(
          `INSERT INTO wastage (product_id,qty,reason,unit_cost,total_cost,wasted_at)
           VALUES (?,?,?,?,?,datetime('now','localtime'))`
        ).run(pid, q, reason || null, unit_cost, total_cost);
        db.prepare('UPDATE products SET stock_qty=stock_qty-? WHERE id=?').run(q, pid);
      })();
      return { ok: true, total_cost };
    }
    case 'wastage:list': {
      const limit = Math.min(500, Math.max(1, Number(args[0]) || 200));
      return db.prepare(
        `SELECT w.*,p.name AS product_name,p.sku FROM wastage w
         JOIN products p ON p.id=w.product_id ORDER BY w.wasted_at DESC LIMIT ?`
      ).all(limit);
    }
    case 'wastage:remove': {
      const id  = args[0];
      const row = db.prepare('SELECT product_id,qty FROM wastage WHERE id=?').get(id);
      if (!row) return { ok: false, error: 'السجل غير موجود' };
      db.transaction(() => {
        db.prepare('UPDATE products SET stock_qty=stock_qty+? WHERE id=?').run(row.qty, row.product_id);
        db.prepare('DELETE FROM wastage WHERE id=?').run(id);
      })();
      return { ok: true };
    }
    // ✅ يصلح السجلات القديمة اللي total_cost = 0
    case 'wastage:fixzeros': {
      const rows = db.prepare(
        `SELECT w.id, w.qty, p.purchase_price
         FROM wastage w JOIN products p ON p.id=w.product_id
         WHERE w.total_cost = 0`
      ).all();
      const stmt = db.prepare(
        'UPDATE wastage SET unit_cost=?, total_cost=? WHERE id=?'
      );
      db.transaction(() => {
        for (const r of rows) {
          const uc = Number(r.unit_price) || 0;
          stmt.run(uc, r.qty * uc, r.id);
        }
      })();
      return { ok: true, fixed: rows.length };
    }

    case 'wastage:stats': {
      const today   = db.prepare(`SELECT COALESCE(SUM(total_cost),0) AS v,COALESCE(SUM(qty),0) AS q FROM wastage WHERE date(wasted_at)=date('now','localtime')`).get();
      const monthly = db.prepare(`SELECT COALESCE(SUM(total_cost),0) AS v,COALESCE(SUM(qty),0) AS q FROM wastage WHERE strftime('%Y-%m',wasted_at)=strftime('%Y-%m','now','localtime')`).get();
      return { today, monthly };
    }

    // ──────────────────────────────────────────────────────
    //  RAW MATERIALS — المواد الخام
    // ──────────────────────────────────────────────────────
    case 'rawmaterials:list': {
      return db.prepare(`SELECT * FROM raw_materials ORDER BY name`).all();
    }
    case 'rawmaterials:add': {
      const { name, unit, qty, unit_cost, notes } = args[0];
      if (!name || !(Number(qty) > 0)) return { ok: false, error: 'اسم المادة والكمية مطلوبان' };
      const info = db.prepare(
        `INSERT INTO raw_materials (name,unit,stock_qty,unit_cost,notes) VALUES (?,?,?,?,?)`
      ).run(
        String(name).trim(),
        unit ? String(unit).trim() : null,
        Number(qty),
        Number(unit_cost) || 0,
        notes ? String(notes).trim() : null
      );
      return { ok: true, id: info.lastInsertRowid };
    }
    case 'rawmaterials:withdraw': {
      const { id, qty } = args[0];
      const mid = Number(id);
      const q   = Number(qty);
      if (!mid || !(q > 0)) return { ok: false, error: 'بيانات غير صالحة' };
      const mat = db.prepare('SELECT * FROM raw_materials WHERE id=?').get(mid);
      if (!mat) return { ok: false, error: 'المادة غير موجودة' };
      if (mat.stock_qty < q) return { ok: false, error: `الكمية المتاحة: ${mat.stock_qty} ${mat.unit || ''}` };
      db.prepare('UPDATE raw_materials SET stock_qty=stock_qty-? WHERE id=?').run(q, mid);
      const amount = q * Number(mat.unit_cost);
      if (amount > 0) {
        db.prepare(`INSERT INTO expenses (title,amount,category,notes) VALUES (?,?,?,?)`).run(
          `استخدام: ${mat.name}`,
          amount,
          'مواد خام',
          `${q} ${mat.unit || 'وحدة'}`
        );
      }
      return { ok: true, amount };
    }
    case 'rawmaterials:remove': {
      const id = args[0];
      db.prepare('DELETE FROM raw_materials WHERE id=?').run(id);
      return { ok: true };
    }

    // ──────────────────────────────────────────────────────
    //  CATEGORIES
    // ──────────────────────────────────────────────────────
    case 'categories:list':
      return db.prepare('SELECT * FROM categories ORDER BY name').all();
    case 'categories:add': {
      const n = String(args[0] || '').trim();
      if (!n) return { ok: false, error: 'اسم التصنيف مطلوب' };
      try {
        const info = db.prepare('INSERT INTO categories (name) VALUES (?)').run(n);
        return { ok: true, id: info.lastInsertRowid };
      } catch (e) {
        if (String(e.message).includes('UNIQUE')) return { ok: false, error: 'التصنيف موجود مسبقاً' };
        throw e;
      }
    }
    case 'categories:update': {
      const row = args[0];
      const n   = String(row.name || '').trim();
      if (!n) return { ok: false, error: 'اسم التصنيف مطلوب' };
      try {
        db.prepare('UPDATE categories SET name=? WHERE id=?').run(n, row.id);
        return { ok: true };
      } catch (e) {
        if (String(e.message).includes('UNIQUE')) return { ok: false, error: 'اسم مكرر' };
        throw e;
      }
    }
    case 'categories:remove': {
      const id   = args[0];
      const used = db.prepare('SELECT COUNT(*) AS n FROM products WHERE category_id=?').get(id).n;
      if (used > 0) return { ok: false, error: 'لا يمكن الحذف: يوجد منتجات مرتبطة بهذا التصنيف' };
      db.prepare('DELETE FROM categories WHERE id=?').run(id);
      return { ok: true };
    }

    // ──────────────────────────────────────────────────────
    //  SALES
    // ──────────────────────────────────────────────────────
    case 'sales:create': {
      const payload        = args[0];
      const items          = Array.isArray(payload.items) ? payload.items : [];
      if (!items.length) return { ok: false, error: 'السلة فارغة' };
      const payment_method  = payload.payment_method || 'نقدي';
      const notes           = payload.notes ? String(payload.notes) : null;
      const received_amount = payload.received_amount ? Number(payload.received_amount) : null;
      const change_amount   = payload.change_amount   ? Number(payload.change_amount)   : null;
      const getProduct = db.prepare('SELECT id,unit_price,stock_qty,name FROM products WHERE id=?');
      const qtyByProduct = new Map();
      for (const it of items) {
        const pid = Number(it.product_id); const qty = Number(it.qty);
        if (!pid || !(qty > 0)) continue;
        qtyByProduct.set(pid, (qtyByProduct.get(pid) || 0) + qty);
      }
      let total = 0; const normalized = [];
      for (const [pid, qty] of qtyByProduct) {
        const p = getProduct.get(pid);
        if (!p) return { ok: false, error: 'منتج غير موجود' };
        if (p.stock_qty < qty) return { ok: false, error: `كمية غير كافية: ${p.name}` };
        const line = qty * p.unit_price; total += line;
        normalized.push({ product_id: pid, qty, unit_price: p.unit_price, line_total: line });
      }
      if (!normalized.length) return { ok: false, error: 'بيانات غير صالحة' };
      if (payment_method === 'نقدي' && received_amount !== null && received_amount < total)
        return { ok: false, error: 'المبلغ المستلم أقل من الإجمالي' };
      const insertSale = db.prepare('INSERT INTO sales (total,payment_method,notes) VALUES (?,?,?)');
      const insertItem = db.prepare(`INSERT INTO sale_items (sale_id,product_id,qty,unit_price,line_total) VALUES (?,?,?,?,?)`);
      const decStock   = db.prepare(`UPDATE products SET stock_qty=stock_qty-?,sold_quantity=sold_quantity+? WHERE id=?`);
      const saleId = db.transaction(() => {
        const { lastInsertRowid } = insertSale.run(total, payment_method, notes);
        for (const row of normalized) {
          insertItem.run(lastInsertRowid, row.product_id, row.qty, row.unit_price, row.line_total);
          decStock.run(row.qty, row.qty, row.product_id);
        }
        return lastInsertRowid;
      })();
      return { ok: true, saleId, total, received_amount, change_amount };
    }
    case 'sales:list': {
      const lim = Math.min(500, Math.max(1, Number(args[0]) || 100));
      return db.prepare(`SELECT id,sold_at,total,payment_method,notes FROM sales ORDER BY sold_at DESC LIMIT ?`).all(lim);
    }
    case 'sales:itemized': {
      const lim = Math.min(500, Math.max(1, Number(args[0]) || 100));
      return db.prepare(
        `SELECT si.id,si.sale_id,si.qty,si.unit_price,si.line_total,p.name AS product_name,s.sold_at
         FROM sale_items si JOIN products p ON p.id=si.product_id JOIN sales s ON s.id=si.sale_id
         ORDER BY s.sold_at DESC LIMIT ?`
      ).all(lim);
    }
    case 'sales:items':
      return db.prepare(
        `SELECT si.*,p.name AS product_name,p.sku FROM sale_items si
         JOIN products p ON p.id=si.product_id WHERE si.sale_id=? ORDER BY si.id`
      ).all(args[0]);
    case 'sales:remove': {
      const id = args[0];
      db.transaction(() => {
        db.prepare('DELETE FROM sale_items WHERE sale_id=?').run(id);
        db.prepare('DELETE FROM sales WHERE id=?').run(id);
      })();
      return { ok: true };
    }

    // ──────────────────────────────────────────────────────
    //  SUPPLIERS
    // ──────────────────────────────────────────────────────
    case 'suppliers:list':
      return db.prepare('SELECT * FROM suppliers ORDER BY name').all();
    case 'suppliers:add': {
      const row  = args[0];
      const info = db.prepare('INSERT INTO suppliers (name,contact,address) VALUES (?,?,?)').run(row.name, row.contact || null, row.address || null);
      return { id: info.lastInsertRowid };
    }
    case 'suppliers:update': {
      const row = args[0];
      db.prepare('UPDATE suppliers SET name=?,contact=?,address=? WHERE id=?').run(row.name, row.contact || null, row.address || null, row.id);
      return { ok: true };
    }
    case 'suppliers:remove': {
      const id   = args[0];
      const used = db.prepare('SELECT COUNT(*) AS n FROM purchases WHERE supplier_id=?').get(id).n;
      if (used > 0) return { ok: false, error: 'لا يمكن الحذف: يوجد مشتريات مرتبطة بهذا المورد' };
      db.prepare('DELETE FROM suppliers WHERE id=?').run(id);
      return { ok: true };
    }

    // ──────────────────────────────────────────────────────
    //  PURCHASES
    // ──────────────────────────────────────────────────────
    case 'purchases:create': {
      const payload     = args[0];
      const items       = Array.isArray(payload.items) ? payload.items : [];
      if (!items.length) return { ok: false, error: 'السلة فارغة' };
      const supplier_id = payload.supplier_id ? Number(payload.supplier_id) : null;
      const notes       = payload.notes ? String(payload.notes) : null;
      const getProduct  = db.prepare('SELECT id,name FROM products WHERE id=?');
      const qtyMap      = new Map();
      for (const it of items) {
        const pid = Number(it.product_id); const qty = Number(it.qty); const cost = Number(it.unit_cost);
        if (!pid || !(qty > 0) || !(cost >= 0)) continue;
        qtyMap.set(pid, { qty: (qtyMap.get(pid)?.qty || 0) + qty, cost });
      }
      let total = 0; const normalized = [];
      for (const [pid, { qty, cost }] of qtyMap) {
        const p = getProduct.get(pid);
        if (!p) return { ok: false, error: 'منتج غير موجود' };
        const line = qty * cost; total += line;
        normalized.push({ product_id: pid, qty, unit_cost: cost, line_total: line });
      }
      if (!normalized.length) return { ok: false, error: 'بيانات غير صالحة' };
      const insertPurchase = db.prepare('INSERT INTO purchases (supplier_id,total,notes) VALUES (?,?,?)');
      const insertItem     = db.prepare(`INSERT INTO purchase_items (purchase_id,product_id,qty,unit_cost,line_total) VALUES (?,?,?,?,?)`);
      const incStock = db.prepare('UPDATE products SET stock_qty=stock_qty+?,purchase_price=? WHERE id=?');
      const purchaseId = db.transaction(() => {
        const { lastInsertRowid } = insertPurchase.run(supplier_id, total, notes);
        for (const row of normalized) {
          insertItem.run(lastInsertRowid, row.product_id, row.qty, row.unit_cost, row.line_total);
          incStock.run(row.qty, row.unit_cost, row.product_id);
        }
        return lastInsertRowid;
      })();
      return { ok: true, purchaseId, total };
    }
    case 'purchases:list': {
      const lim = Math.min(500, Math.max(1, Number(args[0]) || 100));
      return db.prepare(
        `SELECT p.id,p.purchased_at,p.total,p.notes,s.name AS supplier_name
         FROM purchases p LEFT JOIN suppliers s ON s.id=p.supplier_id
         ORDER BY p.purchased_at DESC LIMIT ?`
      ).all(lim);
    }
    case 'purchases:items':
      return db.prepare(
        `SELECT pi.*,pr.name AS product_name,pr.sku FROM purchase_items pi
         JOIN products pr ON pr.id=pi.product_id WHERE pi.purchase_id=? ORDER BY pi.id`
      ).all(args[0]);
    case 'purchases:detail':
      return db.prepare(
        `SELECT p.*,s.name AS supplier_name FROM purchases p
         LEFT JOIN suppliers s ON s.id=p.supplier_id WHERE p.id=?`
      ).get(args[0]);
    case 'purchases:remove': {
      const id = args[0];
      db.transaction(() => {
        db.prepare('DELETE FROM purchase_items WHERE purchase_id=?').run(id);
        db.prepare('DELETE FROM purchases WHERE id=?').run(id);
      })();
      return { ok: true };
    }

    // ──────────────────────────────────────────────────────
    //  CREDIT
    // ──────────────────────────────────────────────────────
    case 'credit:list':
      return db.prepare('SELECT * FROM credit_accounts ORDER BY created_at DESC').all();
    case 'credit:add': {
      const row  = args[0];
      const info = db.prepare('INSERT INTO credit_accounts (customer_name,phone,amount_due,notes) VALUES (?,?,?,?)').run(row.customer_name, row.phone || null, row.amount_due || 0, row.notes || null);
      return { ok: true, id: info.lastInsertRowid };
    }
    case 'credit:update': {
      const row = args[0] || {}; const id = Number(row.id);
      if (!id) return { ok: false, error: 'معرف الحساب مطلوب' };
      const current = db.prepare('SELECT * FROM credit_accounts WHERE id=?').get(id);
      if (!current) return { ok: false, error: 'الحساب غير موجود' };
      const customerName = String(row.customer_name ?? current.customer_name ?? '').trim();
      if (!customerName) return { ok: false, error: 'اسم العميل مطلوب' };
      const phone       = row.phone != null ? String(row.phone).trim() : current.phone;
      const notes       = row.notes != null ? String(row.notes).trim() : current.notes;
      const partialPaid = Number(row.partial_paid || 0);
      const explicitAmt = row.amount_due != null ? Number(row.amount_due) : null;
      let amountDue     = explicitAmt != null && Number.isFinite(explicitAmt) ? explicitAmt : Number(current.amount_due) || 0;
      if (partialPaid > 0) amountDue = Math.max(0, amountDue - partialPaid);
      db.prepare(`UPDATE credit_accounts SET customer_name=?,phone=?,amount_due=?,notes=? WHERE id=?`).run(customerName, phone || null, Math.max(0, amountDue), notes || null, id);
      return { ok: true };
    }
    case 'credit:remove': {
      db.prepare('DELETE FROM credit_accounts WHERE id=?').run(args[0]);
      return { ok: true };
    }

    // ──────────────────────────────────────────────────────
    //  EXPENSES
    // ──────────────────────────────────────────────────────
    case 'expenses:list': {
      // ✅ يجمع expenses + wastage في قائمة واحدة مرتبة بالتاريخ
      const exp = db.prepare('SELECT id, date AS date, title, category, amount, notes FROM expenses ORDER BY date DESC').all();
      const wst = db.prepare(
        `SELECT w.id*-1 AS id, w.wasted_at AS date,
                'اتلاف: '||p.name AS title,
                'اتلاف / ضياع' AS category,
                w.total_cost AS amount,
                w.reason AS notes
         FROM wastage w JOIN products p ON p.id=w.product_id
         ORDER BY w.wasted_at DESC`
      ).all();
      // ندمجهم ونرتبهم
      return [...exp, ...wst].sort((a, b) => {
        const da = String(a.date || ''); const db_ = String(b.date || '');
        return da < db_ ? 1 : da > db_ ? -1 : 0;
      });
    }
    case 'expenses:add': {
      const { title, amount, category, notes } = args[0];
      const info = db.prepare('INSERT INTO expenses (title,amount,category,notes) VALUES (?,?,?,?)').run(title, amount, category || null, notes || null);
      return { ok: true, id: info.lastInsertRowid };
    }
    case 'expenses:remove': {
      db.prepare('DELETE FROM expenses WHERE id=?').run(args[0]);
      return { ok: true };
    }

    default:
      throw new Error(`قناة غير معروفة: ${channel}`);
  }
}

const DISPATCH_CHANNELS = [
  'settings:getAll', 'settings:patch',
  'dashboard:stats', 'dashboard:overview',
  'financials:summary',
  'reports:salesInRange', 'reports:salesCsv', 'reports:purchasesInRange', 'reports:purchasesCsv',
  'products:exportCsv', 'products:list', 'products:search', 'products:add', 'products:update', 'products:remove',
  'categories:list', 'categories:add', 'categories:update', 'categories:remove',
  'sales:create', 'sales:list', 'sales:itemized', 'sales:items', 'sales:remove',
  'suppliers:list', 'suppliers:add', 'suppliers:update', 'suppliers:remove',
  'purchases:create', 'purchases:list', 'purchases:items', 'purchases:detail', 'purchases:remove',
  'credit:list', 'credit:add', 'credit:update', 'credit:remove',
  'expenses:list', 'expenses:add', 'expenses:remove',
  'wastage:add', 'wastage:list', 'wastage:remove', 'wastage:stats', 'wastage:fixzeros',
  'rawmaterials:list', 'rawmaterials:add', 'rawmaterials:withdraw', 'rawmaterials:remove'
];

module.exports = { runDispatch, runMigrations, DISPATCH_CHANNELS, getSetting };