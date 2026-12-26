/**
 * TradeGPT: استقبال طلبات التسجيل وحفظها في Google Sheets
 *
 * 1) شغّل setup مرة واحدة ووافق على الصلاحيات.
 * 2) انشر المشروع كـ Web app (التفاصيل في README.md).
 */

var SHEET_NAME = 'Leads';
var TIMEZONE = 'Asia/Dubai';
var HEADERS = [
  'Timestamp', 'First Name', 'Last Name', 'Phone',
  'Email', 'Investment Range', 'Lead Source', 'Page URL', 'Submission ID', 'AI Trading Interest'
];
var COL = { FULL_PHONE: 4, EMAIL: 5, SUBMISSION_ID: 9 };

var RANGES = {
  '250-1000': '$250 – $1,000',
  '1000-5000': '$1,000 – $5,000',
  '5000-10000': '$5,000 – $10,000'
};

var INTERESTS = {
  'yes': 'نعم، مهتم',
  'learn': 'أبغى أعرف أكثر'
};

// يجب أن تطابق القواعد نفسها في js/main.js
var PHONE_RULES = {
  '+971': /^5\d{8}$/,
  '+965': /^[4569]\d{7}$/,
  '+974': /^[3567]\d{7}$/
};
var NAME_RE = /^[\p{L}\p{M}][\p{L}\p{M}\s'’.\-]{0,49}$/u;
var EMAIL_RE = /^[a-z0-9][a-z0-9._%+\-]*@[a-z0-9](?:[a-z0-9\-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9\-]*[a-z0-9])?)*\.[a-z]{2,}$/;
var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

var MIN_FILL_MS = 3000;        // أسرع من ذلك يعتبر إرسالاً آلياً
var MAX_PER_MINUTE = 30;       // حد كل الطلبات في الدقيقة
var MAX_BODY_CHARS = 5000;

/** شغّلها مرة واحدة: تجهز ورقة Leads، وتنشئ ملفاً جديداً إذا لم يكن الكود داخل ملف Sheets. */
function setup() {
  var props = PropertiesService.getScriptProperties();
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    var id = props.getProperty('SPREADSHEET_ID');
    ss = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.create('TradeGPT Leads');
  }
  props.setProperty('SPREADSHEET_ID', ss.getId());
  ss.setSpreadsheetTimeZone(TIMEZONE);
  var sheet = getSheet_();
  mergePhoneColumns_(sheet);
  writeHeaders_(sheet);   // يضيف أي عمود جديد عند تحديث الكود
  Logger.log('جاهز. رابط الملف: ' + ss.getUrl());
}

/** فحص سريع: افتح رابط /exec في المتصفح. */
function doGet() {
  return json_({ ok: true, service: 'TradeGPT Leads' });
}

function doPost(e) {
  try {
    var body = e && e.postData && e.postData.contents;
    if (!body || body.length > MAX_BODY_CHARS) return json_({ ok: false, code: 'BAD_REQUEST' });

    var data;
    try { data = JSON.parse(body); } catch (err) { return json_({ ok: false, code: 'BAD_REQUEST' }); }
    if (!data || typeof data !== 'object') return json_({ ok: false, code: 'BAD_REQUEST' });

    if (isSpam_(data)) return json_({ ok: false, code: 'REJECTED' });

    var result = validate_(data);
    if (result.field) return json_({ ok: false, code: 'VALIDATION', field: result.field });

    return json_(save_(result.lead));
  } catch (err) {
    console.error(err && err.stack ? err.stack : err);
    return json_({ ok: false, code: 'SERVER_ERROR' });
  }
}

function isSpam_(d) {
  if (d.website) return true;                          // حقل مخفي لا يراه الزائر
  return !(Number(d.elapsedMs) >= MIN_FILL_MS);
}

