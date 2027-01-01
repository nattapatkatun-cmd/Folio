// Cashflow 90 วันและเงินสำรองฉุกเฉิน (js/cashflow.js)
const test = require('node:test');
const assert = require('node:assert/strict');
const nw = require('../js/networth.js');
Object.assign(globalThis, require('../js/bill-core.js'), nw);
const { cfCalc, cfDates, cfAverage, CF_DAYS } = require('../js/cashflow.js');
const today = '2027-01-20';
const tx = (date, amountThb, o) => ({ date, amountThb, type: 'expense', category: 'food', payMethod: 'transfer', card: '', ...o });
const onCard = (date, amount, o) => tx(date, amount, { payMethod: 'card', card: 'A', ...o });
const A = { card: 'A', stmtDay: 15, dueDay: 4 }; // รอบ 16 ธ.ค.–15 ม.ค. ครบ 4 ก.พ. · 16 ม.ค.–15 ก.พ. ครบ 4 มี.ค. · ถัดไปครบ 4 เม.ย.
const cash = (value, asOf = today) => ({ id: 's', kind: 'savings', value, asOf });
function calc({ nwItems = [cash(100000)], txs = [], cards = [], ...o } = {}) {
  const { rows } = nw.nwCalc({ items: nwItems, txs, cards, statements: {}, portfolio: 5e6, goldOz: null, today });
  return cfCalc({ today, rows, txs, cards, subs: [], dca: [], items: [], cfg: {}, ...o });
}
const ev = (c, kind) => c.events.filter(e => !kind || e.kind === kind).map(e => [e.date, e.amount]);

