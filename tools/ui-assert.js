// ทดสอบพฤติกรรม UI แบบออฟไลน์ (จอ 390x844, ไม่แตะ Firebase/network) — รัน: node tools/ui-assert.js  → exit 1 ถ้ามีข้อใดไม่ผ่าน
// เพิ่มเทสต์ของแต่ละเฟสต่อท้ายไฟล์นี้ (กลุ่ม "เฟส N") เพื่อกันของเก่าพังเมื่อทำเฟสถัดไป
const assert = require('node:assert/strict');
const lib = require('./ui-lib.js');
let failed = 0, passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const rect = (p, sel, i = 0) => p.evaluate(([s, i]) => { const e = document.querySelectorAll(s)[i]; if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, b: r.bottom, r: r.right }; }, [sel, i]);
const vis = (p, sel) => p.evaluate(s => { const e = document.querySelector(s); return !!e && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().height > 0; }, sel);
const overlap = (a, b) => a && b && a.x < b.r && b.x < a.r && a.y < b.b && b.y < a.b;

// ───────── เฟส 1 ─────────
test('เฟส1: หัวหน้าบิลเป็นแถวเดียว ไม่มี eyebrow', async p => {
  await p.evaluate(() => { showPage('bills'); billSetTab('list'); });
  assert.equal(await p.evaluate(() => document.querySelector('#page-bills .bill-head .page-greeting')), null);
  const t = await rect(p, '#page-bills .bill-head .page-title'), n = await rect(p, '#page-bills .bill-head .bill-month-nav');
  assert.ok(Math.abs((t.y + t.h / 2) - (n.y + n.h / 2)) < 8, 'ชื่อหน้ากับแถบเดือนต้องอยู่แถวเดียวกัน');
  assert.ok(n.r <= 390 && n.x >= 0, 'แถบเดือนต้องไม่ล้นจอ');
  const g = await rect(p, '#page-bills .bill-head .bill-icon-btn');
  assert.ok(g.r <= 390, 'ปุ่มตั้งค่าต้องไม่ล้นจอ');
});
test('เฟส1: ตัวเลือกเดือนชุดเดียวในโหมดเดือน, โหมดวัน/สัปดาห์ยังเลื่อนได้', async p => {
  await p.evaluate(() => { billSetTab('list'); billSetListMode('month'); });
  assert.equal(await vis(p, '#billRangeNav'), false);
  assert.equal(await vis(p, '#page-bills .bill-head .bill-month-nav'), true);
  await p.evaluate(() => billSetListMode('week')); assert.equal(await vis(p, '#billRangeNav'), true);
  await p.evaluate(() => billSetListMode('day')); assert.equal(await vis(p, '#billRangeNav'), true);
  await p.evaluate(() => billSetListMode('month'));
});
test('เฟส1: แถวรายการไม่มีปุ่ม ✕ และบรรทัดย่อยเรียง หมวด · ช่องทาง ก่อนเวลา ไม่มี "กรอกเอง"', async p => {
  const rows = await p.evaluate(() => [...document.querySelectorAll('#billList .bill-row')].map(r => ({ del: !!r.querySelector('.bill-del'), sub: r.querySelector('.bill-sub').textContent })));
  assert.ok(rows.length >= 8);
  rows.forEach(r => { assert.equal(r.del, false); assert.ok(!r.sub.includes('กรอกเอง')); });
  const food = rows.find(r => r.sub.includes('อาหาร') && r.sub.includes('UOB'));
  assert.ok(food && food.sub.indexOf('UOB') < food.sub.indexOf(':'), 'ช่องทาง/บัตรต้องมาก่อนเวลา: ' + (food && food.sub));
});
test('เฟส1: ปุ่มลอย ＋ ไม่ทับยอดเงิน/ปุ่มใด ๆ เมื่อเลื่อนสุดหน้า และซ่อนเมื่อมี modal', async p => {
  for (const tab of ['overview', 'list', 'cards', 'recur']) {
    await p.evaluate(t => { billSetTab(t); window.scrollTo(0, 1e6); }, tab); await p.waitForTimeout(150);
    const fab = await rect(p, '.bill-fab');
    const hits = await p.evaluate(f => [...document.querySelectorAll('#page-bills .bill-tab.on .bill-amt, #page-bills .bill-tab.on button, #page-bills .bill-tab.on a')].filter(e => { const r = e.getBoundingClientRect(); return r.height > 0 && f.x < r.right && r.x < f.r && f.y < r.bottom && r.y < f.b; }).map(e => e.textContent.trim().slice(0, 30)), fab);
    assert.deepEqual(hits, [], 'แท็บ ' + tab + ' ปุ่มลอยทับ: ' + hits.join('|'));
  }
  await p.evaluate(() => { window.scrollTo(0, 0); openModal('billAddModal'); });
  assert.equal(await vis(p, '.bill-fab'), false);
  await p.evaluate(() => closeModal('billAddModal'));
  assert.equal(await vis(p, '.bill-fab'), true);
});
test('เฟส1: ฟอร์มกรอกเอง = "เพิ่มรายการ" ไม่มี checkbox · ฟอร์มสลิปหลายใบยังมี checkbox', async p => {
  await p.evaluate(() => billOpenManual());
  assert.equal(await p.textContent('#billConfirmTitle'), 'เพิ่มรายการ');
  assert.equal(await p.locator('#billDrafts input[type=checkbox]').count(), 0);
  assert.equal(await p.locator('#billDrafts button', { hasText: 'ลบรายการนี้' }).count(), 0);
  await p.evaluate(() => billCloseConfirm());
  await p.evaluate(() => billOpenConfirm([billNewDraft({ amount: 10, source: 'upload' }), billNewDraft({ amount: 20, source: 'upload' })], ''));
  assert.match(await p.textContent('#billConfirmTitle'), /ตรวจสอบ 2 รายการ/);
  assert.equal(await p.locator('#billDrafts input[type=checkbox]').count(), 2);
  await p.evaluate(() => billCloseConfirm());
});
test('เฟส1+3: ลบจากฟอร์มแก้ไข — ลบทันที (ไม่มี confirm) ปิดฟอร์ม และมีแถบเลิกทำ', async p => {
  const count = () => p.evaluate(() => state.transactions.length);
  const n0 = await count();
  await p.evaluate(() => billEdit('x2'));
  assert.equal(await p.textContent('#billConfirmTitle'), 'แก้ไขรายการ');
  const btn = p.locator('#billDrafts button', { hasText: 'ลบรายการนี้' });
  assert.equal(await btn.count(), 1);
  assert.ok((await btn.boundingBox()).height >= 44, 'ปุ่มลบสูงอย่างน้อย 44px');
  let dialogs = 0; const on = () => { dialogs++; }; p.on('dialog', d => { on(); d.dismiss(); });
  await btn.click(); await p.waitForTimeout(250);
  p.removeAllListeners('dialog');
  assert.equal(dialogs, 0, 'ไม่ควรมี confirm');
  assert.equal(await count(), n0 - 1);
  assert.equal(await p.evaluate(() => state.transactions.some(t => t.id === 'x2')), false);
  assert.equal(await p.evaluate(() => document.getElementById('bill-confirm-modal').classList.contains('open')), false);
  assert.equal(await vis(p, '#billUndo'), true);
  await p.evaluate(() => billUndoRun());   // คืนข้อมูลให้เทสต์ถัดไป
});
test('เฟส1+3: ลบงวดผ่อนจากฟอร์ม — ยังถามลบทั้งชุด', async p => {
  await p.evaluate(() => { state.transactions.push(...[1, 2, 3].map(n => ({ id: 'inst_' + n, date: todayISO().slice(0, 7) + '-0' + (3 + n), type: 'expense', category: 'shopping', amount: 500, currency: 'THB', fxToThb: 1, amountThb: 500, merchant: 'ผ่อนทีวี', payMethod: 'cash', installmentId: 'I1', installmentNo: n, installmentOf: 3 }))); billRender(); billEdit('inst_2'); });
  const dialogs = []; p.on('dialog', d => { dialogs.push(d.message().slice(0, 12)); d.accept(); });
  await p.locator('#billDrafts button', { hasText: 'ลบรายการนี้' }).click(); await p.waitForTimeout(300);
  p.removeAllListeners('dialog');
  assert.equal(dialogs.length, 1);
  assert.equal(await p.evaluate(() => state.transactions.filter(t => t.installmentId === 'I1').length), 0);
  await p.evaluate(() => billUndoRun());
  assert.deepEqual(await p.evaluate(() => state.transactions.filter(t => t.installmentId === 'I1').map(t => t.id).sort()), ['inst_1', 'inst_2', 'inst_3']);
  await p.evaluate(() => { state.transactions = state.transactions.filter(t => t.installmentId !== 'I1'); billRender(); });
});
test('เฟส1: ตัวเลขหน้างบประมาณใช้ฟอนต์ sans เหมือนหน้าบิล', async p => {
  await p.evaluate(() => showPage('budget')); await p.waitForTimeout(200);
  const f = await p.evaluate(() => { const e = document.querySelector('#budgetMetrics .metric-value'); return e && getComputedStyle(e).fontFamily; });
  assert.ok(f && !/serif/i.test(f.replace(/sans-serif/gi, '')) && !/Serif Display/i.test(f), 'ฟอนต์ที่ได้: ' + f);
  await p.evaluate(() => showPage('bills'));
});
test('เฟส1: แถวรายการแถวแรกสูงกว่าเดิม (วัดจริงก่อนแก้ y=755 → หลังแก้ y=640; ต้อง < 700)', async p => {
  await p.evaluate(() => { showPage('bills'); billSetTab('list'); window.scrollTo(0, 0); });
  const r = await rect(p, '#billList .bill-row');
  console.log('   แถวแรกอยู่ที่ y =', Math.round(r.y));
  assert.ok(r.y < 700);
});

// ───────── เฟส 2 ─────────
const openManual = async p => { await p.evaluate(() => { showPage('bills'); billSetTab('list'); billOpenManual(); }); await p.waitForTimeout(150); };
const closeForm = p => p.evaluate(() => billCloseConfirm());
const lastTx = p => p.evaluate(() => state.transactions[state.transactions.length - 1]);
test('เฟส2: ฟอร์มกรอกเองสูงไม่เกินหนึ่งจอ ไม่ต้องเลื่อน และโฟกัสช่องยอด (แป้นตัวเลข)', async p => {
  await openManual(p);
  const m = await p.evaluate(() => { const e = document.querySelector('#bill-confirm-modal .modal'); return { sh: e.scrollHeight, ch: e.clientHeight, h: e.getBoundingClientRect().height }; });
  console.log('   ความสูงฟอร์ม =', Math.round(m.h), 'px');
  assert.ok(m.sh <= m.ch + 1, 'ต้องไม่มีแถบเลื่อนในฟอร์ม');
  assert.ok(m.h <= 844);
  assert.equal(await p.evaluate(() => document.activeElement && document.activeElement.id), 'billAmt0');
  assert.equal(await p.getAttribute('#billAmt0', 'inputmode'), 'decimal');
  const order = await p.evaluate(() => ['#billAmt0', '.bill-cat-grid', '.bill-pay-chips', '#billDrafts input[list]', '#billDrafts input[type=date]'].map(s => document.querySelector(s).getBoundingClientRect().y));
  assert.deepEqual([...order].sort((a, b) => a - b), order, 'ลำดับ ยอด → หมวด → จ่ายด้วย → ร้าน → วันที่');
  await closeForm(p);
});
test('เฟส2: บันทึกรายจ่ายเงินสดด้วยการแตะ ≤ 4 ครั้งหลังพิมพ์ยอด', async p => {
  await openManual(p); const n0 = await p.evaluate(() => state.transactions.length);
  await p.keyboard.type('123.5');
  let taps = 0;
  await p.locator('.bill-cat-tile', { hasText: 'ช้อปปิ้ง' }).click(); taps++;
  await p.locator('.bill-pay-chip', { hasText: 'เงินสด' }).click(); taps++;
  await p.locator('#billSaveBtn').click(); taps++; await p.waitForTimeout(250);
  assert.ok(taps <= 4);
  const t = await lastTx(p);
  assert.equal(await p.evaluate(() => state.transactions.length), n0 + 1);
  assert.deepEqual([t.amount, t.category, t.payMethod, t.card, t.currency, t.type], [123.5, 'shopping', 'cash', '', 'THB', 'expense']);
  assert.equal(t.date, await p.evaluate(() => todayISO()));
});
test('เฟส2: ชิปบัตร = แตะเดียวตั้ง payMethod=card + card, ชิปวันที่ "เมื่อวาน"', async p => {
  await openManual(p);
  await p.keyboard.type('500');
  await p.locator('.bill-pay-chip', { hasText: 'KBank THE PASSION' }).click();
  await p.locator('.bill-quick', { hasText: 'เมื่อวาน' }).click();
  await p.locator('#billSaveBtn').click(); await p.waitForTimeout(250);
  const t = await lastTx(p);
  assert.deepEqual([t.payMethod, t.card], ['card', 'KBank THE PASSION']);
  assert.equal(t.date, await p.evaluate(() => billIsoAdd(todayISO(), -1)));
});
test('เฟส2: ตารางหมวด = 8 หมวดที่ใช้บ่อยสุดใน 90 วัน + "ทั้งหมด" แสดงครบ', async p => {
  await p.evaluate(() => { const y = todayISO(); for (let i = 0; i < 5; i++) state.transactions.push({ id: 'ent' + i, date: y, type: 'expense', category: 'entertainment', amount: 1, currency: 'THB', amountThb: 1, merchant: 'x', payMethod: 'cash' }); state.transactions.push({ id: 'old', date: '2020-01-01', type: 'expense', category: 'health', amount: 1, currency: 'THB', amountThb: 1, merchant: 'x', payMethod: 'cash' }); });
  await openManual(p);
  const keys = await p.evaluate(() => billTopCats('expense', 'other'));
  assert.equal(keys.length, 8);
  assert.equal(keys[0], 'entertainment');                         // ใช้บ่อยสุด (5 ครั้ง) ต้องมาก่อน
  const counts = await p.evaluate(() => { const c = {}; state.transactions.filter(t => t.type === 'expense' && t.date >= billIsoAdd(todayISO(), -90)).forEach(t => c[t.category] = (c[t.category] || 0) + 1); return c; });
  assert.ok(keys.slice(1, 4).every(k => counts[k] >= 1));         // ถัดมาเป็นหมวดที่มีรายการจริง
  assert.ok(!keys.includes('health'));                            // รายการเก่านอก 90 วันไม่นับ
  assert.equal(await p.locator('.bill-cat-tile').count(), 8);
  await p.locator('#billDrafts button', { hasText: 'ทั้งหมด ▾' }).click();
  assert.equal(await p.locator('.bill-cat-tile').count(), await p.evaluate(() => BILL_CATS.expense.length));
  await closeForm(p);
  await p.evaluate(() => { state.transactions = state.transactions.filter(t => !/^(ent\d|old)$/.test(t.id)); });
});
test('เฟส2: จำร้าน — เลือกชื่อเดิมแล้วเติมหมวด/ช่องทาง/บัตรล่าสุด และไม่เติมทับที่เลือกเอง', async p => {
  await openManual(p);
  assert.ok((await p.locator('#billDrafts datalist option[value="Netflix"]').count()) === 1);
  await p.fill('#billDrafts input[list]', 'Netflix'); await p.dispatchEvent('#billDrafts input[list]', 'change');
  await p.waitForTimeout(150);
  assert.deepEqual(await p.evaluate(() => { const d = billState.drafts[0]; return [d.category, d.payMethod, d.card]; }), ['entertainment', 'card', 'UOB PRVI Miles']);
  assert.equal(await p.locator('.bill-cat-tile.on .lb').textContent(), 'บันเทิง');
  await closeForm(p);
  await openManual(p);
  await p.locator('.bill-pay-chip', { hasText: 'เงินสด' }).click();
  await p.fill('#billDrafts input[list]', 'Netflix'); await p.dispatchEvent('#billDrafts input[list]', 'change'); await p.waitForTimeout(100);
  assert.equal(await p.evaluate(() => billState.drafts[0].payMethod), 'cash');
  await closeForm(p);
});
test('เฟส2: "เพิ่มเติม" พับไว้ และเปิดเองเมื่อมีค่า (ต่างประเทศ / เลขอ้างอิง / ผ่อน)', async p => {
  const isOpen = () => p.evaluate(() => document.querySelector('#billDrafts details.bill-more').open);
  await openManual(p); assert.equal(await isOpen(), false); await closeForm(p);
  await p.evaluate(() => billOpenConfirm([billNewDraft({ amount: 100, ref: 'ABC123', source: 'upload', aiRead: true })], '')); assert.equal(await isOpen(), true); await closeForm(p);
  await p.evaluate(() => billOpenConfirm([billNewDraft({ amount: 100, currency: 'USD', fx: 35, source: 'upload' })], '')); assert.equal(await isOpen(), true); await closeForm(p);
  await openManual(p); await p.locator('summary', { hasText: 'เพิ่มเติม' }).click();
  await p.locator('#billDrafts .bill-more select').first().selectOption('inst'); await p.waitForTimeout(100);
  assert.equal(await isOpen(), true); await closeForm(p);
});
test('เฟส2: บันทึกซ้ำ — ไม่คัดลอก ref/ผ่อน/Subscription และเป็นวันนี้', async p => {
  await p.evaluate(() => { state.transactions.push({ id: 'rp1', date: '2026-01-05', type: 'expense', category: 'food', amount: 99, currency: 'THB', fxToThb: 1, amountThb: 99, merchant: 'ร้านซ้ำ', payMethod: 'card', card: 'UOB PRVI Miles', ref: 'R-999', refKey: 'R999', installmentId: 'Z', installmentNo: 2, installmentOf: 5, subscriptionId: 'sX', subscriptionNo: 4 }); billEdit('rp1'); });
  await p.locator('button', { hasText: 'บันทึกอีกครั้งวันนี้' }).click(); await p.waitForTimeout(150);
  const d = await p.evaluate(() => ({ ...billState.drafts[0], e: billState.editingId }));
  assert.equal(d.e, null);
  assert.deepEqual([d.ref, d.installmentId, d.installmentNo, d.subscriptionId, d.subscriptionNo, d.plan], ['', '', 0, '', 0, 'once']);
  assert.deepEqual([d.amount, d.merchant, d.category, d.payMethod, d.card], [99, 'ร้านซ้ำ', 'food', 'card', 'UOB PRVI Miles']);
  assert.equal(d.date, await p.evaluate(() => todayISO()));
  assert.equal(await p.textContent('#billConfirmTitle'), 'เพิ่มรายการ');
  await p.locator('#billSaveBtn').click(); await p.waitForTimeout(250);
  const t = await lastTx(p);
  assert.deepEqual([t.ref || '', t.installmentId || '', t.subscriptionId || '', t.merchant], ['', '', '', 'ร้านซ้ำ']);
  assert.equal(await p.evaluate(() => state.transactions.filter(x => x.merchant === 'ร้านซ้ำ').length), 2);
});
test('เฟส2: คำแนะนำรูดบัตร — บรรทัดเดียว แตะเพื่อดูอันดับเต็ม', async p => {
  await openManual(p);
  assert.equal(await p.locator('.rw-rec').innerText(), '');                       // ยังไม่มียอด = ไม่แสดง
  await p.keyboard.type('1000');
  await p.locator('.bill-cat-tile', { hasText: 'อาหาร' }).click();
  await p.fill('#billAmt0', '1000'); await p.dispatchEvent('#billAmt0', 'input'); await p.waitForTimeout(100);
  const h1 = (await p.locator('.rw-rec').boundingBox()).height;
  assert.ok(h1 < 50, 'บรรทัดเดียว สูง ' + h1);
  assert.match(await p.locator('.rw-rec').innerText(), /คุ้มสุด/);
  await p.locator('.rw-rec').click(); await p.waitForTimeout(100);
  const h2 = (await p.locator('.rw-rec').boundingBox()).height;
  assert.ok(h2 > h1 + 30, 'ต้องขยายเป็นอันดับเต็ม');
  await closeForm(p);
});
test('เฟส2: เส้นทางเดิมยังใช้ได้ — ผ่อน / Subscription / ต่างประเทศ+ยอดบาทจริง / เงินคืน+หมวดที่หัก / แก้ไข / หลาย draft / คำเตือนซ้ำ', async p => {
  const n0 = () => p.evaluate(() => state.transactions.length);
  // ผ่อน 3 งวด จ่ายแล้ว 1 → ลง 2 รายการ
  let a = await n0();
  await openManual(p);
  await p.evaluate(() => { const d = billState.drafts[0]; d.amount = 1000; d.merchant = 'ทีวีผ่อน'; billDraftSet(0, 'plan', 'inst', true); billDraftSet(0, 'instMonths', 3); billDraftSet(0, 'instPaid', 1); });
  await p.locator('#billSaveBtn').click(); await p.waitForTimeout(250);
  assert.equal(await n0(), a + 2);
  assert.deepEqual(await p.evaluate(() => state.transactions.filter(t => t.merchant === 'ทีวีผ่อน').map(t => t.installmentNo + '/' + t.installmentOf)), ['2/3', '3/3']);
  // Subscription
  a = await n0();
  await p.evaluate(() => billOpenManualSub());
  await p.evaluate(() => { const d = billState.drafts[0]; d.amount = 159; d.merchant = 'Spotify'; d.date = todayISO(); billDraftSet(0, 'plan', 'sub', true); });
  await p.locator('#billSaveBtn').click(); await p.waitForTimeout(300);
  assert.ok(await p.evaluate(() => state.subscriptions.some(s => s.name === 'Spotify')));
  // ต่างประเทศ + ยอดบาทจริง
  await openManual(p);
  await p.evaluate(() => { const d = billState.drafts[0]; Object.assign(d, { amount: 100, currency: 'USD', fx: 35, merchant: 'Steam', thbActual: 3600, payMethod: 'card', card: 'KBank THE PASSION', category: 'entertainment' }); billRenderDrafts(); });
  assert.equal(await p.evaluate(() => document.querySelector('#billDrafts details.bill-more').open), true);
  await p.locator('#billSaveBtn').click(); await p.waitForTimeout(250);
  const fx = await p.evaluate(() => state.transactions.find(t => t.merchant === 'Steam'));
  assert.deepEqual([fx.amount, fx.currency, fx.amountThb, fx.thbActual], [100, 'USD', 3600, true]);
  // เงินคืน + หมวดที่หัก
  await openManual(p);
  await p.locator('#billDrafts .bill-type-toggle button', { hasText: 'รายรับ' }).click();
  await p.locator('#billDrafts button', { hasText: 'ทั้งหมด ▾' }).click();
  await p.locator('.bill-cat-tile', { hasText: /เงินคืน/ }).click();
  await p.fill('#billAmt0', '50'); await p.dispatchEvent('#billAmt0', 'input');
  await p.locator('#billDrafts select', { hasText: 'อาหาร' }).first().selectOption('food');
  await p.locator('#billSaveBtn').click(); await p.waitForTimeout(250);
  const rf = await lastTx(p); assert.deepEqual([rf.type, rf.category, rf.offsetCat, rf.amount], ['income', 'refund', 'food', 50]);
  // แก้ไขรายการ
  await p.evaluate(() => billEdit('x3'));
  await p.fill('#billAmt0', '777'); await p.dispatchEvent('#billAmt0', 'input');
  await p.locator('#billSaveBtn').click(); await p.waitForTimeout(250);
  assert.equal(await p.evaluate(() => state.transactions.find(t => t.id === 'x3').amount), 777);
  // หลาย draft จากสลิป
  await p.evaluate(() => billOpenConfirm([billNewDraft({ amount: 11, source: 'upload', merchant: 'A1' }), billNewDraft({ amount: 22, source: 'upload', merchant: 'A2' })], 'ทดสอบ'));
  assert.equal(await p.locator('#billDrafts .bill-draft').count(), 2);
  await p.locator('#billDrafts input[type=checkbox]').nth(1).uncheck();
  assert.equal(await p.textContent('#billSaveBtn'), 'บันทึก 1 รายการ');
  await p.locator('#billSaveBtn').click(); await p.waitForTimeout(250);
  assert.deepEqual(await p.evaluate(() => ['A1', 'A2'].map(m => state.transactions.some(t => t.merchant === m))), [true, false]);
  // คำเตือนซ้ำ: วัน+ยอดเท่ากัน / เลขอ้างอิงซ้ำ
  await p.evaluate(() => { const t = state.transactions.find(t => t.id === 'x1'); billOpenConfirm([billNewDraft({ amount: t.amount, date: t.date, currency: 'THB', source: 'upload' })], ''); });
  assert.match(await p.locator('.bill-warn').first().innerText(), /ยอดเท่ากัน/);
  await closeForm(p);
  await p.evaluate(() => { state.transactions.push({ id: 'refx', date: '2026-02-02', type: 'expense', category: 'food', amount: 5, currency: 'THB', amountThb: 5, refKey: 'ZZ99', ref: 'ZZ99', merchant: 'q', payMethod: 'cash' }); billOpenConfirm([billNewDraft({ amount: 5, ref: 'ZZ99', date: '2026-02-02', source: 'upload' })], ''); });
  assert.match(await p.locator('.bill-warn').first().innerText(), /เลขอ้างอิงนี้บันทึกไปแล้ว/);
  await closeForm(p);
});

