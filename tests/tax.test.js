// ลดหย่อนภาษี (js/tax.js): ลำดับและเพดานตามคู่มือ ภ.ง.ด.91
const test = require('node:test');
const assert = require('node:assert/strict');
Object.assign(globalThis, require('../js/bill-core.js'), require('../js/networth.js'));
const { taxCalc, taxOn, taxResolve, taxSuggest, taxSaving, taxFundKind, taxDefaultYear, taxYearList } = require('../js/tax.js');
const calc = (info, items = [], year = 2569) => taxCalc({ year, info, items: items.map(([kind, amount, o]) => ({ kind, amount, year, ...o })) });
const kind = (c, k) => c.kinds.find(o => o.kind === k);

test('ขั้นภาษีสะสมตรงกับตารางของกรมสรรพากร', () => {
  assert.deepEqual([0, 150000, 300000, 500000, 750000, 1000000, 2000000, 5000000, 6000000].map(taxOn), [0, 0, 7500, 27500, 65000, 115000, 365000, 1265000, 1615000]);
});
test('เงินเดือนอย่างเดียว: ค่าใช้จ่าย 50% ไม่เกิน 100,000 และส่วนตัว 60,000', () => {
  const c = calc({ income: 600000, sso: 20000, withheld: 30000 });
  assert.deepEqual([c.expense, c.sso, c.net, c.tax, c.diff], [100000, 10500, 429500, 20450, -9550]);
  assert.equal(calc({ income: 120000 }).expense, 60000);
  assert.equal(calc({ income: 600000 }).diff, null);
  assert.equal(calc({ income: 600000, withheld: 0 }).diff, 21500);
  assert.equal(calc(null).tax, 0);
});
test('PVD: 10,000 แรกเป็นลดหย่อน ส่วนเกินหักก่อนค่าใช้จ่าย ไม่เกิน 15% ของค่าจ้าง', () => {
  const c = calc({ income: 1000000, pvd: 100000 });
  assert.deepEqual([c.exempt, c.pvdFirst, c.net], [90000, 10000, 740000]);
  assert.equal(calc({ income: 1000000, pvd: 300000 }).exempt, 140000); // 15% ใช้กับทั้งก้อน: 150,000 − 10,000
  assert.deepEqual([calc({ income: 2000000, pvd: 350000 }).pvd, calc({ income: 100000, pvd: 25000 }).pvd, calc({ income: 50000, pvd: 9000 }).pvd, calc({ income: 5000000, pvd: 600000 }).pvd], [300000, 15000, 7500, 500000]);
});
test('กลุ่มเกษียณรวมกันไม่เกิน 500,000 และ RMF ไม่เกิน 30%', () => {
  const c = calc({ income: 4000000, pvd: 300000 }, [['life', 100000], ['annuity', 150000], ['rmf', 400000]]);
  assert.deepEqual([c.pvd, kind(c, 'annuity').used, kind(c, 'rmf').used, kind(c, 'rmf').over, kind(c, 'annuity').left], [300000, 150000, 50000, true, 0]);
  assert.equal(kind(calc({ income: 1000000 }, [['rmf', 400000]]), 'rmf').used, 300000);
});
test('ประกัน: ชีวิต + สุขภาพไม่เกิน 100,000 และบำนาญเติมสิทธิประกันชีวิตก่อน', () => {
  let c = calc({ income: 1000000 }, [['life', 90000], ['health', 30000]]);
  assert.deepEqual([kind(c, 'life').used, kind(c, 'health').used, kind(c, 'life').left], [90000, 10000, 0]);
  assert.equal(kind(calc({ income: 1000000 }, [['health', 30000]]), 'health').used, 25000);
  c = calc({ income: 1000000 }, [['annuity', 300000]]);
  assert.equal(kind(c, 'annuity').used, 250000); // 100,000 + 15% ของ 1,000,000
});
test('ประกันที่เหลือ: บำนาญยืมสิทธิอยู่ ต้องบอกเท่าที่ซื้อเพิ่มแล้วลดภาษีได้จริง', () => {
  const inc = { income: 2000000, pvd: 200000 }, lefts = c => ['life', 'health', 'annuity'].map(k => kind(c, k).left);
  const real = (i, k, v) => calc(inc, i.concat([[k, v]])).allow - calc(inc, i).allow;
  for (const [rmf, annuity, want] of [[300000, 100000, [0, 0, 0]], [260000, 100000, [40000, 25000, 40000]], [0, 100000, [100000, 25000, 200000]], [300000, 30000, [70000, 25000, 70000]]]) {
    const i = [['rmf', rmf], ['annuity', annuity]]; assert.deepEqual(lefts(calc(inc, i)), want);
    ['life', 'health', 'annuity'].forEach((k, n) => assert.equal(real(i, k, 999999), want[n], k + ' ซื้อเพิ่มไม่จำกัดต้องลดได้เท่าที่บอก'));
  }
});
test('Thai ESG: 300,000 ในปี 2569 และ 100,000 ในปี 2570 แยกจากกลุ่มเกษียณ', () => {
  const i = [['esg', 300000], ['rmf', 500000]], inc = { income: 3000000 };
  assert.deepEqual([kind(calc(inc, i), 'esg').used, kind(calc(inc, i), 'rmf').used], [300000, 500000]);
  assert.deepEqual([kind(calc(inc, i, 2570), 'esg').used, calc(inc, i, 2570).rules.esgHold], [100000, 8]);
  assert.equal(kind(calc({ income: 500000 }, [['esg', 300000]]), 'esg').used, 150000);
});
test('บริจาค 2 เท่าหักก่อน แล้วทั่วไปคิด 10% จากที่เหลือ', () => {
  const c = calc({ income: 660000 }, [['donate2', 10000], ['donate', 100000]]); // ก่อนบริจาค 500,000
  assert.deepEqual([c.before, c.donate2, c.donate, c.net], [500000, 20000, 48000, 432000]);
  assert.equal(calc({ income: 660000 }, [['donate2', 90000]]).donate2, 50000);
});
test('ครอบครัว และสิทธิเกินเงินได้ต้องไม่ติดลบ', () => {
  const c = calc({ income: 1000000, spouse: true, child: 1, child2: 1, parent: 2, disabled: 1 });
  assert.equal(c.familySum, 60000 + 60000 + 30000 + 60000 + 60000 + 60000);
  const z = calc({ income: 200000, spouse: true, parent: 4 }, [['donate', 5000]]);
  assert.deepEqual([z.net, z.tax, z.donate], [0, 0, 0]);
  assert.deepEqual([calc({ income: 1000000, parent: 4 }).family.parent, calc({ income: 1000000, parent: 4, spouse: true }).family.parent], [60000, 120000], 'พ่อแม่คู่สมรสนับเมื่อคู่สมรสไม่มีรายได้');
});
test('ภาษีที่ลดลงคิดข้ามขั้นได้', () => {
  const x = { year: 2569, info: { income: 1000000 }, items: [] }; // สุทธิ 840,000
  assert.equal(taxSaving(x, 'esg', 100000), 90000 * 0.2 + 10000 * 0.15);
});
test('แยกชนิดกอง: RMF, Thai ESG และไม่เสนอ SSF หรือ ESG ทั่วไป', () => {
  assert.deepEqual(['K-GTECHRMF', 'K-ESGSI-THAIESG', 'KKP THAI ESG', 'SCBNDQ(SSF)', 'K-ESG-A', 'VOO'].map(n => taxFundKind(n)), ['rmf', 'esg', 'esg', '', '', '']);
  assert.equal(taxFundKind('ABC', 'RMF'), 'rmf');
  assert.equal(taxFundKind('K-THAIESGX'), 'esg', 'Thai ESGX ซื้อใหม่ใช้วงเงิน Thai ESG');
});
test('ข้อเสนอ: รวมกองเดียวกัน เฉพาะปีนั้น ไม่เอารายการขาย อนาคต หรือที่ตัดสินแล้ว', () => {
  const t = (id, asset, dateISO, totalThb, type = 'BUY') => ({ id, asset, dateISO, totalThb, type }), b = (id, category, date, o) => ({ id, category, date, type: 'expense', amountThb: 900, ...o });
  const s = taxSuggest({ year: 2569, today: '2027-01-01', holdings: [{ ticker: 'XX', name: 'XX', taxType: 'RMF' }],
    trades: [t('1', 'A-RMF', '2026-02-01', 1000), t('2', 'A-RMF', '2026-01-01', 500), t('3', 'A-RMF', '2027-01-01', 9), t('4', 'A-RMF', '2026-03-01', 9, 'SELL'), t('5', 'XX', '2026-12-31', 7), t('6', 'B-RMF', '2026-05-05', 5), t('7', 'A-RMF', undefined, 5)],
    txs: [b('a', 'insurance', '2026-06-01'), b('b', 'donation', '2026-06-02'), b('c', 'food', '2026-06-02'), b('d', 'insurance', '2027-02-01')],
    items: [{ src: 'trade', srcId: '6', kind: 'skip' }] });
  assert.deepEqual(s.map(g => [g.name, g.kind, g.amount, g.list.map(l => l.id).join()]), [['A-RMF', 'rmf', 1500, '2,1'], ['XX', 'rmf', 7, '5'], ['ประกัน/ภาษี', '', 900, 'a'], ['บริจาค', '', 900, 'b']]);
});
test('รายการที่ยืนยันแล้วตามยอดซื้อขายล่าสุด และต้นทางที่ถูกลบไม่ถูกนับ', () => {
  const items = [{ id: 'trade_1', src: 'trade', srcId: '1', kind: 'rmf', amount: 5, year: 2569 }, { id: 'bill_a', src: 'bill', srcId: 'a', kind: 'life', amount: 800, year: 2569 }, { id: 'm', src: '', kind: 'home', amount: 10, year: 2569 }];
  const on = { trades: true, txs: true };
  const a = taxResolve(items, [{ id: '1', type: 'BUY', totalThb: 70, dateISO: '2027-01-05' }], [{ id: 'a', amountThb: 900 }], on);
  assert.deepEqual(a.map(i => [i.amount, i.year, !!i.gone]), [[70, 2570, false], [800, 2569, false], [10, 2569, false]]);
  const g = taxResolve(items, [], [], on);
  assert.deepEqual(g.map(i => !!i.gone), [true, true, false]);
  assert.equal(kind(taxCalc({ year: 2569, info: { income: 1e6 }, items: g }), 'rmf').paid, 0);
  assert.ok(taxResolve(items, [], [], { trades: false, txs: false }).every(i => !i.gone), 'ยังโหลดไม่เสร็จ ห้ามบอกว่าถูกลบ');
});
test('ปีที่เปิดให้ก่อน: ปีที่กำลังยื่นจนถึง 8 เม.ย.', () => {
  assert.deepEqual(['2027-01-01', '2027-04-08', '2027-04-09', '2026-12-31'].map(taxDefaultYear), [2569, 2569, 2570, 2569]);
  assert.deepEqual([taxYearList('2026-12-31'), taxYearList('2027-01-01')], [[2569], [2569, 2570]]);
});
