// ซ่อนยอดเงิน (แอปเฟส 3): อะไรต้องกลายเป็นจุด อะไรต้องไม่โดน
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const src = read('js/privacy.js');
const ctx = vm.createContext({});
vm.runInContext(src.slice(src.indexOf('const PV_DOTS'), src.indexOf('const pvReal')) + '\nglobalThis.mask = pvMask;', ctx);

test('ยอดเงิน จำนวนหน่วย และเลขที่มีลูกน้ำ ถูกซ่อน', () => {
  for (const [a, b] of [
    ['+฿85,000.50', '+฿••••'], ['−฿ 419', '−฿ ••••'], ['แผน ฿-28,000 · รายได้', 'แผน ฿•••• · รายได้'], ['$500', '$••••'],
    ['฿1.2M', '฿••••'], ['฿3.5 ล้าน', '฿••••'], ['USD 120 · ประมาณ', 'USD •••• · ประมาณ'], ['12.5000 หุ้น · ', '•••• หุ้น · '],
    ['10000.0000 หน่วย', '•••• หน่วย'], ['เหลือ 7204 บาท', 'เหลือ •••• บาท'], ['รวม 1,234,567', 'รวม ••••'], ['฿15,000 / ฿23,000', '฿•••• / ฿••••']
  ]) assert.equal(ctx.mask(a), b);
});
test('วันที่ เปอร์เซ็นต์ ชื่อกองทุน และดัชนี ไม่โดน', () => {
  for (const s of ['31 ธ.ค. 2569', '+10.3%', 'K-US500X-A(A)', 'S&P 500, Nasdaq', 'USD/THB, VIX', 'อีก 28 วัน · 14:00 น.', 'RSI 30 · EMA200', '⚠️ 1 รายการ', 'สำรองแล้ว 1,234 รายการ', '12,345 รายการ'])
    assert.equal(ctx.mask(s), s);
});
test('.pv-amt ซ่อนทุกตัวเลข', () => assert.equal(ctx.mask('฿5000 → 2.5', true), '฿•••• → ••••'));
test('ไม่มีที่ไหนคัดลอกข้อความจากหน้าจอไปใช้ต่อโดยไม่ผ่าน pvRead (ไม่งั้นได้จุดแทนยอด)', () => {
  // aiCacheSave(…, el.innerHTML) ปลอดภัย: อ่านในจังหวะเดียวกับที่เพิ่งเขียน ก่อนตัวเฝ้าทำงาน
  const bad = ['js/advisor.js', 'js/bill.js', 'js/portfolio.js', 'js/ai.js', 'js/rewards.js', 'js/signals.js'].flatMap(f => read(f).split('\n')
    .filter(l => /(= |\+ |push\()[\w.]*\.(innerHTML|innerText)\b(?! *[+]?= )/.test(l)).map(l => f + ': ' + l.trim().slice(0, 90)));
  assert.deepEqual(bad, []);
});