// ───────── เฟส 3 ─────────
const tab = (p, name) => p.evaluate(n => { showPage('bills'); billSetTab(n); window.scrollTo(0, 0); }, name);
test('เฟส3: แท็บรายการมีแค่ค้นหา + ปุ่มกรองปุ่มเดียว; ตัวกรองอยู่ในแผ่นล่าง', async p => {
  await tab(p, 'list');
  assert.equal(await vis(p, '#billFilterBtn'), true);
  assert.equal(await vis(p, '#billSearch'), true);
  for (const s of ['#billCatFilter', '#billPayFilter', '#billFilterChips', '#billListModeToggle']) assert.equal(await vis(p, s), false, s + ' ต้องซ่อนจนกว่าจะเปิดแผ่นกรอง');
  await p.click('#billFilterBtn'); await p.waitForTimeout(150);
  for (const s of ['#billCatFilter', '#billPayFilter', '#billFilterChips', '#billListModeToggle']) assert.equal(await vis(p, s), true, s);
  const m = await rect(p, '#billFilterSheet .modal'); assert.ok(Math.abs(m.b - 844) < 2, 'แผ่นต้องชิดขอบล่างจอ');
  assert.equal(await vis(p, '.bill-fab'), false);
  await p.selectOption('#billCatFilter', 'food');
  await p.click('#billFilterChips [data-f=expense]');
  await p.click('#billListModeToggle [data-m=week]');
  await p.evaluate(() => closeModal('billFilterSheet'));
  const chips = await p.locator('#billActiveFilters .bill-card-chip').allInnerTexts();
  assert.equal(chips.length, 3, chips.join('|'));
  assert.equal(await p.textContent('#billFilterBadge'), '3');
  assert.equal(await vis(p, '#billRangeNav'), true);
  // ลบชิปทีละอัน
  await p.locator('#billActiveFilters .bill-card-chip button').first().click();
  assert.equal(await p.evaluate(() => billState.listMode), 'month');
  assert.equal(await p.textContent('#billFilterBadge'), '2');
  await p.evaluate(() => billClearFilters());
  assert.deepEqual(await p.evaluate(() => [billState.catFilter, billState.payFilter, billState.filter, billState.listMode]), ['', '', 'all', 'month']);
  assert.equal(await vis(p, '#billActiveFilters'), false);
});
test('เฟส3: ค่าเริ่มต้นช่วงรายการ = เดือน และไม่จำโหมดวัน/สัปดาห์ข้ามการเปิดแอป', async p => {
  await p.evaluate(() => billSetListMode('day'));
  assert.equal(await p.evaluate(() => localStorage.getItem('folio_bill_listmode')), null);
  await p.evaluate(() => billSetListMode('month'));
});
test('เฟส3: การ์ดสรุปเต็มเฉพาะภาพรวม แท็บอื่นบรรทัดเดียว', async p => {
  await tab(p, 'overview'); const full = await rect(p, '#billMetrics');
  assert.ok(full.h > 110, 'เต็ม ' + full.h);
  for (const t of ['list', 'cards', 'recur']) {
    await tab(p, t); const c = await rect(p, '#billMetrics');
    assert.ok(c.h < 60, t + ' ย่อ ' + c.h);
    assert.match(await p.textContent('#billMetrics .bh-compact'), /เงินเหลือ.*รับ.*จ่าย/);
  }
});
test('เฟส3: ภาพรวมเรียงใหม่ (บิลถัดไป → หมวด 5 อันดับ → แนวโน้ม → เงินเหลือ↔DCA → ช่องทาง พับ → AI)', async p => {
  await tab(p, 'overview');
  assert.equal(await vis(p, '#billCashflowCard'), false, 'ไม่มี DCA/ไม่มีเดือนที่จบแล้ว ต้องซ่อน ' + JSON.stringify(await p.evaluate(() => ({ dca: dcaMonthly(), avg: billAvgSurplus(), n: state.dcaSchedules }))));
  assert.equal(await p.locator('#billCatList .bill-cat-row').count(), 5);
  await p.locator('#billCatMore').click();
  assert.ok((await p.locator('#billCatList .bill-cat-row').count()) > 5);
  await p.locator('#billCatMore').click();
  assert.equal(await p.locator('#billCatList .bill-cat-row').count(), 5);
  assert.equal(await p.evaluate(() => document.getElementById('billPayCard').open), false, 'แยกตามช่องทางจ่ายต้องพับ');
  assert.equal(await p.locator('#billPay').isVisible(), false);
  await p.evaluate(() => { window.dcaMonthly = () => 5000; billRender(); });
  assert.equal(await vis(p, '#billCashflowCard'), true);
  const ys = await p.evaluate(() => ['#billOvTiles', '#billCatList', '#billTrendTitle', '#billCashflowCard', '#billPayCard', '#billAiBtn'].map(s => Math.round(document.querySelector(s).getBoundingClientRect().y)));
  assert.deepEqual([...ys].sort((a, b) => a - b), ys, 'ลำดับ ' + ys);
  await p.evaluate(() => { delete window.dcaMonthly; billRender(); });
});
test('เฟส3: แตะจากแดชบอร์ด (billDrill) กรองถูกและยอดสรุปตรงกับตัวเลขที่แตะ', async p => {
  const ym = await p.evaluate(() => billState.month);
  const fmt = n => '฿' + Math.round(n).toLocaleString();
  const expected = await p.evaluate(ym => { const sum = f => state.transactions.filter(t => t.date.startsWith(ym) && f(t)).reduce((a, t) => a + billAmtThb(t), 0); return { food: sum(t => t.type === 'expense' && t.category === 'food') - sum(t => t.type === 'income' && t.category === 'refund' && (t.offsetCat || 'other') === 'food'), uob: sum(t => t.type === 'expense' && t.payMethod === 'card' && t.card === 'UOB PRVI Miles' && !BILL_NON_SPEND.includes(t.category)) }; }, ym);
  await p.evaluate(() => { showPage('bills'); billSetTab('overview'); billDrill('cat', 'food'); });
  assert.equal(await p.evaluate(() => billState.tab), 'list');
  assert.ok((await p.textContent('#billRangeSummary')).includes('−' + fmt(expected.food)), await p.textContent('#billRangeSummary'));
  const rows = await p.evaluate(() => [...document.querySelectorAll('#billList .bill-sub')].map(e => e.textContent));
  assert.ok(rows.length > 0 && rows.every(s => s.includes('อาหาร')));
  await p.evaluate(() => billDrill('pay', 'card:UOB PRVI Miles'));
  assert.ok((await p.textContent('#billRangeSummary')).includes('−' + fmt(expected.uob)), await p.textContent('#billRangeSummary'));
  assert.ok((await p.locator('#billActiveFilters').innerText()).includes('UOB PRVI Miles'));
  await p.evaluate(() => billClearFilters());
});
test('เฟส3: ลบแล้วเลิกทำ — คืนด้วย id เดิม (ref_… และ <subId>_<n>) และแถบหายใน 6 วินาที', async p => {
  await p.evaluate(() => { const y = todayISO(); state.transactions.push({ id: 'ref_ABC123', date: y, type: 'expense', category: 'food', amount: 80, currency: 'THB', amountThb: 80, merchant: 'สลิป', refKey: 'ABC123', ref: 'ABC123', payMethod: 'cash' }, { id: 's1_7', date: y, type: 'expense', category: 'entertainment', amount: 419, currency: 'THB', amountThb: 419, merchant: 'Netflix', subscriptionId: 's1', subscriptionNo: 7, payMethod: 'card', card: 'UOB PRVI Miles' }); billRender(); });
  for (const id of ['ref_ABC123', 's1_7']) {
    const before = await p.evaluate(id => ({ ...state.transactions.find(t => t.id === id) }), id);
    await p.evaluate(id => billDelete(id), id);
    assert.equal(await p.evaluate(id => state.transactions.some(t => t.id === id), id), false);
    assert.equal(await vis(p, '#billUndo'), true);
    await p.click('#billUndoBtn'); await p.waitForTimeout(150);
    assert.deepEqual(await p.evaluate(id => state.transactions.find(t => t.id === id), id), before);
    assert.equal(await vis(p, '#billUndo'), false);
  }
  await p.evaluate(() => billDelete('ref_ABC123')); assert.equal(await vis(p, '#billUndo'), true);
  await p.waitForTimeout(6300); assert.equal(await vis(p, '#billUndo'), false, 'ต้องซ่อนหลัง 6 วินาที');
  await p.evaluate(() => billUndoRun()); // แถบหายแล้ว เลิกทำไม่ได้
  assert.equal(await p.evaluate(() => state.transactions.some(t => t.id === 'ref_ABC123')), false);
  await p.evaluate(() => { state.transactions = state.transactions.filter(t => t.id !== 's1_7'); billRender(); });
});
test('เฟส3: โหมด Firestore (จำลอง FB) — ลบเรียก FB.del, เลิกทำเรียก FB.put ด้วย id เดิมและไม่ส่งฟิลด์ id', async p => {
  const calls = await p.evaluate(async () => {
    const log = [];
    state.transactions.push({ id: 's1_9', date: todayISO(), type: 'expense', category: 'food', amount: 5, currency: 'THB', amountThb: 5, merchant: 'FBทดสอบ', payMethod: 'cash' });
    window.FB = { del: async (c, id) => log.push(['del', c, id]), put: async (c, id, d) => log.push(['put', c, id, Object.keys(d).includes('id'), d.merchant]) };
    await billDelete('s1_9'); await billUndoRun();
    delete window.FB; state.transactions = state.transactions.filter(t => t.id !== 's1_9'); billHideUndo();
    return log;
  });
  assert.deepEqual(calls, [['del', 'transactions', 's1_9'], ['put', 'transactions', 's1_9', false, 'FBทดสอบ']]);
});
test('เฟส3: แถวแรกของแท็บรายการอยู่ในครึ่งบนของจอ 844px (y < 422)', async p => {
  await tab(p, 'list');
  const r = await rect(p, '#billList .bill-row');
  console.log('   แถวแรกอยู่ที่ y =', Math.round(r.y));
  assert.ok(r.y < 422);
});

// ───────── เฟส 4 ─────────
const go = (p, name) => p.evaluate(n => { showPage('bills'); billSetTab(n); window.scrollTo(0, 0); }, name);
test('เฟส4: มือถือ — แถบล่าง 4 ปุ่ม ไม่มีเมนูบนเลื่อนแนวนอน และไม่มีหน้าเลื่อนแนวนอน', async p => {
  assert.equal(await vis(p, '.topbar .nav'), false);
  assert.equal(await vis(p, '#bottomNav'), true);
  const btns = await p.evaluate(() => [...document.querySelectorAll('#bottomNav button')].map(b => { const r = b.getBoundingClientRect(); return { t: b.textContent.trim(), h: r.height, w: r.width }; }));
  assert.equal(btns.length, 4);
  btns.forEach(b => assert.ok(b.h >= 44, 'ปุ่ม ' + b.t + ' สูง ' + b.h));
  const nav = await rect(p, '#bottomNav'); assert.ok(Math.abs(nav.b - 844) < 1, 'แถบล่างต้องชิดขอบล่าง');
  for (const pg of ['overview', 'trading', 'benchmark', 'signals', 'bills', 'settings']) {
    await p.evaluate(x => showPage(x), pg); await p.waitForTimeout(100);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= 390 && document.body.scrollWidth <= 390), pg + ' เลื่อนแนวนอน');
  }
});
test('เฟส4: เมนูลงทุน = ซื้อขาย / Benchmark / สัญญาณ จำแท็บล่าสุด', async p => {
  await p.evaluate(() => { _lastInvest = 'trading'; showPage('overview'); });   // ค่าเริ่มต้นของ "ลงทุน" = ซื้อขาย
  await p.click('#bottomNav [data-group=invest]');
  assert.equal(await p.evaluate(() => document.getElementById('page-trading').classList.contains('active')), true);
  assert.deepEqual(await p.locator('#page-trading .invest-tabs button').allInnerTexts(), ['ซื้อขาย', '📈 Benchmark', '📡 สัญญาณ']);
  await p.locator('#page-trading .invest-tabs button', { hasText: 'Benchmark' }).click();
  assert.equal(await p.evaluate(() => document.getElementById('page-benchmark').classList.contains('active')), true);
  assert.equal(await p.evaluate(() => document.querySelector('#bottomNav [data-group=invest]').classList.contains('active')), true);
  await p.click('#bottomNav [data-group=bills]');
  assert.equal(await p.evaluate(() => document.querySelector('#bottomNav [data-group=invest]').classList.contains('active')), false);
  await p.click('#bottomNav [data-group=invest]');
  assert.equal(await p.evaluate(() => document.getElementById('page-benchmark').classList.contains('active')), true, 'ต้องกลับไปแท็บลงทุนล่าสุด');
  await p.locator('#page-benchmark .invest-tabs button', { hasText: 'สัญญาณ' }).click();
  assert.equal(await p.evaluate(() => document.getElementById('page-signals').classList.contains('active')), true);
  await p.click('#bottomNav [data-group=settings]');
  assert.equal(await p.evaluate(() => document.getElementById('page-settings').classList.contains('active')), true);
  await p.click('#bottomNav [data-group=overview]');
  assert.equal(await p.evaluate(() => document.getElementById('page-overview').classList.contains('active')), true);
});
test('เฟส4: ปุ่มลอย ＋ และแถบเลิกทำอยู่เหนือแถบล่าง', async p => {
  await go(p, 'list');
  const fab = await rect(p, '.bill-fab'), nav = await rect(p, '#bottomNav');
  assert.ok(fab.b <= nav.y, 'ปุ่มลอยต้องไม่ทับแถบล่าง fab.b=' + fab.b + ' nav.y=' + nav.y);
  await p.evaluate(() => billShowUndo('ทดสอบ', []));
  const u = await rect(p, '#billUndo');
  assert.ok(u.b <= fab.y + 1 || u.r <= fab.x, 'แถบเลิกทำต้องไม่ทับปุ่มลอย');
  assert.ok(u.b <= nav.y);
  await p.evaluate(() => billHideUndo());
  // เลื่อนสุดหน้า ไม่มีเนื้อหาถูกแถบล่างบัง
  for (const t of ['overview', 'list', 'cards', 'recur', 'budget']) {
    await go(p, t); await p.evaluate(() => window.scrollTo(0, 1e6)); await p.waitForTimeout(120);
    const last = await p.evaluate(() => { const els = [...document.querySelectorAll('#page-bills .bill-tab.on .card, #page-bills .bill-tab.on .metric')]; const e = els[els.length - 1]; return e ? e.getBoundingClientRect().bottom : 0; });
    const nv = await rect(p, '#bottomNav'); assert.ok(last <= nv.y, t + ': เนื้อหาท้ายหน้าถูกแถบล่างบัง ' + last + ' > ' + nv.y);
  }
});
test('เฟส4: หน้างบประมาณย้ายเป็นแท็บ "งบ" — ลิงก์เก่า showPage(budget) พาไปแท็บนี้', async p => {
  assert.equal(await p.evaluate(() => !!document.getElementById('page-budget')), false);
  assert.equal(await p.locator('.nav-btn[data-group=budget], #bottomNav [data-group=budget]').count(), 0);
  await p.evaluate(() => showPage('budget')); await p.waitForTimeout(150);
  assert.deepEqual(await p.evaluate(() => [document.getElementById('page-bills').classList.contains('active'), billState.tab]), [true, 'budget']);
  assert.ok((await p.locator('#budgetMetrics .metric').count()) >= 4);
  assert.equal(await vis(p, '[data-tab=budget]'), true);
  assert.equal(await vis(p, '#page-bills .bill-head .bill-month-nav'), false);
  assert.equal(await p.evaluate(() => document.querySelector('#billTabs button.on').dataset.t), 'budget');
});
test('เฟส4: ฟังก์ชันงบเดิมครบ — ตั้ง/แก้/ลบงบ, ตั้งงบจาก "ใช้จ่ายนอกงบ", เป้าออม, แก้รายได้, แตะไปดูรายการ', async p => {
  await p.evaluate(() => showPage('budget')); await p.waitForTimeout(150);
  const nb = () => p.evaluate(() => state.budgetExpenses.length);
  const n0 = await nb();
  // ตั้งงบใหม่
  await p.locator('[data-tab=budget] button', { hasText: '+ ตั้งงบ' }).first().click();
  await p.selectOption('#exp-billcat', 'transport'); await p.fill('#exp-amount', '3000');
  await p.click('#expense-modal .btn-primary'); await p.waitForTimeout(200);
  assert.equal(await nb(), n0 + 1);
  assert.ok((await p.textContent('#expenseList')).includes('฿3,000'));
  // แก้งบ
  const idx = await p.evaluate(() => state.budgetExpenses.findIndex(e => e.billCat === 'transport'));
  await p.evaluate(i => budgetOpenExpense(i), idx); await p.fill('#exp-amount', '3500'); await p.click('#expense-modal .btn-primary'); await p.waitForTimeout(150);
  assert.equal(await p.evaluate(i => state.budgetExpenses[i].amount, idx), 3500);
  // ลบงบ
  p.once('dialog', d => d.accept()); await p.evaluate(i => deleteExpense(i), idx); await p.waitForTimeout(150);
  assert.equal(await nb(), n0);
  // ตั้งงบจากรายการ "ใช้จ่ายนอกงบ"
  const out = p.locator('#expenseList >> text=+ ตั้งงบ').first();
  assert.ok(await out.count() > 0, 'ต้องมีปุ่มตั้งงบจากรายการนอกงบ');
  await out.click(); assert.equal(await p.evaluate(() => document.getElementById('expense-modal').classList.contains('open')), true);
  assert.notEqual(await p.inputValue('#exp-billcat'), 'food');   // หมวดถูกเติมจากแถวที่แตะ
  await p.evaluate(() => closeModal('expense-modal'));
  // เป้าออม
  await p.evaluate(() => { openModal('saving-modal'); }); await p.fill('#sav-name', 'ทดสอบออม'); await p.fill('#sav-target', '10000'); await p.fill('#sav-current', '2500');
  await p.click('#saving-modal .btn-primary'); await p.waitForTimeout(150);
  assert.ok((await p.textContent('#savingsList')).includes('ทดสอบออม'));
  await p.evaluate(() => deleteSaving(state.budgetSavings.length - 1)); await p.waitForTimeout(100);
  assert.ok(!(await p.textContent('#savingsList')).includes('ทดสอบออม'));
  // แก้รายได้ตามแผน
  p.once('dialog', d => d.accept('90000')); await p.evaluate(() => editIncome()); await p.waitForTimeout(150);
  assert.ok((await p.textContent('#budgetMetrics')).includes('90,000'));
  // แตะหมวดไปดูรายการจริง (budgetGoBills)
  await p.evaluate(() => budgetGoBills('cat', 'food')); await p.waitForTimeout(150);
  assert.deepEqual(await p.evaluate(() => [billState.tab, billState.catFilter]), ['list', 'food']);
  await p.evaluate(() => billClearFilters());
});
test('เฟส4: ตั้งค่าที่เดียว — เนื้อหา billSettingsModal ย้ายเข้าหน้า ⚙️ ตั้งค่า และ ⚙️ ในหน้าบิลพาไปหัวข้อนั้น', async p => {
  assert.equal(await p.evaluate(() => !!document.getElementById('billSettingsModal')), false);
  assert.equal(await p.evaluate(() => ['billOwnerNames', 'billCardChips', 'billFxFeeDefault', 'billCardNew'].every(id => document.querySelector('#page-settings #settingsBill #' + id))), true);
  await go(p, 'cards');
  await p.click('#page-bills .bill-head .bill-icon-btn'); await p.waitForTimeout(700);
  assert.equal(await p.evaluate(() => document.getElementById('page-settings').classList.contains('active')), true);
  const r = await rect(p, '#settingsBill'); assert.ok(r.y < 300 && r.y > -50, 'เลื่อนไปที่หัวข้อ y=' + r.y);
  await go(p, 'cards');
  await p.click('#page-bills [data-tab=cards] button:has-text("ตั้งค่าบัตร")'); await p.waitForTimeout(300);
  assert.equal(await p.evaluate(() => document.getElementById('page-settings').classList.contains('active')), true);
  await p.locator('#settingsBill button', { hasText: 'สิทธิ์บัตร' }).click();
  assert.equal(await p.evaluate(() => document.getElementById('billRwModal').classList.contains('open')), true);
  await p.evaluate(() => closeModal('billRwModal'));
  await p.fill('#billCardNew', 'KTC 9999'); await p.click('#settingsBill button:has-text("เพิ่มบัตร")');
  assert.ok((await p.evaluate(() => localStorage.getItem('folio_bill_cards'))).includes('KTC 9999'));
  await p.evaluate(() => localStorage.setItem('folio_bill_cards', 'UOB PRVI Miles, KBank THE PASSION, ttb absolute'));
});

