const fs = require('fs');
const os = require('os');
const path = require('path');
const { BrowserWindow, dialog } = require('electron');
const { runDispatch, DISPATCH_CHANNELS } = require('./dispatch');
const { buildReceiptHtml } = require('./receipt-html');

function registerIpcHandlers(ipcMain, getDb) {
  // تسجيل القنوات الافتراضية
  for (const ch of DISPATCH_CHANNELS) {
    try { ipcMain.removeHandler(ch); } catch (_) {}
    ipcMain.handle(ch, (_event, ...args) => {
      try {
        return runDispatch(getDb, ch, args);
      } catch (err) {
        console.error(`[IPC dispatch] ${ch}`, err);
        throw err;
      }
    });
  }

  // معالج حفظ الملفات
  try { ipcMain.removeHandler('export:saveText'); } catch (_) {}
  ipcMain.handle('export:saveText', async (event, { defaultName, content }) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const { canceled, filePath } = await dialog.showSaveDialog(win || undefined, {
      title: 'حفظ الملف',
      defaultPath: defaultName || 'export.csv',
      filters: [
        { name: 'CSV', extensions: ['csv'] },
        { name: 'نص', extensions: ['txt'] },
        { name: 'الكل', extensions: ['*'] }
      ]
    });
    if (canceled || !filePath) return { ok: false, canceled: true };
    fs.writeFileSync(filePath, String(content), 'utf8');
    return { ok: true, path: filePath };
  });

  // معالج رفع الصور
  try { ipcMain.removeHandler('images:upload'); } catch (_) {}
  ipcMain.handle('images:upload', async (event, { name, data }) => {
    try {
      const uploadsDir = path.join(process.cwd(), 'data', 'uploads');
      if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
      const ext      = path.extname(name) || '.jpg';
      const fileName = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}${ext}`;
      const filePath = path.join(uploadsDir, fileName);
      fs.writeFileSync(filePath, Buffer.from(data));
      return { ok: true, fileName, relativePath: `data/uploads/${fileName}` };
    } catch (err) {
      console.error('[IPC images:upload]', err);
      return { ok: false, error: err.message };
    }
  });

  // ─────────────────────────────────────────────────────────
  // مسار حفظ اسم الطابعة المختارة
  // ─────────────────────────────────────────────────────────
  const printerCachePath = path.join(
    process.env.APPDATA || os.homedir(),
    'patisserie-printer.json'
  );

  function getSavedPrinter() {
    try {
      const data = JSON.parse(fs.readFileSync(printerCachePath, 'utf8'));
      return data.printerName || null;
    } catch (_) {
      return null;
    }
  }

  function savePrinter(name) {
    try {
      fs.writeFileSync(printerCachePath, JSON.stringify({ printerName: name }), 'utf8');
    } catch (_) {}
  }

  // ─────────────────────────────────────────────────────────
  // معالج اختيار الطابعة يدوياً
  // ─────────────────────────────────────────────────────────
  try { ipcMain.removeHandler('printer:choose'); } catch (_) {}
  ipcMain.handle('printer:choose', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const printers = await win.webContents.getPrintersAsync();
    const names = printers.map(p => p.name);
    if (!names.length) return { ok: false, error: 'لا توجد طابعات' };

    // نفتح dialog اختيار بسيط
    const { response } = await dialog.showMessageBox(win, {
      type: 'question',
      title: 'اختر الطابعة الحرارية',
      message: 'اختر الطابعة التي ستستخدم للطباعة:',
      buttons: [...names, 'إلغاء'],
      cancelId: names.length
    });

    if (response === names.length) return { ok: false, canceled: true };
    const chosen = names[response];
    savePrinter(chosen);
    return { ok: true, printerName: chosen };
  });

  // ─────────────────────────────────────────────────────────
  // معالج إعادة تعيين الطابعة
  // ─────────────────────────────────────────────────────────
  try { ipcMain.removeHandler('printer:reset'); } catch (_) {}
  ipcMain.handle('printer:reset', () => {
    try { fs.unlinkSync(printerCachePath); } catch (_) {}
    return { ok: true };
  });

  // ─────────────────────────────────────────────────────────
  // معالج الطباعة الحرارية
  // ─────────────────────────────────────────────────────────
  try { ipcMain.removeHandler('print:receipt'); } catch (_) {}
  ipcMain.handle('print:receipt', async (event, saleId) => {
    const r = buildReceiptHtml(getDb, saleId);
    if (!r.ok) return r;

    const html = r.receiptHtml;
    const tmp  = path.join(os.tmpdir(), `receipt-${saleId}-${Date.now()}.html`);
    fs.writeFileSync(tmp, html, 'utf8');

    const printWin = new BrowserWindow({
      width: 302,
      height: 800,
      show: false,
      autoHideMenuBar: true,
      webPreferences: { nodeIntegration: false, contextIsolation: true }
    });

    const cleanup = () => {
      try { if (!printWin.isDestroyed()) printWin.close(); } catch (_) {}
      try { fs.unlinkSync(tmp); } catch (_) {}
    };

    try {
      await printWin.loadFile(tmp);
      await new Promise(resolve => setTimeout(resolve, 600));

      let printerName = getSavedPrinter();

      // ✅ أول مرة — نفتح dialog لاختيار الطابعة
      if (!printerName) {
        const win = BrowserWindow.fromWebContents(event.sender);
        const printers = await printWin.webContents.getPrintersAsync();
        const names = printers.map(p => p.name);

        if (!names.length) {
          cleanup();
          return { ok: false, error: 'لا توجد طابعات مثبتة' };
        }

        const { response } = await dialog.showMessageBox(win || printWin, {
          type: 'question',
          title: 'اختر الطابعة الحرارية',
          message: 'اختر الطابعة — سيتم حفظ الاختيار للمرات القادمة:',
          buttons: [...names, 'إلغاء'],
          cancelId: names.length
        });

        if (response === names.length) {
          cleanup();
          return { ok: false, canceled: true };
        }

        printerName = names[response];
        savePrinter(printerName);
      }

      // ✅ طباعة صامتة مباشرة على الطابعة المحفوظة
      await new Promise((resolve, reject) => {
        printWin.webContents.print(
          {
            silent: true,
            printBackground: true,
            deviceName: printerName,
            margins: { marginType: 'none' },
            pageSize: { width: 80000, height: 297000 },
            scaleFactor: 100
          },
          (success, failureReason) => {
            if (success || failureReason === 'cancelled') resolve();
            else reject(new Error(failureReason));
          }
        );
      });

      setTimeout(cleanup, 1500);
      return { ok: true };

    } catch (e) {
      cleanup();
      return { ok: false, error: String(e.message || e) };
    }
  });
}

module.exports = { registerIpcHandlers };