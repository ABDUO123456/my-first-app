(function () {
  const $ = (id) => document.getElementById(id);
  const api = window.api;

  const state = {
    page: 'dashboard',
    productsCache: [],
    cart: JSON.parse(localStorage.getItem('patisserie_cart') || '[]'),
    posSearchTimer: null,
    invFilterTimer: null,
    editingCategoryId: null,
    invLowOnly: false,
    posResults: [],
    selectedCategoryId: 'all',
    settings: {
      store_name: 'Patisserie',
      currency: '€',
      theme: 'light',
      low_stock_threshold: '10'
    },
    lang: localStorage.getItem('ui_lang') || 'ar',
    loadingDepth: 0
  };

  const I18N = {
    ar: { dir: 'rtl', pageTitle: 'لوحة التحكم' },
    fr: { dir: 'ltr', pageTitle: 'Tableau de bord' },
    en: { dir: 'ltr', pageTitle: 'Dashboard' }
  };

  function currencyLabel() {
    return state.settings.currency || 'دج';
  }

  function formatMoney(n) {
    const v = Number(n) || 0;
    return `${v.toLocaleString('ar-DZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currencyLabel()}`;
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function resolveImageUrl(url) {
    if (!url) return null;
    if (
      url.startsWith('data:') ||
      url.startsWith('blob:') ||
      url.startsWith('http://') ||
      url.startsWith('https://')
    ) return url;
    if (url.startsWith('app-data://')) return url;
    return url;
  }

  function toast(message, isError) {
    const el = $('toast');
    el.textContent = message;
    el.hidden = false;
    el.classList.toggle('is-error', !!isError);
    clearTimeout(toast._t);
    toast._t = setTimeout(() => {
      el.hidden = true;
    }, 3200);
  }

  async function withLoading(fn) {
    state.loadingDepth++;
    $('app-loading').hidden = false;
    try {
      return await fn();
    } finally {
      state.loadingDepth--;
      if (state.loadingDepth <= 0) {
        state.loadingDepth = 0;
        $('app-loading').hidden = true;
      }
    }
  }

  async function safeInvoke(fn, errPrefix) {
    try {
      return await fn();
    } catch (e) {
      toast(`${errPrefix}: ${e.message || e}`, true);
      throw e;
    }
  }

  async function loadSettings() {
    const rows = await safeInvoke(() => api.settings.getAll(), 'تعذر قراءة الإعدادات');
    state.settings = { ...state.settings, ...rows };

    const treaLayoutSet = !!state.settings.pos_layout;
    if (!treaLayoutSet) {
      const treaDefaults = {
        pos_layout: 'touch-grid',
        pos_item_style: 'large-card',
        pos_show_images: 'true',
        pos_hide_fields: 'barcode, tax',
        pos_optimize_for: 'fast-sales',
        store_name: 'Patisserie Gourmand',
        store_phone: '0662-38-12-03',
        footer_message: 'شكراً لزيارتكم',
        font_size: 'medium',
        currency: 'DA'
      };
      await safeInvoke(() => api.settings.patch(treaDefaults), 'فشل تهيئة مظهر trea');
      state.settings = { ...state.settings, ...treaDefaults };
    }

    applyTheme();
    applyBranding();
    fillSettingsForm();
  }

  function applyTheme() {
    const t = state.settings.theme;
    if (t === 'light' || t === 'dark' || t === 'patisserie-warm') {
      document.body.dataset.theme = t;
    } else {
      document.body.dataset.theme = 'dark';
    }
  }

  function applyBranding() {
    const name = state.settings.store_name || 'سوبر ماركت';
    $('brand-store-name').textContent = name;
    document.title = `${name} — إدارة`;
  }

  function applyLanguage() {
    const lang = I18N[state.lang] ? state.lang : 'ar';
    const meta = I18N[lang];
    document.documentElement.lang = lang;
    document.documentElement.dir = meta.dir;
    const switcher = $('lang-switcher');
    if (switcher) switcher.value = lang;
    localStorage.setItem('ui_lang', lang);
    const checkoutBtn = $('pos-checkout');
    if (checkoutBtn) checkoutBtn.textContent = lang === 'fr' ? 'Valider' : lang === 'en' ? 'Validate' : 'تأكيد وطباعة';
  }

  async function detectLocalIp() {
    const host = String(window.location.hostname || '').trim();
    if (host && host !== 'localhost' && host !== '127.0.0.1') return host;
    return new Promise((resolve) => {
      try {
        const pc = new RTCPeerConnection({ iceServers: [] });
        pc.createDataChannel('ip');
        pc.onicecandidate = (evt) => {
          const c = evt && evt.candidate && evt.candidate.candidate;
          if (!c) return;
          const m = c.match(/(\d{1,3}(?:\.\d{1,3}){3})/);
          if (m && m[1] && m[1] !== '127.0.0.1') {
            resolve(m[1]);
            pc.close();
          }
        };
        pc.createOffer()
          .then((o) => pc.setLocalDescription(o))
          .catch(() => resolve('127.0.0.1'));
        setTimeout(() => resolve(host || '127.0.0.1'), 1200);
      } catch (_) {
        resolve(host || '127.0.0.1');
      }
    });
  }

  function fillSettingsForm() {
    if (!$('set-store-name')) return;
    $('set-store-name').value = state.settings.store_name || '';
    $('set-currency').value = state.settings.currency || '';
    $('set-theme').value = state.settings.theme === 'light' ? 'light' : 'dark';
    $('set-low-threshold').value = state.settings.low_stock_threshold || '10';

    if ($('set-pos-layout')) $('set-pos-layout').value = state.settings.pos_layout || 'grid';
    if ($('set-pos-item-style')) $('set-pos-item-style').value = state.settings.pos_item_style || 'normal';
    if ($('set-pos-show-images')) $('set-pos-show-images').value = state.settings.pos_show_images || 'true';
  }

  function lowThreshold() {
    return Number(state.settings.low_stock_threshold) || 10;
  }

  // ─────────────────────────────────────────────────────────────
  // التنقل بين الصفحات — مُحدَّث بالصفحتين الجديدتين
  // ─────────────────────────────────────────────────────────────
  function setPage(name) {
    try {
      state.page = name;
      document.querySelectorAll('.nav-item').forEach((btn) => {
        btn.classList.toggle('is-active', btn.getAttribute('data-page') === name);
      });
      document.querySelectorAll('.page').forEach((sec) => {
        sec.classList.toggle('is-visible', sec.id === `page-${name}`);
      });
      const sec = document.getElementById(`page-${name}`);
      const title = sec ? sec.getAttribute('data-title') || '' : '';
      $('page-title').textContent = title;

      if (name === 'dashboard') refreshDashboard();
      if (name === 'sales') refreshSales();
      if (name === 'inventory') refreshInventory();
      if (name === 'expenses') refreshExpenses();
      if (name === 'categories') refreshCategories();
      if (name === 'raw-materials') refreshRawMaterials();   // ← جديد
      if (name === 'financials') refreshFinancials();         // ← جديد
      if (name === 'reports') {
        initReportDates();
        runReport();
      }
      if (name === 'pos') {
        const searchInput = $('pos-search');
        if (searchInput) searchInput.focus();
        renderPosCart();
        renderPosCategories();
        renderPosResults();
      }
    } catch (e) {
      console.error('setPage Error:', e);
      toast(`فشل فتح الصفحة: ${e.message || e}`, true);
    }
  }

  function initReportDates() {
    const to = new Date();
    const from = new Date();
    from.setDate(from.getDate() - 30);
    if (!$('rep-from').value) $('rep-from').value = from.toISOString().slice(0, 10);
    if (!$('rep-to').value) $('rep-to').value = to.toISOString().slice(0, 10);
  }

  function bindNav() {
    document.addEventListener('click', (e) => {
      const navItem = e.target.closest('.nav-item[data-page]');
      if (navItem) {
        setPage(navItem.getAttribute('data-page'));
        return;
      }
      const goBtn = e.target.closest('[data-go]');
      if (goBtn) {
        setPage(goBtn.getAttribute('data-go'));
        return;
      }
      const welcomeBtn = e.target.closest('.welcome-actions .btn[data-go]');
      if (welcomeBtn) {
        setPage(welcomeBtn.getAttribute('data-go'));
        return;
      }
    });
  }

  function updateClock() {
    const clockEl = $('clock-pill');
    const dateEl = $('date-pill');
    if (!clockEl || !dateEl) return;
    const now = new Date();
    const timeOpts = { hour: '2-digit', minute: '2-digit', second: '2-digit' };
    clockEl.textContent = now.toLocaleString('ar-DZ', timeOpts);
    const dateOpts = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
    dateEl.textContent = now.toLocaleString('ar-DZ', dateOpts);
  }

  function emptyDashboardPayload() {
    const thr = lowThreshold();
    return {
      stats: {
        productsCount: 0,
        lowStock: 0,
        salesToday: 0,
        revenueToday: 0,
        lowStockThreshold: thr
      },
      recentSales: [],
      topProducts: [],
      chart7: []
    };
  }

  async function refreshDashboard() {
    let data;
    try {
      if (!api.dashboard || typeof api.dashboard.overview !== 'function') {
        throw new Error('preload: dashboard.overview غير متاح');
      }
      data = await api.dashboard.overview();
    } catch (e) {
      console.error('refreshDashboard', e);
      toast(`تعذر تحميل لوحة التحكم: ${e.message || e}`, true);
      data = emptyDashboardPayload();
    }

    if (!data || !data.stats) {
      data = emptyDashboardPayload();
    }

    const s = data.stats;
    $('stat-products').textContent = String(s.productsCount ?? 0);
    $('stat-low').textContent = String(s.lowStock ?? 0);
    $('stat-low-hint').textContent = `أصناف أقل من ${s.lowStockThreshold ?? lowThreshold()} وحدة`;

    if ($('stat-revenue-today')) $('stat-revenue-today').textContent = formatMoney(s.revenueToday ?? 0);
    if ($('stat-revenue-monthly')) $('stat-revenue-monthly').textContent = formatMoney(s.revenueMonthly ?? 0);
    if ($('dash-revenue-today')) $('dash-revenue-today').textContent = formatMoney(s.revenueToday ?? 0);

    const chartBox = $('chart-sales-7');
    if (chartBox) {
      const chartData = data.chart7 || [];
      const maxVal = Math.max(...chartData.map((d) => d.revenue), 100);
      chartBox.innerHTML = chartData
        .map((d) => {
          const height = (d.revenue / maxVal) * 100;
          const dayName = d.day.split('-').slice(1).join('/');
          return `
          <div class="chart-bar-wrap">
            <div class="chart-bar" style="height: ${height}%" data-value="${formatMoney(d.revenue)}"></div>
            <div class="chart-label">${dayName}</div>
          </div>
        `;
        })
        .join('');
    }

    const topBox = $('dash-top-products');
    if (topBox) {
      const topProducts = data.topProducts || [];
      const maxQty = Math.max(...topProducts.map((p) => p.units), 1);
      topBox.innerHTML = topProducts
        .map((p, i) => {
          const width = (p.units / maxQty) * 100;
          return `
          <div class="top-product-item">
            <div class="top-product-rank">${i + 1}</div>
            <div class="top-product-info">
              <div class="top-product-name">${escapeHtml(p.name)}</div>
              <div class="top-product-bar-bg">
                <div class="top-product-bar-fill" style="width: ${width}%"></div>
              </div>
            </div>
            <div class="top-product-val">${Number(p.units).toLocaleString('ar-DZ')} وحدة</div>
          </div>
        `;
        })
        .join('');
    }
  }

  async function renderPosCategories() {
    const cats = await safeInvoke(() => api.categories.list(), 'فشل تحميل التصنيفات');
    const box = $('pos-category-tabs');
    if (!box) return;
    const allHtml = `<button type="button" class="cat-tab ${state.selectedCategoryId === 'all' ? 'is-active' : ''}" data-cat-id="all">الكل</button>`;
    box.innerHTML = allHtml + cats.map(c => `<button type="button" class="cat-tab ${String(state.selectedCategoryId) === String(c.id) ? 'is-active' : ''}" data-cat-id="${c.id}">${escapeHtml(c.name)}</button>`).join('');

    box.querySelectorAll('.cat-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        box.querySelectorAll('.cat-tab').forEach(b => b.classList.remove('is-active'));
        btn.classList.add('is-active');
        state.selectedCategoryId = btn.getAttribute('data-cat-id');
        renderPosResults();
      });
    });
  }

  function buildPosCardImage(product) {
    const imgUrl = resolveImageUrl(product.image_url);
    if (!imgUrl) return '<div class="pos-card-placeholder">🍰</div>';
    return `
      <img
        src="${imgUrl}"
        class="pos-card-img"
        alt="${escapeHtml(product.name)}"
        onerror="this.style.display='none';this.nextElementSibling.style.display='flex'"
      />
      <div class="pos-card-placeholder" style="display:none">🍰</div>
    `;
  }

  function buildThumbImage(product) {
    const imgUrl = resolveImageUrl(product.image_url);
    if (!imgUrl) return '<div class="product-thumb-placeholder">🍰</div>';
    return `<img src="${imgUrl}" class="product-thumb" alt="${escapeHtml(product.name)}" onerror="this.style.display='none'" />`;
  }

  async function renderPosResults() {
    const q = $('pos-search').value.trim().toLowerCase();
    const catId = state.selectedCategoryId || 'all';

    let products = await safeInvoke(() => api.products.list(), 'فشل تحميل المنتجات');

    if (catId !== 'all') {
      products = products.filter(p => String(p.category_id) === String(catId));
    }

    if (q) {
      products = products.filter(p =>
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q)
      );
    }

    state.posResults = products;

    const box = $('pos-results');
    if (!products.length) {
      box.innerHTML = `<div class="empty-hint">لا توجد منتجات</div>`;
      return;
    }

    const layout = state.settings.pos_layout || 'grid';
    const itemStyle = state.settings.pos_item_style || 'normal';
    const showImages = state.settings.pos_show_images !== 'false';
    const hideFields = (state.settings.pos_hide_fields || '').split(',').map(f => f.trim().toLowerCase());

    if (layout === 'touch-grid') {
      box.className = 'pos-touch-grid';
    } else {
      box.className = 'pos-grid';
    }

    box.innerHTML = products.map(p => {
      const cardClass = `pos-card ${itemStyle === 'large-card' ? 'is-large' : ''}`;
      const imageHtml = showImages ? `
        <div class="pos-card-img-wrap">
          ${buildPosCardImage(p)}
        </div>` : '';

      return `
        <div class="${cardClass}" data-add="${p.id}">
          ${imageHtml}
          <div class="pos-card-info">
            <div class="pos-card-title">${escapeHtml(p.name)}</div>
            <div class="pos-card-price">${formatMoney(p.unit_price)}</div>
            ${!hideFields.includes('stock') ? `<div class="pos-card-meta">مخزون: ${Number(p.stock_qty).toLocaleString('ar-DZ')}</div>` : ''}
            ${!hideFields.includes('sku') ? `<div class="pos-card-sku">${escapeHtml(p.sku)}</div>` : ''}
            ${!hideFields.includes('barcode') && p.barcode ? `<div class="pos-card-barcode">${escapeHtml(p.barcode)}</div>` : ''}
          </div>
        </div>
      `;
    }).join('');

    box.querySelectorAll('[data-add]').forEach(card => {
      card.addEventListener('click', () => {
        const id = Number(card.getAttribute('data-add'));
        const p = products.find(r => r.id === id);
        if (p) {
          addToCart(p);
          if (state.settings.pos_optimize_for !== 'fast-sales') {
            toast(`تمت إضافة ${p.name}`);
          }
        }
      });
    });
  }

  function findCartLine(pid) {
    return state.cart.find((l) => l.product_id === pid);
  }

  function addToCart(product, qtyAdd = 1) {
    const qAdd = Number(qtyAdd);
    const q = Number.isFinite(qAdd) && qAdd > 0 ? Math.round(qAdd * 1000) / 1000 : 1;
    const existing = findCartLine(product.id);
    const max = Number(product.stock_qty) || 0;
    if (max <= 0) {
      toast('لا يوجد مخزون لهذا الصنف', true);
      return;
    }
    const step = q % 1 !== 0 ? 0.001 : 1;
    if (existing) {
      const next = existing.qty + q;
      if (next > max + 1e-9) {
        toast('الكمية المتاحة غير كافية', true);
        return;
      }
      existing.qty = Math.round(next * 1000) / 1000;
      if (existing.qty % 1 !== 0) existing.qtyStep = 0.001;
      else if (step < (existing.qtyStep || 1)) existing.qtyStep = step;
    } else {
      state.cart.push({
        product_id: product.id,
        name: product.name,
        sku: product.sku,
        unit_price: Number(product.unit_price) || 0,
        qty: q,
        qtyStep: step,
        stock_qty: max
      });
    }
    renderPosCart();
  }

  function addFirstSearchResult() {
    const p = state.posResults[0];
    if (p) addToCart(p);
    else toast('لا توجد نتيجة للإضافة', true);
  }

  function setLineQty(pid, qty) {
    const line = findCartLine(pid);
    if (!line) return;
    const minQty = line.qtyStep && line.qtyStep < 1 ? 0.001 : 1;
    let q = Math.max(minQty, Math.min(Number(qty) || minQty, line.stock_qty));
    q = Math.round(q * 1000) / 1000;
    line.qty = q;
    if (line.qty % 1 !== 0) line.qtyStep = 0.001;
    renderPosCart();
  }

  function bumpQty(pid, delta) {
    const line = findCartLine(pid);
    if (!line) return;
    const step = line.qtyStep != null ? line.qtyStep : 1;
    setLineQty(pid, line.qty + delta * step);
  }

  function removeLine(pid) {
    state.cart = state.cart.filter((l) => l.product_id !== pid);
    renderPosCart();
  }

  function cartTotal() {
    return state.cart.reduce((sum, l) => sum + l.qty * l.unit_price, 0);
  }

  function renderPosCart() {
    const tbody = $('pos-cart-body');
    if (state.cart.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" class="empty-hint">أضف أصنافاً من البحث</td></tr>`;
    } else {
      tbody.innerHTML = state.cart
        .map(
          (l) => `
        <tr>
          <td>
            <div class="chip-title">${escapeHtml(l.name)}</div>
            <div class="chip-meta">${escapeHtml(l.sku)}</div>
          </td>
          <td>${formatMoney(l.unit_price)}</td>
          <td>
            <span class="qty-control">
              <button type="button" data-dec="${l.product_id}">−</button>
              <input type="number" min="${l.qtyStep && l.qtyStep < 1 ? 0.001 : 1}" max="${l.stock_qty}" step="${l.qtyStep != null ? l.qtyStep : 1}" value="${l.qty}" data-qty="${l.product_id}" />
              <button type="button" data-inc="${l.product_id}">+</button>
            </span>
          </td>
          <td>${formatMoney(l.qty * l.unit_price)}</td>
          <td><button type="button" class="link-btn danger" data-rm="${l.product_id}">إزالة</button></td>
        </tr>`
        )
        .join('');
      tbody.querySelectorAll('[data-inc]').forEach((b) =>
        b.addEventListener('click', () => bumpQty(Number(b.getAttribute('data-inc')), 1))
      );
      tbody.querySelectorAll('[data-dec]').forEach((b) =>
        b.addEventListener('click', () => bumpQty(Number(b.getAttribute('data-dec')), -1))
      );
      tbody.querySelectorAll('[data-qty]').forEach((inp) => {
        inp.addEventListener('change', () =>
          setLineQty(Number(inp.getAttribute('data-qty')), inp.value)
        );
      });
      tbody.querySelectorAll('[data-rm]').forEach((b) =>
        b.addEventListener('click', () => removeLine(Number(b.getAttribute('data-rm'))))
      );
    }
    const total = cartTotal();
    localStorage.setItem('patisserie_cart', JSON.stringify(state.cart));
    $('pos-total').textContent = formatMoney(total);
    if ($('pos-total-big')) {
      $('pos-total-big').textContent = Number(total).toLocaleString('fr-FR', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      });
    }
    if ($('pos-remaining-mini')) {
      const received = Number($('pos-received')?.value) || 0;
      const remaining = Math.max(0, received - total);
      $('pos-remaining-mini').textContent = Number(remaining).toLocaleString('fr-FR', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      });
    }
  }

  async function runPosSearch() {
    renderPosResults();
  }

  async function handleCheckout() {
    if (!state.cart.length) {
      toast('السلة فارغة', true);
      return;
    }

    const total = cartTotal();
    const received = Number($('pos-received').value) || 0;

    if (received > 0 && received < total) {
      toast('المبلغ المستلم أقل من الإجمالي', true);
      return;
    }

    const payload = {
      payment_method: 'نقدي',
      received_amount: received,
      change_amount: received > 0 ? Math.max(0, received - total) : 0,
      notes: null,
      items: state.cart.map((l) => ({
        product_id: l.product_id,
        qty: l.qty,
        barcode: l.barcode || null
      }))
    };

    const res = await withLoading(async () => {
      try {
        const result = await api.sales.create(payload);
        return result;
      } catch (err) {
        console.error('Checkout Error:', err);
        return { ok: false, error: err.message || 'فشل الاتصال بالخادم' };
      }
    });

    if (!res || !res.ok) {
      toast((res && res.error) || 'فشل البيع', true);
      return;
    }

    toast(`تمت الفاتورة — ${formatMoney(res.total)}`);
    const saleId = res.saleId;

    state.cart = [];
    $('pos-received').value = '';
    $('pos-change').textContent = '0.00';
    renderPosCart();

    const searchInput = $('pos-search');
    if (searchInput) {
      searchInput.value = '';
      state.posResults = [];
      renderPosResults();
    }

    const changeText = res.change_amount > 0
      ? `<p><strong>الباقي:</strong> ${formatMoney(res.change_amount)}</p>`
      : '';

    openModal(
      'تم إتمام البيع',
      `<div style="text-align: center; padding: 10px;">
         <p class="muted">يمكنك طباعة نسخة للعميل أو الانتقال لسجل المبيعات.</p>
         <p style="font-size: 1.5rem; margin: 15px 0;"><strong>الإجمالي:</strong> ${formatMoney(res.total)}</p>
         ${changeText}
         <div class="modal-actions" style="justify-content: center; gap: 10px; margin-top: 20px;">
           <button type="button" class="btn btn-primary" id="modal-goto-sales">📦 سجل المبيعات</button>
           <button type="button" class="btn" onclick="document.getElementById('modal').hidden=true">إغلاق</button>
         </div>
       </div>`,
      saleId
    );

    const gotoSalesBtn = $('modal-goto-sales');
    if (gotoSalesBtn) {
      gotoSalesBtn.addEventListener('click', () => {
        $('modal').hidden = true;
        setPage('sales');
      });
    }

    try {
      await api.print.receipt(Number(saleId));
    } catch (printErr) {
      console.warn('Print fail:', printErr);
      toast('تم الحفظ، فشلت الطباعة', false);
    }

    await Promise.allSettled([
      refreshDashboard(),
      refreshSales(),
      refreshInventory()
    ]);
  }

  function bindPos() {
    const search = $('pos-search');
    search.addEventListener('input', () => {
      clearTimeout(state.posSearchTimer);
      state.posSearchTimer = setTimeout(runPosSearch, 200);
    });
    search.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (state.page === 'pos') addFirstSearchResult();
      }
    });

    $('pos-received').addEventListener('input', () => {
      const received = Number($('pos-received').value) || 0;
      const total = cartTotal();
      const change = Math.max(0, received - total);
      $('pos-change').textContent = formatMoney(change);
      if ($('pos-received-mini')) {
        $('pos-received-mini').textContent = Number(received).toLocaleString('fr-FR', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2
        });
      }
      if ($('pos-remaining-mini')) {
        $('pos-remaining-mini').textContent = Number(change).toLocaleString('fr-FR', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2
        });
      }
    });

    $('pos-clear').addEventListener('click', () => {
      state.cart = [];
      renderPosCart();
      $('pos-received').value = '';
      $('pos-change').textContent = '0.00';
      if ($('pos-received-mini')) $('pos-received-mini').textContent = '0,00';
      if ($('pos-weight-mini')) $('pos-weight-mini').textContent = '0';
      if ($('pos-remaining-mini')) $('pos-remaining-mini').textContent = '0,00';
    });

    $('pos-checkout').addEventListener('click', handleCheckout);
  }

  function stockBadge(qty) {
    const n = Number(qty) || 0;
    const thr = lowThreshold();
    if (n < thr) return `<span class="badge badge-low">منخفض</span>`;
    return `<span class="badge badge-ok">متوفر</span>`;
  }

  // ─────────────────────────────────────────────────────────────
  // جدول المخزون — مُحدَّث بزر "إفلات"
  // ─────────────────────────────────────────────────────────────
  function renderProductsTable(rows) {
    const tbody = $('products-body');
    if (!rows.length) {
      tbody.innerHTML = `<tr><td colspan="7" class="empty-hint">لا توجد منتجات</td></tr>`;
      return;
    }
    tbody.innerHTML = rows
      .map(
        (p) => `
      <tr>
        <td>${buildThumbImage(p)}</td>
        <td>${escapeHtml(p.sku)}</td>
        <td>${escapeHtml(p.name)}</td>
        <td>${escapeHtml(p.category_name || '—')}</td>
        <td>${formatMoney(p.unit_price)}</td>
        <td>${Number(p.stock_qty).toLocaleString('ar-DZ')} ${stockBadge(p.stock_qty)}</td>
        <td>
          <button type="button" class="link-btn" data-edit="${p.id}">تعديل</button>
          <button type="button" class="link-btn warning" data-wastage="${p.id}">إفلات</button>
          <button type="button" class="link-btn danger" data-del="${p.id}">حذف</button>
        </td>
      </tr>`
      )
      .join('');

    // ─── تعديل ───
    tbody.querySelectorAll('[data-edit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.getAttribute('data-edit'));
        const pr = rows.find((r) => r.id === id);
        if (!pr) return;
        $('product-id').value = pr.id;
        $('sku').value = pr.sku;
        $('name').value = pr.name;
        $('category_id').value = pr.category_id || '';
        $('unit_price').value = pr.unit_price;
        $('purchase_price').value = pr.purchase_price || '';
        $('stock_qty').value = pr.stock_qty;
        $('reorder_level').value = pr.reorder_level != null ? pr.reorder_level : 5;
        $('image_url').value = pr.image_url || '';
        const imgUrl = resolveImageUrl(pr.image_url);
        if (imgUrl) {
          $('image_preview').src = imgUrl;
          $('image_preview_container').style.display = 'block';
        } else {
          $('image_preview_container').style.display = 'none';
        }
        $('inv-form-title').textContent = 'تعديل منتج';
        $('sku').focus();
      });
    });

    // ─── إفلات (جديد) ───
    tbody.querySelectorAll('[data-wastage]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.getAttribute('data-wastage'));
        const pr = rows.find((r) => r.id === id);
        if (!pr) return;

        openModal(
          `اتلاف — ${escapeHtml(pr.name)}`,
          `<div class="form-grid">
            <p class="muted" style="margin-bottom:12px">
              الكمية التي تُفلتها تُخصم من المخزون ولا تُحتسب في الأرباح
              (ضياع، صدقة، عينات...).
            </p>
            <label class="field">
              <span class="field-label">الكمية المُفلَتة</span>
              <input id="wastage-qty" type="number" class="input" min="0.001" step="0.001"
                max="${pr.stock_qty}" value="1" />
            </label>
            <label class="field">
              <span class="field-label">السبب (اختياري)</span>
              <input id="wastage-reason" type="text" class="input"
                placeholder="مثال: ضياع، صدقة، عينة..." />
            </label>
            <div class="modal-actions">
              <button type="button" class="btn btn-primary" id="wastage-confirm">تأكيد اتلاف</button>
              <button type="button" class="btn" data-close-modal>إلغاء</button>
            </div>
          </div>`
        );

        $('wastage-confirm').addEventListener('click', async () => {
          const qty = Number($('wastage-qty').value);
          const reason = $('wastage-reason').value.trim() || 'اتلاف';
          if (!qty || qty <= 0) { toast('أدخل كمية صحيحة', true); return; }
          if (qty > Number(pr.stock_qty)) { toast('الكمية أكبر من المخزون المتاح', true); return; }

          try {
            // ✅ wastage:add ينقص المخزون ويسجل في wastage تلقائياً
            // financials:summary يحسب wastage في المصاريف بشكل تلقائي
            const res = await api.call('wastage:add', {
              product_id: pr.id,
              qty,
              reason
            });

            if (res && res.ok === false) {
              toast(res.error || 'فشل تسجيل الاتلاف', true);
              return;
            }

            $('modal').hidden = true;
            toast(`تم اتلاف ${qty} وحدة من ${pr.name}`);
            await refreshInventory();
          } catch (err) {
            toast(err.message || 'فشل تسجيل الاتلاف', true);
          }
        });
      });
    });

    // ─── حذف ───
    tbody.querySelectorAll('[data-del]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.getAttribute('data-del'));
        if (!confirm('حذف هذا المنتج؟')) return;
        const res = await api.products.remove(id);
        if (res && res.ok === false) {
          toast(res.error || 'تعذر الحذف', true);
          return;
        }
        toast('تم الحذف');
        await refreshInventory();
      });
    });
  }

  function applyInventoryFilter() {
    const q = $('inv-filter').value.trim().toLowerCase();
    const thr = lowThreshold();
    let rows = state.productsCache;
    if (state.invLowOnly) {
      rows = rows.filter((p) => Number(p.stock_qty) < thr);
    }
    if (q) {
      rows = rows.filter(
        (p) =>
          String(p.name).toLowerCase().includes(q) ||
          String(p.sku).toLowerCase().includes(q)
      );
    }
    renderProductsTable(rows);
  }

  async function refreshSales() {
    let rows;
    try {
      rows = await safeInvoke(() => api.sales.list(100), 'تعذر تحميل المبيعات');
    } catch (e) {
      return;
    }

    const tbody = $('sales-body');
    if (!rows || !rows.length) {
      tbody.innerHTML = `<tr><td colspan="7" class="empty-hint">لا توجد مبيعات</td></tr>`;
      return;
    }

    const isItemized = rows[0] && ('product_name' in rows[0] || 'line_total' in rows[0]);

    if (isItemized) {
      tbody.innerHTML = rows
        .map(
          (s) => `
         <tr>
           <td>#${s.id}</td>
           <td><button type="button" class="link-btn" data-view-sale="${s.sale_id}">#${s.sale_id}</button></td>
           <td>${escapeHtml(s.product_name || '—')}</td>
           <td>${s.qty}</td>
           <td>${formatMoney(s.unit_price)}</td>
           <td>${formatMoney(s.line_total)}</td>
           <td>${new Date(s.sold_at).toLocaleString('ar-DZ')}</td>
         </tr>`
        )
        .join('');
    } else {
      tbody.innerHTML = rows
        .map(
          (s) => `
         <tr>
           <td>#${s.id}</td>
           <td><button type="button" class="link-btn" data-view-sale="${s.id}">#${s.id}</button></td>
           <td colspan="3">${escapeHtml(s.payment_method || 'نقدي')} ${s.notes ? '— ' + escapeHtml(s.notes) : ''}</td>
           <td>${formatMoney(s.total)}</td>
           <td>${new Date(s.sold_at).toLocaleString('ar-DZ')}</td>
         </tr>`
        )
        .join('');
    }

    tbody.querySelectorAll('[data-view-sale]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.getAttribute('data-view-sale'));
        await api.print.receipt(id);
      });
    });
  }

  async function refreshInventory() {
    const [products, cats] = await Promise.all([
      safeInvoke(() => api.products.list(), 'تعذر تحميل المنتجات'),
      safeInvoke(() => api.categories.list(), 'تعذر تحميل التصنيفات')
    ]);
    state.productsCache = products;
    const sel = $('category_id');
    sel.innerHTML = cats.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
    applyInventoryFilter();
  }

  async function refreshExpenses() {
    let list;
    try {
      list = await api.expenses.list();
    } catch (e) {
      toast('تعذر تحميل المصاريف: ' + (e.message || e), true);
      return;
    }
    const tbody = $('expenses-list');
    if (!list || !list.length) {
      tbody.innerHTML = '<tr><td colspan="6" class="empty-hint">لا توجد مصاريف مسجلة</td></tr>';
      return;
    }
    tbody.innerHTML = list
      .map(
        (e) => `
      <tr>
        <td>${escapeHtml(String(e.date || '').slice(0, 16).replace('T', ' '))}</td>
        <td>${escapeHtml(e.title)}</td>
        <td>${escapeHtml(e.category || '—')}</td>
        <td><strong>${formatMoney(e.amount)}</strong></td>
        <td>${escapeHtml(e.notes || '—')}</td>
        <td>
          <button type="button" class="link-btn danger" data-del-expense="${e.id}">حذف</button>
        </td>
      </tr>`
      )
      .join('');

    tbody.querySelectorAll('[data-del-expense]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm('هل أنت متأكد من حذف هذا المصروف؟')) return;
        await api.expenses.remove(Number(btn.dataset.delExpense));
        refreshExpenses();
      });
    });
  }

  async function exportProductsCsv() {
    await withLoading(async () => {
      const csv = await safeInvoke(() => api.export.productsCsv(), 'تعذر بناء الملف');
      const res = await api.export.saveText({ defaultName: 'products.csv', content: csv });
      if (res.canceled) return;
      if (res.ok) toast('تم حفظ الملف');
    });
  }

  function bindInventory() {
    const form = $('product-form');
    const imageFile = $('image_file');
    const imageUrl = $('image_url');
    const imagePreview = $('image_preview');
    const imagePreviewContainer = $('image_preview_container');

    imageFile.addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (event) => {
        imagePreview.src = event.target.result;
        imagePreviewContainer.style.display = 'block';
        imageUrl.dataset.base64 = event.target.result;
      };
      reader.readAsDataURL(file);
    });

    $('reset-form').addEventListener('click', () => {
      form.reset();
      $('product-id').value = '';
      $('reorder_level').value = '5';
      $('inv-form-title').textContent = 'منتج جديد';
      // ✅ SKU تلقائي فريد حتى لا يتكرر
      $('sku').value = 'SKU-' + Date.now().toString(36).toUpperCase();
      imagePreviewContainer.style.display = 'none';
      imagePreview.src = '';
      delete imageUrl.dataset.base64;
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = $('product-id').value;

      let finalImageUrl = imageUrl.value || null;

      if (imageFile.files && imageFile.files[0]) {
        const file = imageFile.files[0];
        const arrayBuffer = await file.arrayBuffer();
        try {
          const res = await api.call('images:upload', {
            name: file.name,
            data: Array.from(new Uint8Array(arrayBuffer))
          });
          if (res && res.ok) {
            finalImageUrl = `app-data://${res.relativePath}`;
          } else {
            finalImageUrl = imageUrl.dataset.base64 || finalImageUrl;
            toast('تحذير: فشل رفع الصورة، تم الحفظ بصيغة base64', false);
          }
        } catch (imgErr) {
          finalImageUrl = imageUrl.dataset.base64 || finalImageUrl;
          console.warn('Image upload failed, using base64 fallback:', imgErr.message);
        }
      }

      const row = {
        sku: $('sku').value.trim(),
        name: $('name').value.trim(),
        category_id: $('category_id').value ? Number($('category_id').value) : null,
        unit_price: $('unit_price').value,
        purchase_price: $('purchase_price').value || 0,
        stock_qty: $('stock_qty').value,
        image_url: finalImageUrl || null,
        reorder_level: $('reorder_level').value
      };
      try {
        if (id) {
          await api.products.update({ id: Number(id), ...row });
          toast('تم تحديث المنتج');
        } else {
          await api.products.add(row);
          toast('تمت إضافة المنتج');
        }
        form.reset();
        $('product-id').value = '';
        $('reorder_level').value = '5';
        $('inv-form-title').textContent = 'منتج جديد';
        imagePreviewContainer.style.display = 'none';
        imagePreview.src = '';
        delete imageUrl.dataset.base64;
        await refreshInventory();
      } catch (err) {
        toast(err.message || 'تعذر الحفظ — تحقق من عدم تكرار SKU', true);
      }
    });

    $('inv-filter').addEventListener('input', () => {
      clearTimeout(state.invFilterTimer);
      state.invFilterTimer = setTimeout(applyInventoryFilter, 120);
    });
    $('inv-refresh').addEventListener('click', () => refreshInventory());
    if ($('sales-refresh')) $('sales-refresh').addEventListener('click', () => refreshSales());
    $('inv-export').addEventListener('click', () => exportProductsCsv());
    $('inv-low-only').addEventListener('click', (e) => {
      const btn = e.currentTarget;
      state.invLowOnly = !state.invLowOnly;
      btn.classList.toggle('is-on', state.invLowOnly);
      applyInventoryFilter();
    });
  }

  function bindExpenses() {
    $('btn-add-expense').addEventListener('click', () => {
      openModal(
        'إضافة مصروف جديد',
        `<form id="form-add-expense" class="form-grid">
          <label class="field">
            <span class="field-label">عنوان المصروف</span>
            <input type="text" name="title" class="input" required placeholder="مثال: فاتورة الكهرباء" />
          </label>
          <label class="field">
            <span class="field-label">المبلغ (${state.settings.currency})</span>
            <input type="number" name="amount" class="input" required step="0.01" />
          </label>
          <label class="field">
            <span class="field-label">الفئة</span>
            <input type="text" name="category" class="input" placeholder="مثال: فواتير، مواد تعبئة..." />
          </label>
          <label class="field full">
            <span class="field-label">ملاحظات</span>
            <textarea name="notes" class="input" rows="2"></textarea>
          </label>
          <div class="modal-actions">
            <button type="submit" class="btn btn-primary">حفظ المصروف</button>
          </div>
        </form>`
      );

      $('form-add-expense').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const data = {
          title: fd.get('title'),
          amount: Number(fd.get('amount')),
          category: fd.get('category'),
          notes: fd.get('notes')
        };
        try {
          await api.expenses.add(data);
          $('modal').hidden = true;
          refreshExpenses();
          toast('تمت إضافة المصروف بنجاح');
        } catch (err) {
          toast('فشل الحفظ: ' + (err.message || err), true);
        }
      });
    });
  }

  async function refreshCategories() {
    const rows = await safeInvoke(() => api.categories.list(), 'تعذر تحميل التصنيفات');
    const tbody = $('categories-body');
    tbody.innerHTML = rows
      .map((c) => {
        if (state.editingCategoryId === c.id) {
          return `<tr data-id="${c.id}">
            <td>${c.id}</td>
            <td><input class="input" type="text" value="${escapeHtml(c.name)}" id="cat-edit-${c.id}" /></td>
            <td>
              <button type="button" class="btn btn-sm btn-primary" data-save-cat="${c.id}">حفظ</button>
              <button type="button" class="btn btn-sm btn-ghost" data-cancel-cat>إلغاء</button>
            </td>
          </tr>`;
        }
        return `<tr data-id="${c.id}">
          <td>${c.id}</td>
          <td>${escapeHtml(c.name)}</td>
          <td>
            <button type="button" class="link-btn" data-edit-cat="${c.id}">تعديل</button>
            <button type="button" class="link-btn danger" data-del-cat="${c.id}">حذف</button>
          </td>
        </tr>`;
      })
      .join('');

    tbody.querySelectorAll('[data-edit-cat]').forEach((b) => {
      b.addEventListener('click', () => {
        state.editingCategoryId = Number(b.getAttribute('data-edit-cat'));
        refreshCategories();
      });
    });
    tbody.querySelectorAll('[data-cancel-cat]').forEach((b) => {
      b.addEventListener('click', () => {
        state.editingCategoryId = null;
        refreshCategories();
      });
    });
    tbody.querySelectorAll('[data-save-cat]').forEach((b) => {
      b.addEventListener('click', async () => {
        const cid = Number(b.getAttribute('data-save-cat'));
        const inp = $(`cat-edit-${cid}`);
        const res = await api.categories.update({ id: cid, name: inp.value });
        if (!res.ok) {
          toast(res.error || 'فشل التحديث', true);
          return;
        }
        state.editingCategoryId = null;
        toast('تم تحديث التصنيف');
        await refreshCategories();
        if (state.page === 'inventory') await refreshInventory();
      });
    });
    tbody.querySelectorAll('[data-del-cat]').forEach((b) => {
      b.addEventListener('click', async () => {
        const cid = Number(b.getAttribute('data-del-cat'));
        if (!confirm('حذف هذا التصنيف؟')) return;
        const res = await api.categories.remove(cid);
        if (!res.ok) {
          toast(res.error || 'تعذر الحذف', true);
          return;
        }
        toast('تم الحذف');
        await refreshCategories();
        if (state.page === 'inventory') await refreshInventory();
      });
    });
  }

  function bindCategories() {
    $('cat-add-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = $('cat-new-name').value;
      const res = await api.categories.add(name);
      if (!res.ok) {
        toast(res.error || 'فشل الإضافة', true);
        return;
      }
      $('cat-new-name').value = '';
      toast('تمت إضافة التصنيف');
      await refreshCategories();
      if (state.page === 'inventory') await refreshInventory();
    });
  }

  function openModal(title, html, printSaleId) {
    $('modal-title').textContent = title;
    $('modal-body').innerHTML = html;
    const mp = $('modal-print');
    if (printSaleId != null && printSaleId !== '') {
      mp.hidden = false;
      mp.dataset.saleId = String(printSaleId);
    } else {
      mp.hidden = true;
      delete mp.dataset.saleId;
    }
    $('modal').hidden = false;
  }

  function closeModal() {
    $('modal').hidden = true;
    const mp = $('modal-print');
    mp.hidden = true;
    delete mp.dataset.saleId;
  }

  function bindModal() {
    const modal = document.getElementById('modal');
    modal.addEventListener('click', (e) => {
      if (e.target.matches('[data-close-modal]')) closeModal();
    });
    $('modal-print').addEventListener('click', async () => {
      const id = $('modal-print').dataset.saleId;
      if (!id) return;
      const res = await api.print.receipt(Number(id));
      if (!res.ok) toast(res.error || 'فشلت الطباعة', true);
      else toast('تم إرسال الطباعة');
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !modal.hidden) closeModal();
    });
  }

  async function runReport() {
    const type = $('rep-type').value;
    const from = $('rep-from').value;
    const to = $('rep-to').value;
    if (!from || !to) {
      toast('اختر نطاق التواريخ', true);
      return;
    }
    let rows, sum, headers, bodyHtml;
    if (type === 'purchases') {
      rows = await safeInvoke(() => api.reports.purchasesInRange(from, to), 'تعذر التحميل');
      sum = rows.reduce((a, r) => a + (Number(r.total) || 0), 0);
      $('rep-summary').textContent = `${rows.length} مشتريات · الإجمالي ${formatMoney(sum)}`;
      headers = ['#', 'التاريخ', 'المورد', 'الإجمالي', 'ملاحظات'];
      bodyHtml = rows
        .map(
          (p) => `<tr>
          <td>${p.id}</td>
          <td>${escapeHtml(p.purchased_at)}</td>
          <td>${escapeHtml(p.supplier_name || '')}</td>
          <td>${formatMoney(p.total)}</td>
          <td>${escapeHtml(p.notes || '')}</td>
        </tr>`
        )
        .join('');
    } else {
      rows = await safeInvoke(() => api.reports.salesInRange(from, to), 'تعذر التحميل');
      sum = rows.reduce((a, r) => a + (Number(r.total) || 0), 0);
      $('rep-summary').textContent = `${rows.length} فاتورة · الإجمالي ${formatMoney(sum)}`;
      headers = ['#', 'التاريخ', 'الإجمالي', 'الدفع', 'ملاحظات'];
      bodyHtml = rows
        .map(
          (s) => `<tr>
          <td>${s.id}</td>
          <td>${escapeHtml(s.sold_at)}</td>
          <td>${formatMoney(s.total)}</td>
          <td>${escapeHtml(s.payment_method || '')}</td>
          <td>${escapeHtml(s.notes || '')}</td>
        </tr>`
        )
        .join('');
    }
    const thead = $('rep-body').parentElement.querySelector('thead');
    thead.innerHTML = `<tr>${headers.map(h => `<th>${h}</th>`).join('')}</tr>`;
    const tb = $('rep-body');
    if (!rows.length) {
      tb.innerHTML = `<tr><td colspan="${headers.length}" class="empty-hint">لا نتائج في هذا النطاق</td></tr>`;
      return;
    }
    tb.innerHTML = bodyHtml;
  }

  async function exportReportCsv() {
    const type = $('rep-type').value;
    const from = $('rep-from').value;
    const to = $('rep-to').value;
    if (!from || !to) {
      toast('اختر نطاق التواريخ', true);
      return;
    }
    await withLoading(async () => {
      let csv;
      if (type === 'purchases') {
        csv = await safeInvoke(() => api.reports.purchasesCsv(from, to), 'تعذر بناء الملف');
      } else {
        csv = await safeInvoke(() => api.reports.salesCsv(from, to), 'تعذر بناء الملف');
      }
      const res = await api.export.saveText({ defaultName: `${type}_${from}_${to}.csv`, content: csv });
      if (res.canceled) return;
      if (res.ok) toast('تم حفظ التقرير');
    });
  }

  function bindReports() {
    $('rep-apply').addEventListener('click', () => runReport());
    $('rep-export').addEventListener('click', () => exportReportCsv());
  }

  function bindSettings() {
    // ✅ زر تغيير الطابعة
    const changePrinterBtn = $('btn-change-printer');
    if (changePrinterBtn) {
      changePrinterBtn.addEventListener('click', async () => {
        const res = await api.call('printer:choose');
        if (res && res.ok) toast(`تم حفظ الطابعة: ${res.printerName}`);
        else if (!res.canceled) toast('تعذر اختيار الطابعة', true);
      });
    }

    $('settings-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const patch = {
        store_name: $('set-store-name').value.trim() || 'Patisserie',
        currency: $('set-currency').value.trim() || 'DA',
        theme: $('set-theme').value,
        low_stock_threshold: String(Math.max(0, Number($('set-low-threshold').value) || 0)),
        pos_layout: $('set-pos-layout').value,
        pos_item_style: $('set-pos-item-style').value,
        pos_show_images: $('set-pos-show-images').value
      };
      await safeInvoke(() => api.settings.patch(patch), 'تعذر الحفظ');
      await loadSettings();
      toast('تم حفظ الإعدادات');
      if (state.page === 'dashboard') refreshDashboard();
      if (state.page === 'inventory') applyInventoryFilter();
    });
  }

  // ─────────────────────────────────────────────────────────────
  // المواد الخام — صفحة جديدة
  // ─────────────────────────────────────────────────────────────
  async function refreshRawMaterials() {
    let rows;
    try {
      rows = await api.rawMaterials.list();
    } catch (e) {
      toast('تعذر تحميل المواد الخام: ' + (e.message || e), true);
      return;
    }

    const tbody = $('raw-materials-body');
    if (!tbody) return;

    if (!rows || !rows.length) {
      tbody.innerHTML = '<tr><td colspan="7" class="empty-hint">لا توجد مواد مُسجَّلة</td></tr>';
      return;
    }

    tbody.innerHTML = rows.map((m) => `
      <tr>
        <td>${escapeHtml(m.name)}</td>
        <td>${escapeHtml(m.unit || '—')}</td>
        <td>${Number(m.stock_qty).toLocaleString('ar-DZ')}</td>
        <td>${formatMoney(m.unit_cost)}</td>
        <td>${new Date(m.purchased_at || m.created_at).toLocaleDateString('ar-DZ')}</td>
        <td>${escapeHtml(m.notes || '—')}</td>
        <td>
          <button type="button" class="link-btn" data-use-material="${m.id}">إخراج</button>
          <button type="button" class="link-btn danger" data-del-material="${m.id}">حذف</button>
        </td>
      </tr>
    `).join('');

    // ─── إخراج ───
    tbody.querySelectorAll('[data-use-material]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.getAttribute('data-use-material'));
        const mat = rows.find((r) => r.id === id);
        if (!mat) return;

        openModal(
          `إخراج — ${escapeHtml(mat.name)}`,
          `<div class="form-grid">
            <p class="muted" style="margin-bottom:12px">
              الكمية المُخرجة تُخصم من المخزون وتُحتسب ضمن
              مصاريف اليوم بسعر التكلفة.
            </p>
            <label class="field">
              <span class="field-label">الكمية (${escapeHtml(mat.unit || 'وحدة')})</span>
              <input id="use-qty" type="number" class="input" min="0.001" step="0.001"
                max="${mat.stock_qty}" value="1" />
            </label>
            <p class="muted" style="font-size:13px; margin-top:4px">
              المخزون المتاح: ${Number(mat.stock_qty).toLocaleString('ar-DZ')} ${escapeHtml(mat.unit || '')}
              — تكلفة الوحدة: ${formatMoney(mat.unit_cost)}
            </p>
            <div class="modal-actions">
              <button type="button" class="btn btn-primary" id="use-material-confirm">تأكيد الإخراج</button>
              <button type="button" class="btn" data-close-modal>إلغاء</button>
            </div>
          </div>`
        );

        $('use-material-confirm').addEventListener('click', async () => {
          const qty = Number($('use-qty').value);
          if (!qty || qty <= 0) { toast('أدخل كمية صحيحة', true); return; }
          if (qty > Number(mat.stock_qty)) { toast('الكمية أكبر من المخزون', true); return; }

          try {
            await api.rawMaterials.use({ id: mat.id, qty });

            await api.expenses.add({
              title: `استخدام: ${mat.name}`,
              amount: qty * Number(mat.unit_cost),
              category: 'مواد خام',
              notes: `${qty} ${mat.unit || 'وحدة'}`
            });

            $('modal').hidden = true;
            toast(`تم إخراج ${qty} ${mat.unit || 'وحدة'} من ${mat.name}`);
            await refreshRawMaterials();
          } catch (err) {
            toast(err.message || 'فشل الإخراج', true);
          }
        });
      });
    });

    // ─── حذف ───
    tbody.querySelectorAll('[data-del-material]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm('حذف هذه المادة من السجل؟')) return;
        await api.rawMaterials.remove(Number(btn.getAttribute('data-del-material')));
        toast('تم الحذف');
        await refreshRawMaterials();
      });
    });
  }

  function bindRawMaterials() {
    const addBtn = $('btn-add-material');
    if (!addBtn) return;

    addBtn.addEventListener('click', () => {
      openModal(
        'إضافة مادة خام',
        `<div class="form-grid">
          <label class="field">
            <span class="field-label">اسم المادة</span>
            <input type="text" id="mat-name" class="input" required placeholder="مثال: سكر، دقيق، زبدة..." />
          </label>
          <label class="field">
            <span class="field-label">وحدة القياس</span>
            <input type="text" id="mat-unit" class="input" placeholder="كيلو، لتر، كيس..." />
          </label>
          <label class="field">
            <span class="field-label">الكمية المشتراة</span>
            <input type="number" id="mat-qty" class="input" min="0.001" step="0.001" value="1" />
          </label>
          <label class="field">
            <span class="field-label">سعر الوحدة (${state.settings.currency})</span>
            <input type="number" id="mat-cost" class="input" min="0" step="0.01" value="0" />
          </label>
          <label class="field full">
            <span class="field-label">ملاحظات (اختياري)</span>
            <input type="text" id="mat-notes" class="input" placeholder="مورّد، دفعة..." />
          </label>
          <div class="modal-actions">
            <button type="button" class="btn btn-primary" id="mat-save">حفظ المادة</button>
            <button type="button" class="btn" data-close-modal>إلغاء</button>
          </div>
        </div>`
      );

      $('mat-save').addEventListener('click', async () => {
        const name  = $('mat-name').value.trim();
        const unit  = $('mat-unit').value.trim();
        const qty   = Number($('mat-qty').value);
        const cost  = Number($('mat-cost').value);
        const notes = $('mat-notes').value.trim();

        if (!name || qty <= 0) { toast('اسم المادة والكمية مطلوبان', true); return; }

        try {
          await api.rawMaterials.add({ name, unit, qty, unit_cost: cost, notes });

          // نُسجّل تكلفة الشراء كمصروف فوري
          if (cost > 0) {
            await api.expenses.add({
              title: `شراء: ${name}`,
              amount: qty * cost,
              category: 'مواد خام — شراء',
              notes: `${qty} ${unit}`
            });
          }

          $('modal').hidden = true;
          toast(`تمت إضافة ${name}`);
          await refreshRawMaterials();
        } catch (err) {
          toast(err.message || 'فشل الحفظ', true);
        }
      });
    });
  }

  // ─────────────────────────────────────────────────────────────
  // الحسابات — صفحة جديدة بأربعة أرقام مالية
  // ─────────────────────────────────────────────────────────────
  async function refreshFinancials() {
    let data;
    try {
      data = await api.financials.summary();
    } catch (e) {
      console.warn('financials: summary error', e);
      toast('تعذر تحميل الحسابات: ' + (e.message || e), true);
      return;
    }

    const set = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
    set('fin-sales-today',    formatMoney(data.salesToday));
    set('fin-sales-month',    formatMoney(data.salesMonthly));
    set('fin-expenses-today', formatMoney(data.expensesToday));
    set('fin-expenses-month', formatMoney(data.expensesMonthly));
    set('fin-net-today',      formatMoney(data.netToday));
    set('fin-net-month',      formatMoney(data.netMonthly));

    const netTodayEl = document.getElementById('fin-net-today');
    if (netTodayEl) {
      netTodayEl.classList.remove('text-success', 'text-danger');
      netTodayEl.classList.add(data.netToday >= 0 ? 'text-success' : 'text-danger');
    }
    const netMonthEl = document.getElementById('fin-net-month');
    if (netMonthEl) {
      netMonthEl.classList.remove('text-success', 'text-danger');
      netMonthEl.classList.add(data.netMonthly >= 0 ? 'text-success' : 'text-danger');
    }

    const detailEl = document.getElementById('fin-expenses-detail');
    if (detailEl) {
      const detail = data.detail || [];
      if (!detail.length) {
        detailEl.innerHTML = '<tr><td colspan="3" class="empty-hint">لا مصاريف مسجلة اليوم</td></tr>';
      } else {
        detailEl.innerHTML = detail.map((e) => `
          <tr>
            <td>${escapeHtml(e.title)}</td>
            <td>${escapeHtml(e.category || '—')}</td>
            <td>${formatMoney(e.amount)}</td>
          </tr>
        `).join('');
      }
    }
  }

  function bindFinancials() {
    const btn = $('fin-refresh');
    if (btn) btn.addEventListener('click', () => refreshFinancials());
  }

  // ─────────────────────────────────────────────────────────────
  // باركود
  // ─────────────────────────────────────────────────────────────
  function bindGlobalBarcodeCapture() {
    let buffer = '';
    let lastTime = 0;
    window.addEventListener('keydown', (e) => {
      const target = e.target;
      if (
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') &&
        target.id !== 'pos-search'
      ) {
        return;
      }
      const now = Date.now();
      if (now - lastTime > 100) {
        buffer = '';
      }
      lastTime = now;
      if (e.key === 'Enter') {
        if (buffer.length > 2) {
          e.preventDefault();
          handleBarcodeScan(buffer);
          buffer = '';
        }
      } else if (e.key.length === 1) {
        buffer += e.key;
      }
    });
  }

  async function handleBarcodeScan(code) {
    try {
      const products = await api.products.search(code);
      if (products && products[0]) {
        if (state.page !== 'pos') setPage('pos');
        addToCart(products[0]);
        toast(`تمت إضافة: ${products[0].name}`);
      } else {
        toast(`باركود غير معروف: ${code}`, true);
      }
    } catch (err) {
      console.error('Barcode scan error:', err);
    }
  }

  function bindPosFocusLock() {
    document.addEventListener('click', () => {
      if (state.page === 'pos') {
        const search = $('pos-search');
        if (search && document.activeElement === document.body) {
          search.focus();
        }
      }
    });
  }

  // ─────────────────────────────────────────────────────────────
  // init
  // ─────────────────────────────────────────────────────────────
  async function init() {
    if (!window.api) {
      document.body.innerHTML =
        '<p style="padding:24px;font-family:Tajawal,sans-serif">تعذر تحميل واجهة البرنامج (preload).</p>';
      return;
    }
    await withLoading(async () => {
      await loadSettings();
    });
    bindGlobalBarcodeCapture();
    bindPosFocusLock();
    bindNav();
    bindPos();
    bindExpenses();
    bindInventory();
    bindCategories();
    bindModal();
    bindReports();
    bindSettings();
    bindRawMaterials();   // ← جديد
    bindFinancials();     // ← جديد
    applyLanguage();
    const langSwitcher = $('lang-switcher');
    if (langSwitcher) {
      langSwitcher.addEventListener('change', () => {
        state.lang = langSwitcher.value;
        applyLanguage();
        setPage(state.page);
      });
    }
    updateClock();
    detectLocalIp().then((ip) => {
      const el = $('local-ip-pill');
      if (el) el.textContent = `IP: ${ip}`;
    });
    setInterval(updateClock, 30000);
    setPage('dashboard');
    await refreshDashboard();
  }

  init().catch((e) => {
    console.error(e);
    toast(`فشل بدء التشغيل: ${e.message || e}`, true);
  });

})();