// ───────── เฟส 5 ─────────
const withToday = async (p, iso, fn) => { await p.evaluate(d => { window._realToday = window.todayISO; window.todayISO = () => d; }, iso); try { return await fn(); } finally { await p.evaluate(() => { window.todayISO = window._realToday; }); } };
const mockGemini = p => p.evaluate(() => { window._calls = []; window._geminiFail = 0; window.callGemini = async req => { window._calls.push({ sys: req.systemInstruction.parts[0].text, last: req.contents[req.contents.length - 1].parts[0].text }); if (window._geminiFail-- > 0) throw new Error('boom'); return { candidates: [{ content: { parts: [{ text: 'สรุป: ตอบทดสอบ' }] } }] }; }; });
const aihIdle = p => p.waitForFunction(() => !aihBusy);
test('เฟส5: โหมดคะแนนเหลือ "คุ้มสุด" อย่างเดียว — ไม่มีปุ่มสลับ/ตัวเลือกโหมด และไม่แตะค่า folio_bill_rw_mode2', async p => {
  await p.evaluate(() => localStorage.setItem('folio_bill_rw_mode2', 'rop'));
  await go(p, 'cards');
  assert.equal(await p.evaluate(() => !!document.getElementById('billRwModeToggle')), false);
  assert.equal(await p.evaluate(() => typeof billRwSetMode), 'undefined');
  assert.equal(await p.evaluate(() => billRwMode()), 'baht');
  await p.evaluate(() => { billRwOpen(); });
  assert.equal(await p.locator('#billRwModalBody select[onchange*=billRwSetMode]').count(), 0);
  assert.equal(await p.evaluate(() => localStorage.getItem('folio_bill_rw_mode2')), 'rop', 'ค่าเดิมต้องไม่ถูกเขียนทับ');
  await p.evaluate(() => closeModal('billRwModal'));
  assert.equal(await p.evaluate(() => billSyncPayload && 1).catch(() => 1), 1);
  await p.evaluate(() => localStorage.removeItem('folio_bill_rw_mode2'));
});
test('เฟส5: แต่ละบัตรมีบรรทัดรอง = คะแนนดิบ + ไมล์ ROP ที่เทียบเท่า', async p => {
  await go(p, 'cards');
  const subs = await p.locator('#billRw details.rw-card .rw-sub2').allInnerTexts();
  assert.ok(subs.length >= 3, 'มีบัตรอย่างน้อย 3 ใบ ได้ ' + subs.length);
  assert.ok(subs.every(s => /\d/.test(s)), subs.join('|'));
  const uob = await p.evaluate(() => { const prof = billRwCards().find(x => x.card === 'UOB PRVI Miles'); return prof.ropPer; });
  assert.ok(uob > 0);
  assert.ok(subs.some(s => /ไมล์ ROP/.test(s)), 'บัตรที่มีอัตรา ROP ต้องแสดงไมล์ ROP: ' + subs.join('|'));
});
test('เฟส5: ซ่อนคำเตือน "โปรไฟล์ที่ยังไม่มีบัตร" — เตือนเฉพาะบัตรที่ยังไม่ผูกโปรไฟล์', async p => {
  await go(p, 'cards');
  assert.ok(!(await p.textContent('#billRw')).includes('โปรไฟล์ที่ยังไม่มีบัตร'));
  assert.equal(await p.locator('#billRwUnmapped').count(), 0);
  await p.evaluate(() => { localStorage.setItem('folio_bill_cards', 'UOB PRVI Miles, KBank THE PASSION, ttb absolute, MyCard 1111'); billRender(); });
  assert.equal(await p.locator('#billRwUnmapped').count(), 1);
  assert.match(await p.textContent('#billRwUnmapped'), /MyCard 1111/);
  assert.ok(!(await p.textContent('#billRw')).includes('โปรไฟล์ที่ยังไม่มีบัตร'));
  await p.evaluate(() => { localStorage.setItem('folio_bill_cards', 'UOB PRVI Miles, KBank THE PASSION, ttb absolute'); billRender(); });
});
test('เฟส5: แถบเตือนโปรหมดอายุ — ใกล้หมด (≤30 วัน) / หมดแล้ว พร้อมปุ่มไปแก้วันหมดอายุ แก้แล้วแถบหาย', async p => {
  const expectCount = d => p.evaluate(d => billRwExpiring(billRwCards(), d).length, d);
  // ไกลเกิน 30 วันจากทุกกฎ → ไม่มีแถบ (ใช้วันที่ย้อนไปไกล)
  await withToday(p, '2020-01-01', async () => { await go(p, 'cards'); assert.equal(await p.locator('#billRwExpiry').count(), 0); assert.equal(await expectCount('2020-01-01'), 0); });
  // หาวันหมดโปรที่ใกล้ที่สุดของกฎที่ใช้อยู่ แล้วทดสอบก่อนหมด 10 วัน
  const target = await p.evaluate(() => { const v = []; billRwCards().forEach(pr => pr.p.rules.forEach(r => { if (r.validTo && !pr.off[r.id]) v.push(r.validTo); })); return v.sort()[0]; });
  assert.ok(target, 'ต้องมีกฎที่มีวันหมดโปร');
  const before10 = await p.evaluate(t => billIsoAdd(t, -10), target);
  await withToday(p, before10, async () => {
    await go(p, 'cards');
    assert.equal(await p.locator('#billRwExpiry').count(), 1);
    assert.match(await p.textContent('#billRwExpiry'), /อีก 10 วัน/);
    assert.match(await p.textContent('#billRwExpiry'), /แก้วันหมดอายุ/);
  });
  const after5 = await p.evaluate(t => billIsoAdd(t, 5), target);
  await withToday(p, after5, async () => { await go(p, 'cards'); assert.match(await p.textContent('#billRwExpiry'), /หมดแล้ว/); });
  // ปุ่มไปตั้งค่าบัตร + แก้วันหมดอายุ (ไม่ต้องแก้โค้ด) → แถบหาย
  await withToday(p, after5, async () => {
    await go(p, 'cards');
    const n0 = await expectCount(after5); assert.ok(n0 >= 1);
    await p.click('#billRwExpiry button'); await p.waitForTimeout(150);
    assert.equal(await p.evaluate(() => document.getElementById('billRwModal').classList.contains('open')), true);
    const inputs = p.locator('#billRwModalBody input[type=date]');
    const idx = await inputs.evaluateAll((els, t) => els.findIndex(e => e.value === t), target);
    assert.ok(idx >= 0, 'ต้องมีช่องวันหมดเขตของกฎนี้');
    await inputs.nth(idx).evaluate(el => { el.value = '2099-12-31'; el.dispatchEvent(new Event('change')); }); await p.waitForTimeout(200);   // ช่องอยู่ใน <details> ที่พับอยู่ จึงตั้งค่าตรง ๆ
    await p.evaluate(() => closeModal('billRwModal'));
    assert.ok((await expectCount(after5)) < n0, 'กฎที่แก้วันหมดเขตต้องไม่ถูกเตือนอีก');
    assert.equal(await p.evaluate(() => { localStorage.removeItem('folio_bill_card_profiles'); billRender(); return 1; }), 1);
  });
});
test('เฟส5: AI แชตเดียว — ปุ่มลัดบัตร/บิลเปิดแชตทับหน้าเดิมพร้อมคำถามตั้งต้นและบริบทที่ถูกต้อง', async p => {
  await p.evaluate(() => { localStorage.removeItem('folio_aiHubThread'); aihThread = []; });
  await mockGemini(p);
  assert.equal(await p.evaluate(() => [typeof rwcAsk, typeof rwcRender, !!document.getElementById('rwcThread'), !!document.getElementById('rwcInput'), !!document.getElementById('billAiResult')].join()), 'undefined,undefined,false,false,false');
  // จากแท็บบัตร
  await go(p, 'cards');
  const q1 = (await p.locator('#rwcCard .rwc-chip').first().innerText()).trim();
  await p.locator('#rwcCard .rwc-chip').first().click(); await aihIdle(p); await p.waitForTimeout(100);
  assert.equal(await p.evaluate(() => document.getElementById('page-bills').classList.contains('active') && billState.tab), 'cards', 'แชตเปิดทับหน้าเดิม ไม่พากลับหน้าแรก'); assert.equal(await vis(p, '#aihCard'), true);
  let calls = await p.evaluate(() => window._calls);
  assert.equal(calls.length, 1);
  assert.ok(calls[0].sys.includes('[บัตร]') && calls[0].sys.includes('แนะนำ: <ชื่อบัตร>') && calls[0].sys.includes('ข้อมูลบัตรเครดิต/สิทธิ์'), 'บริบทบัตร');
  assert.ok(calls[0].last.includes('รูดใบไหน'));
  const bubbles = await p.locator('#aihThread .aih-bubble').allInnerTexts();
  assert.ok(bubbles.length === 2 && bubbles[1].includes('ตอบทดสอบ'), bubbles.join('|'));
  // จากแท็บภาพรวมของบิล
  await go(p, 'overview');
  await p.click('#billAiBtn'); await aihIdle(p); await p.waitForTimeout(100);
  calls = await p.evaluate(() => window._calls);
  assert.equal(calls.length, 2);
  assert.ok(calls[1].sys.includes('รายรับ-รายจ่ายจริงจากสลิป/บิล') && !calls[1].sys.includes('[บัตร]'), 'บริบทบิลต้องมี และไม่มีบริบทบัตร');
  assert.ok(calls[1].last.includes('## จุดรั่วไหล'));
  // พิมพ์ถามเอง = บริบททั่วไป
  await p.fill('#aihInput', 'ทดสอบถามเอง'); await p.click('#aihSend'); await aihIdle(p); await p.waitForTimeout(100);
  calls = await p.evaluate(() => window._calls);
  assert.equal(calls.length, 3); assert.ok(!calls[2].sys.includes('[บัตร]'));
  // error → ลองใหม่ ต้องคงบริบทบัตร
  await p.evaluate(() => { window._geminiFail = 1; });
  await go(p, 'cards'); await p.locator('#rwcCard .rwc-chip').nth(1).click(); await aihIdle(p); await p.waitForTimeout(100);
  assert.ok((await p.locator('#aihThread .aih-err').count()) === 1);
  await p.evaluate(() => aihRetry()); await aihIdle(p); await p.waitForTimeout(100);
  calls = await p.evaluate(() => window._calls);
  assert.equal(calls.length, 5); assert.ok(calls[4].sys.includes('[บัตร]'), 'ลองใหม่ต้องคงบริบทบัตร');
  // กำลังตอบอยู่ → ปุ่มลัดไม่ยิงซ้อน
  await p.evaluate(() => { aihBusy = true; });
  await go(p, 'cards'); await p.locator('#rwcCard .rwc-chip').first().click();
  assert.equal((await p.evaluate(() => window._calls)).length, 5);
  await p.evaluate(() => { aihBusy = false; localStorage.removeItem('folio_aiHubThread'); aihThread = []; });
});
test('โควตา AI: แชตไม่ค้นเว็บจนกว่าจะเปิดสวิตช์หรือกดปุ่มข่าว · ลองใหม่คงการค้น · ตัวนับในตั้งค่า', async p => {
  await p.evaluate(() => { ['folio_aiHubThread', 'folio_aih_search'].forEach(k => localStorage.removeItem(k)); aihThread = [];
    window._q = []; window._fail = 0; window.callGemini = async r => { window._q.push({ web: !!r.tools, told: r.systemInstruction.parts[0].text.includes('รอบนี้ไม่ได้ค้นเว็บ') }); if (window._fail-- > 0) throw new Error('boom'); return { candidates: [{ content: { parts: [{ text: 'สรุป: ok' }] } }] }; }; showPage('overview'); });
  await p.click('#aiTopBtn');
  const sw = p.locator('#aihSearch'), last = () => p.evaluate(() => window._q[window._q.length - 1]);
  const ask = async () => { await p.fill('#aihInput', 'ถาม'); await p.click('#aihSend'); await aihIdle(p); return last(); };
  assert.equal(await sw.isChecked(), false);
  const box = await p.locator('.aih-search').boundingBox(); assert.ok(box.height >= 44 && box.x >= 0 && box.x + box.width <= p.viewportSize().width);
  assert.deepEqual(await ask(), { web: false, told: true });
  await p.evaluate(() => { window._fail = 1; aihPreset('news'); }); await aihIdle(p); assert.deepEqual(await last(), { web: true, told: false });
  await p.evaluate(() => aihRetry()); await aihIdle(p); assert.deepEqual(await last(), { web: true, told: false });
  assert.equal((await ask()).web, false, 'ปุ่มข่าวไม่เปิดสวิตช์ค้าง');
  await p.evaluate(() => localStorage.setItem('folio_aiSearchOff', geminiDay()));
  await sw.check(); assert.equal((await ask()).web, true);
  assert.equal(await p.evaluate(() => localStorage.getItem('folio_aiSearchOff')), null, 'เปิดเอง = ลองค้นใหม่ได้');
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '-chat.png' });
  await p.evaluate(() => { aihCloseSheet(); localStorage.removeItem('folio_aiUsage'); geminiCount('gemini-3.6-flash'); geminiCount('gemini-2.5-flash'); geminiCount('gemini-2.5-flash'); showPage('settings'); document.getElementById('settingsAdvanced').open = true; });
  assert.match(await p.innerText('#aiUsage'), /วันนี้ 3 ครั้ง \(3\.6-flash 1 · 2\.5-flash 2\)/);
  if (process.env.SHOT) await p.locator('#aiUsage').locator('..').screenshot({ path: process.env.SHOT + '-set.png' });
  await p.evaluate(() => { ['folio_aiHubThread', 'folio_aih_search', 'folio_aiUsage'].forEach(k => localStorage.removeItem(k)); aihThread = []; document.getElementById('aihSearch').checked = false; });
});

// ───────── เฟส 6b ─────────
test('เฟส6b: กระทบยอดบัตร — ใส่ยอด statement แล้วเห็นส่วนต่าง + รายการต่างประเทศที่ยอดบาทยังประมาณ', async p => {
  const info = await p.evaluate(() => { window._rt = window.todayISO; window.todayISO = () => '2026-11-20';
    const prof = billRwCards().find(c => c.card === 'UOB PRVI Miles'); const cur = billRwCycle(prof.stmtDay, todayISO()); const closed = billRwCycle(prof.stmtDay, billIsoAdd(cur.start, -1));
    return { start: closed.start, end: closed.end }; });
  try {
    await p.evaluate(i => { window.todayISO = () => billIsoAdd(i.end, 1);
      const base = { type: 'expense', category: 'shopping', payMethod: 'card', card: 'UOB PRVI Miles', fxToThb: 1 };
      state.transactions.push({ ...base, id: 'st1', date: i.end, amount: 1000, currency: 'THB', amountThb: 1000, merchant: 'Lazada' },
        { ...base, id: 'st2', date: i.end, amount: 100, currency: 'USD', fxToThb: 35, amountThb: 3500, thbActual: false, merchant: 'Agoda' }); billRender(); }, info);
    await go(p, 'cards');
    const row = p.locator('.rw-stmt[data-card="UOB PRVI Miles"]');
    assert.equal(await row.count(), 1);
    // ยังไม่ใส่ยอด → ไม่มีผลเทียบ แต่เตือนรายการต่างประเทศที่ยังประมาณ
    assert.equal(await row.locator('.rw-stmt-res').count(), 0);
    assert.match(await row.locator('.rw-stmt-est').innerText(), /Agoda.*USD 100/);
    const app = await p.evaluate(i => billRwTxs('UOB PRVI Miles', i.start, i.end).reduce((a, t) => a + billAmtThb(t), 0), info);
    // statement สูงกว่าแอป 1,234
    await row.locator('input').fill(String(app + 1234)); await row.locator('input').dispatchEvent('change'); await p.waitForTimeout(150);
    let res = await p.locator('.rw-stmt[data-card="UOB PRVI Miles"] .rw-stmt-res').innerText();
    assert.match(res, /สูงกว่าแอป \+฿1,234/); assert.ok(res.includes('ยอดในแอป ฿' + Math.round(app).toLocaleString()));
    // เก็บถูกที่ (card → วันตัดรอบ) และคงอยู่หลังวาดใหม่
    assert.equal(await p.evaluate(i => JSON.parse(localStorage.getItem('folio_bill_statements'))['UOB PRVI Miles'][i.end], info), app + 1234);
    await p.evaluate(() => billRender());
    assert.equal(await p.locator('.rw-stmt[data-card="UOB PRVI Miles"] input').inputValue(), String(app + 1234));
    // statement ต่ำกว่าแอป 500
    await p.locator('.rw-stmt[data-card="UOB PRVI Miles"] input').fill(String(app - 500)); await p.locator('.rw-stmt[data-card="UOB PRVI Miles"] input').dispatchEvent('change'); await p.waitForTimeout(150);
    assert.match(await p.locator('.rw-stmt[data-card="UOB PRVI Miles"] .rw-stmt-res').innerText(), /แอปสูงกว่า statement ฿500/);
    // ตรงกัน (ต่างไม่ถึง ฿1)
    await p.locator('.rw-stmt[data-card="UOB PRVI Miles"] input').fill(String(app + 0.4)); await p.locator('.rw-stmt[data-card="UOB PRVI Miles"] input').dispatchEvent('change'); await p.waitForTimeout(150);
    assert.match(await p.locator('.rw-stmt[data-card="UOB PRVI Miles"] .rw-stmt-res').innerText(), /ตรงกับยอดในแอป/);
    // แตะ "ใส่ยอดจริง" → เปิดฟอร์มแก้ไขรายการนั้น
    await p.locator('.rw-stmt[data-card="UOB PRVI Miles"] .rw-stmt-est button').click(); await p.waitForTimeout(150);
    assert.equal(await p.evaluate(() => billState.editingId), 'st2');
    await p.evaluate(() => billCloseConfirm());
    // ใส่ยอดจริงแล้วรายการหลุดจากรายการ "ประมาณ"
    await p.evaluate(() => { const t = state.transactions.find(x => x.id === 'st2'); t.thbActual = true; billRender(); });
    assert.equal(await p.locator('.rw-stmt[data-card="UOB PRVI Miles"] .rw-stmt-est').count(), 0);
    // ล้างค่า (ช่องว่าง) → เอาออกจาก storage
    await p.locator('.rw-stmt[data-card="UOB PRVI Miles"] input').fill(''); await p.locator('.rw-stmt[data-card="UOB PRVI Miles"] input').dispatchEvent('change'); await p.waitForTimeout(150);
    assert.equal(await p.evaluate(() => localStorage.getItem('folio_bill_statements')), '{}');
  } finally { await p.evaluate(() => { window.todayISO = window._rt; state.transactions = state.transactions.filter(t => !/^st[12]$/.test(t.id)); localStorage.removeItem('folio_bill_statements'); billRender(); }); }
});

// ───────── เฟส 6c ─────────
const NOTE_WEIRD = 'มี, จุลภาค "คำพูด"\nและบรรทัดใหม่';
const csvKeys = (p, arr) => p.evaluate(a => a.map(t => [t.date, t.time || '', t.type, t.category, t.merchant || '', t.amount, t.currency, Math.round(billAmtThb(t) * 100) / 100, t.payMethod || 'unknown', t.card || '', t.ref || '', t.note || ''].join('|')).sort(), arr);
test('เฟส6c: นำเข้า CSV — ส่งออกแล้วนำเข้ากลับได้ครบทุกฟิลด์ (รวมต่างประเทศ ยอดบาท โน้ตที่มีจุลภาค/คำพูด/บรรทัดใหม่)', async p => {
  const orig = await p.evaluate(note => {
    const y = todayISO(); const mk = (o) => Object.assign({ date: y, type: 'expense', category: 'food', amount: 100, currency: 'THB', fxToThb: 1, merchant: 'ร้าน', payMethod: 'cash', card: '', time: '', ref: '', note: '' }, o);
    state.transactions = [mk({ id: 'c1', merchant: 'ข้าวมันไก่', amount: 65, note, time: '12:34' }), mk({ id: 'c2', type: 'income', category: 'salary', amount: 85000, merchant: 'บริษัท', payMethod: 'transfer' }),
      mk({ id: 'c3', category: 'travel', amount: 120, currency: 'USD', fxToThb: 34.5, amountThb: 4140, thbActual: true, merchant: 'Agoda', payMethod: 'card', card: 'UOB PRVI Miles' }),
      mk({ id: 'c4', category: 'shopping', amount: 1890.5, merchant: 'Shopee', payMethod: 'ewallet', ref: 'RF-123' }), mk({ id: 'c5', category: 'cc_payment', amount: 5000, merchant: 'จ่ายบัตร', payMethod: 'transfer', card: 'KBank THE PASSION' }),
      mk({ id: 'c6', type: 'income', category: 'refund', amount: 50, merchant: 'เพื่อนคืน', payMethod: 'transfer', offsetCat: 'food' })];
    return state.transactions.map(t => ({ ...t }));
  }, NOTE_WEIRD);
  const csv = await p.evaluate(() => billCsvText(state.transactions));
  await p.evaluate(() => { state.transactions = []; billRender(); });
  const r = await p.evaluate(c => billImportCsvText(c), csv);
  assert.deepEqual([r.shown, r.dupRef, r.beyondCap, r.skipped], [6, 0, 0, 0]);
  assert.equal(await p.textContent('#billConfirmTitle'), 'ตรวจสอบ 6 รายการก่อนบันทึก');
  assert.ok((await p.textContent('#billConfirmNote')).includes('นำเข้าจาก CSV'));
  assert.equal(await p.locator('#billDrafts input[type=checkbox]:checked').count(), 6);
  await p.click('#billSaveBtn'); await p.waitForTimeout(300);
  const got = await p.evaluate(() => state.transactions.map(t => ({ ...t })));
  assert.deepEqual(await csvKeys(p, got), await csvKeys(p, orig));
  const fx = got.find(t => t.merchant === 'Agoda'); assert.deepEqual([fx.amountThb, fx.thbActual, fx.currency], [4140, true, 'USD']);
  assert.ok(got.every(t => t.source === 'csv'));
  assert.equal(got.find(t => t.category === 'refund').offsetCat, 'other');
  await p.evaluate(() => { state.transactions = []; });
});
test('เฟส6c: ระบบกันซ้ำเดิม — เลขอ้างอิงซ้ำถูกข้าม, วัน+ยอดตรงกับของเดิมแสดงแต่ไม่ติ๊กให้, ติ๊กเองได้', async p => {
  const csv = await p.evaluate(() => {
    const y = todayISO(); const mk = (o) => Object.assign({ date: y, type: 'expense', category: 'food', amount: 100, currency: 'THB', fxToThb: 1, merchant: 'ร้าน', payMethod: 'cash' }, o);
    state.transactions = [mk({ id: 'd1', amount: 321, refKey: 'XYZ1', ref: 'XYZ1' }), mk({ id: 'd2', amount: 222 }), mk({ id: 'd3', amount: 333, merchant: 'อื่น' })];
    const c = billCsvText(state.transactions); state.transactions.push(mk({ id: 'd4', amount: 999 })); return c;   // d4 มีแต่ไม่อยู่ในไฟล์
  });
  const r = await p.evaluate(c => billImportCsvText(c), csv);
  assert.equal(r.dupRef, 1);                                   // d1 (มีเลขอ้างอิง) ถูกข้ามเงียบ ๆ
  assert.equal(r.shown, 2);                                    // d2, d3 วัน+ยอดตรงกับของเดิม → แสดงไว้
  assert.equal(await p.locator('#billDrafts input[type=checkbox]:checked').count(), 0, 'รายการที่อาจซ้ำต้องไม่ติ๊กให้');
  assert.match(await p.textContent('#billConfirmNote'), /ข้ามที่ซ้ำแน่นอน 1.*ไม่ติ๊กให้/);
  assert.equal(await p.locator('#billSaveBtn').isDisabled(), true);
  await p.evaluate(() => billCloseConfirm());
  await p.evaluate(c => billImportCsvText(c), csv);
  await p.locator('#billDrafts input[type=checkbox]').first().check();
  await p.click('#billSaveBtn'); await p.waitForTimeout(250);
  assert.equal(await p.evaluate(() => state.transactions.length), 5);   // เดิม 4 + ที่ติ๊กเอง 1
  await p.evaluate(() => { state.transactions = []; });
});
test('เฟส6c: ไฟล์ผิดรูปแบบ/ว่าง/แถวเสีย + ตัวคั่น ; และวันที่ พ.ศ. + จำกัด 100 รายการต่อครั้งแล้วนำเข้าซ้ำรับส่วนที่เหลือ', async p => {
  const toast = () => p.evaluate(() => document.getElementById('toast').textContent);
  let r = await p.evaluate(() => billImportCsvText('a,b\n1,2'));
  assert.match(r.error, /ไม่ใช่ไฟล์ที่ส่งออกจากแอปนี้/); assert.match(await toast(), /ไม่ใช่ไฟล์ที่ส่งออกจากแอปนี้/);
  assert.equal(await p.evaluate(() => document.getElementById('bill-confirm-modal').classList.contains('open')), false);
  r = await p.evaluate(() => billImportCsvText('วันที่,ประเภท,ยอด\nxx,รายจ่าย,5\n2026-01-01,รายจ่าย,0'));
  assert.equal(r.error, 'empty'); assert.match(await toast(), /ไม่พบรายการที่อ่านได้.*ข้าม 2/);
  r = await p.evaluate(() => billImportCsvText('วันที่;ประเภท;ยอด;ร้าน/ผู้รับ\n02/11/2569;รายจ่าย;1,250.75;ร้านทดสอบ'));
  assert.equal(r.shown, 1);
  assert.deepEqual(await p.evaluate(() => { const d = billState.drafts[0]; return [d.date, d.amount, d.merchant, d.category, d.source]; }), ['2026-11-02', 1250.75, 'ร้านทดสอบ', 'other', 'csv']);
  await p.evaluate(() => billCloseConfirm());
  const big = await p.evaluate(() => 'วันที่,ประเภท,หมวด,ร้าน/ผู้รับ,ยอด\n' + Array.from({ length: 130 }, (_, i) => `2026-03-${String(1 + i % 28).padStart(2, '0')},รายจ่าย,อาหาร/เครื่องดื่ม,ร้าน${i},${10 + i}`).join('\n'));
  r = await p.evaluate(c => billImportCsvText(c), big);
  assert.deepEqual([r.shown, r.beyondCap], [100, 30]);
  assert.match(await p.textContent('#billConfirmNote'), /ยังเหลืออีก 30/);
  await p.click('#billSaveBtn'); await p.waitForTimeout(600);
  assert.equal(await p.evaluate(() => state.transactions.length), 100);
  r = await p.evaluate(c => billImportCsvText(c), big);   // รอบสอง
  assert.equal(r.shown, 100);
  assert.equal(await p.locator('#billDrafts input[type=checkbox]:checked').count(), 30, 'ส่วนที่เหลือ 30 รายการติ๊กให้ ที่วัน+ยอดตรงกับของเดิมไม่ติ๊ก');
  await p.evaluate(() => { billCloseConfirm(); state.transactions = []; });
});
test('เฟส6c: ปุ่ม "นำเข้า CSV" ในตั้งค่า รับไฟล์จริงผ่าน input แล้วเปิดหน้าตรวจสอบ', async p => {
  await p.evaluate(() => showPage('settings'));
  assert.equal(await p.locator('#settingsBill button', { hasText: 'นำเข้า CSV' }).count(), 1);
  await p.setInputFiles('#billCsvInput', { name: 'folio-bills.csv', mimeType: 'text/csv', buffer: Buffer.from('﻿วันที่,เวลา,ประเภท,หมวด,ร้าน/ผู้รับ,ยอด,สกุลเงิน\n2026-05-05,08:00,รายจ่าย,อาหาร/เครื่องดื่ม,กาแฟ,60,THB\n', 'utf8') });
  await p.waitForFunction(() => document.getElementById('bill-confirm-modal').classList.contains('open'), null, { timeout: 3000 });
  assert.equal(await p.inputValue('#billAmt0'), '60');
  await p.evaluate(() => billCloseConfirm());
});

