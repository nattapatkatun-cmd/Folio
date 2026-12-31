// กราฟ NAV ของกองที่ถือในการ์ด "ภาพรวมตลาด" (js/signals.js ส่วน sgRenderHeldFunds) — รันในกล่องจำลองที่ไม่มีเครือข่าย
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'signals.js'), 'utf8');
const fnSrc = name => {
  const start = src.indexOf('function ' + name + '(');
  assert.ok(start >= 0, name + ' ไม่มีใน signals.js');
  const end = src.indexOf('\n}', start);
  return src.slice(start, src.indexOf('\n', end + 1) + 1);
};
const sectStart = src.indexOf('// ─────────────── ภาพรวมตลาด: กราฟ NAV');
const sectEnd = src.indexOf('// ─── เริ่มทำงาน ───');
assert.ok(sectStart > 0 && sectEnd > sectStart, 'ไม่พบส่วนกราฟกองทุนใน signals.js');
const CODE = ['sgNorm', 'sgAssetFromHolding', 'sgFmtNum', 'sgPct'].map(fnSrc).join('\n') +
  '\nlet _sgLoading = false;\n' + src.slice(sectStart, sectEnd);

const pf = fs.readFileSync(path.join(__dirname, '..', 'js', 'portfolio.js'), 'utf8');
const URL_FN = pf.slice(pf.indexOf('function sheetRequestUrl('), pf.indexOf('\n}\n', pf.indexOf('function sheetRequestUrl(')) + 3);

const TODAY = '2026-12-21';
function env(holdings) {
  const store = {}, els = {}, timers = [];
  const el = id => (els[id] = els[id] || { id, innerHTML: '', style: { display: 'none' } });
  const sandbox = {
    window: { _sgData: {} }, state: { holdings }, URLSearchParams,
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
    document: { getElementById: id => (['sgFundWrap', 'sgFundGrid', 'sgFundRanges'].includes(id) ? el(id) : null) },
    todayISO: () => TODAY, esc: s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';'),
    setTimeout: fn => timers.push(fn), JSON, Math, Number, String, Date, Object, Array,
    sgAssetList: () => [], sgOpen() {}, sgProjCache: () => ({}),
  };
  vm.createContext(sandbox);
  vm.runInContext(URL_FN + CODE, sandbox);
  return { s: sandbox, store, els, timers };
}
// NAV รายวัน (ทุกวัน) ย้อนหลัง days วัน จบที่ TODAY: ขึ้นเป็นเส้นตรงจาก 10 → 10+days/100
function series(days) {
  const end = new Date(TODAY + 'T00:00:00+07:00').getTime();
  const t = [], c = [];
  for (let i = days; i >= 0; i--) { t.push(end - i * 86400000); c.push(10 + (days - i) / 100); }
  return { t, c };
}
const KF = { type: 'fund', name: 'K-US500X-A(A)', shares: 100, avgPrice: 12, currency: 'THB', broker: 'KBank' };

test('รายการกอง: รวมกองเดียวกันข้ามโบรกเกอร์ ต้นทุนเฉลี่ยถ่วงน้ำหนัก ข้ามหุ้น/กองที่ขายหมดแล้ว', () => {
  const { s } = env([KF, Object.assign({}, KF, { shares: 300, avgPrice: 16, broker: 'Finnomena' }),
    { type: 'fund', name: 'SCBRMS&P500', shares: 0, avgPrice: 20 }, { type: 'us', ticker: 'VOO', shares: 2, avgPrice: 500 }]);
  const list = s.sgHeldFundList();
  assert.equal(list.length, 1);
  assert.equal(list[0].key, 'F:K-US500X-A(A)'.toUpperCase().replace(/[\s_()]/g, ''));
  assert.equal(list[0].avgCost, 15); // (100×12 + 300×16) / 400
});

test('สำเนา NAV ในเครื่อง: เก็บแล้วอ่านกลับได้วันเดียวกัน วันอื่นถือว่าหมดอายุ', () => {
  const { s, store } = env([KF]);
  const { t, c } = series(40);
  s.sgSaveFundSeries('F:X', t, c, TODAY, 'A');
  const back = JSON.parse(JSON.stringify(s.sgFundSeriesFor('F:X')));
  assert.deepEqual(back.t, t);
  assert.deepEqual(back.c, c);
  assert.equal(back.navDate, TODAY);
  const o = JSON.parse(store.folio_sgFundSeries); o.date = '2026-12-20'; store.folio_sgFundSeries = JSON.stringify(o);
  assert.equal(s.sgFundSeriesFor('F:X'), null);
});

test('การ์ดกอง: % เปลี่ยนตามช่วงที่เลือก, เทียบทุน, เส้นต้นทุน และกดเปลี่ยนช่วงแล้วจำไว้', () => {
  const { s, els, store } = env([Object.assign({}, KF, { avgPrice: 15 })]);
  const a = s.sgHeldFundList()[0];
  const { t, c } = series(800);
  s.sgSaveFundSeries(a.key, t, c, TODAY, '');
  s.sgRenderHeldFunds();
  assert.equal(els.sgFundWrap.style.display, '');
  assert.match(els.sgFundRanges.innerHTML, /class="sg-rng on"[^>]*>6M</); // ค่าเริ่มต้น 6 เดือน
  s.sgSetFundRange('1Y');
  const html = els.sgFundGrid.innerHTML;
  const yearAgo = new Date(t[t.length - 1]); yearAgo.setMonth(yearAgo.getMonth() - 12);
  const i0 = t.findIndex(x => x >= yearAgo.getTime());
  const want = ((c[c.length - 1] / c[i0] - 1) * 100).toFixed(2);
  assert.ok(html.includes('1Y +' + want + '%'), html);
  assert.match(html, /sg-good/);
  assert.match(html, /เทียบทุน/);
  assert.match(html, /stroke-dasharray/); // ต้นทุน 15 อยู่ในกรอบ NAV 1 ปี (≈14.4–18) จึงวาดเส้นประ
  s.sgSetFundRange('1M');
  assert.equal(store.folio_sgFundRange, '1M');
  assert.match(els.sgFundGrid.innerHTML, /1M \+/);
  assert.ok(!/stroke-dasharray/.test(els.sgFundGrid.innerHTML), 'ต้นทุนไกลจากกรอบ 1 เดือน (≈17.7–18) มาก ไม่ควรบีบกราฟ');
});

