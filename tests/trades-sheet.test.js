// ส่ง trade ไปแท็บ Trades ของ Portfolio Sheet: ฝั่งแอป (p17TradeRowToSheet / p17SyncTradeToSheet / p17RemoveTradeFromSheet ใน js/advisor.js)
// และฝั่ง Apps Script ในเทมเพลตของ p17CopyAppScript (append_trade / delete_trade) รันกับชีตจำลอง
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'advisor.js'), 'utf8');
const fnSrc = name => {
  const start = src.indexOf('async function ' + name + '(');
  assert.ok(start >= 0, name + ' ไม่มีใน advisor.js');
  return src.slice(start, src.indexOf('\n}\n', start) + 3);
};
const APP = ['p17PostTradeToSheet', 'p17TradeRowToSheet', 'p17SyncTradeToSheet', 'p17RemoveTradeFromSheet'].map(fnSrc).join('\n');

const KEY = 'ab'.repeat(24);
// sheetRequestUrl อยู่ใน portfolio.js
const pf = fs.readFileSync(path.join(__dirname, '..', 'js', 'portfolio.js'), 'utf8');
const URL_FN = pf.slice(pf.indexOf('function sheetRequestUrl('), pf.indexOf('\n}\n', pf.indexOf('function sheetRequestUrl(')) + 3);

