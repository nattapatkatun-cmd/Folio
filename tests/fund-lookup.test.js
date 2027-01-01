// หา proj_id ของกองจากชื่อ (sgResolveFund ใน js/signals.js): ชื่อที่ลองค้น และข้อความ error ที่บอกเหตุจริงจาก SEC
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'signals.js'), 'utf8');
const fnSrc = name => {
  const start = src.search(new RegExp('^(async )?function ' + name + '\\(', 'm'));
  assert.ok(start >= 0, name + ' ไม่มีใน signals.js');
  const end = src.indexOf('\n}', start);
  return src.slice(start, src.indexOf('\n', end + 1) + 1);
};
const CODE = ['sgNorm', 'sgProjCache', 'sgSecErr', 'sgResolveFund'].map(fnSrc).join('\n');

function env(reply) {
  const store = {}, asked = [];
  const sandbox = {
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
    JSON, String, Object, console: { warn() {} },
    sgFetch: async q => { const v = decodeURIComponent(q.replace(/^fund_search=/, '')); asked.push(v); return reply(v); },
  };
  vm.createContext(sandbox);
  vm.runInContext(CODE, sandbox);
  return { s: sandbox, asked, store };
}
const miss = () => ({ error: 'not found', status: 404, v2: 'HTTP 200', v1: 'HTTP 404 Not Found' });

test('ชื่อที่ลองค้น: ไม่ตัด "K-ATECH" เหลือ "K" แต่ยังตัดคลาสท้ายชื่อ', async () => {
  const a = env(miss); await a.s.sgResolveFund('K-ATECH');
  assert.deepEqual(a.asked, ['K-ATECH']);
  const b = env(miss); await b.s.sgResolveFund('K-US500X-A(A)');
  assert.deepEqual(b.asked, ['K-US500X-A(A)', 'K-US500X-A', 'K-US500X']);
  const c = env(miss); await c.s.sgResolveFund('K-GINCOME-SSF');
  assert.deepEqual(c.asked, ['K-GINCOME-SSF', 'K-GINCOME']);
  const d = env(miss); await d.s.sgResolveFund('SCBGOLDH');
  assert.deepEqual(d.asked, ['SCBGOLDH']);
});

test('ไม่เจอ: ข้อความบอกว่า SEC ตอบอะไร (V2/V1) ไม่ใช่แค่ "ไม่เจอ"', async () => {
  const { s } = env(miss);
  const r = await s.sgResolveFund('K-VIETNAM');
  assert.match(r.error, /ไม่เจอใน SEC \(V2 HTTP 200 · V1 HTTP 404 Not Found\)/);
});

test('SEC ปฏิเสธ key (401/403): หยุดทันที ไม่ยิงชื่ออื่นต่อ และบอกเหตุ', async () => {
  const { s, asked } = env(() => ({ error: 'invalid key (401)', status: 401, v2: 'HTTP 401 Access denied', v1: 'HTTP 401' }));
  const r = await s.sgResolveFund('K-US500X-A(A)');
  assert.equal(asked.length, 1);
  assert.equal(r.refused, true);
  assert.match(r.error, /ก\.ล\.ต\. ไม่รับ SEC_KEY/);
  assert.doesNotMatch(r.error, /statusCode|Access denied/); // ข้อความดิบไม่ขึ้นจอ
});

test('เจอ: เลือกชื่อย่อที่ตรง แล้วจำไว้ในเครื่อง', async () => {
  const { s, store, asked } = env(v => ({ funds: [{ proj_id: 'M0001_2550', abbr: 'K-VIETNAM-SSF' }, { proj_id: 'M0002_2560', abbr: 'K-VIETNAM' }] }));
  const r = await s.sgResolveFund('K-VIETNAM');
  assert.equal(r.proj_id, 'M0002_2560');
  assert.equal(JSON.parse(store.folio_sgProj)['K-VIETNAM'].proj_id, 'M0002_2560');
  await s.sgResolveFund('K-VIETNAM');
  assert.equal(asked.length, 1, 'ครั้งที่สองใช้ค่าที่จำไว้');
});