// ───────── เฟส 6d ─────────
const alertReset = p => p.evaluate(() => { state.transactions = []; state.budgetExpenses = []; state.subscriptions = []; taxState.years = [2569, 2570].map(y => ({ id: String(y), income: 1 })); localStorage.removeItem('folio_alerts_dismissed'); showPage('overview'); });
const alertTexts = p => p.locator('#alertBar .alert-item .al-txt').allInnerTexts();
const mkTx = (p, o) => p.evaluate(o => { state.transactions.push(Object.assign({ id: 'al' + state.transactions.length, date: todayISO(), type: 'expense', category: 'food', amount: 100, currency: 'THB', fxToThb: 1, amountThb: o.amount || 100, merchant: 'x', payMethod: 'cash' }, o)); renderAlerts(); }, o);
test('เฟส6d: ไม่มีเรื่องให้เตือน = ไม่แสดงแถบ', async p => { await alertReset(p); assert.equal(await vis(p, '#alertBar'), false); });
test('เฟส6d: งบหมวด — เงียบที่ 84.9% เตือนที่ 85% (เหลือง) เกินงบ (แดง) และเงินคืนที่หักหมวดทำให้กลับต่ำกว่าเกณฑ์', async p => {
  await alertReset(p);
  await p.evaluate(() => { state.budgetExpenses = [{ billCat: 'food', amount: 1000 }]; });
  await mkTx(p, { amount: 849 }); assert.equal(await vis(p, '#alertBar'), false, '84.9% ต้องเงียบ');
  await mkTx(p, { amount: 1, id: 'al_x' }); let t = await alertTexts(p);
  assert.equal(t.length, 1); assert.match(t[0], /ใกล้เต็ม.*ใช้ไป 85%.*฿850 \/ ฿1,000/);
  assert.equal(await p.locator('#alertBar .alert-item.danger').count(), 0);
  await mkTx(p, { amount: 150, id: 'al_y' }); t = await alertTexts(p);
  assert.match(t[0], /เกินงบแล้ว.*100%/); assert.equal(await p.locator('#alertBar .alert-item.danger').count(), 1);
  await p.evaluate(() => { state.transactions.push({ id: 'rf', date: todayISO(), type: 'income', category: 'refund', offsetCat: 'food', amount: 300, currency: 'THB', fxToThb: 1, amountThb: 300, merchant: 'คืน', payMethod: 'transfer' }); renderAlerts(); });
  assert.equal(await vis(p, '#alertBar'), false, 'หักเงินคืนแล้ว 700/1000 ต้องเงียบ');
  // งบหลายรายการในหมวดเดียวกันรวมกัน · เดือนอื่นไม่นับ
  await p.evaluate(() => { state.budgetExpenses = [{ billCat: 'food', amount: 500 }, { billCat: 'food', amount: 500 }]; state.transactions.push({ id: 'old', date: '2020-01-01', type: 'expense', category: 'food', amount: 99999, currency: 'THB', fxToThb: 1, amountThb: 99999, merchant: 'เก่า', payMethod: 'cash' }); renderAlerts(); });
  assert.equal(await vis(p, '#alertBar'), false);
});
test('เฟส6d: Subscription จะตัดใน 3 วัน (วันนี้/อีก N วัน) — ไกลกว่า 3 วัน/ยกเลิกแล้ว/รอบที่ลงแล้ว ไม่เตือน', async p => {
  await alertReset(p);
  const sub = (o) => p.evaluate(o => { state.subscriptions = [Object.assign({ id: 'sx', name: 'Netflix', amount: 419, amountThb: 419, active: true, cycle: 'monthly', lastNo: 0, card: 'UOB PRVI Miles' }, o)]; renderAlerts(); }, o);
  const plus = n => p.evaluate(n => billIsoAdd(todayISO(), n), n);
  await sub({ startDate: await plus(2) }); assert.match((await alertTexts(p))[0], /Netflix จะตัด ฿419 อีก 2 วัน · UOB PRVI Miles/);
  await sub({ startDate: await plus(0) }); assert.match((await alertTexts(p))[0], /วันนี้/);
  await sub({ startDate: await plus(4) }); assert.equal(await vis(p, '#alertBar'), false);
  await sub({ startDate: await plus(2), active: false }); assert.equal(await vis(p, '#alertBar'), false);
  // รอบแรกผ่านไปแล้ว (lastNo=1) → ดูรอบถัดไปอีกเดือน ไม่เตือนรอบที่ตัดไปแล้ว
  await sub({ startDate: await plus(-2), lastNo: 1 }); assert.equal(await vis(p, '#alertBar'), false);
  await sub({ startDate: await p.evaluate(() => billInstDate(billIsoAdd(todayISO(), 2), -1)), lastNo: 1 }); assert.match((await alertTexts(p))[0], /อีก 2 วัน/);
});
test('เฟส6d: บัตรครบกำหนดใน 3 วัน (เหลือง) เลยกำหนด (แดง) และหายเมื่อจ่ายบิลครบ', async p => {
  await alertReset(p);
  const cyc = await p.evaluate(() => { window._rt = window.todayISO; window.todayISO = () => '2026-11-20'; const prof = billRwCards().find(c => c.card === 'UOB PRVI Miles'); const cur = billRwCycle(prof.stmtDay, todayISO()); const closed = billRwCycle(prof.stmtDay, billIsoAdd(cur.start, -1)); return { end: closed.end, due: billRwDue(closed.end, prof.dueDay) }; });
  try {
    await p.evaluate(c => { state.transactions = [{ id: 'cc1', date: c.end, type: 'expense', category: 'shopping', amount: 4200, currency: 'THB', fxToThb: 1, amountThb: 4200, merchant: 'ห้าง', payMethod: 'card', card: 'UOB PRVI Miles' }]; }, cyc);
    const at = async d => { await p.evaluate(x => { window.todayISO = () => x; renderAlerts(); }, d); return alertTexts(p); };
    const plus = d => p.evaluate(([a, n]) => billIsoAdd(a, n), [cyc.due, d]);
    assert.equal((await at(await plus(-4))).length, 0, 'ยังเหลือ 4 วัน ต้องเงียบ');
    let t = await at(await plus(-3)); assert.match(t[0], /UOB PRVI Miles ครบกำหนดชำระอีก 3 วัน · ยอด ฿4,200/); assert.equal(await p.locator('#alertBar .alert-item.danger').count(), 0);
    t = await at(cyc.due); assert.match(t[0], /ครบกำหนดชำระวันนี้/);
    t = await at(await plus(2)); assert.match(t[0], /เลยกำหนดชำระ 2 วัน/); assert.equal(await p.locator('#alertBar .alert-item.danger').count(), 1);
    await p.evaluate(c => { state.transactions.push({ id: 'pay', date: billIsoAdd(c.end, 3), type: 'expense', category: 'cc_payment', amount: 4200, currency: 'THB', fxToThb: 1, amountThb: 4200, merchant: 'จ่ายบัตร', payMethod: 'transfer', card: 'UOB PRVI Miles' }); }, cyc);
    t = await at(await plus(-1)); assert.equal(t.length, 0, 'จ่ายครบแล้วต้องไม่เตือน');
  } finally { await p.evaluate(() => { window.todayISO = window._rt; }); }
});
test('เฟส6d: กด ✕ ซ่อนเรื่องนั้นไปจนสิ้นวัน (วันถัดไปกลับมา) · เรียงแดงก่อน · แสดงสูงสุด 5 + "และอีก N เรื่อง" · แตะแล้วไปแท็บที่เกี่ยวข้อง', async p => {
  await alertReset(p);
  await p.evaluate(() => {
    const y = todayISO(); state.budgetExpenses = ['food', 'shopping', 'transport', 'travel', 'health', 'housing'].map(k => ({ billCat: k, amount: 100 }));
    state.transactions = ['food', 'shopping', 'transport', 'travel', 'health', 'housing'].map((k, i) => ({ id: 'm' + i, date: y, type: 'expense', category: k, amount: 90 + i * 5, currency: 'THB', fxToThb: 1, amountThb: 90 + i * 5, merchant: 'x', payMethod: 'cash' }));
    state.subscriptions = [{ id: 'sx', name: 'Spotify', amount: 99, amountThb: 99, active: true, cycle: 'monthly', lastNo: 0, startDate: billIsoAdd(y, 1) }]; renderAlerts();
  });
  // 6 งบ (90..115%) + 1 sub = 7 เรื่อง → แสดง 5
  assert.equal(await p.locator('#alertBar .alert-item').count(), 5);
  assert.match(await p.textContent('#alertBar'), /และอีก 2 เรื่อง/);
  const first = await p.locator('#alertBar .alert-item').first().getAttribute('class'); assert.match(first, /danger/, 'แดง (เกินงบ) ต้องมาก่อน');
  const key = await p.locator('#alertBar .alert-item').first().getAttribute('data-key');
  await p.locator('#alertBar .alert-item').first().locator('button').click();
  assert.notEqual(await p.locator('#alertBar .alert-item').first().getAttribute('data-key'), key);
  assert.equal(await p.evaluate(k => JSON.parse(localStorage.getItem('folio_alerts_dismissed'))[k], key), await p.evaluate(() => todayISO()));
  await p.evaluate(() => renderAlerts()); assert.ok(!(await p.locator('#alertBar .alert-item').evaluateAll((els, k) => els.some(e => e.dataset.key === k), key)), 'ต้องไม่กลับมาในวันเดียวกัน');
  // ซ่อนแล้ววันถัดไปกลับมา — ใช้เรื่อง Subscription (key ผูกกับวันตัดรอบ ไม่ขึ้นกับเดือน จึงไม่เพี้ยนข้ามเดือน)
  await p.evaluate(() => { state.budgetExpenses = []; state.transactions = []; state.subscriptions = [{ id: 'sd', name: 'Disney', amount: 199, amountThb: 199, active: true, cycle: 'monthly', lastNo: 0, startDate: billIsoAdd(todayISO(), 2) }]; localStorage.removeItem('folio_alerts_dismissed'); renderAlerts(); });
  await p.locator('#alertBar .alert-item .al-x').click(); assert.equal(await vis(p, '#alertBar'), false);
  await p.evaluate(() => { window._rt = window.todayISO; const t = todayISO(); window.todayISO = () => billIsoAdd(t, 1); renderAlerts(); });
  try { assert.match((await alertTexts(p))[0] || '', /Disney จะตัด ฿199 อีก 1 วัน/); } finally { await p.evaluate(() => { window.todayISO = window._rt; renderAlerts(); }); }
  // แตะแล้วไปแท็บที่เกี่ยวข้อง
  await p.evaluate(() => { state.budgetExpenses = []; state.transactions = []; state.subscriptions = [{ id: 'sx', name: 'Spotify', amount: 99, amountThb: 99, active: true, cycle: 'monthly', lastNo: 0, startDate: billIsoAdd(todayISO(), 1) }]; renderAlerts(); });
  await p.locator('#alertBar .alert-item').first().locator('.al-txt').click();
  assert.deepEqual(await p.evaluate(() => [document.getElementById('page-bills').classList.contains('active'), billState.tab]), [true, 'recur']);
  await p.evaluate(() => { state.budgetExpenses = [{ billCat: 'food', amount: 100 }]; state.transactions = [{ id: 'z', date: todayISO(), type: 'expense', category: 'food', amount: 95, currency: 'THB', fxToThb: 1, amountThb: 95, merchant: 'x', payMethod: 'cash' }]; state.subscriptions = []; showPage('overview'); });
  await p.locator('#alertBar .alert-item').first().locator('.al-txt').click();
  assert.deepEqual(await p.evaluate(() => [document.getElementById('page-bills').classList.contains('active'), billState.tab]), [true, 'budget']);
});
test('เฟส6d: แถบอยู่บนสุดของหน้าแรก (เหนือการ์ดสรุป) และกดปุ่ม ✕ ได้ง่าย (≥44px)', async p => {
  await alertReset(p);
  await p.evaluate(() => { state.budgetExpenses = [{ billCat: 'food', amount: 100 }]; state.transactions = [{ id: 'z', date: todayISO(), type: 'expense', category: 'food', amount: 99, currency: 'THB', fxToThb: 1, amountThb: 99, merchant: 'x', payMethod: 'cash' }]; showPage('overview'); });
  const a = await rect(p, '#alertBar'), hero = await rect(p, '#page-overview .hero-grid');
  assert.ok(a.b <= hero.y + 1 && a.y < 200, 'bar y=' + a.y);
  const x = await rect(p, '#alertBar .al-x'); assert.ok(x.h >= 44 && x.w >= 44);
  await p.evaluate(() => { state.budgetExpenses = []; state.transactions = []; renderAlerts(); });
});

// ───────── แก้ติ่งดำ (toast ที่ซ่อนอยู่ต้องมองไม่เห็นจริง) ─────────
test('toast ที่ซ่อนอยู่ไม่โผล่เป็นติ่งดำเหนือแถบล่าง และแสดงได้เมื่อเรียก showToast', async p => {
  await p.evaluate(() => { showPage('bills'); document.getElementById('toast').classList.remove('show'); }); await p.waitForTimeout(500);
  assert.equal(await p.locator('#toast').isVisible(), false);
  const hidden = await p.evaluate(() => { const s = getComputedStyle(document.getElementById('toast')); return [s.visibility, s.opacity]; });
  assert.deepEqual(hidden, ['hidden', '0']);
  await p.evaluate(() => showToast('ทดสอบ')); await p.waitForTimeout(400);
  assert.equal(await p.locator('#toast').isVisible(), true);
  const t = await rect(p, '#toast'), nav = await rect(p, '#bottomNav'); assert.ok(t.b <= nav.y + 1, 'toast ต้องอยู่เหนือแถบล่าง');
  await p.evaluate(() => { document.getElementById('toast').classList.remove('show'); });
});