function validate_(d) {
  var lead = {
    firstName: text_(d.firstName, 60),
    lastName: text_(d.lastName, 60),
    countryCode: text_(d.countryCode, 5),
    phone: text_(d.phone, 15),
    email: text_(d.email, 121).toLowerCase(),
    interest: text_(d.aiInterest, 10),
    range: text_(d.investmentRange, 20),
    leadSource: text_(d.leadSource, 260) || 'TradeGPT Landing Page',
    pageUrl: text_(d.pageUrl, 500),
    submissionId: text_(d.submissionId, 40).toLowerCase()
  };
  if (!NAME_RE.test(lead.firstName)) return { field: 'firstName' };
  if (!NAME_RE.test(lead.lastName)) return { field: 'lastName' };
  if (!PHONE_RULES.hasOwnProperty(lead.countryCode)) return { field: 'phone' };
  if (!PHONE_RULES[lead.countryCode].test(lead.phone)) return { field: 'phone' };
  if (lead.email.length > 120 || lead.email.indexOf('..') >= 0 || !EMAIL_RE.test(lead.email)) return { field: 'email' };
  if (!INTERESTS.hasOwnProperty(lead.interest)) return { field: 'aiInterest' };
  if (!RANGES.hasOwnProperty(lead.range)) return { field: 'investmentRange' };
  if (d.consent !== true) return { field: 'consent' };
  if (!UUID_RE.test(lead.submissionId)) return { field: 'submissionId' };
  if (!/^https?:\/\//i.test(lead.pageUrl)) lead.pageUrl = '';
  lead.fullPhone = lead.countryCode + lead.phone;
  return { lead: lead };
}

function save_(lead) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return { ok: false, code: 'RATE_LIMIT' };
  try {
    var sheet = getSheet_();
    var last = sheet.getLastRow();

    if (last > 1) {
      var rows = sheet.getRange(2, COL.FULL_PHONE, last - 1, COL.SUBMISSION_ID - COL.FULL_PHONE + 1).getDisplayValues();
      for (var i = rows.length - 1; i >= 0; i--) {
        // إعادة إرسال الطلب نفسه بعد انقطاع الشبكة: محفوظ سابقاً، فلا نضيف صفاً جديداً
        if (rows[i][COL.SUBMISSION_ID - COL.FULL_PHONE] === lead.submissionId) return { ok: true, submissionId: lead.submissionId };
        // الهاتف والبريد معاً، حتى لا يكشف النموذج هل رقم أو بريد شخص معين مسجل
        if (rows[i][0] === lead.fullPhone && rows[i][COL.EMAIL - COL.FULL_PHONE].toLowerCase() === lead.email) return { ok: false, code: 'DUPLICATE' };
      }
    }

    if (overLimit_()) return { ok: false, code: 'RATE_LIMIT' };

    var row = [
      new Date(), safe_(lead.firstName), safe_(lead.lastName), lead.fullPhone,
      safe_(lead.email), RANGES[lead.range], safe_(lead.leadSource), safe_(lead.pageUrl), lead.submissionId, INTERESTS[lead.interest]
    ];
    var target = last + 1;
    if (target > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), 200);
    // تنسيق نصي قبل الكتابة حتى يبقى + والصفر في رقم الهاتف
    sheet.getRange(target, 2, 1, HEADERS.length - 1).setNumberFormat('@');
    sheet.getRange(target, 1).setNumberFormat('yyyy-mm-dd hh:mm:ss');
    sheet.getRange(target, 1, 1, HEADERS.length).setValues([row]);
    SpreadsheetApp.flush();
    return { ok: true, submissionId: lead.submissionId };
  } finally {
    lock.releaseLock();
  }
}

/** يفتح ورقة Leads، وينشئها مع العناوين إذا لم تكن موجودة. */
function getSheet_() {
  var id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  var ss = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Run setup() first');
  var sheet = ss.getSheetByName(SHEET_NAME) || ss.insertSheet(SHEET_NAME);
  if (sheet.getLastRow() === 0) writeHeaders_(sheet);
  return sheet;
}

/** ينقل الملف القديم إلى خانة هاتف واحدة: يحذف Country Code و Phone ويبقي الرقم الكامل. */
function mergePhoneColumns_(sheet) {
  var h = sheet.getRange(1, 4, 1, 3).getDisplayValues()[0];
  if (h[0] === 'Country Code' && h[1] === 'Phone' && h[2] === 'Full Phone') sheet.deleteColumns(4, 2);
}

function writeHeaders_(sheet) {
  sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS])
    .setFontWeight('bold').setBackground('#0B1424').setFontColor('#FFFFFF');
  sheet.setFrozenRows(1);
}

/** يُستدعى داخل القفل فقط. */
function overLimit_() {
  var cache = CacheService.getScriptCache();
  var key = 'rate_' + Math.floor(Date.now() / 60000);
  var n = Number(cache.get(key) || 0) + 1;
  cache.put(key, String(n), 120);
  return n > MAX_PER_MINUTE;
}

function text_(v, max) {
  return typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

/** يمنع تنفيذ النص كمعادلة داخل Sheets. */
function safe_(v) {
  return /^[=+\-@]/.test(v) ? "'" + v : v;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
