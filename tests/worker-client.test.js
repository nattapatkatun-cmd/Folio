// callGemini ฝั่งแอปเมื่อใช้ key ที่ Worker (เฟส 4): เลือกทาง, ถอยกลับไปใช้ key ในเครื่อง, token ไปที่ Worker เท่านั้น
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'advisor.js'), 'utf8');
const SNIPPET = src.slice(src.indexOf('const SERVICES = {'), src.indexOf('\n}\n', src.indexOf('function rotateKey(service) {')) + 3);
const W = 'https://worker.test';
function env(responses, o) {
  const store = Object.assign({}, o.store), calls = [], waits = [];
  const box = {
    window: { FBAuth: { user: () => (o.signedOut ? null : { uid: 'u' }), token: async f => (f ? 'fresh' : 'tok') } }, SET_PROXY: W,
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } },
    fetch: async (url, i) => {
      calls.push({ worker: url.startsWith(W), auth: i.headers.Authorization, key: i.headers['x-goog-api-key'], url });
      const r = responses.shift(); return { status: r[0], text: async () => JSON.stringify(r[1]) };
    },
    AbortController, showToast: () => {}, console, clearTimeout: () => {},
    setTimeout: (fn, ms) => { if (ms < 60000) { waits.push(ms); fn(); } return 0; },
  };
  vm.createContext(box); vm.runInContext(SNIPPET + ';this.go = callGemini;', box);
  return { go: () => box.go({ contents: [] }), calls, store, waits };
}
const OK = [200, { candidates: [{ content: { parts: [{ text: 'ok' }] }, finishReason: 'STOP' }] }];
const NOT_SET = [501, { folio: 'not_set', error: { message: 'x' } }];
const KEY = { folio_GEMINI_KEY_0: 'k0' }, ON = { folio_WORKER_KEYS: '1' };

test('มี key ในเครื่องและยังไม่ได้ตรวจ Worker → เรียก Gemini ตรงแบบเดิม ไม่ส่ง token', async () => {
  const e = env([OK], { store: KEY }); await e.go();
  assert.deepEqual([e.calls[0].worker, e.calls[0].auth, e.calls[0].key], [false, undefined, 'k0']);
});
test('ตรวจผ่านแล้ว → ใช้ Worker ไม่ส่ง key', async () => {
  const e = env([OK], { store: { ...KEY, ...ON } }); await e.go();
  assert.deepEqual([e.calls[0].worker, e.calls[0].auth, e.calls[0].key], [true, 'Bearer tok', undefined]);
  assert.match(e.calls[0].url, /\?gemini=gemini-3\.6-flash$/);
});
test('เครื่องที่ไม่มี key ใช้ Worker ให้เองและจำไว้', async () => {
  const e = env([OK], { store: {} }); await e.go();
  assert.equal(e.calls[0].worker, true); assert.equal(e.store.folio_WORKER_KEYS, '1');
});
test('Worker ใช้ไม่ได้ → ถอยไปใช้ key ในเครื่อง ไม่ส่ง token ไป Google', async () => {
  for (const bad of [NOT_SET, [400, { error: { status: 'FAILED_PRECONDITION', message: 'User location is not supported for the API use.' } }]]) {
    const e = env([bad, OK], { store: { ...KEY, ...ON } }); await e.go();
    assert.deepEqual(e.calls.map(c => c.worker), [true, false]);
    assert.deepEqual([e.calls[1].key, e.calls[1].auth], ['k0', undefined]);
    assert.deepEqual(e.waits, []);
  }
});
test('ไม่มี key: ไม่ได้ล็อกอิน/ยังไม่ตั้ง secret → no_key · ไม่ใช่เจ้าของ → บอกเหตุผล', async () => {
  const out = env([], { store: ON, signedOut: true });
  await assert.rejects(out.go(), /no_key/); assert.equal(out.calls.length, 0);
  await assert.rejects(env([NOT_SET], { store: {} }).go(), /no_key/);
  await assert.rejects(env([[403, { folio: 'not_owner', error: {} }]], { store: {} }).go(), /OWNER_UID/);
});
test('401 → ขอ token ใหม่ครั้งเดียว', async () => {
  const e = env([[401, {}], OK], { store: ON }); await e.go();
  assert.deepEqual(e.calls.map(c => c.auth), ['Bearer tok', 'Bearer fresh']);
});
