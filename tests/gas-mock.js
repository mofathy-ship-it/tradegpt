// محاكاة بسيطة لخدمات Google حتى يعمل Code.gs داخل Node بدون حساب
const fs = require('fs'), vm = require('vm'), path = require('path');
module.exports = function load() {
  const props = {}, cache = {}, rows = [], formats = {};
  const cell = v => v instanceof Date ? v.toISOString() : String(v ?? '').replace(/^'/, '');
  const range = (r, c, nr = 1, nc = 1) => ({
    getDisplayValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => cell((rows[r - 1 + i] || [])[c - 1 + j]))),
    setValues(v) { v.forEach((x, i) => { rows[r - 1 + i] = rows[r - 1 + i] || []; x.forEach((y, j) => rows[r - 1 + i][c - 1 + j] = y); }); return this; },
    setNumberFormat(f) { for (let j = 0; j < nc; j++) formats[`${r}:${c + j}`] = f; return this; },
    setFontWeight() { return this; }, setBackground() { return this; }, setFontColor() { return this; }
  });
  let made = false;
  const sheet = { getLastRow: () => rows.length, getMaxRows: () => 1000, insertRowsAfter() {}, getRange: range, setFrozenRows() {}, deleteColumns: (c, n) => rows.forEach(r => r.splice(c - 1, n)) };
  const ss = { getId: () => 'ID', getUrl: () => 'url', setSpreadsheetTimeZone() {}, getSheetByName: () => made ? sheet : null, insertSheet: () => (made = true, sheet) };
  const ctx = {
    console: { error() {}, log() {} }, Logger: { log() {} },
    SpreadsheetApp: { getActiveSpreadsheet: () => null, openById: () => ss, create: () => ss, flush() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) },
    CacheService: { getScriptCache: () => ({ get: k => cache[k] || null, put: (k, v) => { cache[k] = v; } }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: t => ({ setMimeType: () => t }) }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../google-apps-script/Code.gs'), 'utf8'), ctx);
  return { ctx, rows, formats, post: b => JSON.parse(ctx.doPost({ postData: { contents: typeof b === 'string' ? b : JSON.stringify(b) } })) };
};
