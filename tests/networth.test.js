// ความมั่งคั่งสุทธิ (js/networth.js): หนี้บัตร งวดผ่อน ทอง และกราฟรายเดือน
const test = require('node:test');
const assert = require('node:assert/strict');
Object.assign(globalThis, require('../js/bill-core.js'));
const { nwCalc, nwGoldPrice, nwSeries } = require('../js/networth.js');
const tx = (date, amountThb, o) => ({ date, amountThb, type: 'expense', category: 'food', payMethod: 'card', card: 'A', ...o });
const pay = (date, amountThb) => tx(date, amountThb, { category: 'cc_payment', payMethod: 'transfer' });
// ตัดรอบวันที่ 15: วันนี้ 20 ม.ค. → รอบที่ปิดล่าสุด 16 ธ.ค.–15 ม.ค.
const calc = o => nwCalc({ items: [], txs: [], cards: [{ card: 'A', stmtDay: 15 }], statements: {}, portfolio: 0, goldOz: null, today: '2027-01-20', ...o });
const card = o => calc(o).by.card;

test('หนี้บัตร: รอบที่ปิด + รอบนี้ถึงวันนี้ − จ่ายแล้ว ไม่นับรอบเก่า อนาคต หรือบัตรอื่น', () => {
  const txs = [tx('2026-12-15', 9999), tx('2026-12-16', 1000), tx('2027-01-15', 500), tx('2027-01-16', 200), tx('2027-01-20', 50), tx('2027-01-21', 7777), tx('2027-01-18', 8888, { card: 'B' }), tx('2027-01-18', 6666, { payMethod: 'cash', card: '' })];
  assert.equal(card({ txs }), 1750);
  assert.equal(card({ txs: txs.concat(pay('2027-01-15', 400)) }), 1750, 'จ่ายก่อนหรือในวันตัดรอบเป็นของรอบก่อน');
  assert.equal(card({ txs: txs.concat(pay('2027-01-18', 1500)) }), 250);
  assert.equal(card({ txs: txs.concat(pay('2027-01-18', 9000)) }), 0, 'จ่ายเกินไม่ติดลบ');
  assert.equal(card({ txs: txs.concat(tx('2027-01-17', 200, { type: 'income', category: 'refund' })) }), 1550, 'เงินคืนเข้าบัตรลดหนี้');
});
test('หนี้บัตร: ยอด statement แทนยอดในแอปเฉพาะรอบที่ปิด', () => {
  const txs = [tx('2027-01-10', 1000), tx('2027-01-16', 200)];
  assert.equal(card({ txs, statements: { A: { '2027-01-15': 1300 } } }), 1500);
  assert.equal(card({ txs, statements: { A: { '2026-12-15': 1300 } } }), 1200);
});
test('หนี้บัตร: ยอดที่กรอกเองเป็นจุดเริ่ม แล้วบวกลบรายการหลังวันนั้น', () => {
  const txs = [tx('2027-01-10', 1000), tx('2027-01-18', 300), tx('2027-01-19', 40), pay('2027-01-20', 100)];
  const fix = (asOf, value, id) => ({ id, kind: 'card', card: 'A', asOf, value });
  assert.equal(card({ txs, items: [fix('2027-01-18', 5000, 'f')] }), 4940);
  assert.equal(card({ txs, items: [fix('2027-01-18', 5000, 'f'), fix('2027-01-01', 1, 'g')] }), 4940, 'ใช้ยอดล่าสุด');
  assert.equal(card({ txs, cards: [], items: [fix('2027-01-18', 5000, 'f')] }), 4940, 'บัตรที่ลบจากตั้งค่าแล้วยังเป็นหนี้');
  const none = calc({ txs, cards: [{ card: 'A', stmtDay: null }] });
  assert.equal(none.debts, 0); assert.equal(none.missing[0].name, 'A', 'ไม่รู้วันตัดรอบต้องบอก ไม่ใช่นับเป็น 0 เงียบ ๆ');
});
test('ผ่อน: งวดที่ถึงวันแล้วอยู่ในหนี้บัตร งวดที่เหลืออยู่ในผ่อนคงเหลือ ไม่ซ้ำและไม่ตกหล่น', () => {
  const txs = ['2026-12-20', '2027-01-20', '2027-02-20', '2027-03-20'].map((d, i) => tx(d, 100, { installmentId: 'i', installmentNo: i + 1, installmentOf: 4 }));
  const c = calc({ txs });
  assert.deepEqual([c.by.card, c.by.inst, c.debts], [200, 200, 400]);
});
test('ทอง: ทองโลก → บาททอง 96.5%, ราคาที่กรอกเองชนะ, ไม่มีราคา = ยังไม่รวม', () => {
  assert.ok(Math.abs(nwGoldPrice(31.1034768, 'bar') - 15.244 * 0.965) < 1e-9);
  assert.ok(nwGoldPrice(100000, 'jewelry') < nwGoldPrice(100000, 'bar'));
  const g = o => ({ id: 'g', kind: 'gold', goldBaht: 2, goldForm: 'bar', goldPrice: 0, asOf: '2026-01-01', ...o });
  assert.equal(calc({ items: [g({ goldPrice: 60000 })], goldOz: 1 }).assets, 120000);
  const auto = calc({ items: [g()], goldOz: 31.1034768 }).rows[0];
  assert.equal(auto.value, 29.42); assert.equal(auto.stale, false, 'ราคาประมาณอัปเดตเอง ไม่ต้องเตือน');
  const none = calc({ items: [g()] }); assert.equal(none.assets, 0); assert.equal(none.missing.length, 1);
});
test('สุทธิ: รวมพอร์ตและรายการที่กรอก หักหนี้ และเตือนเมื่อเกิน 30 วัน', () => {
  const c = calc({ cards: [], portfolio: 1000.005, items: [{ id: '1', kind: 'pvd', value: 500, asOf: '2026-12-21' }, { id: '2', kind: 'savings', value: 0.1, asOf: '2026-12-20' }, { id: '3', kind: 'loan', value: 2000, asOf: '2027-01-20' }, { id: '4', kind: 'evil', value: 9 }] });
  assert.deepEqual([c.assets, c.debts, c.net], [1500.11, 2000, -499.89]);
  assert.deepEqual(c.rows.filter(r => r.stale).map(r => r.id), ['2']);
});
test('กราฟ: เริ่มเดือนแรกที่มีข้อมูล เดือนที่ขาดเป็น null เดือนนี้ใช้ค่าสด ไม่เกิน 12 เดือน', () => {
  const s = nwSeries([{ id: '2026-10', month: '2026-10', net: 1 }, { id: '2027-01', month: '2027-01', net: 5 }], { net: 9 }, '2027-01');
  assert.deepEqual(s.map(p => [p.month, p.d && p.d.net]), [['2026-10', 1], ['2026-11', null], ['2026-12', null], ['2027-01', 9]]);
  assert.equal(nwSeries([{ id: '2025-01', month: '2025-01' }, { id: '2026-02', month: '2026-02' }], {}, '2027-01').length, 12);
  assert.deepEqual(nwSeries([], { net: 1 }, '2027-01').length, 1);
});
