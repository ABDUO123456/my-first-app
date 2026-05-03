function getSetting(db, key, fallback) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row && row.value != null && row.value !== '' ? row.value : fallback;
}

function esc(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildReceiptHtml(getDb, saleId) {
  const db   = getDb();
  const id   = Number(saleId);
  const sale = db.prepare('SELECT * FROM sales WHERE id = ?').get(id);
  if (!sale) return { ok: false, error: 'فاتورة غير موجودة' };

  const items = db.prepare(
    `SELECT si.qty, si.unit_price, si.line_total, p.name, p.sku
     FROM sale_items si
     JOIN products p ON p.id = si.product_id
     WHERE si.sale_id = ?
     ORDER BY si.id`
  ).all(id);

  const storeName     = getSetting(db, 'store_name',     'Patisserie Délices');
  const storePhone    = getSetting(db, 'store_phone',    '');
  const footerMessage = getSetting(db, 'footer_message', 'شكراً لزيارتكم');
  const currency      = getSetting(db, 'currency',       'DA');

  // تنسيق التاريخ
  const dateStr = String(sale.sold_at || '').slice(0, 16).replace('T', ' ');

  const rowsHtml = items.map(it => `
    <tr>
      <td class="name">${esc(it.name)}</td>
      <td class="qty">${Number(it.qty).toLocaleString('en-US')}</td>
      <td class="price">${Number(it.unit_price).toFixed(2)}</td>
      <td class="total">${Number(it.line_total).toFixed(2)}</td>
    </tr>`
  ).join('');

  const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8"/>
<style>
  /* ✅ 80mm thermal — no margins, auto height */
  @page {
    size: 80mm auto;
    margin: 0;
  }
  * { box-sizing: border-box; }
  body {
    font-family: 'Courier New', Courier, monospace;
    font-size: 12px;
    color: #000;
    background: #fff;
    margin: 0;
    padding: 3mm 4mm;
    width: 80mm;
  }

  /* رأس الفاتورة */
  .header {
    text-align: center;
    margin-bottom: 6px;
  }
  .store-name {
    font-size: 15px;
    font-weight: bold;
    text-transform: uppercase;
    letter-spacing: 1px;
  }
  .store-phone {
    font-size: 11px;
    margin-top: 2px;
  }

  /* خط فاصل */
  .sep  { border: none; border-top: 1px solid #000; margin: 4px 0; }
  .sep-dash { border: none; border-top: 1px dashed #000; margin: 4px 0; }

  /* معلومات الفاتورة */
  .info { font-size: 11px; margin: 4px 0; }
  .info-row { display: flex; justify-content: space-between; }

  /* جدول الأصناف */
  table {
    width: 100%;
    border-collapse: collapse;
    margin: 4px 0;
    table-layout: fixed;
  }
  th {
    font-size: 11px;
    font-weight: bold;
    border-bottom: 1px solid #000;
    padding: 2px 1px;
    text-align: right;
  }
  td {
    font-size: 11px;
    padding: 3px 1px;
    vertical-align: top;
    word-wrap: break-word;
  }
  .name  { width: 42%; text-align: right; }
  .qty   { width: 10%; text-align: center; }
  .price { width: 22%; text-align: left; direction: ltr; }
  .total { width: 26%; text-align: left; direction: ltr; font-weight: bold; }

  /* الإجمالي */
  .total-section {
    margin-top: 6px;
  }
  .total-line {
    display: flex;
    justify-content: space-between;
    font-size: 14px;
    font-weight: bold;
  }
  .total-amount {
    direction: ltr;
  }

  /* تذييل */
  .footer {
    text-align: center;
    font-size: 11px;
    margin-top: 8px;
    white-space: pre-line;
  }

  /* إخفاء كل شي ما يتعلقش بالطباعة */
  @media screen { body { width: 302px; } }
</style>
</head>
<body>

  <div class="header">
    <div class="store-name">${esc(storeName)}</div>
    ${storePhone ? `<div class="store-phone">${esc(storePhone)}</div>` : ''}
  </div>

  <hr class="sep"/>

  <div class="info">
    <div class="info-row">
      <span>فاتورة:</span>
      <span>#${id}</span>
    </div>
    <div class="info-row">
      <span>التاريخ:</span>
      <span>${esc(dateStr)}</span>
    </div>
    <div class="info-row">
      <span>الدفع:</span>
      <span>${esc(sale.payment_method || 'نقدي')}</span>
    </div>
  </div>

  <hr class="sep"/>

  <table>
    <thead>
      <tr>
        <th class="name">الصنف</th>
        <th class="qty">ك</th>
        <th class="price">سعر</th>
        <th class="total">جمع</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
  </table>

  <hr class="sep"/>

  <div class="total-section">
    <div class="total-line">
      <span>الإجمالي</span>
      <span class="total-amount">${Number(sale.total).toFixed(2)} ${esc(currency)}</span>
    </div>
  </div>

  <hr class="sep-dash"/>

  <div class="footer">${esc(footerMessage)}</div>

</body>
</html>`;

  return { ok: true, receiptHtml: html };
}

module.exports = { buildReceiptHtml };