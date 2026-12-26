// التشغيل: node --test tests/backend.test.js
const test = require('node:test'), assert = require('node:assert'), { randomUUID } = require('crypto');
const load = require('./gas-mock');
const lead = o => ({ firstName: 'سالم', lastName: 'Al-Kuwari', countryCode: '+974', phone: '33123456', email: 'salem@example.com', aiInterest: 'yes', investmentRange: '1000-5000', consent: true, website: '', elapsedMs: 9000, submissionId: randomUUID(), leadSource: 'TradeGPT Landing Page', pageUrl: 'https://x.github.io/tradegpt/', ...o });
const fresh = () => { const g = load(); g.ctx.setup(); return g; };

test('setup creates the exact headers once', () => {
  const g = fresh(); g.ctx.setup();
  assert.equal(g.rows.length, 1);
  assert.deepEqual([...g.rows[0]], ['Timestamp', 'First Name', 'Last Name', 'Phone', 'Email', 'Investment Range', 'Lead Source', 'Page URL', 'Submission ID', 'AI Trading Interest']);
});
test('valid lead is saved in the right columns as text', () => {
  const g = fresh(), l = lead(); assert.equal(g.post(l).ok, true);
  const r = g.rows[1];
  assert.equal(r.length, 10); assert.deepEqual([...r.slice(1)], ['سالم', 'Al-Kuwari', '+97433123456', 'salem@example.com', '$1,000 – $5,000', 'TradeGPT Landing Page', 'https://x.github.io/tradegpt/', l.submissionId, 'نعم، مهتم']);
  assert.equal(g.formats['2:4'], '@');
});
test('old sheet with separate code and phone is merged without losing data', () => {
  const g = load(); g.ctx.setup();
  g.rows[0] = ['Timestamp', 'First Name', 'Last Name', 'Country Code', 'Phone', 'Full Phone', 'Email', 'Investment Range', 'Lead Source', 'Page URL', 'Submission ID', 'AI Trading Interest'];
  g.rows[1] = ['t', 'a', 'b', '+971', '500000001', '+971500000001', 'e@x.com', 'r', 's', 'u', 'id', 'i'];
  g.ctx.setup(); g.ctx.setup();
  assert.deepEqual([...g.rows[0]], [...g.ctx.HEADERS]);
  assert.deepEqual([...g.rows[1]], ['t', 'a', 'b', '+971500000001', 'e@x.com', 'r', 's', 'u', 'id', 'i']);
});
test('all three countries accept valid mobiles', () => {
  const g = fresh();
  for (const [c, p] of [['+971', '501234567'], ['+965', '50123456'], ['+974', '55123456']]) assert.equal(g.post(lead({ countryCode: c, phone: p })).ok, true);
  assert.equal(g.rows.length, 4);
});
test('invalid fields are refused and nothing is saved', () => {
  const g = fresh();
  const bad = [['firstName', { firstName: '' }], ['firstName', { firstName: '=HYPERLINK("x")' }], ['lastName', { lastName: '123' }], ['phone', { phone: '123' }], ['phone', { countryCode: '+966' }], ['phone', { countryCode: 'constructor' }], ['email', { email: 'a@b' }], ['email', { email: '=cmd@x.com' }], ['email', { email: 'a..b@x.com' }], ['aiInterest', { aiInterest: '' }], ['aiInterest', { aiInterest: 'toString' }], ['investmentRange', { investmentRange: '999' }], ['investmentRange', { investmentRange: 'toString' }], ['consent', { consent: false }], ['consent', { consent: 'true' }], ['submissionId', { submissionId: 'x' }]];
  for (const [f, o] of bad) assert.deepEqual(g.post(lead(o)), { ok: false, code: 'VALIDATION', field: f });
  assert.equal(g.rows.length, 1);
});
test('same submission retried is saved once', () => {
  const g = fresh(), l = lead(); g.post(l); assert.equal(g.post(l).ok, true); assert.equal(g.rows.length, 2);
});
test('same phone and email is a duplicate', () => {
  const g = fresh(); g.post(lead()); assert.equal(g.post(lead({ email: 'SALEM@example.com' })).code, 'DUPLICATE'); assert.equal(g.rows.length, 2);
});
test('spam and malformed bodies are refused', () => {
  const g = fresh();
  assert.equal(g.post(lead({ website: 'http://spam' })).code, 'REJECTED');
  assert.equal(g.post(lead({ elapsedMs: 200 })).code, 'REJECTED');
  assert.equal(g.post(lead({ elapsedMs: undefined })).code, 'REJECTED');
  for (const b of ['{bad', 'null', '"x"', 'x'.repeat(6000)]) assert.equal(g.post(b).code, 'BAD_REQUEST');
  assert.equal(g.rows.length, 1);
});
test('formula injection in free text is neutralised', () => {
  const g = fresh(); g.post(lead({ leadSource: '=IMPORTXML("http://x")', pageUrl: 'javascript:alert(1)' }));
  assert.equal(g.rows[1][6][0], "'"); assert.equal(g.rows[1][7], '');
});
test('rate limit stops a flood', () => {
  const g = fresh(); let limited = 0;
  for (let i = 0; i < 40; i++) if (g.post(lead({ email: `u${i}@example.com` })).code === 'RATE_LIMIT') limited++;
  assert.ok(limited >= 9 && g.rows.length <= 32, `${limited}/${g.rows.length}`);
});
test('sheet failure returns SERVER_ERROR', () => {
  const g = fresh(); g.ctx.SpreadsheetApp.openById = () => { throw new Error('down'); };
  assert.equal(g.post(lead()).code, 'SERVER_ERROR');
});