test('ข้อมูลสั้นกว่าช่วงที่เลือก: ใช้จุดแรกที่มีและบอกว่าข้อมูลเริ่มเมื่อไร', () => {
  const { s, els } = env([KF]);
  const a = s.sgHeldFundList()[0];
  const { t, c } = series(100);
  s.sgSaveFundSeries(a.key, t, c, TODAY, '');
  s.sgSetFundRange('5Y');
  assert.match(els.sgFundGrid.innerHTML, /ข้อมูลมีตั้งแต่/);
  assert.ok(els.sgFundGrid.innerHTML.includes('5Y +' + ((c[c.length - 1] / c[0] - 1) * 100).toFixed(2) + '%'));
});

test('ไม่มีกองทุน: ซ่อนส่วนนี้ · ยังไม่มีข้อมูล: โหลดเองหลังรอบแรก ไม่โหลดซ้ำกองที่ error และมีปุ่มลองใหม่', () => {
  const none = env([{ type: 'us', ticker: 'VOO', shares: 1, avgPrice: 1 }]);
  none.s.sgRenderHeldFunds();
  assert.equal(none.els.sgFundWrap.style.display, 'none');

  const { s, els, timers, store } = env([KF]);
  s.sgRenderHeldFunds();
  assert.match(els.sgFundGrid.innerHTML, /กำลังโหลด/);
  assert.equal(timers.length, 0, 'ก่อนเริ่มแอปเสร็จต้องไม่ยิงเอง');
  vm.runInContext('_sgFundAuto = true', s);
  s.sgRenderHeldFunds();
  assert.equal(timers.length, 1, 'ยังไม่เคยลองแท็บ History วันนี้ → โหลด');
  // ลอง Sheet แล้ว (ไม่มีกองนี้) และ ก.ล.ต. error → รอให้กดลองใหม่
  store.folio_sgFundSeries = JSON.stringify({ date: TODAY, f: {}, sheetTried: true });
  const key = s.sgHeldFundList()[0].key;
  s.window._sgData[key] = { status: 'error', err: 'หา proj_id ไม่เจอ' };
  s.sgRenderHeldFunds();
  assert.equal(timers.length, 1, 'กองที่ error รอให้กดลองใหม่');
  assert.match(els.sgFundGrid.innerHTML, /sgRetryHeldFund/);
  assert.match(els.sgFundGrid.innerHTML, /ไม่มีกองนี้ในแท็บ History/);
  assert.match(els.sgFundGrid.innerHTML, /ก\.ล\.ต\.: หา proj_id ไม่เจอ/);
});

test('แท็บ History ใน Sheet: เรียก action=nav_history แล้วจับคู่ชื่อกอง (ไม่สนวงเล็บ/ช่องว่าง) เก็บเป็นกราฟ', async () => {
  const { s, els } = env([KF, { type: 'fund', name: 'K-ATECH', shares: 10, avgPrice: 9 }]);
  const urls = [];
  s.window._PORTFOLIO_SHEET_URL = 'https://script.example/exec';
  s.fetch = async u => { urls.push(u); return { json: async () => ({ ok: true, series: {
    'K-US500X-A(A)': [['2026-12-17', 14.9344], ['2026-12-16', 14.8], ['bad', 1]],
    'SCBGOLD': [['2026-12-17', 20]],
  } }) }; };
  s.AbortController = AbortController; s.clearTimeout = () => {};
  await s.sgLoadSheetNav(s.sgHeldFundList());
  assert.deepEqual(urls, ['https://script.example/exec?action=nav_history']);
  const a = s.sgHeldFundList()[0];
  const ser = JSON.parse(JSON.stringify(s.sgFundSeriesFor(a.key)));
  assert.deepEqual(ser.c, [14.8, 14.9344]); // เรียงวันที่ ตัดแถวเสีย
  assert.equal(ser.src, 'sheet');
  assert.equal(s.sgFundSeriesFor(s.sgHeldFundList()[1].key), null, 'K-ATECH ไม่มีในแท็บ History');
  s.sgRenderHeldFunds();
  assert.match(els.sgFundGrid.innerHTML, /· Sheet/);
});

test('Apps Script รุ่นเก่า (ยังไม่มี nav_history) ตอบ holdings ปกติ → บอกให้อัปเดต และไม่ลองซ้ำวันเดียวกัน', async () => {
  const { s, timers } = env([KF]);
  s.window._PORTFOLIO_SHEET_URL = 'https://script.example/exec';
  s.fetch = async () => ({ json: async () => ({ timestamp: 'x', holdings: [] }) });
  s.AbortController = AbortController; s.clearTimeout = () => {};
  await s.sgLoadSheetNav(s.sgHeldFundList());
  assert.equal(vm.runInContext('_sgSheetNavErr', s), 'Apps Script ยังไม่มีคำสั่ง nav_history');
  assert.equal(s.sgFundSeriesCache().sheetTried, true);
});