test('วันที่ซ้ำ: วันที่ 31 ใช้สิ้นเดือนแล้วกลับมา 31, ไม่รวมวันนี้, ข้ามปี', () => {
  assert.deepEqual(cfDates('2026-08-31', 1, '2027-01-31', '2027-04-30'), ['2027-02-28', '2027-03-31', '2027-04-30']);
  assert.deepEqual(cfDates('2027-01-20', 1, today, '2027-03-20'), ['2027-02-20', '2027-03-20']);
  assert.deepEqual(cfDates('2020-02-29', 12, today, '2028-03-01'), ['2027-02-28', '2028-02-29']);
  assert.deepEqual(cfDates('2027-02-10', 1, today, '2027-03-09'), ['2027-02-10'], 'เริ่มในอนาคตไม่ย้อนก่อนวันเริ่ม');
  assert.deepEqual([cfDates('2027-01-20', 0, today, '2027-03-01'), cfDates('2027-01-21', 0, today, '2027-03-01')], [[], ['2027-01-21']]);
});
test('บัตร: เงินออกวันครบกำหนด แต่ละบาทนับครั้งเดียว รวมผ่อนและ Subscription ที่ตัดบัตร', () => {
  const inst = ['2027-01-18', '2027-02-18', '2027-03-18'].map((d, i) => onCard(d, 1000, { installmentId: 'i', installmentNo: i + 1, installmentOf: 3 }));
  const txs = [onCard('2027-01-10', 5000), onCard('2027-01-17', 300), ...inst, tx('2027-01-19', 2000, { category: 'cc_payment', card: 'A' })];
  const subs = [{ name: 'N', active: true, startDate: '2026-12-10', cycle: 'monthly', amountThb: 400, payMethod: 'card', card: 'A' }, { name: 'X', active: false, startDate: '2026-12-10', amountThb: 9 }];
  const c = calc({ txs, cards: [A], subs });
  // ปิดแล้ว 5000−2000 · รอบนี้ 300+1000+sub 10 ก.พ. · รอบถัดไป งวด 18 ก.พ. + sub 10 มี.ค.
  assert.deepEqual(ev(c), [['2027-02-04', -3000], ['2027-03-04', -1700], ['2027-04-04', -1400]]);
  assert.deepEqual(ev(calc({ txs: [onCard('2026-12-20', 50)], cards: [{ ...A, dueDay: 18 }] })).slice(0, 1), [[today, -50]], 'เลยกำหนดและยังไม่บันทึกจ่าย = วันนี้');
});
test('บัตร: ยอดที่กรอกเองเป็นจุดเริ่ม และบัตรที่ไม่รู้วันครบกำหนดต้องบอก', () => {
  const fix = { id: 'f', kind: 'card', card: 'A', asOf: today, value: 9000 };
  assert.deepEqual(ev(calc({ nwItems: [cash(1), fix], txs: [onCard('2027-01-17', 300)], cards: [A] })), [['2027-02-04', -8700], ['2027-03-04', -300]]);
  const c = calc({ nwItems: [cash(1), fix], cards: [{ card: 'A', stmtDay: null, dueDay: null }] });
  assert.deepEqual([c.undated, c.events.length, c.fund.cardDebt], [['A'], 0, 9000]);
  const s = { name: 'N', active: true, startDate: '2027-01-25', cycle: 'yearly', amount: 10, fxToThb: 30, payMethod: 'card', card: 'Z' };
  assert.deepEqual(ev(calc({ subs: [s] })), [['2027-01-25', -300]], 'บัตรที่ไม่รู้จัก = ออกวันตัดรอบ');
});
test('รายการล่วงหน้า: บิลลงวันหน้า DCA และที่กรอกเอง · จ่ายบิลบัตรล่วงหน้าไม่นับซ้ำ', () => {
  const c = calc({
    txs: [tx('2027-02-01', 700, { installmentId: 'i' }), tx('2027-02-02', 5, { category: 'cc_payment', card: 'A' }), tx('2027-02-03', 80, { type: 'income', category: 'refund' })],
    dca: [{ name: 'DCA', amount: 1000, date: '2027-01-15' }, { name: 'DCA', amount: 1000, date: '2027-02-15' }, { name: 'DCA', amount: 1, date: '2027-04-21' }],
    items: [{ type: 'in', amount: 50000, date: '2026-12-31', repeat: 'monthly' }, { type: 'out', amount: 9000, date: '2027-03-01', repeat: 'once' }, { type: 'out', amount: 5, date: 'x', repeat: 'once' }]
  });
  assert.deepEqual(ev(c, 'dca'), [[today, -1000], ['2027-02-15', -1000]]);
  assert.deepEqual(ev(c, 'inst'), [['2027-02-01', -700]]);
  assert.deepEqual(ev(c, 'in'), [['2027-01-31', 50000], ['2027-02-03', 80], ['2027-02-28', 50000], ['2027-03-31', 50000]]);
  assert.deepEqual(ev(c, 'out'), [['2027-03-01', -9000]]);
  assert.equal(c.points.at(-1).bal, 100000 - 2000 - 700 + 150080 - 9000);
});
test('ยอดรายวัน: ต่ำสุด วันแรกที่ติดลบ ค่าใช้จ่ายทั่วไป และพอร์ตไม่ใช่เงินสด', () => {
  const c = calc({ nwItems: [cash(10000, '2027-01-12'), { id: 'f', kind: 'fixed', value: 777, asOf: today }], cfg: { spend: 3650 }, items: [{ type: 'out', amount: 9900, date: '2027-01-21', repeat: 'once' }, { type: 'in', amount: 50000, date: '2027-01-23', repeat: 'once' }] });
  assert.equal(c.start, 10000); assert.equal(c.points.length, CF_DAYS + 1);
  assert.deepEqual(c.points.slice(0, 4).map(p => p.bal), [10000, -20, -140, 49740]);
  assert.deepEqual([c.neg.date, c.min.date, c.min.bal, c.oldest], ['2027-01-21', '2027-01-22', -140, '2027-01-12']);
  const none = calc({ nwItems: [] }); assert.deepEqual([none.hasCash, none.hasIncome, none.neg], [false, false, null]);
});
test('ค่าเฉลี่ย: เฉพาะเดือนที่จบและมีรายจ่าย ผ่อน/Subscription แยกออก ลงทุนและจ่ายบิลบัตรไม่นับ', () => {
  const txs = [tx('2026-12-05', 6000), tx('2026-12-06', 2000, { category: 'shopping' }), tx('2026-12-07', 1000, { installmentId: 'i', category: 'shopping' }), tx('2026-12-08', 500, { subscriptionId: 's', category: 'entertainment' }),
    tx('2026-12-09', 9999, { category: 'invest' }), tx('2026-12-10', 9999, { category: 'cc_payment' }), tx('2026-11-05', 4000), tx('2027-01-05', 88888), tx('2026-09-30', 88888)];
  assert.deepEqual(cfAverage(txs, today, ['food']), { months: 2, everyday: 6000, inst: 500, essential: 5000, byCard: {} });
});
test('ค่าใช้จ่ายทั่วไปที่รูดบัตรออกวันครบกำหนด ไม่หักซ้อนกับบิลเก่า', () => {
  const txs = [tx('2026-12-10', 7300), onCard('2026-12-20', 29200)]; // เฉลี่ย 36,500 = วันละ 1,200 · รูดบัตร 80% = 960
  const c = calc({ txs, cards: [A] });
  assert.deepEqual(ev(c, 'card'), [['2027-02-04', -29200], ['2027-03-04', -26 * 960], ['2027-04-04', -28 * 960]]); // 21 ม.ค.–15 ก.พ. = 26 วัน, 16 ก.พ.–15 มี.ค. = 28 วัน
  assert.equal(c.points[1].bal, 100000 - 240); assert.deepEqual(c.events.map(e => e.est), [0, 24960, 26880]);
  assert.equal(calc({ txs, cards: [A], cfg: { spend: 3650 } }).points[1].bal, 100000 - 24, 'ยอดที่กรอกเองใช้สัดส่วนบัตรเดิม');
  assert.equal(calc({ txs, cards: [{ card: 'A', stmtDay: null, dueDay: null }] }).points[1].bal, 100000 - 1200, 'ไม่รู้วันครบกำหนด = หักทุกวัน');
  const back = calc({ txs: txs.concat(onCard('2027-02-20', 2000, { type: 'income', category: 'refund' })), cards: [A] });
  assert.deepEqual(ev(back, 'card')[2], ['2027-04-04', -28 * 960 + 2000], 'เงินคืนล่วงหน้าต้องหักออกจากยอดที่คาด');
});
test('เงินสำรอง: หักหนี้บัตร ฝากประจำเลือกได้ เป้า และไม่มีรายจ่าย = คำนวณไม่ได้', () => {
  const txs = [tx('2026-12-05', 8000), tx('2026-12-07', 2000, { installmentId: 'i', category: 'shopping' }), onCard('2027-01-17', 10000)];
  const nwItems = [cash(50000), { id: 'c', kind: 'cash', value: 5000, asOf: today }, { id: 'f', kind: 'fixed', value: 20000, asOf: today }];
  const f = calc({ txs, nwItems, cards: [A] }).fund;
  assert.deepEqual([f.funds, f.cardDebt, f.net, f.monthly, f.months, f.monthsEssential, f.goal, f.short], [55000, 10000, 45000, 10000, 4.5, 5.625, 60000, 15000]);
  assert.equal(calc({ txs, nwItems, cards: [A], cfg: { fixed: true, target: 3 } }).fund.months, 6.5);
  assert.equal(calc({ txs, nwItems, cards: [A], cfg: { spend: 13000 } }).fund.monthly, 15000, 'กรอกเองแทนเฉพาะค่าใช้จ่ายทั่วไป');
  assert.equal(calc({ txs, nwItems: [cash(1)], cards: [A] }).fund.months, 0, 'หนี้มากกว่าเงิน ไม่ติดลบ');
  assert.equal(calc().fund.months, null);
  const yearly = { name: 'Y', active: true, category: 'insurance', startDate: '2026-02-01', cycle: 'yearly', amountThb: 12000 };
  assert.equal(calc({ cfg: { spend: 10000 }, subs: [yearly] }).fund.monthly, 11000, 'รายปีหาร 12 ไม่ใช่หาร 3');
  assert.equal(calc({ cfg: { spend: 10000 }, subs: [{ ...yearly, startDate: '2026-08-01' }] }).fund.monthly, 11000, 'รอบรายปีอยู่นอก 90 วันก็ต้องนับ');
  const paid = calc({ txs: [tx('2026-12-05', 8000), tx('2026-12-06', 12000, { subscriptionId: 's', category: 'insurance' })], subs: [yearly] }).fund;
  assert.deepEqual([paid.monthly, paid.essential], [9000, 9000], 'เดือนที่เพิ่งตัดรายปีไม่ทำให้ค่าเฉลี่ยพุ่ง');
  const refund = [tx('2026-12-02', 5000, { installmentId: 'i' }), tx('2026-12-03', 1000), tx('2026-12-04', 2000, { type: 'income', category: 'refund' })];
  assert.equal(calc({ txs: refund, cfg: { spend: 10000 } }).fund.monthly, 15000, 'เงินคืนไม่กินงวดผ่อน');
  const sub = { name: 'N', active: true, startDate: '2027-01-25', cycle: 'monthly', amountThb: 300 };
  assert.equal(calc({ cfg: { spend: 1000 }, subs: [sub] }).fund.monthly, 1300, 'ยังไม่มีเดือนที่จบ → ใช้ Subscription ที่จะถึง');
});