(async () => {
  const { b, p, errors } = await lib.open();
  for (const [name, fn] of tests) {
    try { await fn(p); passed++; console.log('PASS', name); }
    catch (e) { failed++; console.log('FAIL', name, '\n   ', String(e.message).split('\n').slice(0, 4).join('\n    ')); }
  }
  await b.close();
  // ───────── เฟส 6a: ออฟไลน์ (ใช้ window.FB ของจริงกับ Firebase SDK จำลอง) ─────────
  {
    const D = 'users/nattapat/';
    const seedTx = (id, o) => [D + 'transactions/' + id, Object.assign({ date: new Date().toISOString().slice(0, 7) + '-02', type: 'expense', category: 'food', amount: 100, currency: 'THB', fxToThb: 1, amountThb: 100, merchant: 'ร้านเดิม', payMethod: 'cash', createdAt: { seconds: 1 } }, o)];
    const docs = Object.fromEntries([seedTx('t1', {}), seedTx('t2', { amount: 250, amountThb: 250, merchant: 'อีกร้าน' })]);
    const f = await lib.open(null, '', { fake: docs });
    const fp = f.p, ctx = fp.context();
    const sub = async (name, fn) => { try { await fn(); passed++; console.log('PASS เฟส6a:', name); } catch (e) { failed++; console.log('FAIL เฟส6a:', name, '\n   ', String(e.message).split('\n').slice(0, 5).join('\n    ')); } };
    const toast = () => fp.evaluate(() => document.getElementById('toast').textContent);
    const modalClosed = id => fp.waitForFunction(i => !document.getElementById(i).classList.contains('open'), id, { timeout: 1500 });
    const goOffline = async v => { await fp.evaluate(x => { window.__fs.offline = x; }, v); await ctx.setOffline(v); await fp.waitForTimeout(100); };
    const nDocs = col => fp.evaluate(c => Object.keys(window.__fs.docs).filter(k => k.startsWith('users/nattapat/' + c + '/')).length, col);
    const saveManual = async (amount, opts) => {
      await fp.evaluate(() => { showPage('bills'); billSetTab('list'); billOpenManual(); }); await fp.waitForTimeout(120);
      await fp.keyboard.type(String(amount));
      await fp.locator('.bill-cat-tile', { hasText: 'อาหาร' }).first().click();
      await fp.locator('.bill-pay-chip', { hasText: 'เงินสด' }).click();
      if (opts && opts.ref) { await fp.locator('summary', { hasText: 'เพิ่มเติม' }).click(); await fp.locator('#billDrafts input[placeholder="ถ้ามี"]').fill(opts.ref); await fp.dispatchEvent('#billDrafts input[placeholder="ถ้ามี"]', 'change'); }
      const t0 = Date.now(); await fp.click('#billSaveBtn'); await modalClosed('bill-confirm-modal'); return Date.now() - t0;
    };
    await fp.waitForTimeout(500);
    await sub('เปิด persistent cache (หลายแท็บ) และโหลดข้อมูลผ่าน listener', async () => {
      const o = await fp.evaluate(() => window.__fs.initOpts);
      assert.equal(o.localCache.kind, 'persistent'); assert.equal(o.localCache.opts.tabManager.kind, 'multiTab');
      assert.equal(await fp.evaluate(() => !!window.FB && state.transactions.length), 2);
    });
    await sub('ออนไลน์: บันทึกรายการแล้วเอกสารขึ้น Firestore และ listener อัปเดต', async () => {
      localStorageSetup: await fp.evaluate(() => localStorage.setItem('folio_bill_cards', 'UOB PRVI Miles'));
      await saveManual(321); assert.equal(await nDocs('transactions'), 3);
      assert.equal(await fp.evaluate(() => state.transactions.some(t => t.amount === 321)), true);
    });
    await goOffline(true);
    await sub('ป้ายออฟไลน์แสดงเมื่อไม่มีเน็ต', async () => { assert.equal(await vis(fp, '#offlineBadge'), true); });
    await sub('ออฟไลน์: บันทึกแล้วปิดฟอร์มทันที (ไม่รอ server) และรายการขึ้นในเครื่อง', async () => {
      const ms = await saveManual(555); console.log('   ปิดฟอร์มภายใน', ms, 'ms');
      assert.ok(ms < 1500);
      assert.equal(await fp.evaluate(() => state.transactions.some(t => t.amount === 555)), true);
      assert.match(await toast(), /บันทึก 1 รายการ/);
      assert.equal(await fp.evaluate(() => window.__fs.log.filter(l => l.offline && l.op === 'set').length >= 1), true);
    });
    await sub('ออฟไลน์: บันทึกพร้อมเลขอ้างอิง (ต้องอ่านเอกสารเดิมตอนไม่มีเน็ต) ไม่ error และกันซ้ำได้', async () => {
      await saveManual(777, { ref: 'REF-001' });
      assert.ok(!/ไม่สำเร็จ/.test(await toast()), await toast());
      assert.equal(await fp.evaluate(() => !!window.__fs.docs['users/nattapat/transactions/ref_REF001']), true);
      // สลิปซ้ำ: ฟอร์มเตือนและยกเลิกติ๊กให้เอง (ตรวจจากข้อมูลในเครื่อง) · ชั้นกันซ้ำตอนเขียน (billPutByRef) อ่านจากข้อมูลในเครื่องก่อน จึงไม่ต้องถามเซิร์ฟเวอร์
      await fp.evaluate(() => billOpenConfirm([billNewDraft({ amount: 777, ref: 'REF-001', source: 'upload' })], ''));
      assert.match(await fp.locator('.bill-warn').first().innerText(), /เลขอ้างอิงนี้บันทึกไปแล้ว/);
      assert.equal(await fp.evaluate(() => billState.drafts[0].include), false);
      await fp.evaluate(() => billCloseConfirm());
      const r = await fp.evaluate(async () => [await billPutByRef('REF001', { amount: 777, currency: 'THB' }), await billPutByRef('REF002', { amount: 5, currency: 'THB' })]);
      assert.deepEqual(r, [false, true]);
      assert.equal(await fp.evaluate(() => Object.keys(window.__fs.docs).filter(k => k.includes('ref_REF001')).length), 1);
    });
    await sub('ออฟไลน์: แก้ไขรายการแล้วปิดฟอร์มทันที', async () => {
      await fp.evaluate(() => billEdit('t1')); await fp.fill('#billAmt0', '888'); await fp.dispatchEvent('#billAmt0', 'input');
      await fp.click('#billSaveBtn'); await modalClosed('bill-confirm-modal');
      assert.equal(await fp.evaluate(() => state.transactions.find(t => t.id === 't1').amount), 888);
    });
    await sub('ออฟไลน์: ลบแล้วเลิกทำ (คืน id เดิม)', async () => {
      await fp.evaluate(() => billEdit('t2')); await fp.locator('#billDrafts button', { hasText: 'ลบรายการนี้' }).click(); await modalClosed('bill-confirm-modal');
      assert.equal(await fp.evaluate(() => state.transactions.some(t => t.id === 't2')), false);
      await fp.click('#billUndoBtn'); await fp.waitForTimeout(150);
      assert.equal(await fp.evaluate(() => state.transactions.some(t => t.id === 't2' && t.amount === 250)), true);
    });
    await sub('ออฟไลน์: ผ่อน 3 งวด และ Subscription ปิดฟอร์มทันที', async () => {
      const n0 = await nDocs('transactions');
      await fp.evaluate(() => { billOpenManual(); const d = billState.drafts[0]; d.amount = 900; d.merchant = 'ผ่อนของ'; billDraftSet(0, 'plan', 'inst', true); billDraftSet(0, 'instMonths', 3); });
      await fp.click('#billSaveBtn'); await modalClosed('bill-confirm-modal');
      assert.equal(await nDocs('transactions'), n0 + 3);
      await fp.evaluate(() => { billOpenManualSub(); const d = billState.drafts[0]; d.amount = 99; d.merchant = 'ThaiSub'; d.date = todayISO(); billDraftSet(0, 'plan', 'sub', true); });
      await fp.click('#billSaveBtn'); await modalClosed('bill-confirm-modal');
      assert.equal(await nDocs('subscriptions'), 1);
    });
    await sub('ออฟไลน์: ตั้งงบ/เป้าออมปิด modal ทันที', async () => {
      await fp.evaluate(() => { showPage('budget'); budgetOpenExpense(); }); await fp.selectOption('#exp-billcat', 'transport'); await fp.fill('#exp-amount', '2000');
      await fp.click('#expense-modal .btn-primary'); await modalClosed('expense-modal');
      assert.equal(await nDocs('budget_expenses'), 1);
      await fp.evaluate(() => openModal('saving-modal')); await fp.fill('#sav-name', 'ออมออฟไลน์'); await fp.fill('#sav-target', '5000');
      await fp.click('#saving-modal .btn-primary'); await modalClosed('saving-modal');
      assert.equal(await nDocs('budget_savings'), 1);
    });
    await sub('ออฟไลน์: FB.get/exists ของเอกสารที่ไม่มีใน cache คืน null/false แทน throw', async () => {
      assert.deepEqual(await fp.evaluate(async () => [await FB.get('transactions', 'nope'), await FB.exists('transactions', 'nope'), await FB.exists('transactions', 't1')]), [null, false, true]);
    });
    await goOffline(false);
    await sub('กลับมาออนไลน์: ป้ายหาย', async () => { assert.equal(await vis(fp, '#offlineBadge'), false); });
    await sub('ออนไลน์ที่เซิร์ฟเวอร์ปฏิเสธการเขียน: ผู้ใช้เห็น toast แจ้งเตือน', async () => {
      await fp.evaluate(() => { window.__fs.failNext = 'permission-denied'; });
      await saveManual(42); await fp.waitForTimeout(1100);
      assert.match(await toast(), /ซิงก์ขึ้นคลาวด์ไม่สำเร็จ.*permission-denied/);
    });
    await sub('6b: statements ขึ้น settings/bill (replace ทั้งเอกสารต้องไม่ทำคีย์อื่นหาย) และโหลดกลับจาก cloud', async () => {
      await fp.evaluate(() => { localStorage.setItem('folio_bill_cards', 'UOB PRVI Miles'); window._billSettingsLoaded = true; billStatementSet('UOB PRVI Miles', '2026-10-27', '12345.5'); });
      const d = await fp.evaluate(() => window.__fs.docs['users/nattapat/settings/bill']);
      assert.deepEqual(d.statements, { 'UOB PRVI Miles': { '2026-10-27': 12345.5 } });
      assert.deepEqual(d.cards, ['UOB PRVI Miles']);
      await fp.evaluate(() => { localStorage.removeItem('folio_bill_statements'); window.__fs.docs['users/nattapat/settings/bill'].statements = { KTC: { '2026-09-01': 99 } }; window._billSettingsLoaded = false; window._billSettingsLoading = false; localStorage.removeItem('folio_bill_settings_dirty'); return billLoadSettings(); });
      assert.deepEqual(await fp.evaluate(() => JSON.parse(localStorage.getItem('folio_bill_statements'))), { KTC: { '2026-09-01': 99 } });
    });
    if (f.errors.length) { failed++; console.log('FAIL เฟส6a: มี JS error', f.errors.join(' | ')); }
    await f.b.close();
  }
  // ───────── เฟส 8: เปิดแอปออฟไลน์จาก service worker หลังโหลดครั้งแรก (เซิร์ฟเวอร์ภายในเครื่องที่ /Folio/ + SW จริง) ─────────
  {
    const http = require('http'), fsx = require('fs'), pth = require('path'), { chromium } = require('playwright');
    const root = pth.resolve(__dirname, '..');
    const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };
    const srv = http.createServer((req, res) => {
      const u = decodeURIComponent(req.url.split('?')[0]); if (!u.startsWith('/Folio/')) { res.writeHead(404); return res.end(); }
      const fp = pth.join(root, u.slice('/Folio/'.length) || 'index.html');
      if (!fp.startsWith(root) || !fsx.existsSync(fp) || fsx.statSync(fp).isDirectory()) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': mime[pth.extname(fp)] || 'application/octet-stream' }); fsx.createReadStream(fp).pipe(res);
    });
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    const base = 'http://127.0.0.1:' + srv.address().port + '/Folio/';
    const br = await chromium.launch(); const ctx = await br.newContext({ viewport: { width: 390, height: 844 } });
    const pg = await ctx.newPage();
    await pg.route('**/*', r => r.request().url().startsWith(base.slice(0, base.indexOf('/Folio/'))) ? r.continue() : r.abort());
    const errs = []; pg.on('pageerror', e => errs.push(e.message));
    try {
      await pg.goto(base); await pg.evaluate(() => navigator.serviceWorker.ready);
      await pg.waitForFunction(async () => { const ks = await caches.keys(); const k = ks.find(x => /^folio-v\d+$/.test(x)); return !!k && (await (await caches.open(k)).keys()).length >= 10; }, null, { timeout: 15000 });
      await ctx.setOffline(true);
      await pg.reload({ waitUntil: 'load' }); await pg.waitForTimeout(800);
      const probe = await pg.evaluate(() => ({
        fns: ['billTotals', 'renderHoldings', 'callGemini', 'billRwRender', 'billRender', 'sgOnShowSignals', 'aihAsk'].map(n => typeof window[n]),
        css: getComputedStyle(document.querySelector('.topbar')).position, st: typeof state, pages: document.querySelectorAll('.page').length, online: navigator.onLine }));
      assert.equal(probe.online, false);
      assert.deepEqual(probe.fns, Array(7).fill('function'));
      assert.equal(probe.css, 'sticky'); assert.equal(probe.st, 'object'); assert.ok(probe.pages >= 5);
      // เปิดหน้าบิลและทำงานได้ตามปกติ (ข้อมูลในเครื่อง)
      await pg.evaluate(() => { showPage('bills'); billSetTab('overview'); }); await pg.waitForTimeout(200);
      assert.equal(await pg.evaluate(() => document.getElementById('page-bills').classList.contains('active')), true);
      const jsErr = errs.filter(e => !/module|import|fetch|Firebase|firebase/i.test(e));
      assert.deepEqual(jsErr, [], 'JS error ตอนออฟไลน์');
      passed++; console.log('PASS เฟส8: ออฟไลน์หลังโหลดครั้งแรก — ไฟล์ css/js ทั้ง 8 ไฟล์โหลดจาก service worker cache แอปเปิดและใช้งานได้');
    } catch (e) { failed++; console.log('FAIL เฟส8: ออฟไลน์', String(e.message).split('\n').slice(0, 5).join('\n    '), errs.slice(0, 3)); }
    await br.close(); srv.close();
  }
  // อันดับบัตรต้องตรงกับโหมด "คุ้มสุด" เดิม (ไฟล์อ้างอิงถ่ายจากโค้ดก่อนเฟส 5) แม้ผู้ใช้เคยตั้งโหมดอื่นไว้
  {
    const f = await lib.open();
    try {
      const want = JSON.parse(require('fs').readFileSync(require('path').resolve(__dirname, '..', 'tests', 'fixtures', 'rw-rank.json'), 'utf8'));
      for (const stored of [null, 'baht', 'rop', 'raw']) {
        await f.p.evaluate(m => { m ? localStorage.setItem('folio_bill_rw_mode2', m) : localStorage.removeItem('folio_bill_rw_mode2'); }, stored);
        const got = await require('./rw-snapshot.js').snapshot(f.p);
        assert.deepEqual(got, want, 'อันดับ/คะแนนบัตรเปลี่ยนไปเมื่อค่าโหมดเดิมที่เก็บไว้ = ' + stored);
      }
      passed++; console.log('PASS เฟส5: อันดับและคะแนนบัตร (13 กรณี × ทุกบัตร) ตรงกับโหมด "คุ้มสุด" เดิมทุกตัวเลข แม้ค่าโหมดเดิมที่เก็บไว้เป็น baht/rop/raw');
    } catch (e) { failed++; console.log('FAIL เฟส5: อันดับบัตรต่างจากเดิม', String(e.message).split('\n').slice(0, 6).join('\n    ')); }
    await f.b.close();
  }
  // จอกว้าง: แถบบนจัดกลุ่มเดียวกัน ไม่มีแถบล่าง
  {
    const d = await lib.open({ width: 1280, height: 800 });
    try {
      assert.equal(await vis(d.p, '.topbar .nav'), true);
      assert.deepEqual(await d.p.locator('.topbar .nav-btn').allInnerTexts(), ['ภาพรวม', '📈 ลงทุน', '🧾 บิล', '⚙️ ตั้งค่า']);
      assert.equal(await vis(d.p, '#bottomNav'), false);
      await d.p.click('.topbar .nav-btn[data-group=invest]');
      assert.equal(await d.p.evaluate(() => document.getElementById('page-trading').classList.contains('active')), true);
      passed++; console.log('PASS เฟส4: จอกว้าง — แถบบน 4 กลุ่ม ไม่มีแถบล่าง');
    } catch (e) { failed++; console.log('FAIL เฟส4: จอกว้าง', e.message.split('\n')[0]); }
    await d.b.close();
  }
  // Share Target: ?share-target=1 ต้องเปิดหน้าบิล
  {
    const s = await lib.open(null, '?share-target=1');
    try {
      await s.p.waitForTimeout(800);
      assert.equal(await s.p.evaluate(() => document.getElementById('page-bills').classList.contains('active')), true);
      passed++; console.log('PASS เฟส4: Share Target (?share-target=1) เปิดหน้าบิล');
    } catch (e) { failed++; console.log('FAIL เฟส4: Share Target', e.message.split('\n')[0]); }
    await s.b.close();
  }
  // ลิงก์จากแอป Android (#go=...) ทั้งตอนเปิดใหม่และตอนแอปเปิดค้างอยู่
  {
    const s = await lib.open(null, '#go=bill-add');
    const on = id => s.p.evaluate(i => document.getElementById(i).classList.contains('active'), id);
    try {
      assert.equal(await on('page-bills'), true);
      assert.equal(await s.p.evaluate(() => document.getElementById('billAddModal').classList.contains('open')), true);
      assert.equal(await s.p.evaluate(() => location.hash), '');
      await s.p.evaluate(() => { closeModal('billAddModal'); state.dcaSchedules = [{ id: 'd1', ticker: 'VOO', amount: 5000, freq: 'รายเดือน', nextISO: todayISO() }]; renderDCA(); location.hash = '#go=dca'; });
      await s.p.waitForTimeout(400);
      assert.equal(await on('page-overview'), true);
      assert.equal(await s.p.evaluate(() => { const r = document.getElementById('dcaPlanList').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }), true);
      await s.p.evaluate(() => { showPage('bills'); location.hash = '#go=constructor'; }); await s.p.waitForTimeout(200);
      assert.equal(await on('page-bills'), true);
      passed++; console.log('PASS แอป Android: ลิงก์ #go= เปิดเพิ่มบิล/แผน DCA และไม่สนชื่อที่ไม่รู้จัก');
    } catch (e) { failed++; console.log('FAIL แอป Android: ลิงก์ #go=', e.message.split('\n')[0]); }
    errors.push(...s.errors);
    await s.b.close();
  }
  // แอปเฟส 5: ยอดบัตรที่แอป Android อ่านไปเตือน
  {
    const s = await lib.open(null, '', { fake: true });
    try {
      const r = await s.p.evaluate(async () => {
        const wait = () => new Promise(r => setTimeout(r, 1300)), P = 'users/nattapat/settings/due';
        const writes = () => window.__fs.log.filter(l => l.path === P).length;
        for (let i = 0; i < 40 && !(window._billSettingsLoaded && window._billTxLoaded); i++) await new Promise(r => setTimeout(r, 100));
        localStorage.setItem('folio_bill_cards', 'KTC X');
        localStorage.setItem('folio_bill_card_profiles', JSON.stringify({ 'KTC X': { preset: 'jcb', stmtDay: 20, dueDay: 5 } }));
        const tx = (id, date, amount, o) => ({ id, date, type: 'expense', category: 'food', amount, currency: 'THB', fxToThb: 1, payMethod: 'card', card: 'KTC X', ...o });
        state.transactions = [tx('a', '2026-12-10', 1000), tx('b', '2026-12-25', 200), tx('c', '2027-01-25', 30), tx('d', '2026-12-22', 400, { category: 'cc_payment', payMethod: 'transfer' })];
        const at = d => JSON.parse(JSON.stringify(billDueList(d)));
        const out = { list: at('2026-12-31'), later: at('2027-01-06') };
        state.transactions.push(tx('e', '2027-01-02', 600, { category: 'cc_payment', payMethod: 'transfer' }));
        out.paid = at('2027-01-03');
        await wait(); const n = writes();
        billOnData(); billOnData(); await wait(); out.first = writes() - n; out.doc = window.__fs.docs[P].cards; out.now = at(todayISO());
        billOnData(); await wait(); out.same = writes() - n;
        location.hash = '#go=cards'; await new Promise(r => setTimeout(r, 200)); out.tab = billState.tab;
        return out;
      });
      assert.deepEqual(r.list, [{ card: 'KTC X', end: '2026-12-20', due: '2027-01-05', left: 600 }, { card: 'KTC X', end: '2027-01-20', due: '2027-02-05', left: 200 }, { card: 'KTC X', end: '2027-02-20', due: '2027-03-05', left: 30 }]);
      assert.deepEqual(r.later.map(x => x.due), ['2027-02-05', '2027-03-05']);
      assert.deepEqual(r.paid.map(x => x.due), ['2027-02-05', '2027-03-05']);
      assert.ok(r.first <= 1); assert.deepEqual(r.doc, r.now); assert.equal(r.same, r.first, 'ยอดเท่าเดิมต้องไม่เขียนซ้ำ'); assert.equal(r.tab, 'cards');
      passed++; console.log('PASS แอปเฟส 5: ยอดบัตร 3 รอบสำหรับการเตือน หักที่จ่ายแล้ว และเขียนเฉพาะเมื่อเปลี่ยน');
    } catch (e) { failed++; console.log('FAIL แอปเฟส 5', e.message.split('\n').slice(0, 12).join(' ')); }
    errors.push(...s.errors); await s.b.close();
  }
  // แอปเฟส 1: การ์ดล็อกข้อมูล — ต้องไม่ออกรหัสจนกว่า Firestore จะล็อกจริง และผลตรวจต้องตรงกับที่เซิร์ฟเวอร์ตอบ
  {
    const s = await lib.open(null, '', { fake: true });
    const txt = id => s.p.locator('#' + id).textContent();
    let fs = 200, locked = false, sheetKey = '';
    const cors = { 'access-control-allow-origin': '*' };
    await s.p.route('https://firestore.googleapis.com/**', r => r.fulfill({ status: fs, headers: cors, contentType: 'application/json', body: '{}' }));
    await s.p.route('https://script.google.com/**', r => {
      const ok = !locked || new URL(r.request().url()).searchParams.get('token') === sheetKey;
      r.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(ok ? { holdings: [], inputs: {} } : { ok: false, error: 'unauthorized' }) });
    });
    try {
      await s.p.evaluate(() => { window.__clip = []; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async t => { window.__clip.push(t); } } }); });
      const rules = await txt('secRules');
      assert.ok(rules.includes("request.auth.uid == 'test-uid'") && !rules.includes('if true'));
      await s.p.evaluate(() => secCheckFirestore()); assert.match(await txt('secFsOut'), /ยังไม่ล็อก/);
      await s.p.evaluate(() => secCopySheetScript()); assert.match(await txt('secSheetOut'), /ข้อ 1/);
      assert.equal(await s.p.evaluate(() => window.__clip.length), 0);
      fs = 500; await s.p.evaluate(() => secCheckFirestore()); assert.match(await txt('secFsOut'), /ตรวจไม่ได้/);
      fs = 403; await s.p.evaluate(() => secCheckFirestore()); assert.match(await txt('secFsOut'), /^✅/);
      await s.p.evaluate(() => { window.confirm = () => false; return secCopySheetScript(); }); // ยังไม่ยืนยัน rules → ไม่สร้างรหัส
      assert.equal(await s.p.evaluate(async () => (await FB.get('settings', 'urls'))?.SHEET_KEY), undefined);
      const key = () => s.p.evaluate(() => localStorage.getItem('folio_SHEET_KEY'));
      await s.p.evaluate(() => { window.confirm = () => true; window.__fs.failNext = 'permission-denied'; return secCopySheetScript(); }); // เซิร์ฟเวอร์ไม่รับ → ไม่คัดลอก
      assert.match(await txt('secSheetOut'), /ทำไม่สำเร็จ/);
      assert.equal(await s.p.evaluate(() => window.__clip.length), 0); assert.equal(await key(), null);
      assert.match(await s.p.evaluate(async () => { window.__fs.offline = true; try { await FB.setDocAcked('settings', 'urls', {}, 50); } catch (e) { return e.message; } finally { window.__fs.offline = false; } }), /ยังไม่ยืนยัน/);
      await s.p.evaluate(() => secCopySheetScript());
      sheetKey = await s.p.evaluate(async () => (await FB.get('settings', 'urls')).SHEET_KEY);
      assert.match(sheetKey, /^[0-9a-f]{48}$/);
      assert.ok((await s.p.evaluate(() => window.__clip[0])) === "const API_TOKEN = '" + sheetKey + "';\nconst ENFORCE_TOKEN = true;"); // แค่ 2 บรรทัด ไม่ใช่สคริปต์ทั้งไฟล์
      await s.p.evaluate(() => secCopySheetScript(true)); assert.ok((await s.p.evaluate(() => window.__clip.pop())).includes("FOLIO_KEY_ = '" + sheetKey + "'"));
      await s.p.evaluate(() => secCopySheetScript());
      assert.equal(await s.p.evaluate(async () => (await FB.get('settings', 'urls')).SHEET_KEY), sheetKey); // กดซ้ำได้รหัสเดิม
      await s.p.evaluate(() => saveSettings());
      assert.equal(await s.p.evaluate(async () => (await FB.get('settings', 'urls')).SHEET_KEY), sheetKey); // บันทึกตั้งค่าไม่ลบรหัส
      await s.p.evaluate(() => secCheckSheet()); assert.match(await txt('secSheetOut'), /ยังไม่ล็อก/);
      locked = true; await s.p.evaluate(() => secCheckSheet()); assert.match(await txt('secSheetOut'), /^✅/);
      // Sheet ปฏิเสธ → ไม่แตะพอร์ต และไม่บอกว่าสำรองบิลแล้ว
      sheetKey = 'other';
      const r = await s.p.evaluate(async () => {
        const said = [], keep = [window.showToast, window.applySheetData]; let applied = 0;
        window.showToast = m => said.push(m); window.applySheetData = () => { applied++; return { updated: 0 }; };
        await p17SyncSheet(); await fetchFromNavSheet(true);
        state.transactions = [{ id: 'a', date: todayISO(), type: 'expense', category: 'food', amount: 1, currency: 'THB', fxToThb: 1, amountThb: 1 }];
        const from = said.length; await billBackupSheet();
        [window.showToast, window.applySheetData] = keep;
        return { applied, bill: said.slice(from).join('|') };
      });
      assert.equal(r.applied, 0); assert.match(r.bill, /รหัสไม่ตรง/); assert.ok(!/ส่งแล้ว|✅/.test(r.bill));
      await s.p.evaluate(async () => { const g = FB.getAll; FB.getAll = async () => { throw new Error('permission-denied'); }; await secCheckFirestore(); FB.getAll = g; });
      assert.match(await txt('secFsOut'), /UID ใน rules ไม่ตรง/);
      await s.p.evaluate(() => { showPage('settings'); document.getElementById('settingsAdvanced').open = true; }); await s.p.locator('#secCard').scrollIntoViewIfNeeded();
      if (process.env.SHOT) await s.p.locator('#secCard').screenshot({ path: process.env.SHOT });
      assert.ok(await key());
      await Promise.all([s.p.waitForNavigation(), s.p.evaluate(() => { FBAuth.signOut(); })]); await s.p.waitForTimeout(500);
      assert.equal(await key(), null); // ออกจากระบบแล้วรหัสไม่ค้าง
      passed++; console.log('PASS แอปเฟส 1: ล็อก Firestore ก่อน แล้วจึงออกรหัส Sheet และตรวจผลได้');
    } catch (e) { failed++; console.log('FAIL แอปเฟส 1', e.message.split('\n').slice(0, 3).join(' ')); }
    errors.push(...s.errors);
    await s.b.close();
  }
  // แอปเฟส 2: สำรอง → ข้อมูลเปลี่ยน → กู้คืน ต้องได้ของเดิมครบ
  {
    const base = 'users/nattapat/', many = {};
    for (let i = 0; i < 450; i++) many[base + 'transactions/t' + i] = { date: '2026-12-01', type: 'expense', category: 'food', amount: i, currency: 'THB', fxToThb: 1, amountThb: i, createdAt: { seconds: 1000 + i, nanoseconds: 5 } };
    const s = await lib.open(null, '', { fake: { ...many, [base + 'dca/d1']: { ticker: 'VOO', amount: 5000 }, [base + 'settings/bill']: { owner: 'A', cards: ['X'] }, [base + 'settings/urls']: { SHEET_KEY: 'SECRETKEY', PROXY_URL: '' } } });
    const fsp = require('node:fs/promises');
    const out = () => s.p.locator('#bkOut').textContent();
    const pick = text => s.p.evaluate(t => backupPick(new File([t], 'b.json')), text);
    const grab = async fn => { const [d] = await Promise.all([s.p.waitForEvent('download'), s.p.evaluate(fn)]); return { name: d.suggestedFilename(), text: await fsp.readFile(await d.path(), 'utf8') }; };
    try {
      await s.p.evaluate(() => { localStorage.setItem('folio_GEMINI_KEY_0', 'SECRETAI'); localStorage.setItem('folio_p10_targets', '{"us":40}'); });
      const b = await grab(() => backupExport());
      assert.match(b.name, /^folio-backup-\d{4}-\d\d-\d\d-\d{6}\.json$/); assert.ok(!b.text.includes('SECRET')); assert.match(await out(), /✅/);
      assert.equal(Object.keys(JSON.parse(b.text).collections.transactions).length, 450);
      await pick(b.text); assert.match(await out(), /ตรงกับไฟล์อยู่แล้ว/);
      const before = await s.p.evaluate(() => JSON.stringify(window.__fs.docs));
      await pick('{"x":1}'); assert.match(await out(), /ใช้ไฟล์นี้ไม่ได้/);
      // ทำให้ข้อมูลเปลี่ยน: หายไป 420 รายการ แก้ 1 เพิ่มใหม่ 1
      await s.p.evaluate(() => { const d = window.__fs.docs, u = 'users/nattapat/'; for (let i = 0; i < 420; i++) delete d[u + 'transactions/t' + i]; d[u + 'dca/d1'].amount = 1; d[u + 'dca/new'] = { ticker: 'NEW' }; localStorage.setItem('folio_p10_targets', '{}'); localStorage.setItem('folio_bill_settings_dirty', '1'); localStorage.setItem('folio_bill_statements', '{"new":1}'); window.__fs.log.length = 0; });
      await pick(b.text);
      const rows = await s.p.locator('#bkOut tr').allTextContents();
      assert.ok(rows.some(r => /บิล\/รายการ\s*420\s*0\s*30/.test(r)) && rows.some(r => /DCA\s*0\s*1\s*1/.test(r)), rows.join('|'));
      assert.equal(await s.p.evaluate(() => window.__fs.log.length), 0); // ยังไม่ยืนยัน = ยังไม่เขียน
      if (process.env.SHOT) { await s.p.evaluate(() => showPage('settings')); await s.p.waitForTimeout(300); await s.p.locator('#settingsBackup').screenshot({ path: process.env.SHOT }); }
      // เซิร์ฟเวอร์ปฏิเสธ → บอกว่าไม่ครบ ไม่แตะค่าในเครื่อง แล้วลองใหม่ได้
      await s.p.evaluate(() => { window.__fs.failNext = 'permission-denied'; });
      const old = await grab(() => backupRestore());
      assert.match(old.name, /^folio-before-restore-/); assert.equal(JSON.parse(old.text).collections.dca.d1.amount, 1);
      await s.p.waitForFunction(() => /กู้คืนไม่ครบ \(0\/421\)/.test(document.getElementById('bkOut').textContent));
      assert.equal(await s.p.evaluate(() => localStorage.getItem('folio_p10_targets')), '{}');
      await s.p.evaluate(() => { window.__fs.offline = true; });
      assert.match(await s.p.evaluate(() => FB.writeDocs([{ col: 'dca', id: 'd1', data: {} }], null, 50).catch(e => e.message)), /อาจบันทึกเอง/);
      await pick(b.text); assert.match(await out(), /ต่ออินเทอร์เน็ต/); await s.p.evaluate(() => { window.__fs.offline = false; });
      await pick(b.text); await grab(() => backupRestore());
      await s.p.waitForFunction(() => /กู้คืนแล้ว/.test(document.getElementById('bkOut').textContent));
      const st = await s.p.evaluate(() => ({ docs: window.__fs.docs, t: localStorage.getItem('folio_p10_targets'), dirty: localStorage.getItem('folio_bill_settings_dirty'), stmt: localStorage.getItem('folio_bill_statements'), batches: window.__fs.log.filter(l => l.op.startsWith('batch')).map(l => l.op) }));
      assert.deepEqual(st.docs[base + 'dca/new'], { ticker: 'NEW' }); delete st.docs[base + 'dca/new'];
      assert.deepEqual(st.docs, JSON.parse(before)); assert.equal(st.t, '{"us":40}'); assert.equal(st.dirty, null); assert.equal(st.stmt, null);
      assert.deepEqual(st.batches, ['batch 400', 'batch 1', 'batch 400', 'batch 21']);
      await s.p.waitForNavigation(); // เปิดแอปใหม่เอง
      passed++; console.log('PASS แอปเฟส 2: สำรองและกู้คืนครบ ไม่มีความลับ ไม่ลบของที่ไม่มีในไฟล์');
    } catch (e) { failed++; console.log('FAIL แอปเฟส 2', e.message.split('\n').slice(0, 6).join(' ')); }
    errors.push(...s.errors);
    await s.b.close();
  }
  // แอปเฟส 3: ซ่อนยอด
  {
    const s = await lib.open();
    try {
      const txt = sel => s.p.evaluate(q => document.querySelector(q).textContent, sel);
      const hero = '#page-bills .bh-big', real = await txt(hero);
      assert.match(real, /฿[\d,]+/);
      await s.p.click('#pvBtn');
      assert.equal(await txt(hero), '฿••••'); assert.equal(await s.p.evaluate(() => localStorage.getItem('folio_hide_amounts')), '1');
      assert.deepEqual(await s.p.evaluate(() => ['billSearch', 'sgWatchInput', 'billCardNew'].map(i => document.getElementById(i)).filter(Boolean).map(e => getComputedStyle(e).webkitTextSecurity).filter(v => v !== 'none')), []); // ช่องค้นหาไม่ใช่ยอดเงิน
      const left = await s.p.evaluate(async () => {
        state.holdings = [{ id: 'h1', type: 'us', ticker: 'VOO', name: 'VOO', shares: 12.5, avgPrice: 480, currentPrice: 530, currency: 'USD', broker: 'IB' }];
        state.trades = [{ id: 't1', type: 'BUY', asset: 'VOO', qty: 7, price: 500, totalThb: 33000, totalStr: '฿33,000', dateISO: '2026-12-01', date: '1 ธ.ค.', currency: 'USD' }];
        renderHoldings(); updatePortfolioSummary(); renderTrades(); await 0;
        const out = [];
        for (const g of ['overview', 'trading']) { const w = document.createTreeWalker(document.getElementById('page-' + g), 4); while (w.nextNode()) if (/[฿$] ?\d|\d ?(หุ้น|หน่วย|บาท)|^7$/.test(w.currentNode.data)) out.push(w.currentNode.data); }
        return out;
      });
      assert.deepEqual(left, []);
      const r = await s.p.evaluate(async () => {
        const d = document.createElement('div'); d.innerHTML = '<b title="฿9,000">฿1,000</b><select><option>฿5</option></select><i class="pv-public">$6,900</i>'; document.body.append(d);
        await 0; const b = d.firstChild, a = [b.textContent, b.title, d.querySelector('select').value, d.querySelector('i').textContent, pvRead(d, 'innerHTML').includes('฿1,000'), b.textContent];
        b.firstChild.data = '฿2,000'; await 0; a.push(b.textContent);
        a.push(pvText('฿5,000'), state.trades[0].qty); pvToggle(); a.push(b.textContent, b.title, pvText('฿5,000')); d.remove(); return a;
      });
      assert.deepEqual(r, ['฿••••', '฿••••', '฿5', '$6,900', true, '฿••••', '฿••••', '฿••••', 7, '฿2,000', '฿9,000', '฿5,000']);
      assert.equal(await txt(hero), real); assert.ok(!(await s.p.locator('.app').textContent()).includes('••••'));
      passed++; console.log('PASS แอปเฟส 3: ซ่อนยอดทุกหน้า ข้อมูลจริงไม่เปลี่ยน กดแล้วกลับมาครบ');
    } catch (e) { failed++; console.log('FAIL แอปเฟส 3 ซ่อนยอด', e.message.split('\n').slice(0, 8).join(' ')); }
    errors.push(...s.errors);
    await s.b.close();
  }
  // แอปเฟส 3: ล็อก + ม่าน — เปิดบนโดเมนจริง (ไฟล์จากเครื่อง) เพราะ WebAuthn ใช้กับ file:// ไม่ได้
  {
    const { chromium } = require('playwright'), fs = require('node:fs'), path = require('node:path'), root = path.join(__dirname, '..');
    const b = await chromium.launch(), site = 'https://nattapatkatun-cmd.github.io/Folio/';
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    await ctx.route('**/*', r => {
      const u = new URL(r.request().url()); if (!u.href.startsWith(site)) return r.abort();
      const f = path.join(root, u.pathname.slice('/Folio/'.length) || 'index.html');
      return fs.existsSync(f) ? r.fulfill({ path: f }) : r.fulfill({ status: 404, body: '' });
    });
    await require('./fake-firebase.js').install(ctx, {});
    const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
    const cdp = await ctx.newCDPSession(p); await cdp.send('WebAuthn.enable');
    const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
    const finger = ok => cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: ok });
    const shown = () => p.evaluate(() => { const e = document.getElementById('pvScreen'); return !e || e.style.display === 'none' ? '' : pvLocked ? 'lock' : 'veil'; });
    const state = v => p.evaluate(v => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v }); document.hasFocus = () => v === 'visible'; document.dispatchEvent(new Event('visibilitychange')); }, v);
    const skip = ms => p.evaluate(ms => { const n = Date.now; Date.now = () => n() + ms; }, ms);
    try {
      await p.goto(site); await p.waitForTimeout(600); assert.equal(await shown(), '');
      // ม่าน
      await state('hidden'); assert.equal(await shown(), 'veil');
      assert.ok(await p.evaluate(() => document.elementFromPoint(195, 400).closest('#pvScreen') !== null));
      await state('visible'); assert.equal(await shown(), '');
      await p.evaluate(() => pvVeilSet(false)); await state('hidden'); assert.equal(await shown(), ''); await state('visible'); await p.evaluate(() => pvVeilSet(true));
      // ตั้งล็อก: สแกนไม่ผ่าน = ไม่ล็อก
      await finger(false); await p.evaluate(() => pvLockToggle()); assert.equal(await p.evaluate(() => localStorage.getItem('folio_lock')), null);
      await finger(true); await p.evaluate(() => pvLockToggle()); assert.match(await p.locator('#pvLockState').textContent(), /✅/);
      // พับสั้น ๆ ไม่ถาม · พับเกิน 1 นาทีล็อก
      await state('hidden'); await skip(30000); await state('visible'); assert.equal(await shown(), '');
      await finger(false); await state('hidden'); await skip(61000); await state('visible'); assert.equal(await shown(), 'lock');
      await p.waitForFunction(() => /ลองอีกครั้ง/.test(document.getElementById('pvMsg').textContent));
      await p.mouse.click(195, 100); assert.equal(await shown(), 'lock'); assert.equal(await p.evaluate(() => document.body.inert), true);
      // เปิดใหม่ + ลิงก์จากแอป: ล็อกก่อน แล้วไปต่อหลังปลด · รูปที่แชร์มายังอยู่ครบ
      await p.goto('about:blank'); await p.goto(site + '?share-target=1'); await p.waitForTimeout(500); assert.equal(await shown(), 'lock');
      await p.evaluate(() => { window.__got = null; billProcessImages = f => { window.__got = f.length; return true; }; window._billLoaded = true; return caches.open('folio-share').then(c => c.put('/Folio/__share/file-0', new Response(new Blob(['x'], { type: 'image/png' })))); });
      assert.ok(p.url().includes('share-target')); assert.equal(await p.evaluate(() => window.__got), null);
      await finger(true); await p.click('#pvUnlockBtn'); await p.waitForFunction(() => window.__got === 1); assert.equal(await shown(), '');
      assert.ok(!p.url().includes('share-target')); assert.equal(await p.evaluate(() => document.body.inert), false);
      // ปลดแล้วหน้าโหลดใหม่ (แชร์รูป/อัปเดตเวอร์ชัน) ไม่ถามซ้ำ · ทิ้งไว้เกิน 1 นาทีถามเหมือนเดิม
      await p.reload(); await p.waitForTimeout(300); assert.equal(await shown(), '', 'โหลดใหม่ทันทีต้องไม่ล็อก');
      // พับไว้นานโดยยังไม่เคยกลับมาดู แล้วถูกโหลดใหม่ = ต้องล็อก
      await p.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); const n = Date.now; pvAway = n() - 61000; });
      await finger(false); await p.reload(); await p.waitForTimeout(300); assert.equal(await shown(), 'lock', 'พับไว้เกิน 1 นาทีแล้วโหลดใหม่ต้องล็อก');
      await finger(true); await p.click('#pvUnlockBtn'); await p.waitForFunction(() => !pvLocked);
      // แตะแจ้งเตือนตอนแอปเปิดค้าง: หน้าเก่ากลับมาแล้วถูกแทนด้วยหน้าใหม่ → ถามครั้งเดียว
      await ctx.addInitScript(() => { const c = navigator.credentials; if (!c) return; const get = c.get.bind(c); c.get = o => { localStorage.setItem('test_asks', Number(localStorage.getItem('test_asks') || 0) + 1); return get(o); }; });
      await p.reload(); await p.waitForFunction(() => !pvLocked); await p.evaluate(() => localStorage.removeItem('test_asks'));
      await state('hidden'); await p.evaluate(() => { pvAway = Date.now() - 61000; pvMark(); }); await state('visible'); assert.equal(await shown(), 'lock');
      await p.goto(site + '?share-target=1'); await p.waitForFunction(() => !pvLocked); await p.waitForTimeout(600);
      assert.equal(await p.evaluate(() => localStorage.getItem('test_asks')), '1', 'ต้องถามปลดล็อกครั้งเดียว');
      // รูปที่แชร์: หน้าโหลดใหม่กลางคัน → อ่านต่อ · เปิดหน้าตรวจแล้วจึงลบ · อ่านไม่ผ่าน 3 ครั้งแล้วเลิก
      const left = () => p.evaluate(async () => (await (await caches.open('folio-share')).keys()).length);
      const put = () => p.evaluate(async () => { await (await caches.open('folio-share')).put('/Folio/__share/file-1-0', new Response(new Blob(['x'], { type: 'image/png' }))); });
      const launch = result => p.evaluate(async result => { window._billLoaded = true; let n = 0; billProcessImages = async f => { n = f.length; return result === 'reload' ? new Promise(() => {}) : result; }; const done = billHandleShareLaunch(); await (result === 'reload' ? new Promise(r => setTimeout(r, 100)) : done); return n; }, result);
      await put(); assert.equal(await launch('reload'), 1); await p.goto('about:blank'); await p.goto(site);
      await p.waitForFunction(() => document.getElementById('page-bills').classList.contains('active')); assert.ok(await left() > 0, 'รูปต้องยังอยู่หลังโหลดใหม่');
      await p.evaluate(() => caches.delete('folio-share')); await put();
      assert.equal(await launch(true), 1); assert.equal(await left(), 0);
      await put(); await launch(false); await launch(false); assert.equal(await left(), 2); await launch(false); assert.equal(await left(), 0); assert.equal(await launch(true), 0);
      // กำลังอ่านบิลหรือตรวจบิลอยู่ ห้ามโหลดหน้าใหม่เอง
      await p.reload(); await p.waitForTimeout(300);
      assert.deepEqual(await p.evaluate(() => { const a = [folioBusy()]; billBusy(true, 'x'); a.push(folioBusy()); billBusy(false); openModal('bill-confirm-modal'); a.push(folioBusy()); closeModal('bill-confirm-modal'); a.push(folioBusy()); return a; }), [false, true, true, false]);
      // ปิดล็อกต้องสแกนผ่าน
      await finger(false); await p.evaluate(() => pvLockToggle()); assert.ok(await p.evaluate(() => localStorage.getItem('folio_lock')));
      // สแกนไม่ได้ → ออกจากระบบ ล็อกหาย และเหลือหน้าเข้าสู่ระบบ
      await p.goto('about:blank'); await ctx.addInitScript(() => localStorage.removeItem('folio_lock_seen')); await p.goto(site); await p.waitForTimeout(500); assert.equal(await shown(), 'lock');
      p.once('dialog', d => d.accept());
      await ctx.addInitScript(() => { window.__auth.user = null; });
      await Promise.all([p.waitForEvent('load'), p.click('#pvLostBtn')]); await p.waitForTimeout(500);
      assert.equal(await shown(), ''); assert.equal(await p.evaluate(() => localStorage.getItem('folio_lock') || localStorage.getItem('folio_lock_reset')), null);
      assert.ok(await p.locator('#loginGate').isVisible());
      passed++; console.log('PASS แอปเฟส 3: ล็อกตอนเปิดและหลังพับเกิน 1 นาที ปลดด้วยเครื่องเท่านั้น รูปที่แชร์ไม่หาย');
    } catch (e) { failed++; console.log('FAIL แอปเฟส 3 ล็อก', (e.stack || e.message).split('\n').slice(0, 9).join(' ')); }
    await b.close();
  }
  { // แอปเฟส 4: การ์ด Worker — ลบ key ได้หลังตรวจผ่านเท่านั้น
    const s = await lib.open(null, '', { fake: true });
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    let check = [501, { folio: 'not_set', error: {} }], gem = [200, { candidates: [{ content: { parts: [{ text: 'ok' }] } }] }]; const auth = [];
    await s.p.route('https://folio-proxy.ojo0308.workers.dev/**', r => {
      const u = r.request().url(); const [st, b] = u.includes('check=') ? check : u.includes('gemini=') ? gem : [200, {}];
      if (/check=|gemini=/.test(u)) auth.push(r.request().headers().authorization);
      r.fulfill({ status: st, headers: cors, contentType: 'application/json', body: JSON.stringify(b) });
    });
    const run = () => s.p.evaluate(async () => { await wkCheck(); return { out: document.getElementById('wkOut').textContent, del: document.getElementById('wkForgetBtn').style.display !== 'none', on: localStorage.getItem('folio_WORKER_KEYS') }; });
    try {
      await s.p.evaluate(() => { showPage('settings'); localStorage.setItem('folio_GEMINI_KEY_0', 'k0'); localStorage.setItem('folio_AV_KEY_0', 'a0'); return loadSettings(); });
      let r = await run(); assert.match(r.out, /ยังไม่ได้ตั้ง Secret/); assert.ok(!r.del && !r.on);
      check = [200, { price: 1 }]; r = await run(); assert.match(r.out, /เวอร์ชันเก่า/); assert.ok(!r.del);
      check = [200, { ok: true, gemini: 2, av: 0 }]; const good = gem; gem = [400, { error: { message: 'User location is not supported' } }];
      r = await run(); assert.match(r.out, /ตำแหน่ง/); assert.ok(!r.del && !r.on);
      gem = good; r = await run(); assert.match(r.out, /ใช้ได้.*AV_KEYS/); assert.ok(!r.del);
      check = [200, { ok: true, gemini: 2, av: 1 }]; r = await run(); assert.ok(r.del && r.on === '1');
      if (process.env.SHOT) await s.p.locator('#wkCard').screenshot({ path: process.env.SHOT });
      assert.ok(auth.length && auth.every(a => a === 'Bearer tok'));
      s.p.once('dialog', d => d.accept());
      assert.deepEqual(await s.p.evaluate(async () => { wkForgetKeys(); await saveSettings(); return [wkLocalKeys(), document.getElementById('wkForgetBtn').style.display]; }), [0, 'none']);
      passed++; console.log('PASS แอปเฟส 4: ตรวจ Worker ก่อน จึงลบ key ออกจากเครื่องได้');
    } catch (e) { failed++; console.log('FAIL แอปเฟส 4', (e.stack || e.message).split('\n').slice(0, 9).join(' ')); }
    errors.push(...s.errors); await s.b.close();
  }
  { // ก.ล.ต. ไม่รับ key → สัญญาณกองทุนใช้ NAV จากแท็บ History ใน Sheet
    const s = await lib.open(null, '', { fake: true });
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    const reply = (r, b) => r.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(b) });
    let sheet = 0;
    await s.p.route('https://folio-proxy.ojo0308.workers.dev/**', r => reply(r, r.request().url().includes('fund_search') ?
      { error: 'invalid key (401)', status: 401, v2: 'HTTP 401 { "statusCode": 401, "message": "Access denied" }', v1: 'HTTP 401 { "statusCode": 401 }' } : {}));
    await s.p.route('https://script.google.com/**', r => {
      if (!r.request().url().includes('nav_history')) return reply(r, {});
      sheet++;
      const rows = []; let v = 10; // 200 วัน เสาร์-อาทิตย์ NAV ซ้ำวันศุกร์
      for (let i = 200; i >= 0; i--) { const d = new Date(Date.now() - i * 86400000); if (![0, 6].includes(d.getUTCDay())) v += i % 3 ? 0.05 : -0.04; rows.push([d.toISOString().slice(0, 10), +v.toFixed(4)]); }
      return reply(r, { ok: true, series: { 'K-ATECH': rows, 'K-VIETNAM': rows } });
    });
    try {
      const r = await s.p.evaluate(async () => {
        window._PORTFOLIO_SHEET_URL = 'https://script.google.com/x/exec'; localStorage.removeItem('folio_sgFundSeries'); localStorage.removeItem('folio_sgProj');
        state.holdings = ['K-ATECH', 'K-VIETNAM', 'K-CASH-A'].map((n, i) => ({ id: 'f' + i, type: 'fund', name: n, ticker: n, shares: 10, avgPrice: 9, currency: 'THB', broker: 'KBank' }));
        while (_sgLoading || _sgFundLoading) await new Promise(r => setTimeout(r, 50));
        localStorage.removeItem('folio_sgFundSeries'); window._sgData = {};
        showPage('signals'); await sgLoadAll(true);
        const list = sgHeldFundList(), got = list.map(a => window._sgData[a.key]);
        sgOpen(list[0].key);
        return { st: got.map(x => x.status), n: got[0].a && got[0].a.n, rsi: got[0].a && got[0].a.rsiW, note: document.getElementById('sgSecNote').textContent, rows: document.getElementById('sgAssetList').textContent, detail: document.getElementById('sgDetail').textContent };
      });
      assert.deepEqual(r.st, ['ok', 'ok', 'error']);
      assert.ok(r.n > 135 && r.n < 150, 'นับเฉพาะวันที่ NAV เปลี่ยน ' + r.n); assert.ok(r.rsi > 0);
      assert.match(r.note, /SEC_KEY.*secopendata.*Sheet แทน 2 กอง/); assert.doesNotMatch(r.rows, /statusCode|Access denied/);
      assert.match(r.detail, /ใช้ NAV จาก Sheet เพราะ.*EMA200/); assert.ok(sheet <= 2, 'ขอ Sheet ครั้งเดียวต่อรอบ ' + sheet);
      if (process.env.SHOT) await s.p.screenshot({ path: process.env.SHOT });
      passed++; console.log('PASS ก.ล.ต. ไม่รับ key → สัญญาณกองทุนใช้ NAV จาก Sheet');
    } catch (e) { failed++; console.log('FAIL สัญญาณจาก Sheet', (e.stack || e.message).split('\n').slice(0, 9).join(' ')); }
    errors.push(...s.errors); await s.b.close();
  }
  // จอกาง (Fold 8 ด้านใน): แผงรายละเอียดบิล + แผง AI
  await Promise.all([[640, 740], [680, 760], [830, 740]].map(async ([width, height]) => {
    const s = await lib.open({ width, height });
    try {
      await s.p.evaluate(() => { for (let i = 0; i < 25; i++) state.transactions.push({ ...state.transactions[1], id: 'q' + i, merchant: 'ร้าน Q' + i, amount: 1500, currency: 'JPY', fxToThb: 0.23, amountThb: 345 }); billSetTab('list'); billRender(); billRenderList(); });
      const row = s.p.locator('#billList .bill-row[data-bill-id="q9"]'); await row.click();
      const pane = () => s.p.evaluate(() => { const d = document.getElementById('billDetailPane'), r = d.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, vh: innerHeight, y: scrollY, text: d.innerText, seen: r.width > 0 }; });
      await s.p.evaluate(() => document.querySelector('#billList .bill-row:last-child').scrollIntoView({ block: 'end' })); await s.p.waitForTimeout(150);
      let d = await pane(); assert.ok(d.y > 300 && d.top >= 0 && d.bottom <= d.vh, 'แผงต้องอยู่ในจอเมื่อเลื่อนลง ' + JSON.stringify(d));
      assert.ok(d.text.includes('ร้าน Q9') && d.text.includes('1,500')); assert.equal(await s.p.locator('#bill-confirm-modal.open').count(), 0);
      await s.p.evaluate(() => pvToggle()); await s.p.waitForTimeout(100); d = await pane(); assert.ok(!/345|1,500/.test(d.text) && d.text.includes('••••')); await s.p.evaluate(() => pvToggle());
      const over = () => s.p.evaluate(() => document.documentElement.scrollWidth - innerWidth); assert.ok(await over() <= 0);
      await s.p.evaluate(() => billSetView('year')); assert.equal((await pane()).seen, false, 'มุมมองปีต้องไม่ค้างบิลเก่า');
      assert.ok(await s.p.evaluate(() => { const t = document.querySelector('#billList table'); return t.scrollWidth <= t.parentElement.clientWidth; }), 'ตารางปีต้องไม่ถูกตัด');
      await s.p.fill('#billSearch', 'Q9'); assert.equal((await pane()).seen, true); await s.p.fill('#billSearch', ''); await s.p.evaluate(() => billSetView('month')); assert.equal((await pane()).seen, true);
      await s.p.click('#aiTopBtn'); await s.p.evaluate(() => { location.hash = 'go=bill-add'; }); await s.p.waitForTimeout(300);
      assert.equal(await s.p.locator('#aihBackdrop.open, #aihCard.aih-sheet-open').count(), 0, 'เปลี่ยนหน้าแล้วแผง AI ต้องปิด');
      passed++; console.log('PASS จอกาง ' + width + 'px: แผงรายละเอียดบิลตามจอ มุมมองปีเต็มความกว้าง แผง AI ปิดเมื่อเปลี่ยนหน้า');
    } catch (e) { failed++; console.log('FAIL จอกาง ' + width, (e.stack || e.message).split('\n').slice(0, 6).join(' ')); }
    errors.push(...s.errors); await s.b.close();
  }));
  // ───────── หน้าภาพรวมใหม่: คอลัมน์เดียวบนมือถือ, Bento 2 คอลัมน์เมื่อกางจอ ─────────
  await Promise.all([[360, 800], [393, 852], [680, 760]].map(async ([width, height]) => {
    const s = await lib.open({ width, height }), p = s.p;
    try {
      await p.evaluate(() => {
        state.holdings = [{ id: 'h1', ticker: 'K-US500X-A(A)', name: 'K-US500X-A(A)', type: 'fund', shares: 12000, avgPrice: 12.5, livePrice: 15.31, change: 22.5, currency: 'THB', broker: 'KBank' }];
        state.dcaSchedules = [{ id: 'd1', ticker: 'VOO', amount: 5000, freq: 'รายเดือน', nextISO: todayISO() }, { id: 'd2', ticker: 'QQQ', amount: 3000, freq: 'รายเดือน', nextISO: billIsoAdd(todayISO(), -2) }];
        updatePortfolioSummary(); renderHoldings(); renderDCA(); renderBudget(); showPage('overview'); initPhase11();
      });
      const wide = width >= 640, hero = await rect(p, '.hero-card'), cash = await rect(p, '#ovCash'), bar = await rect(p, '#alertBar');
      if (wide) assert.ok(cash.x > hero.x + 200 && bar.x > hero.x + 200 && bar.b <= cash.y && hero.y < 220, 'กางจอ: ยอดรวมซ้าย เตือน+เงินเดือนนี้ขวา');
      else assert.ok(bar.b <= hero.y && hero.b <= cash.y && Math.abs(cash.x - hero.x) < 2, 'มือถือ: เตือน → ยอดรวม → เงินเดือนนี้');
      const qa = await rect(p, '.quick-actions'); assert.ok(qa.b < height - (wide ? 0 : 70), 'ปุ่มลัดต้องเห็นโดยไม่เลื่อน b=' + qa.b);
      const over = () => p.evaluate(() => document.documentElement.scrollWidth - innerWidth); assert.ok(await over() <= 0);
      // การ์ดเงินเดือนนี้ = ตัวเลขเดียวกับหน้าบิล และแตะแล้วไปหน้าบิล
      const m = await p.evaluate(() => { const t = billMonthTotals(todayISO().slice(0, 7)), plan = state.budgetExpenses.reduce((a, e) => a + e.amount, 0); return [billFmt0(t.surplus)].concat(Math.round(t.consumption / plan * 100) + '%'); });
      const txt = await p.innerText('#ovCash'); m.forEach(v => assert.ok(txt.includes(v), 'การ์ดต้องมี ' + v + ' — ' + txt));
      // DCA ถึงรอบ: เรื่องเดียวรวมทุกแผน แตะแล้วเลื่อนไปที่แผน และไม่ซ้ำในกล่องแจ้งเตือนอื่น
      const dca = p.locator('#alertBar .alert-item[data-key^="dca:"]'); assert.equal(await dca.count(), 1);
      assert.match(await dca.innerText(), /DCA เลยกำหนด 2 วัน · VOO, QQQ · ฿8,000/); assert.ok(!/DCA <strong>/.test(await p.innerHTML('#p11AlertsList')));
      await dca.locator('.al-txt').click(); assert.ok(await p.evaluate(() => { const r = document.getElementById('dcaPlanCard').getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0; }));
      // พับ/กางแล้วจำไว้ และไม่ล้นจอเมื่อกางหมด
      await p.evaluate(() => { document.querySelectorAll('#page-overview .ov-fold').forEach(d => { d.open = true; }); }); await p.waitForTimeout(80);
      assert.ok(await over() <= 0); assert.deepEqual(await p.evaluate(() => Object.keys(ovFolds()).sort()), ['ovCal', 'ovFund', 'ovHeroMore', 'ovMacro']);
      await p.evaluate(() => { document.getElementById('ovCal').open = false; }); await p.waitForTimeout(50); assert.equal(await p.evaluate(() => 'ovCal' in ovFolds()), false);
      // ซ่อนยอด: ไม่มียอดเงินส่วนตัวหลุด
      await p.evaluate(() => { pvToggle(); scrollTo(0, 0); }); await p.waitForTimeout(100);
      for (const q of ['.hero-card', '#ovCash', '#alertBar', '#dcaPlanCard', '#holdingsList .holding-right']) assert.ok(!/฿\s?\d/.test(await p.locator(q).first().innerText()), 'ยอดหลุดใน ' + q);
      await p.evaluate(() => pvToggle());
      // แถบบน: เมนู ⋯ รวมคำสั่งเดิมครบ, แชต AI ซ่อนจนกว่าจะกด ✨
      await p.click('#actionMenuBtn'); assert.equal(await p.getAttribute('#actionMenuBtn', 'aria-expanded'), 'true');
      const menu = await p.innerText('#actionDropdown'); ['ใส่ราคา', 'ดึงจาก Sheet', 'เพิ่ม Holding', 'บันทึก Trade', 'แผน DCA'].forEach(t => assert.ok(menu.includes(t), t));
      const dd = await rect(p, '#actionDropdown'); assert.ok(dd.x >= 0 && dd.r <= width); assert.equal(await p.evaluate(() => !!document.getElementById('authBtn').closest('#actionDropdown')), true);
      await p.click('.logo'); assert.equal(await p.getAttribute('#actionMenuBtn', 'aria-expanded'), 'false');
      assert.equal(await vis(p, '#aihCard'), false); await p.click('#aiTopBtn'); assert.equal(await vis(p, '#aihCard'), true); await p.click('#aihCloseBtn'); assert.equal(await vis(p, '#aihCard'), false);
      await p.click('#ovCash'); assert.equal(await p.evaluate(() => document.getElementById('page-bills').classList.contains('active')), true);
      passed++; console.log('PASS หน้าภาพรวม ' + width + 'px');
    } catch (e) { failed++; console.log('FAIL หน้าภาพรวม ' + width, (e.stack || e.message).split('\n').slice(0, 6).join(' ')); }
    errors.push(...s.errors); await s.b.close();
  }));
  // ───────── แอปเฟส 6: ความมั่งคั่งสุทธิ (window.FB ของจริง + Firebase จำลอง) ─────────
  await Promise.all([[360, 800], [680, 760]].map(async ([width, height]) => {
    const base = 'users/nattapat/', iso = n => { const d = new Date(Date.now() - n * 864e5); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
    const s = await lib.open({ width, height }, '', { fake: {
      [base + 'holdings/h1']: { ticker: 'VOO', name: 'VOO', type: 'us', shares: 10, avgPrice: 1000, currency: 'THB' },
      [base + 'settings/bill']: { cards: ['UOB PRVI Miles', 'ร้าน "แปลก"'] },
      [base + 'transactions/t1']: { date: iso(0), type: 'expense', category: 'food', payMethod: 'card', card: 'UOB PRVI Miles', amount: 700, amountThb: 700, currency: 'THB' },
      [base + 'transactions/t2']: { date: iso(-40), type: 'expense', category: 'shopping', payMethod: 'card', card: 'UOB PRVI Miles', amount: 300, amountThb: 300, currency: 'THB', installmentId: 'i', installmentNo: 2, installmentOf: 2 }
    } }), p = s.p;
    const text = q => p.innerText(q), month = () => p.evaluate(() => window.__fs.docs['users/nattapat/networth_months/' + todayISO().slice(0, 7)]);
    const writes = () => p.evaluate(() => window.__fs.log.filter(l => l.path.includes('networth_months')).length);
    try {
      await p.evaluate(() => { nwSaveMonth(); }); assert.equal(await month(), undefined, 'ยังไม่กรอกอะไร = ไม่เก็บจุดกราฟ');
      assert.match(await text('#ovNw'), /฿9,000[\s\S]*แตะเพื่อใส่เงินฝาก/);
      const a = await rect(p, '#ovCash'), n = await rect(p, '#ovNw'); assert.ok(Math.abs(n.y - a.y) < 2 && n.x >= a.r && Math.abs(n.w - a.w) < 2, 'การ์ดสรุปเรียง 2 คอลัมน์'); assert.equal(await vis(p, '#heroNw'), false, 'ยังไม่ได้กรอก ห้ามโชว์ในการ์ดใหญ่');
      await p.click('#ovNw'); assert.match(await text('#nwBody'), /ผ่อนคงเหลือ[\s\S]*1 งวด/);
      // เพิ่มออมทรัพย์ → ทองราคาประมาณ → ยอดบัตรที่กรอกเอง
      await p.click('text=+ เพิ่มสินทรัพย์'); await p.click('#nw-item-modal .btn-primary'); assert.equal(await p.locator('#nw-item-modal.open').count(), 1, 'ไม่ใส่ยอดต้องบันทึกไม่ได้');
      await p.fill('#nw-name', '<img src=x onerror=alert(1)>'); await p.fill('#nw-value', '50000.5'); await p.click('#nw-item-modal .btn-primary');
      assert.ok((await text('#nwBody')).includes('<img src=x')); assert.equal(await p.locator('#nwBody img').count(), 0);
      await p.click('text=+ เพิ่มสินทรัพย์'); await p.selectOption('#nw-kind', 'gold'); assert.equal(await vis(p, '#nw-g-value'), false);
      await p.fill('#nw-gold-baht', '2'); await p.click('#nw-item-modal .btn-primary'); assert.match(await text('#nwBody'), /ยังไม่มีราคาทอง/);
      await p.evaluate(() => nwSaveMonth()); assert.equal(await month(), undefined, 'ทองยังไม่มีราคา = ยังไม่เก็บ');
      await p.evaluate(() => { window._sgMacro = { GOLD: { price: 4000 }, USDTHB: { price: 32 } }; state.holdings[0].livePrice = 1000; nwOnMacro(); });
      const gold = Math.round(4000 * 32 / 31.1034768 * 15.244 * 0.965 * 2); assert.ok((await text('#nwBody')).includes('฿' + gold.toLocaleString()), 'ทอง ' + gold);
      await p.locator('#nwBody .nw-row', { hasText: 'แปลก' }).click(); assert.match(await text('#nw-title'), /ร้าน "แปลก"/); await p.fill('#nw-value', '2000'); await p.click('#nw-item-modal .btn-primary');
      await p.evaluate(() => nwSaveMonth()); const m = await month();
      assert.deepEqual([m.debts, m.by.card, m.by.inst, m.by.savings], [3000, 2700, 300, 50000.5]); assert.ok(Math.abs(m.assets - (10000 + 50000.5 + gold)) < 1 && Math.abs(m.net - (m.assets - m.debts)) < 0.01);
      // ไม่เขียนซ้ำเมื่อยอดเท่าเดิม และจุดจากเครื่องอื่นไม่ทำให้เขียนกลับ
      const w = await writes(); await p.evaluate(() => { nwSaveMonth(); clearTimeout(nwState.timer); nwState.timer = 0; nwOnMonths(nwState.months.map(x => ({ ...x, net: 1 }))); }); assert.equal(await writes(), w); assert.equal(await p.evaluate(() => nwState.timer), 0);
      // แก้ชื่ออย่างเดียววันที่เดิม แก้ยอดแล้ววันที่เป็นวันนี้ · ยกเลิกยอดบัตรแล้วกลับไปคิดเอง
      await p.evaluate(d => { const k = Object.keys(window.__fs.docs).find(x => x.includes('networth_items') && window.__fs.docs[x].kind === 'savings'); FB.update('networth_items', k.split('/').pop(), { asOf: d }); }, iso(45));
      assert.match(await text('#nwBody'), /ควรอัปเดต/); await p.locator('#nwBody .nw-row', { hasText: '<img' }).click(); assert.equal(await p.inputValue('#nw-date'), iso(45));
      await p.fill('#nw-name', 'บัญชี A'); assert.equal(await p.inputValue('#nw-date'), iso(45)); await p.fill('#nw-value', '60000'); assert.equal(await p.inputValue('#nw-date'), iso(0)); await p.click('#nw-item-modal .btn-primary');
      assert.match(await text('#nwBody'), /บัญชี A[\s\S]*฿60,000/); assert.ok(!/ควรอัปเดต/.test(await text('#nwBody')));
      p.once('dialog', d => d.accept()); await p.locator('#nwBody .nw-row', { hasText: 'แปลก' }).click(); await p.click('#nw-del'); await p.waitForTimeout(50); assert.equal(await p.evaluate(() => nwState.items.some(i => i.kind === 'card')), false);
      // ไม่ล้นจอ ปุ่มแตะง่าย และซ่อนยอดไม่หลุด
      assert.ok(await p.evaluate(() => { const e = document.querySelector('#nw-modal .modal'); return e.scrollWidth <= e.clientWidth && document.documentElement.scrollWidth <= innerWidth; }));
      assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll('#nw-modal button')].filter(b => b.getBoundingClientRect().height < 44).map(b => b.textContent)), []);
      await p.evaluate(() => pvToggle()); await p.waitForTimeout(80); for (const q of ['#ovNw', '#nwBody']) assert.ok(!/฿\s?\d/.test(await text(q)), 'ยอดหลุดใน ' + q);
      assert.deepEqual(s.errors, []); passed++; console.log('PASS แอปเฟส 6: ความมั่งคั่งสุทธิ ' + width + 'px');
    } catch (e) { failed++; console.log('FAIL แอปเฟส 6 ' + width, (e.stack || e.message).split('\n').slice(0, 9).join(' ')); }
    errors.push(...s.errors); await s.b.close();
  }));
  // ───────── แอปเฟส 7: Cashflow และเงินสำรองฉุกเฉิน (window.FB ของจริง + Firebase จำลอง) ─────────
  await Promise.all([[360, 800], [680, 760]].map(async ([width, height]) => {
    const base = 'users/nattapat/', iso = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
    const last = (() => { const d = new Date(); d.setDate(0); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-05'; })();
    const s = await lib.open({ width, height }, '', { fake: {
      [base + 'settings/bill']: { cards: ['UOB PRVI Miles'] }, [base + 'settings/budget']: { income: 50000 }, [base + 'settings/cashflow']: { target: 3 },
      [base + 'transactions/t1']: { date: last, type: 'expense', category: 'food', payMethod: 'transfer', card: '', amount: 9000, amountThb: 9000, currency: 'THB' },
      [base + 'transactions/t2']: { date: last, type: 'expense', category: 'shopping', payMethod: 'transfer', card: '', amount: 3000, amountThb: 3000, currency: 'THB' },
      [base + 'transactions/t3']: { date: iso(0), type: 'expense', category: 'food', payMethod: 'card', card: 'UOB PRVI Miles', amount: 1200, amountThb: 1200, currency: 'THB' },
      [base + 'dca/d1']: { ticker: 'VOO', amount: 2000, freq: 'รายสัปดาห์', nextISO: iso(-10), anchorDay: 1 }
    } }), p = s.p;
    const text = q => p.innerText(q), docs = k => p.evaluate(k => Object.entries(window.__fs.docs).filter(([x]) => x.includes(k)).map(([, v]) => v), k);
    const save = () => p.click('#cf-item-modal .btn-primary'), opened = q => p.locator(q + '.open').count();
    try {
      assert.match(await text('#ovCf'), /ใส่ยอดเงินก่อน/); assert.ok(!/ติดลบ/.test(await text('#alertBar')), 'ข้อมูลยังไม่ครบ ห้ามเตือนติดลบ');
      const a = await rect(p, '#ovCash'), n = await rect(p, '#ovCf'); assert.ok(n.y >= a.b && Math.abs(n.x - a.x) < 2);
      // ใส่ยอดเงินจากหน้านี้ได้ ฟอร์มต้องอยู่บนสุด
      await p.click('#ovCf'); await p.click('text=+ ใส่ยอดเงิน'); await p.fill('#nw-value', '40000'); await p.click('#nw-item-modal .btn-primary');
      assert.match(await text('#cf-top'), /เริ่มจาก ฿40,000[\s\S]*ยังไม่มีรายรับ/);
      assert.match(await text('#cf-fund'), /3\.2 เดือน[\s\S]*ถึงเป้า 3 เดือน \(฿36,000\)[\s\S]*฿40,000 − หนี้บัตร ฿1,200 = ฿38,800 · ใช้เดือนละ ฿12,000[\s\S]*฿9,000 อยู่ได้ 4\.3 เดือน/);
      // DCA รายสัปดาห์ที่เลยกำหนดนับครั้งเดียว แล้วต่อรอบ +4 วัน
      assert.deepEqual(await p.evaluate(() => cfNow().events.filter(e => e.kind === 'dca').slice(0, 3).map(e => nwDays(todayISO(), e.date))), [0, 4, 11]);
      // รายการแรก = เงินเดือน เติมรายได้ที่ตั้งไว้ให้
      await p.click('#cf-modal .nw-head .bill-chip'); assert.deepEqual([await p.inputValue('#cf-type'), await p.inputValue('#cf-amount'), await p.inputValue('#cf-repeat')], ['in', '50000', 'monthly']);
      await save(); assert.equal(await opened('#cf-item-modal'), 1, 'ไม่ใส่วันที่ต้องบันทึกไม่ได้'); await p.fill('#cf-date', iso(-5)); await save(); assert.equal(await opened('#cf-item-modal'), 0);
      assert.ok(!/ยังไม่มีรายรับ/.test(await text('#cf-top')));
      await p.click('#cf-modal .nw-head .bill-chip'); assert.deepEqual([await p.inputValue('#cf-type'), await p.inputValue('#cf-repeat')], ['out', 'once']);
      await p.fill('#cf-name', '<img src=x onerror=alert(1)>'); await p.fill('#cf-amount', '90000'); await p.fill('#cf-date', iso(0)); await save(); assert.equal(await opened('#cf-item-modal'), 1, 'ครั้งเดียวต้องเป็นวันหน้า');
      await p.fill('#cf-date', iso(6)); await save(); assert.ok((await text('#cf-items')).includes('<img src=x')); assert.equal(await p.locator('#cf-modal img').count(), 0);
      assert.match(await text('#cf-top'), /เริ่มติดลบ/); await p.evaluate(() => closeModal('cf-modal'));
      const al = p.locator('#alertBar .alert-item[data-key^="cash:"]'); assert.match(await al.innerText(), /เงินอาจติดลบ วันที่/); await al.locator('.al-txt').click(); assert.equal(await opened('#cf-modal'), 1);
      // ตั้งค่า: เขียนเฉพาะช่องที่เปลี่ยน
      await p.click('#cf-set summary'); assert.equal(await p.inputValue('#cf-target'), '3'); await p.fill('#cf-spend', '6000'); await p.press('#cf-spend', 'Tab');
      await p.fill('#cf-target', '0'); await p.press('#cf-target', 'Tab'); assert.equal(await p.inputValue('#cf-target'), '3');
      await p.check('#cf-fixed'); await p.locator('#cf-cats .bill-chip', { hasText: 'ช้อปปิ้ง' }).click();
      const cfg = (await docs('settings/cashflow'))[0]; assert.deepEqual([cfg.target, cfg.spend, cfg.fixed, cfg.essential.includes('shopping'), cfg.essential.includes('food')], [3, 6000, true, true, true]);
      assert.match(await text('#cf-fund'), /ใช้เดือนละ ฿6,000/);
      // ซ่อนยอดในช่องกรอก และไม่เตือนก่อนโหลดตั้งค่าเสร็จ
      await p.evaluate(() => { document.activeElement.blur(); pvToggle(); }); for (const q of ['#cf-spend', '#cf-amount', '#nw-value']) assert.equal(await p.evaluate(q => getComputedStyle(document.querySelector(q)).webkitTextSecurity, q), 'disc', q); await p.evaluate(() => pvToggle());
      assert.deepEqual(await p.evaluate(() => { const a = !!cfAlert(); cfState.cfgLoaded = false; const b = !!cfAlert(); cfState.cfgLoaded = true; return [a, b]; }), [true, false]);
      // ไม่ล้นจอ ปุ่มแตะง่าย ซ่อนยอดไม่หลุด
      assert.ok(await p.evaluate(() => { const e = document.querySelector('#cf-modal .modal'); return e.scrollWidth <= e.clientWidth && document.documentElement.scrollWidth <= innerWidth; }));
      assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll('#cf-modal button, #cf-modal summary')].filter(b => b.offsetParent && b.getBoundingClientRect().height < 44).map(b => b.textContent)), []);
      await p.evaluate(() => pvToggle()); await p.waitForTimeout(80); for (const q of ['#ovCf', '#cf-top', '#cf-fund', '#cf-items', '#cf-events', '#alertBar']) assert.ok(!/฿\s?\d/.test(await text(q)), 'ยอดหลุดใน ' + q);
      await p.evaluate(() => pvToggle());
      // แก้แล้วลบ เตือนต้องหาย
      await p.locator('#cf-items .nw-row', { hasText: '<img' }).click(); assert.equal(await p.inputValue('#cf-amount'), '90000'); p.once('dialog', d => d.accept()); await p.click('#cf-del'); await p.waitForTimeout(50);
      assert.equal((await docs('cashflow_items')).length, 1); assert.equal(await al.count(), 0);
      assert.deepEqual(s.errors, []); passed++; console.log('PASS แอปเฟส 7: Cashflow ' + width + 'px');
    } catch (e) { failed++; console.log('FAIL แอปเฟส 7 ' + width, (e.stack || e.message).split('\n').slice(0, 12).join(' ')); }
    errors.push(...s.errors); await s.b.close();
  }));
  // ───────── AI เห็นความมั่งคั่ง/Cashflow/ภาษี · แผงเปิดทับหน้าเดิม · หน้าตั้งค่าเรียงใหม่ ─────────
  await Promise.all([[360, 800], [390, 844], [680, 760]].map(async ([width, height]) => {
    const B = 'users/nattapat/', s = await lib.open({ width, height }, '', { fake: {} }), p = s.p, ctx = () => p.evaluate(() => aihContext(''));
    try {
      const fixed = iso => p.evaluate(d => { window.todayISO = () => d; }, iso);
      await fixed('2027-05-10');
      let c = await ctx(); assert.ok(!/ความมั่งคั่งสุทธิ|วันข้างหน้า|ภาษีเงินได้/.test(c), 'ไม่มีข้อมูล = ไม่ส่ง');
      await p.evaluate(async () => {
        await FB.add('networth_items', { kind: 'savings', name: 'ก', value: 300000, asOf: '2027-05-10' }); await FB.add('networth_items', { kind: 'loan', name: 'ข', value: 50000, asOf: '2027-05-10' });
        await FB.add('cashflow_items', { type: 'out', name: 'ใหญ่', amount: 350000, date: '2027-06-01', repeat: 'once' }); await FB.setDoc('settings', 'cashflow', { spend: 50000 }); cfState.cfg.spend = 50000;
        for (const [y, income] of [[2569, 900000], [2570, 1000000]]) await FB.replace('tax_years', String(y), { year: y, income, withheld: null, sso: 10500, pvd: 0, gpf: 0, spouse: false, child: 0, child2: 0, parent: 0, disabled: 0 });
        state.holdings = [['K-ESGSI-THAIESG', 'fund', ''], ['B-TESGX', 'fund', ''], ['KKP RMF', 'fund', ''], ['OLD-SSF', 'fund', 'SSF'], ['K-USA', 'fund', ''], ['TESG', 'us', '']].map(([name, type, taxType], i) => ({ id: 'h' + i, name, ticker: name, type, taxType, taxYear: 2016, shares: 1, avgPrice: 1, currency: 'THB' }));
      }); await p.waitForTimeout(100);
      c = await ctx();
      assert.match(c, /ความมั่งคั่งสุทธิ ฿250,006 \(สินทรัพย์รวม ฿300,006 − หนี้รวม ฿50,000\)/); assert.match(c, /วันข้างหน้า[^\n]*ต่ำสุด −฿[\d,]+ วันที่ 2027-08-08 · อาจติดลบตั้งแต่วันที่ 2027-06-01/); assert.match(c, /อยู่ได้ 6 เดือน เป้า 6 เดือน ถึงเป้าแล้ว/);
      assert.match(c, /ปีภาษี 2570 \(ปีนี้\): ฐานภาษีสูงสุด 20%/); assert.match(c, /- RMF เหลือสิทธิ ฿300,000 ถ้าใช้เต็มภาษีลดอีกประมาณ ฿\d/); assert.match(c, /- Thai ESG เหลือสิทธิ ฿100,000 /); assert.equal(c.match(/เหลือสิทธิ/g).length, 2, 'ปีที่แล้วซื้อเพิ่มไม่ได้ ห้ามบอกสิทธิที่เหลือ');
      assert.deepEqual(await p.evaluate(() => taxLockedAssetNames()), ['K-ESGSI-THAIESG', 'B-TESGX', 'KKP RMF']);
      await p.evaluate(() => { taxState.itemsLoaded = false; nwState.itemsLoaded = false; }); assert.ok(!/ความมั่งคั่งสุทธิ|ภาษีเงินได้/.test(await ctx()), 'โหลดไม่ครบ = ไม่ส่ง'); await p.evaluate(() => { taxState.itemsLoaded = true; nwState.itemsLoaded = true; });
      // แผง AI เปิดทับหน้าเดิม ตำแหน่งเลื่อนไม่เปลี่ยน
      await p.evaluate(() => { window.callGemini = async () => ({ candidates: [{ content: { parts: [{ text: 'สรุป: ยอด ฿12,345' }] } }] }); showPage('settings'); scrollTo(0, 200); });
      const y = await p.evaluate(() => scrollY); assert.ok(y > 100);
      await p.click('#aiTopBtn'); await p.fill('#aihInput', 'ถาม'); await p.click('#aihSend'); await p.waitForFunction(() => !aihBusy); await p.waitForTimeout(500);
      const box = await rect(p, '#aihCard'); assert.ok(box.x >= 0 && box.r <= width && box.y >= 0 && box.b <= height, JSON.stringify(box));
      assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll('#aihCard button, #aihCard summary')].filter(b => b.offsetParent && b.getBoundingClientRect().height < 44).map(b => b.textContent)), []);
      await p.evaluate(() => pvToggle()); await p.waitForTimeout(80); assert.ok(!/12,345/.test(await p.innerText('#aihThread'))); if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '/ai-' + width + '.png' }); await p.evaluate(() => pvToggle());
      await p.click('#aihCloseBtn'); assert.equal(await p.evaluate(() => scrollY), y); assert.equal(await vis(p, '#page-settings'), true);
      // หน้าตั้งค่า: ของใช้บ่อยอยู่บน ที่เหลือพับไว้ แต่ค่ายังบันทึกได้
      await p.evaluate(() => scrollTo(0, 0)); if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '/set-' + width + '.png', fullPage: true });
      const ys = []; for (const q of ['#pvCard', '#settingsBackup', '#settingsBill', '#settingsAdvanced']) ys.push((await rect(p, q)).y); assert.deepEqual(ys, ys.slice().sort((a, b) => a - b));
      const wk = p.locator('#wkCheckBtn'); assert.equal(await wk.isVisible(), false); await p.click('#settingsAdvanced > summary'); assert.equal(await wk.isVisible(), true);
      assert.deepEqual(await p.evaluate(() => ['#wkCard', '#cfg-gemini-0', '#cfg-av-0', '#cfg-sheets', '#cfg-portfolio-sheet', '#secCard', '#apiStatus', '[onclick="saveSettings()"]', '[onclick="yoyInspectBaseline()"]'].filter(q => !document.querySelector('#settingsAdvanced ' + q))), []);
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '/adv-' + width + '.png', fullPage: true });
      assert.deepEqual(s.errors, []); passed++; console.log('PASS AI ครบข้อมูล แผงเปิดทับ หน้าตั้งค่า ' + width + 'px');
    } catch (e) { failed++; console.log('FAIL AI/ตั้งค่า ' + width, (e.stack || e.message).split('\n').slice(0, 12).join(' ')); }
    errors.push(...s.errors); await s.b.close();
  }));
  // ───────── ปุ่มย้อนกลับปิดทีละชั้น · เตือนภาษี · การ์ด 2×2 · ธีม ─────────
  await Promise.all([[360, 800], [390, 844], [680, 760]].map(async ([width, height]) => {
    const s = await lib.open({ width, height }, '', { fake: {} }), p = s.p, wait = () => p.waitForTimeout(120);
    const layers = () => p.evaluate(() => layerOpen.map(e => e.id).join()), depth = () => p.evaluate(() => [layerDepth, (history.state && history.state.layer) || 0, layerBusy].join()), back = async () => { await p.goBack(); await wait(); };
    try {
      await p.goto(p.url() + '?start'); await p.waitForTimeout(700); // มีหน้าก่อนหน้าให้เห็นว่า Back ออกจากแอปเมื่อไหร่
      const url = p.url();
      // ซ้อน 2 ชั้น: Back ปิดชั้นบนสุดก่อน
      await p.evaluate(() => showPage('overview')); await p.click('#ovNw'); await wait(); await p.click('#nwBody .bill-chip'); await wait(); assert.equal(await layers(), 'nw-modal,nw-item-modal'); assert.equal(await depth(), '2,2,false');
      await back(); assert.equal(await layers(), 'nw-modal'); await back(); assert.equal(await layers(), ''); assert.equal(await depth(), '0,0,false'); assert.equal(p.url(), url);
      // ปิดเองด้วย ✕ พื้นหลัง และ Esc: ประวัติไม่ค้าง
      await p.click('#ovTax'); await wait(); await p.click('#tax-modal .nw-x'); await wait(); assert.equal(await depth(), '0,0,false');
      await p.click('#aiTopBtn'); await wait(); assert.equal(await depth(), '1,1,false'); await p.mouse.click(5, 5); await wait(); assert.equal(await depth(), '0,0,false');
      await p.click('#aiTopBtn'); await wait(); await back(); assert.equal(await vis(p, '#aihCard'), false); assert.equal(await p.locator('#aihBackdrop.open').count(), 0);
      await p.evaluate(() => { openModal('nw-modal'); openModal('cf-modal'); }); await wait(); assert.equal(await depth(), '2,2,false'); await p.keyboard.press('Escape'); await wait(); assert.equal(await depth(), '0,0,false');
      // สลับแผงในจังหวะเดียว และปิดแล้วเปิดทันที
      await p.evaluate(() => openModal('nw-modal')); await wait(); await p.evaluate(() => { closeModal('nw-modal'); openModal('cf-modal'); }); await wait(); assert.equal(await depth(), '1,1,false');
      await p.evaluate(async () => { closeModal('cf-modal'); await 0; await 0; openModal('tax-modal'); }); await wait(); assert.equal(await layers(), 'tax-modal'); assert.equal(await depth(), '1,1,false'); await back(); assert.equal(await layers(), '');
      // ฟอร์มบิล: Back = ยกเลิก
      await p.evaluate(() => billOpenManual()); await wait(); await back(); assert.deepEqual(await p.evaluate(() => [layerOpen.length, billState.drafts.length]), [0, 0]);
      // ลิงก์จากแอป Android ตอนแผงเปิดอยู่: เปิดแผงใหม่ได้ ของเดิมไม่ถูกปิด และ #go ไม่กลับมา
      await p.evaluate(() => openModal('nw-modal')); await wait(); await p.evaluate(() => { location.hash = '#go=bill-add'; }); await p.waitForTimeout(300);
      assert.equal(await layers(), 'nw-modal,billAddModal'); assert.equal(await p.evaluate(() => location.hash), ''); await back(); assert.equal(await layers(), 'nw-modal'); await back(); assert.equal(await layers(), ''); assert.equal(await p.evaluate(() => document.getElementById('page-bills').classList.contains('active')), true);
      // โหลดหน้าใหม่ตอนแผงเปิด แล้วไม่ต้องกด Back เกิน
      await p.goto('about:blank'); await p.goto(url); await p.waitForTimeout(700); await p.evaluate(() => openModal('nw-modal')); await wait(); await p.reload(); await p.waitForTimeout(700); assert.equal(await depth(), '0,0,false'); await p.goBack(); assert.equal(p.url(), 'about:blank', 'ไม่มีแผงเปิด Back ครั้งเดียวต้องออก'); await p.goto(url); await p.waitForTimeout(700);

      // เตือนภาษี
      const al = () => p.evaluate(() => { renderAlerts(); return billAlerts().filter(a => a.key.startsWith('tax:')).map(a => a.text).join('|'); }), day = d => p.evaluate(d => { window.todayISO = () => d; }, d);
      const inc = (y, income) => p.evaluate(([y, income]) => FB.replace('tax_years', String(y), { year: y, income, withheld: null, sso: 0, pvd: 0, gpf: 0, spouse: false, child: 0, child2: 0, parent: 0, disabled: 0 }), [y, income]);
      await day('2027-01-05'); assert.match(await al(), /ยังไม่ได้ใส่รายได้ปี 2569/); await p.evaluate(() => showPage('overview')); await p.click('#alertBar [data-key^="tax:"] .al-txt'); await wait(); assert.match(await p.innerText('#tax-years .active'), /2569/); await back(); assert.equal(await layers(), '');
      await inc(2569, 1000000); await wait(); assert.equal(await al(), ''); await p.evaluate(() => FB.replace('trades', 'r1', { type: 'BUY', asset: 'KRMF', totalThb: 5000, dateISO: '2026-05-01' })); await wait(); assert.match(await al(), /ปี 2569 มี 1 เรื่องรอตรวจ/);
      await day('2027-04-08'); assert.notEqual(await al(), ''); await day('2027-04-09'); assert.equal(await al(), ''); await day('2027-11-01'); assert.equal(await al(), '', 'ยังไม่กรอกรายได้ปีนี้ = เงียบ');
      await inc(2570, 1000000); await wait(); const t = await al(); assert.match(t, /RMF \/ Thai ESG เต็มสิทธิก่อนสิ้นปี ลดภาษีได้อีกประมาณ ฿/);
      // 1,000,000 − 100,000 − 60,000 = 840,000 → 83,000 · หักเพิ่ม 300,000 + 100,000 = 440,000 → 21,500
      assert.ok(t.includes('฿61,500'), t); await day('2027-10-31'); assert.equal(await al(), ''); await day('2027-11-01'); await inc(2570, 200000); await wait(); assert.equal(await al(), '', 'ไม่ต้องเสียภาษีอยู่แล้ว = เงียบ'); await inc(2570, 1000000);

      // การ์ด 2×2: ตัวเลขใหญ่สุดต้องไม่ล้น และซ่อนยอดได้
      await p.evaluate(async () => { await FB.add('networth_items', { kind: 'savings', name: 'ก', value: 98765432, asOf: '2027-11-01' }); await FB.add('cashflow_items', { type: 'in', name: 'เงินเดือน', amount: 90000, date: '2027-11-25', repeat: 'monthly' }); showPage('overview'); scrollTo(0, 0); }); await wait();
      assert.match(await p.innerText('#heroNw'), /ความมั่งคั่งสุทธิ ฿98,765,432/); assert.match(await p.innerText('#ovCf'), /฿98,765,432/);
      const q = await rect(p, '.ov-quad'); assert.ok(q.h < 200, 'สูง ' + q.h); assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll('.ov-quad .ovc-big, .ov-quad .ovc-h')].filter(e => e.scrollWidth > e.clientWidth).map(e => e.textContent)), []);
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '/ov-' + width + '.png' });
      // ธีม: ตามระบบ → บังคับมืด/สว่าง → กลับตามระบบ
      const bg = async () => (await wait(), p.evaluate(() => [document.documentElement.dataset.theme, getComputedStyle(document.body).color].join())); await p.emulateMedia({ colorScheme: 'light' }); const light = await bg(); await p.emulateMedia({ colorScheme: 'dark' }); const dark = await bg(); assert.ok(light.startsWith('light') && dark.startsWith('dark') && light !== dark);
      await p.evaluate(() => showPage('settings')); await p.click('#thPick [data-v=light]'); assert.equal(await bg(), light); await p.emulateMedia({ colorScheme: 'light' }); await p.click('#thPick [data-v=dark]'); assert.equal(await bg(), dark); assert.equal(await p.getAttribute('#thPick [data-v=dark]', 'aria-pressed'), 'true');
      assert.ok((await rect(p, '#thCard')).y < (await rect(p, '#pvCard')).y); if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '/dset-' + width + '.png' });
      await p.evaluate(() => { pvToggle(); showPage('overview'); scrollTo(0, 0); }); await wait(); for (const e of ['.hero-card', '.ov-quad', '#alertBar']) assert.ok(!/฿\s?\d/.test(await p.innerText(e)), 'ยอดหลุดใน ' + e); if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '/dov-' + width + '.png' });
      await p.evaluate(() => pvToggle()); await p.evaluate(() => { pvCovered = true; pvPaint(); }); assert.equal(await p.evaluate(() => getComputedStyle(document.getElementById('pvScreen')).backgroundColor), 'rgb(22, 17, 19)'); await p.evaluate(() => { pvCovered = false; pvPaint(); });
      await p.evaluate(() => thSet('auto')); assert.equal(await bg(), light); assert.equal(await p.evaluate(() => localStorage.getItem('folio_theme')), null);
      assert.deepEqual(s.errors, []); passed++; console.log('PASS ย้อนกลับ เตือนภาษี การ์ด 2×2 ธีม ' + width + 'px');
    } catch (e) { failed++; console.log('FAIL ย้อนกลับ/ธีม ' + width, (e.stack || e.message).split('\n').slice(0, 14).join(' ')); }
    errors.push(...s.errors); await s.b.close();
  }));
  // ───────── แอปเฟส 8: ลดหย่อนภาษี (window.FB ของจริง + Firebase จำลอง) ─────────
  await Promise.all([[360, 800], [680, 760]].map(async ([width, height]) => {
    const base = 'users/nattapat/', now = new Date(), ad = now.getFullYear() - (now.getMonth() < 3 || (now.getMonth() === 3 && now.getDate() <= 8) ? 1 : 0), day = ad + '-03-05', Y = ad + 543;
    const trade = (asset, totalThb, type) => ({ type: type || 'BUY', asset, price: 10, qty: totalThb / 10, currency: 'THB', totalThb, dateISO: day, dateStr: '5 มี.ค.', broker: '' });
    const s = await lib.open({ width, height }, '', { fake: {
      [base + 'trades/r1']: trade('K-GTECHRMF', 30000), [base + 'trades/r2']: trade('K-GTECHRMF', 20000), [base + 'trades/e1']: trade('KTHAIESG', 40000), [base + 'trades/v1']: trade('VOO', 999),
      [base + 'transactions/b1']: { date: day, type: 'expense', category: 'insurance', merchant: '<img src=x onerror=alert(1)>', payMethod: 'transfer', card: '', amount: 24000, amountThb: 24000, currency: 'THB' },
      [base + 'transactions/b2']: { date: day, type: 'expense', category: 'donation', merchant: 'วัด', payMethod: 'transfer', card: '', amount: 1000, amountThb: 1000, currency: 'THB' }
    } }), p = s.p;
    const text = q => p.innerText(q), docs = k => p.evaluate(k => Object.fromEntries(Object.entries(window.__fs.docs).filter(([x]) => x.includes('/' + k + '/')).map(([x, v]) => [x.split('/').pop(), v])), k);
    const row = (q, t) => p.locator(q + ' .nw-row', { hasText: t }), ok = () => p.click('#tax-item-modal .btn-primary'), opened = q => p.locator(q + '.open').count();
    const fits = q => p.evaluate(q => { const e = document.querySelector(q + ' .modal'); return e.scrollWidth <= e.clientWidth && document.documentElement.scrollWidth <= innerWidth; }, q);
    const small = q => p.evaluate(q => [...document.querySelectorAll(q + ' button, ' + q + ' summary')].filter(b => b.offsetParent && b.getBoundingClientRect().height < 44).map(b => b.textContent), q);
    try {
      assert.match(await text('#ovTax'), new RegExp('ปี ' + Y + '[\\s\\S]*รอตรวจ 4 เรื่อง')); assert.deepEqual(await docs('tax_items'), {}, 'ห้ามนับเองก่อนยืนยัน');
      await p.click('#ovTax'); await p.click('text=+ ใส่รายได้'); await p.click('#tax-year-modal .btn-primary'); assert.equal(await opened('#tax-year-modal'), 1, 'ไม่ใส่รายได้ต้องบันทึกไม่ได้');
      await p.fill('#tax-income', '1000000'); await p.fill('#tax-withheld', '90000'); await p.fill('#tax-sso', '10500'); await p.fill('#tax-pvd', '50000'); await p.fill('#tax-parent', '3'); await p.click('#tax-year-modal .btn-primary'); assert.equal(await opened('#tax-year-modal'), 1);
      await p.fill('#tax-parent', '1'); assert.ok(await fits('#tax-year-modal')); await p.click('#tax-year-modal .btn-primary'); assert.equal(await opened('#tax-year-modal'), 0);
      const yd = (await docs('tax_years'))[Y]; assert.deepEqual([yd.year, yd.income, yd.withheld, yd.parent, yd.spouse], [Y, 1000000, 90000, 1, false]);
      // 1,000,000 − 40,000 − 100,000 − (90,000 + 10,500 + 10,000) = 749,500 → ภาษี 64,925
      assert.match(await text('#tax-top'), /ได้คืนประมาณ[\s\S]*฿25,075[\s\S]*฿64,925[\s\S]*฿749,500/);
      // กองเดียวกันยืนยันทีเดียว ได้เอกสารละรายการซื้อ
      await row('#tax-sug', 'K-GTECHRMF').click(); assert.deepEqual([await p.inputValue('#tax-kind'), await p.inputValue('#tax-amount'), await p.isDisabled('#tax-amount')], ['rmf', '50000', true]); await ok();
      assert.deepEqual(Object.keys(await docs('tax_items')).sort(), ['trade_r1', 'trade_r2']); assert.match(await text('#tax-kinds'), /RMF[\s\S]*฿50,000/); assert.equal(await row('#tax-sug', 'K-GTECHRMF').count(), 0);
      assert.match(await text('#tax-top'), /฿57,425/); // 699,500 → 27,500 + 199,500 × 15%
      // บิลต้องเลือกสิทธิเอง และแก้ยอดได้โดยไม่แตะบิล
      await row('#tax-sug', '<img').click(); await ok(); assert.equal(await opened('#tax-item-modal'), 1, 'ไม่เลือกสิทธิต้องบันทึกไม่ได้'); assert.ok(await fits('#tax-item-modal'));
      await p.selectOption('#tax-kind', 'life'); await p.fill('#tax-amount', '20000'); await ok(); assert.equal((await docs('tax_items')).bill_b1.amount, 20000); assert.equal((await docs('transactions')).b1.amountThb, 24000); assert.equal(await p.locator('#tax-modal img').count(), 0);
      // ไม่ใช้ แล้วนำกลับได้
      await row('#tax-sug', 'วัด').click(); await p.click('#tax-skip-btn'); assert.equal(await row('#tax-sug', 'วัด').count(), 0); await p.click('#tax-skip summary'); await row('#tax-skip', 'วัด').click(); assert.equal(await row('#tax-sug', 'วัด').count(), 1);
      // เพิ่มเอง แก้ ลบ
      await p.locator('#tax-modal .nw-head .bill-chip', { hasText: 'เพิ่ม' }).click(); await p.selectOption('#tax-kind', 'home'); await p.fill('#tax-amount', '120000'); await ok(); assert.match(await text('#tax-kinds'), /เกินสิทธิ ใช้ได้ ฿100,000/);
      await p.locator('#tax-kinds details[data-k=home] summary').click(); await p.locator('#tax-kinds details[data-k=home] .tax-sub').click(); assert.equal(await p.inputValue('#tax-amount'), '120000');
      await p.fill('#tax-amount', '80000'); await ok(); assert.match(await text('#tax-kinds'), /เหลือ ฿20,000|ไม่ได้ใช้ ฿20,000/);
      assert.ok(await p.locator('#tax-kinds details[data-k=home]').evaluate(d => d.open), 'วาดใหม่แล้วต้องยังเปิดอยู่');
      if (process.env.SHOT) { await p.screenshot({ path: process.env.SHOT + '/tax-' + width + '.png' }); await p.evaluate(() => document.querySelector('#tax-modal .modal').scrollTo(0, 560)); await p.screenshot({ path: process.env.SHOT + '/tax2-' + width + '.png' }); }
      await p.locator('#tax-kinds details[data-k=home] .tax-sub').click(); p.once('dialog', d => d.accept()); await p.click('#tax-del'); await p.waitForTimeout(50); assert.equal(await p.locator('#tax-kinds details[data-k=home]').count(), 0);
      // ลบรายการซื้อต้นทาง = ไม่นับและเตือน
      await p.evaluate(() => FB.del('trades', 'r1')); await p.waitForTimeout(50); assert.match(await text('#tax-top'), /ต้นทางของ 1 รายการ/); assert.match(await text('#tax-kinds'), /RMF[\s\S]*฿20,000/);
      // ไม่ล้นจอ ปุ่มแตะง่าย ซ่อนยอดไม่หลุด
      assert.ok(await fits('#tax-modal')); for (const q of ['#tax-modal', '#tax-item-modal', '#tax-year-modal']) assert.deepEqual(await small(q), []);
      await p.evaluate(() => pvToggle()); await p.waitForTimeout(80); for (const q of ['#ovTax', '#tax-top', '#tax-sug', '#tax-info', '#tax-kinds']) assert.ok(!/฿\s?\d/.test(await text(q)), 'ยอดหลุดใน ' + q);
      assert.equal(await p.evaluate(() => getComputedStyle(document.querySelector('#tax-income')).webkitTextSecurity), 'disc'); await p.evaluate(() => pvToggle());
      // ปีภาษีแยกกัน
      const ys = await p.locator('#tax-years button').count(); if (ys > 1) { await p.locator('#tax-years button:not(.active)').click(); assert.match(await text('#tax-top'), /ใส่รายได้ทั้งปีก่อน/); assert.match(await text('#tax-info'), /ยังไม่ใส่/); }
      assert.deepEqual(s.errors, []); passed++; console.log('PASS แอปเฟส 8: ลดหย่อนภาษี ' + width + 'px');
    } catch (e) { failed++; console.log('FAIL แอปเฟส 8 ' + width, (e.stack || e.message).split('\n').slice(0, 12).join(' ')); }
    errors.push(...s.errors); await s.b.close();
  }));
  if (errors.length) { failed++; console.log('FAIL: มี JS error ' + errors.length + ' รายการ'); }
  console.log(failed ? `\n${failed} FAILED, ${passed} passed` : `\nALL ${passed} PASSED`);
  process.exit(failed ? 1 : 0);
})();
