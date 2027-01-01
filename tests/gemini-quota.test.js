// ประหยัดโควตา Gemini: ไม่ลองซ้ำเมื่อเต็มรายวัน, จำว่าวันนี้ค้นเว็บไม่ได้, นับจำนวนคำขอ (js/advisor.js)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'advisor.js'), 'utf8');
const SNIPPET = src.slice(src.indexOf('const SERVICES = {'), src.indexOf('\n}\n', src.indexOf('function rotateKey(service) {')) + 3);

function env(responses, store) {
  const calls = [], waits = [];
  const box = {
    window: { FBAuth: { user: () => ({ uid: 'u' }), token: async () => 'tok' } }, SET_PROXY: 'https://worker.test',
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
    fetch: async (url, i) => {
      calls.push({ key: i.headers['x-goog-api-key'] || 'worker', search: !!JSON.parse(i.body).tools });
      const r = responses.shift(); return { status: r[0], text: async () => JSON.stringify(r[1]) };
    },
    AbortController, showToast: () => {}, console, clearTimeout: () => {},
    setTimeout: (fn, ms) => { if (ms < 60000) { waits.push(ms); fn(); } return 0; },
  };
  vm.createContext(box); vm.runInContext(SNIPPET + ';this.go = callGemini; this.day = geminiDay; this.kind = geminiQuotaKind;', box);
  const go = search => box.go(Object.assign({ contents: [] }, search ? { tools: [{ google_search: {} }] } : {}));
  return { go, calls, waits, store, day: box.day(), kind: box.kind };
}
const OK = [200, { candidates: [{ content: { parts: [{ text: 'ok' }] }, finishReason: 'STOP' }] }];
const full = id => [429, { error: { status: 'RESOURCE_EXHAUSTED', details: [{ '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{ quotaId: id }] }] } }];
const DAY = full('GenerateRequestsPerDayPerProjectPerModel-FreeTier'), MIN = full('GenerateRequestsPerMinutePerProjectPerModel-FreeTier');
const PLAIN = [429, { error: { status: 'RESOURCE_EXHAUSTED' } }];
const worker = () => ({ folio_WORKER_KEYS: '1' });
const keys = n => Object.fromEntries(Array.from({ length: n }, (_, i) => ['folio_GEMINI_KEY_' + i, 'k' + i]));

test('Worker: เต็มรายวัน → หยุดทันที ไม่รอ ไม่วนรอบสอง', async () => {
  const e = env([DAY], worker());
  await assert.rejects(e.go(), { message: 'all_quota' });
  assert.equal(e.calls.length, 1); assert.deepEqual(e.waits, []);
});
test('Worker: เต็มรายนาทีหรือไม่บอกสาเหตุ → รอแล้วลองใหม่ 1 ครั้งเหมือนเดิม', async () => {
  for (const r of [MIN, PLAIN]) { const e = env([r, OK], worker()); await e.go(); assert.equal(e.calls.length, 2); assert.equal(e.waits.reduce((a, b) => a + b, 0), 30000); }
});
test('key ในเครื่องเต็มรายวัน → ลองตัวถัดไปทันที ตัวละครั้ง แล้วหยุด', async () => {
  const e = env([DAY, DAY, DAY], keys(3));
  await assert.rejects(e.go(), { message: 'all_quota' });
  assert.deepEqual(e.calls.map(c => c.key), ['k0', 'k1', 'k2']); assert.deepEqual(e.waits, []);
  const f = env([DAY, OK], keys(2)); await f.go(); assert.deepEqual(f.calls.map(c => c.key), ['k0', 'k1']); assert.deepEqual(f.waits, []);
});
test('ค้นเว็บไม่ได้แต่ตอบได้ → จำทั้งวัน ครั้งต่อไปไม่ส่งคำขอค้นเว็บอีก และวันใหม่ลองใหม่', async () => {
  const e = env([PLAIN, OK, OK, OK], worker());
  await e.go(true); assert.equal(e.store.folio_aiSearchOff, e.day);
  const d = await e.go(true);
  assert.deepEqual(e.calls.map(c => c.search), [true, false, false]); assert.equal(d._searchSkipped, true);
  e.store.folio_aiSearchOff = '2000-01-01';
  await e.go(true); assert.equal(e.calls[3].search, true);
});
test('ไม่จำว่าค้นเว็บไม่ได้ เมื่อเต็มแค่รายนาที หรือเต็มทั้ง key', async () => {
  const a = env([MIN, OK], worker()); await a.go(true); assert.equal(a.store.folio_aiSearchOff, undefined);
  const b = env([DAY, DAY, OK], keys(2)); await b.go(true); assert.equal(b.store.folio_aiSearchOff, undefined);
});
test('นับทุกคำขอรวมที่ลองซ้ำ แยกรุ่น และเริ่มใหม่เมื่อเปลี่ยนวัน', async () => {
  const store = Object.assign(worker(), { folio_aiUsage: '{"d":"2000-01-01","n":{"x":9}}' });
  const e = env([PLAIN, OK, OK], store); await e.go(true); await e.go();
  assert.deepEqual(JSON.parse(store.folio_aiUsage), { d: e.day, n: { 'gemini-3.6-flash': 3 } });
});
test('อ่านชนิดโควตาจาก error · รูปแบบแปลกไม่ทำให้พัง', () => {
  const { kind } = env([], {});
  assert.equal(kind(DAY[1]), 'day'); assert.equal(kind(MIN[1]), 'minute');
  for (const d of [null, {}, { error: { details: 'x' } }, { error: { details: [null, { violations: [null] }] } }]) assert.equal(kind(d), '');
});
