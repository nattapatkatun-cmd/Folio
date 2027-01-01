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
const CODE = ['sgNorm', 'sgProjCache', 'sgClsKey', 'sgPickClass', 'sgSecErr', 'sgResolveFund', 'sgLoadAsset'].map(fnSrc).join('\n');

function env(reply) {
  const store = {}, asked = [], nav = [], saved = [];
  const sandbox = {
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
    JSON, String, Object, console: { warn() {} },
    window: { _sgData: {} }, encodeURIComponent, Date, SG_SEC_REFUSED: 'refused',
    sgBkkISO: d => d.toISOString().slice(0, 10), sgAnalyze: (t, c) => ({ c }), sgFundFromSheet: async () => null,
    sgSaveFundSeries: (...x) => saved.push(x),
    sgFetch: async q => { if (!q.startsWith('fund_search=')) { nav.push(q); return reply(q); } const v = decodeURIComponent(q.replace(/^fund_search=/, '')); asked.push(v); return reply(v); },
  };
  vm.createContext(sandbox);
  vm.runInContext(CODE, sandbox);
  return { s: sandbox, asked, store, nav, saved };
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

// V2 ไม่รู้จักชื่อที่มีคลาสต่อท้าย แล้ว V1 (API เก่า) ตอบ 401 — ไม่ใช่ key เสีย
const v1Refuses = { error: 'invalid key (401)', status: 401, v2: 'HTTP 200', v1: 'HTTP 401' };
const US = ['K-US500X-A(A)', 'K-US500X-A(D)', 'K-US500X-SSF'].map(cls => ({ proj_id: 'M1', abbr: 'K-US500X', cls }));
const days = (cls, v, n = 40) => Array.from({ length: n }, (_, i) => ({ d: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10), v, cls }));
const load = async (e, fundName) => { await e.s.sgLoadAsset({ key: 'F', kind: 'fund', fundName }); return e.s.window._sgData.F; };

test('V1 ตอบ 401 แต่ V2 แค่ไม่เจอ: ลองชื่อที่ตัดคลาสต่อจนเจอ', async () => {
  const { s, asked } = env(v => v === 'K-US500X' ? { funds: US } : v1Refuses);
  const r = await s.sgResolveFund('K-US500X-A(A)');
  assert.equal(r.proj_id, 'M1');
  assert.deepEqual(asked, ['K-US500X-A(A)', 'K-US500X-A', 'K-US500X']);
});

test('ผลค้นมีหลายกองและไม่มีชื่อตรง: ไม่เดาเป็นกองแรก · ค่าที่จำไว้แบบเก่าต้องค้นใหม่', async () => {
  const { s } = env(() => ({ funds: [{ proj_id: 'M8', abbr: 'K-CHINAX' }, { proj_id: 'M9', abbr: 'K-CHINARMF' }] }));
  assert.ok((await s.sgResolveFund('K-CHINA-SSF')).error);
  const b = env(v => v === 'K-US500X' ? { funds: US } : v1Refuses);
  b.store.folio_sgProj = JSON.stringify({ 'K-US500X-SSF': { proj_id: 'WRONG' } });
  assert.equal((await b.s.sgResolveFund('K-US500X-SSF')).proj_id, 'M1');
});

test('NAV: ขอเฉพาะคลาสที่ถือ และปันผลไม่ปนคลาสอื่น', async () => {
  const e = env(q => {
    if (q === 'K-US500X') return { funds: US };
    if (q.startsWith('nav_hist=')) return { rows: days('K-US500X-SSF', 12) };
    if (q.startsWith('dividend=')) return { rows: [{ cls: 'K-US500X-A(D)', value: 1 }, { cls: 'K-US500X-SSF', value: 2 }] };
    return v1Refuses;
  });
  const d = await load(e, 'K-US500X-SSF');
  assert.equal(d.status, 'ok');
  assert.match(e.nav[0], /&cls=K-US500X-SSF$/);
  assert.deepEqual(d.meta.divs.map(x => x.value), [2]);
});

test('NAV: ไม่มีคลาสที่ตรง → ไม่ใช้คลาสอื่นแทน', async () => {
  const known = env(q => q === 'K-US500X' ? { funds: US } : v1Refuses);
  const a = await load(known, 'K-US500X-RMF');
  assert.equal(a.status, 'error'); assert.equal(known.nav.length, 0);
  // ผลค้นไม่บอกคลาส แต่แถว NAV บอก
  const late = env(q => q === 'K-US500X' ? { funds: [{ proj_id: 'M1', abbr: 'K-US500X', cls: '' }] } : q.startsWith('nav_hist=') ? { rows: [...days('A(A)', 10), ...days('A(D)', 20)] } : q.startsWith('dividend=') ? { rows: [] } : v1Refuses);
  assert.equal((await load(late, 'K-US500X-SSF')).status, 'error');
  assert.equal(late.saved.length, 0);
  const ok = await load(late, 'K-US500X-A(D)');
  assert.equal(ok.a.c[0], 20); assert.equal(ok.a.c.length, 40);
});

test('กองไม่แบ่งคลาส (K-ATECH) ยังโหลดได้', async () => {
  const e = env(q => q === 'K-ATECH' ? { funds: [{ proj_id: 'M2', abbr: 'K-ATECH', cls: 'main' }] } : q.startsWith('nav_hist=') ? { rows: days('main', 9) } : { rows: [] });
  assert.equal((await load(e, 'K-ATECH')).status, 'ok');
});

test('"-A(A)" ที่ ก.ล.ต. จดเป็น "-A" หรือไม่แบ่งคลาส: รับเมื่อไม่มีคลาสอื่นให้สับสนเท่านั้น', () => {
  const { s } = env(miss), pick = (names, name, abbr) => s.sgPickClass(names, name, { abbr, full: false });
  assert.equal(pick(['K-FIXEDPLUS-A', 'K-FIXEDPLUS-SSF'], 'K-FIXEDPLUS-A(A)', 'K-FIXEDPLUS'), 'K-FIXEDPLUS-A');
  assert.equal(pick(['main'], 'K-GHEALTH-A(A)', 'K-GHEALTH'), 'main');
  assert.equal(pick(['K-X-A(D)', 'K-X-SSF'], 'K-X-A(A)', 'K-X'), null);
  assert.equal(pick(['K-X-A', 'K-X-A(D)'], 'K-X-A(A)', 'K-X'), null);
  assert.equal(pick(['main', 'K-X-SSF'], 'K-X-A(A)', 'K-X'), null);
  assert.equal(pick(['main'], 'K-X-SSF', 'K-X'), null);
});
