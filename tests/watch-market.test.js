// Watchlist: ชื่อหุ้นที่ไม่บอกตลาด ต้องเช็กทั้งไทยและ US และไม่เดาเมื่อมีทั้งคู่
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'signals.js'), 'utf8');
const fnSrc = name => {
  const start = src.search(new RegExp('^(async )?function ' + name + '\\(', 'm'));
  assert.ok(start >= 0, name + ' ไม่มีใน signals.js');
  const line = src.slice(start, src.indexOf('\n', start));
  return line.endsWith('}') ? line : src.slice(start, src.indexOf('\n}', start) + 2);
};
const CODE = 'let _sgAdding = false;\n' + ['sgProbe', 'sgIsBareSym', 'sgPickMarket', 'sgAddWatch', 'sgPutWatch', 'sgAssetFromWatch', 'sgKindLabel', 'sgOtherMarket', 'sgSwitchMarket'].map(fnSrc).join('\n');
const PRICES = { 'KTB': ['USD', 69.12], 'KTB.BK': ['THB', 30], 'SCB.BK': ['THB', 130], 'AAPL': ['USD', 250], 'BTC-USD': ['USD', 9e4] };

function env(watch, down = []) {
  const input = { value: '' }, s = {
    watch, input, picks: [], toasts: [], asked: [], window: { _sgOpen: null }, encodeURIComponent, String, Array, Promise,
    document: { getElementById: id => (id === 'sgWatchInput' ? input : null) },
    sgGetWatch: () => s.watch.slice(), sgSaveWatch: w => { s.watch = w; }, showToast: m => s.toasts.push(m),
    sgCloseMarketPick() {}, sgShowMarketPick: (v, th, us) => s.picks.push([v, th, us]), sgLoadWatchItem() {}, sgRenderList() {},
    sgFetch: async q => {
      const sym = decodeURIComponent(q.match(/^chart=([^&]+)/)[1]); s.asked.push(sym);
      if (down.includes(sym)) return { error: 'หมดเวลารอ' };
      const p = PRICES[sym]; return p ? { currency: p[0], c: [p[1]] } : { error: 'no data' };
    },
  };
  vm.createContext(s); vm.runInContext(CODE, s);
  s.add = async v => { input.value = v; await s.sgAddWatch(); };
  return s;
}

test('มีตลาดเดียว → เก็บถูกตลาดเอง', async () => {
  const s = env([]); await s.add('scb'); await s.add('AAPL');
  assert.deepEqual(s.watch, ['SCB.BK', 'AAPL']); assert.equal(s.picks.length, 0);
});
test('มีทั้งสองตลาด → ให้เลือก ไม่บันทึกเอง', async () => {
  const s = env([]); await s.add('KTB');
  assert.deepEqual(s.watch, []); assert.equal(s.picks[0][1].last, 30); assert.equal(s.picks[0][2].last, 69.12);
  s.sgPutWatch('KTB.BK'); assert.deepEqual(s.watch, ['KTB.BK']);
});
test('เช็กตลาดหนึ่งไม่ได้ หรือไม่พบเลย → ไม่เดา', async () => {
  const s = env([], ['KTB.BK']); await s.add('KTB'); await s.add('ZZZZ');
  assert.deepEqual(s.watch, []); assert.equal(s.picks.length, 2);
});
test('ระบุตลาดมาแล้ว → ไม่ต้องเช็ก', async () => {
  const s = env([]); await s.add('KTB.BK'); await s.add('BTC'); await s.add('GOLD');
  assert.deepEqual(s.watch, ['KTB.BK', 'BTC-USD', 'GC=F']); assert.equal(s.asked.length, 0);
});
test('สลับตลาดของตัวที่เก็บไว้: คงตำแหน่ง ไม่ซ้ำ และไม่สลับถ้าอีกตลาดไม่มี', async () => {
  const s = env(['VOO', 'KTB', 'SCB', 'AAPL']);
  await s.sgSwitchMarket('KTB'); await s.sgSwitchMarket('SCB'); await s.sgSwitchMarket('AAPL');
  assert.deepEqual(s.watch, ['VOO', 'KTB.BK', 'SCB.BK', 'AAPL']); assert.match(s.toasts.at(-1), /ไม่พบ AAPL/);
  const d = env(['KTB', 'KTB.BK']); await d.sgSwitchMarket('KTB'); assert.deepEqual(d.watch, ['KTB.BK']);
  assert.equal(d.sgOtherMarket({ held: true, kind: 'us', sym: 'KTB' }), null); // ของที่ถือไม่แตะ
});
