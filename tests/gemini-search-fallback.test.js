// ทดสอบ callGemini (js/advisor.js) ด้วย fetch จำลอง: 429 ตอนมี google_search → ลองใหม่รอบเดียวโดยไม่มี tools (ไม่รอ, ไม่หมุน key)
// ดึงเฉพาะส่วนของ Gemini helper ออกจากไฟล์ (advisor.js ทำงานตอนโหลดหน้า จึง require ตรง ๆ ไม่ได้)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'advisor.js'), 'utf8');
const from = src.indexOf('const SERVICES = {');
const to = src.indexOf('function rotateKey(service) {');
const endIdx = src.indexOf('\n}\n', to) + 3;
const SNIPPET = src.slice(from, endIdx);

function makeEnv(responses) {
  const calls = [], toasts = [], waits = [];
  const store = { folio_GEMINI_KEY_0: 'k0', folio_GEMINI_KEY_1: 'k1' };
  const sandbox = {
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
    fetch: async (url, opts) => {
      calls.push({ url, body: JSON.parse(opts.body), key: opts.headers['x-goog-api-key'] });
      const r = responses.shift();
      return { status: r.status, text: async () => JSON.stringify(r.body) };
    },
    AbortController, JSON, Math, Object, Array, String, Number, Error, console,
    showToast: m => toasts.push(m),
    // ไม่รอจริงในเทสต์: เก็บเวลาที่ขอรอไว้ตรวจแทน
    // เก็บเฉพาะการรอระหว่างลองใหม่ (ไม่รวมตัวจับเวลาหมดเวลาคำขอ 90 วิ)
    setTimeout: (fn, ms) => { if (ms !== 90000) waits.push(ms); fn(); return 0; },
    clearTimeout: () => {},
  };
  vm.createContext(sandbox);
  vm.runInContext(SNIPPET + '\n;this.__callGemini = callGemini;', sandbox);
  return { call: sandbox.__callGemini, calls, toasts, waits, store };
}
const OK = { status: 200, body: { candidates: [{ content: { parts: [{ text: 'ตอบแล้ว' }] }, finishReason: 'STOP' }] } };
const RL = { status: 429, body: { error: { status: 'RESOURCE_EXHAUSTED', message: 'quota' } } };
const BODY = () => ({ contents: [{ parts: [{ text: 'hi' }] }], tools: [{ google_search: {} }], generationConfig: { maxOutputTokens: 500 } });

test('429 ตอนมี google_search → ลองใหม่ทันทีโดยตัด tools ออก ไม่รอและไม่หมุน key ก่อน แล้วติดธงว่าไม่ได้ค้น', async () => {
  const env = makeEnv([RL, OK]);
  const d = await env.call(BODY());
  assert.equal(env.calls.length, 2);
  assert.ok(env.calls[0].body.tools, 'รอบแรกต้องมี tools');
  assert.equal(env.calls[1].body.tools, undefined, 'รอบที่สองต้องไม่มี tools');
  assert.equal(env.calls[0].key, 'k0');
  assert.equal(env.calls[1].key, 'k0', 'ยังไม่หมุน key ก่อนตัด tools');
  assert.deepEqual(env.waits, [], 'ต้องไม่รอ 30 วิ');
  assert.equal(d._searchSkipped, true);
  assert.equal(d.candidates[0].content.parts[0].text, 'ตอบแล้ว');
  assert.ok(env.toasts.some(t => t.includes('ไม่ค้นเว็บ')), 'ต้องแจ้งผู้ใช้');
});

test('ถ้ารอบไม่ค้นก็ 429 → ใช้การจัดการเดิม (หมุน key และรอ) ไม่ลองตัด tools ซ้ำ', async () => {
  const env = makeEnv([RL, RL, OK]);
  await env.call(BODY());
  assert.equal(env.calls.length, 3);
  assert.equal(env.calls[1].body.tools, undefined);
  assert.equal(env.calls[2].body.tools, undefined, 'รอบท้ายยังไม่มี tools');
  assert.equal(env.calls[2].key, 'k1', 'หมุนไป key ถัดไปตามเดิม');
  assert.ok(env.waits.some(ms => ms === 5000), 'ต้องมีการรอแบบเดิมระหว่างวนรอบ rate limit');
});

test('ไม่มี google_search แล้ว 429 → ใช้การจัดการเดิมทันที ไม่ลองตัด tools', async () => {
  const env = makeEnv([RL, OK]);
  const body = BODY(); delete body.tools;
  const d = await env.call(body);
  assert.equal(env.calls[1].body.tools, undefined);
  assert.equal(env.calls[1].key, 'k1', 'หมุน key ตามเดิม');
  assert.equal(d._searchSkipped, undefined, 'ไม่ได้ตัด tools จึงไม่ติดธง');
});

test('คำตอบปกติที่มี google_search ไม่ติดธง', async () => {
  const env = makeEnv([OK]);
  const d = await env.call(BODY());
  assert.equal(env.calls.length, 1);
  assert.equal(d._searchSkipped, undefined);
  assert.equal(env.toasts.length, 0);
});

test('ตัด tools ออกจากคำขอเดิมด้วย ไม่แก้ body ของผู้เรียก', async () => {
  const env = makeEnv([RL, OK]);
  const body = BODY();
  await env.call(body);
  assert.ok(body.tools, 'body ของผู้เรียกต้องไม่ถูกแก้');
});

test('ใช้โมเดล GEMINI_MODEL และตัด temperature ออกจากทุกคำขอ', async () => {
  const env = makeEnv([OK]);
  await env.call({ contents: [{ parts: [{ text: 'hi' }] }], generationConfig: { maxOutputTokens: 500, temperature: 0 } });
  assert.match(env.calls[0].url, /models\/gemini-3\.6-flash:generateContent$/);
  assert.equal(env.calls[0].body.generationConfig.temperature, undefined);
  assert.deepEqual(env.calls[0].body.generationConfig.thinkingConfig, { thinkingLevel: 'low' });
});
