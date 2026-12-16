// อ่านบิลหลายรูป: callGemini (opts รุ่นสำรอง/busy) + billRunPool/billScanSummary ใน js/bill-core.js
// ค่าที่คาดหวังคิดจากกฎในโค้ด ไม่ได้ก๊อปจากผลที่รัน
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const C = require('../js/bill-core.js');

const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'advisor.js'), 'utf8');
const from = src.indexOf('const SERVICES = {');
const to = src.indexOf('function rotateKey(service) {');
const SNIPPET = src.slice(from, src.indexOf('\n}\n', to) + 3);

function makeEnv(responses, keyCount) {
  const calls = [], toasts = [], waits = [];
  const store = {};
  for (let i = 0; i < keyCount; i++) store['folio_GEMINI_KEY_' + i] = 'k' + i;
  const sandbox = {
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
    fetch: async (url, opts) => {
      calls.push({ model: url.split('/models/')[1].split(':')[0], key: opts.headers['x-goog-api-key'] });
      const r = responses.shift();
      return { status: r.status, text: async () => JSON.stringify(r.body) };
    },
    AbortController, JSON, Math, Object, Array, String, Number, Error, console,
    showToast: m => toasts.push(m),
    // ไม่รอจริง: เก็บเฉพาะการรอระหว่างลองใหม่ (ตัวจับเวลาหมดเวลาคำขอ ≥ 60 วิ ไม่นับ)
    setTimeout: (fn, ms) => { if (ms < 60000) { waits.push(ms); fn(); } return 0; },
    clearTimeout: () => {},
  };
  vm.createContext(sandbox);
  vm.runInContext(SNIPPET + '\n;this.__callGemini = callGemini; this.__MODEL = GEMINI_MODEL;', sandbox);
  return { call: sandbox.__callGemini, mainModel: sandbox.__MODEL, calls, toasts, waits };
}
const OK = { status: 200, body: { candidates: [{ content: { parts: [{ text: '{"items":[]}' }] }, finishReason: 'STOP' }] } };
const BUSY = { status: 503, body: { error: { status: 'UNAVAILABLE', message: 'This model is currently experiencing high demand.' } } };
const BODY = () => ({ contents: [{ parts: [{ text: 'hi' }] }], generationConfig: { maxOutputTokens: 500 } });
const OPTS = main => ({ model: 'gemini-2.5-flash', fallbackModel: main, timeoutMs: 60000, busyErr: true });

test('opts.model ใช้รุ่นที่ระบุ ไม่ใช่ GEMINI_MODEL', async () => {
  const env = makeEnv([OK], 1);
  await env.call(BODY(), OPTS(env.mainModel));
  assert.deepEqual(env.calls.map(c => c.model), ['gemini-2.5-flash']);
});

test('รุ่นหลักตอบ 503 → สลับไปรุ่นสำรองทันทีโดยไม่รอ', async () => {
  const env = makeEnv([BUSY, OK], 1);
  await env.call(BODY(), OPTS(env.mainModel));
  assert.deepEqual(env.calls.map(c => c.model), ['gemini-2.5-flash', env.mainModel]);
  assert.deepEqual(env.waits, []);
});

test('key เดียว ไม่ว่างทุกรุ่น → รอ 1 รอบแล้ว throw "busy" (ไม่ใช่ all_quota)', async () => {
  const env = makeEnv([BUSY, BUSY, BUSY], 1);
  await assert.rejects(env.call(BODY(), OPTS(env.mainModel)), { message: 'busy' });
  assert.equal(env.calls.length, 3); // 2.5 → สลับ 3.6 → รอ 15 วิ → 3.6 อีกครั้ง
  assert.equal(env.waits.reduce((a, b) => a + b, 0), 15000);
});

test('ไม่ใส่ opts → เหมือนเดิม: key เดียว 503 สองครั้ง = all_quota', async () => {
  const env = makeEnv([BUSY, BUSY], 1);
  await assert.rejects(env.call(BODY()), { message: 'all_quota' });
  assert.deepEqual(env.calls.map(c => c.model), [env.mainModel, env.mainModel]);
});

test('billRunPool: ทำพร้อมกันไม่เกิน limit และคืนผลตามลำดับเดิม', async () => {
  let running = 0, peak = 0;
  const res = await C.billRunPool([30, 5, 20, 1], 2, async (ms, i) => {
    running++; peak = Math.max(peak, running);
    await new Promise(r => setTimeout(r, ms));
    running--;
    if (i === 2) throw new Error('x');
    return i * 10;
  });
  assert.equal(peak, 2);
  assert.deepEqual(res.map(r => r.ok ? r.value : r.error.message), [0, 10, 'x', 30]);
});

test('billRunPool: เจอ error ที่ต้องหยุด → รูปที่ยังไม่เริ่มถูกข้าม', async () => {
  const res = await C.billRunPool([0, 1, 2, 3], 1, async i => { if (i === 1) throw new Error('no_key'); return i; }, e => e.message === 'no_key');
  assert.deepEqual(res.map(r => r.ok ? 'ok' : r.skipped ? 'skip' : 'err'), ['ok', 'err', 'skip', 'skip']);
});

test('billScanSummary: จัดกลุ่มรูปที่พลาดตามสาเหตุ และบอกรูปที่ไม่พบรายการ', () => {
  const res = [
    { ok: true, value: [{ amount: 1 }] },
    { ok: true, value: [] },
    { ok: false, error: new Error('busy') },
    { ok: false, error: new Error('busy') },
  ];
  const s = C.billScanSummary(res, e => e.message === 'busy' ? 'Gemini ไม่ว่าง' : 'อื่น');
  assert.deepEqual(s.failed, [3, 4]);
  assert.deepEqual(s.empty, [2]);
  assert.equal(s.note, 'รูปที่ 3, 4 อ่านไม่สำเร็จ (Gemini ไม่ว่าง) · รูปที่ 2 ไม่พบรายการเงิน');
  assert.equal(C.billScanSummary([{ ok: true, value: [{}] }]).note, '');
});