function appEnv(reply) {
  const calls = [], toasts = [];
  const sandbox = {
    window: { _PORTFOLIO_SHEET_URL: 'https://script.example/exec' },
    localStorage: { getItem: () => null },
    URLSearchParams, JSON, Number, String, console: { error() {} },
    showToast: m => toasts.push(m),
    fetch: async url => {
      const p = Object.fromEntries(new URL(url).searchParams);
      calls.push(p);
      return { json: async () => reply(p) };
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(URL_FN + APP, sandbox);
  return { s: sandbox, calls, toasts };
}
const okReply = p => (p.action === 'update_holding' ? { ok: true, row: 3, newQty: 1, newAvgCost: 1 } : { ok: true, row: 2 });
const TRADE = { type: 'BUY', asset: 'K-US500X-A(A)', price: 14.9344, qty: 669.5683, currency: 'THB', totalThb: 10000, fee: 0, dateISO: '2026-12-20', broker: 'KBank' };

test('บันทึก trade ใหม่: ปรับ Portfolio_NAV ก่อน แล้วเพิ่มแถว Trades พร้อม Trade ID และทุกคอลัมน์', async () => {
  const { s, calls, toasts } = appEnv(okReply);
  await s.p17SyncTradeToSheet(TRADE, 'abc123');
  assert.deepEqual(calls.map(c => c.action + ':' + (c.tradeType || '')), ['update_holding:BUY', 'append_trade:']);
  const a = calls[1];
  assert.deepEqual({ ...a }, { action: 'append_trade', id: 'abc123', date: '2026-12-20', type: 'BUY', asset: 'K-US500X-A(A)',
    price: '14.9344', qty: '669.5683', valueThb: '10000', fee: '0', broker: 'KBank', currency: 'THB' });
  assert.ok(!toasts.some(t => t.includes('Trades')), 'สำเร็จต้องไม่มี toast ของแท็บ Trades');
});

test('แก้ไข trade: ย้อนของเดิม → ส่งของใหม่ → เขียนทับแถวเดิมด้วย id เดิม', async () => {
  const { s, calls } = appEnv(okReply);
  await s.p17SyncTradeToSheet({ ...TRADE, totalThb: 12000 }, 'abc123', TRADE);
  assert.deepEqual(calls.map(c => c.action + ':' + (c.tradeType || c.id)), ['update_holding:UNDO_BUY', 'update_holding:BUY', 'append_trade:abc123']);
  assert.equal(calls[2].valueThb, '12000');
});

test('ลบ trade: ย้อน Portfolio_NAV แล้วลบแถวของ id นั้น', async () => {
  const { s, calls } = appEnv(okReply);
  await s.p17RemoveTradeFromSheet(TRADE, 'abc123');
  assert.deepEqual(calls.map(c => c.action + ':' + (c.tradeType || c.id)), ['update_holding:UNDO_BUY', 'delete_trade:abc123']);
});

test('Portfolio_NAV ล้มเหลว (เครือข่าย) ก็ยังเขียนแถว Trades', async () => {
  const { s, calls } = appEnv(p => { if (p.action === 'update_holding') throw new Error('net'); return { ok: true }; });
  await s.p17SyncTradeToSheet(TRADE, 'abc123');
  assert.deepEqual(calls.map(c => c.action), ['update_holding', 'append_trade']);
});

test('Apps Script ยังไม่อัปเดต (ตอบข้อมูลพอร์ตแทน) → เตือนให้อัปเดต · ไม่มี id → ไม่ส่งแถว Trades', async () => {
  const old = appEnv(p => (p.action === 'update_holding' ? { ok: true } : { timestamp: 'x', holdings: [] }));
  assert.equal(await old.s.p17TradeRowToSheet('append_trade', 'abc123', TRADE), false);
  assert.ok(old.toasts.some(t => t.includes('อัปเดต Apps Script')));
  const noId = appEnv(okReply);
  await noId.s.p17SyncTradeToSheet(TRADE, null);
  assert.deepEqual(noId.calls.map(c => c.action), ['update_holding']);
});

// ── ฝั่ง Apps Script: ดึงโค้ดจากเทมเพลตใน p17CopyAppScript แล้วรันกับชีตจำลอง ──
const tpl = src.match(/function p17CopyAppScript\(key\) \{\n[^\n]*\n  const code = `([\s\S]*?)`;/);
const GAS = vm.runInNewContext('`' + tpl[1] + '`').replace('__FOLIO_KEY__', KEY);

function fakeSheet(rows) {
  const data = rows.map(r => r.slice());
  const width = () => Math.max(0, ...data.map(r => r.length));
  const cell = (r, c) => (data[r - 1] && data[r - 1][c - 1] !== undefined ? data[r - 1][c - 1] : '');
  const sh = {
    data, formats: {},
    getLastRow: () => { let n = data.length; while (n && data[n - 1].every(v => v === '')) n--; return n; },
    getLastColumn: width,
    getRange: (r, c, nr = 1, nc = 1) => ({
      getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => cell(r + i, c + j))),
      setValues: v => v.forEach((row, i) => row.forEach((x, j) => {
        while (data.length < r + i) data.push([]);
        data[r + i - 1][c + j - 1] = x;
      })),
      setNumberFormat: f => { sh.formats[r + ',' + c] = f; },
    }),
    insertRowBefore: r => data.splice(r - 1, 0, []),
    deleteRow: r => data.splice(r - 1, 1),
  };
  return sh;
}
function gasEnv(tabs) {
  const sheets = {};
  for (const [k, v] of Object.entries(tabs)) sheets[k] = fakeSheet(v);
  const sandbox = {
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: n => sheets[n] || null, insertSheet: n => (sheets[n] = fakeSheet([])) }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: t => ({ setMimeType: () => JSON.parse(t) }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
  };
  vm.createContext(sandbox);
  vm.runInContext(GAS, sandbox);
  return { get: e => sandbox.doGet({ parameter: { folioKey: KEY, ...e } }), raw: sandbox, sheets };
}
const HEAD6 = ['วันที่', 'ประเภท', 'หลักทรัพย์', 'ราคา', 'จำนวน', 'มูลค่า(THB)'];
const ADD = { action: 'append_trade', id: 'abc123', date: '2026-12-20', type: 'BUY', asset: 'K-US500X-A(A)', price: '14.9344', qty: '669.5683', valueThb: '10000', fee: '0', broker: 'KBank', currency: 'THB' };

test('GAS append_trade: แท็บเดิม 6 คอลัมน์ → เติมหัวที่ขาดต่อท้าย, แถวใหม่อยู่บนสุด, ค่าเป็นตัวเลข/วันที่', () => {
  const g = gasEnv({ Trades: [HEAD6, ['16 ก.ค.', 'BUY', 'K-ATECH', 11.7098, 1562.79, 18300]] });
  const r = g.get(ADD);
  assert.deepEqual({ ...r }, { ok: true, row: 2, updated: false });
  const d = g.sheets.Trades.data;
  assert.deepEqual(d[0], HEAD6.concat(['ค่าธรรมเนียม', 'โบรกเกอร์', 'สกุลเงิน', 'Trade ID']));
  assert.equal(d[1][0].getFullYear() * 10000 + (d[1][0].getMonth() + 1) * 100 + d[1][0].getDate(), 20261220);
  assert.deepEqual(d[1].slice(1), ['BUY', 'K-US500X-A(A)', 14.9344, 669.5683, 10000, 0, 'KBank', 'THB', 'abc123']);
  assert.equal(d[2][2], 'K-ATECH', 'แถวเดิมเลื่อนลงไป ไม่หาย');
});

test('GAS append_trade ซ้ำ id เดิม = เขียนทับแถวเดิม (แก้ไข) · delete_trade ลบเฉพาะแถวนั้น', () => {
  const g = gasEnv({ Trades: [HEAD6] });
  g.get(ADD);
  g.get({ ...ADD, id: 'zzz', asset: 'SCBGOLDH' });
  const u = g.get({ ...ADD, valueThb: '12000' });
  assert.equal(u.updated, true);
  const d = g.sheets.Trades.data;
  assert.equal(d.filter(r => r[9] === 'abc123').length, 1);
  assert.equal(d.find(r => r[9] === 'abc123')[5], 12000);
  assert.deepEqual({ ...g.get({ action: 'delete_trade', id: 'abc123' }) }, { ok: true, deleted: 1 });
  assert.deepEqual(d.slice(1).map(r => r[9]), ['zzz']);
  assert.deepEqual({ ...g.get({ action: 'delete_trade', id: 'abc123' }) }, { ok: true, deleted: 0 });
});

test('GAS: ยังไม่มีแท็บ Trades → สร้างพร้อมหัวตาราง · ไม่มี id → ok:false', () => {
  const g = gasEnv({});
  assert.equal(g.get(ADD).ok, true);
  assert.equal(g.sheets.Trades.data[0].length, 10);
  assert.equal(g.sheets.Trades.data[1][9], 'abc123');
  assert.equal(g.get({ action: 'append_trade' }).ok, false);
});

test('GAS nav_history: วันละ 1 จุดต่อกอง (ราคาล่าสุดของวันตามเวลาไทย) เรียงวันที่ ข้ามแถวไม่มีราคา', () => {
  const at = s => new Date(s); // เวลา UTC ชัดเจน
  const g = gasEnv({ History: [
    ['Snapshot Date', 'Asset', 'Price', 'Qty', 'Market Value', 'Allocation %', 'Source'],
    [at('2026-12-16T04:00:00Z'), 'K-VIETNAM', 12.9, 0, '', 0, ''],
    [at('2026-12-16T10:00:00Z'), 'K-VIETNAM', 13.0, 0, '', 0, ''],   // 17:00 ไทย วันเดียวกัน → ใช้ตัวนี้
    [at('2026-12-16T18:00:00Z'), 'K-VIETNAM', 13.1, 0, '', 0, ''],   // 01:00 ไทย = วันที่ 17
    [at('2026-12-16T10:00:00Z'), 'SCBGOLDH', '', 0, '', 0, ''],
    ['18/4/2026, 23:35:29', 'SCBGOLDH', 21.5254, 0, '', 0, ''],
  ] });
  const r = g.get({ action: 'nav_history' });
  assert.equal(r.ok, true);
  assert.deepEqual(r.series['K-VIETNAM'], [['2026-12-16', 13.0], ['2026-12-17', 13.1]]);
  assert.deepEqual(r.series.SCBGOLDH, [['2026-04-18', 21.5254]]);
  assert.equal(gasEnv({}).get({ action: 'nav_history' }).ok, false);
});

test('GAS ล็อกด้วยรหัส: ไม่มีรหัส/รหัสผิด อ่านและแก้อะไรไม่ได้ ทั้ง GET และ POST', () => {
  const g = gasEnv({ Trades: [HEAD6] });
  const denied = { ok: false, error: 'unauthorized' };
  for (const k of [undefined, '', 'k2']) {
    for (const action of [undefined, 'update_holding', 'clear_append', 'append_trade', 'delete_trade', 'nav_history']) {
      assert.deepEqual({ ...g.raw.doGet({ parameter: { ...ADD, tab: 'Trades', action, folioKey: k } }) }, denied);
    }
    assert.deepEqual({ ...g.raw.doPost({ postData: { contents: JSON.stringify({ action: 'update_holding', folioKey: k }) } }) }, denied);
  }
  assert.deepEqual({ ...g.raw.doGet() }, denied);
  assert.deepEqual(g.sheets.Trades.data, [HEAD6]);
});

test('แอปแนบรหัสไปเฉพาะ Portfolio Sheet · ยังไม่มีรหัส = ส่งเหมือนเดิม', () => {
  const { s } = appEnv(okReply);
  assert.equal(s.sheetRequestUrl('https://script.example/exec'), 'https://script.example/exec');
  s.window._SHEET_KEY = KEY;
  assert.equal(s.sheetRequestUrl('https://script.example/exec', { action: 'x' }), 'https://script.example/exec?action=x&folioKey=' + KEY);
  assert.equal(s.sheetRequestUrl('https://other.example/exec', { action: 'x' }), 'https://other.example/exec?action=x');
});

test('GAS ที่ยังไม่ได้ใส่รหัส หรือรหัสว่าง: ปิดไว้ ไม่ใช่เปิดให้ทุกคน', () => {
  const src = vm.runInNewContext('`' + tpl[1] + '`');
  for (const k of ['', '__FOLIO_KEY__']) {
    const box = { ContentService: { MimeType: {}, createTextOutput: t => ({ setMimeType: () => JSON.parse(t) }) } };
    vm.createContext(box); vm.runInContext(src.replace('__FOLIO_KEY__', k), box);
    assert.equal(box.doGet({ parameter: { folioKey: k } }).error, 'unauthorized');
    assert.equal(box.doGet({ parameter: {} }).error, 'unauthorized');
  }
});
