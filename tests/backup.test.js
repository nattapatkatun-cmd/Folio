// ไฟล์สำรอง (js/backup.js): ครบทุก collection, ไม่มีความลับ, ตรวจไฟล์ก่อนเขียน, เทียบกับของที่มี
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const src = read('js/backup.js');
const env = (store = {}) => {
  const keys = Object.keys(store);
  const s = { localStorage: { length: keys.length, key: i => keys[i], getItem: k => store[k] } };
  vm.createContext(s); vm.runInContext(src + '\n;globalThis.COLS = Object.keys(BK_COLS);', s);
  return s;
};
const plain = v => JSON.parse(JSON.stringify(v));
const file = (collections, more) => JSON.stringify({ app: 'folio', kind: 'backup', version: 1, createdAt: '2026-12-31T00:00:00Z', collections, local: {}, ...more });

test('ทุก collection ที่แอปเขียนต้องอยู่ในไฟล์สำรอง', () => {
  const code = ['index.html', ...fs.readdirSync(path.join(__dirname, '..', 'js')).filter(f => f !== 'backup.js').map(f => 'js/' + f)].map(read).join('\n');
  const used = new Set([...code.matchAll(/\b(?:FB|fb)\.(?:add|put|setDoc|setDocAcked|replace|update|listen)\(\s*'(\w+)'/g)].map(m => m[1]));
  used.delete('_test');
  assert.ok(used.size >= 10);
  assert.deepEqual([...used].sort(), [...env().COLS].sort());
});

test('ส่งออก: เฉพาะค่าในเครื่องที่อนุญาต ไม่มี API key/รหัส/URL', () => {
  const s = env({ folio_p10_targets: '{"us":50}', folio_yoy_snapshot_2026: '{"a":1}', folio_GEMINI_KEY_0: 'SECRET1', folio_AV_KEY_1: 'SECRET2', folio_SHEET_KEY: 'SECRET3', folio_PORTFOLIO_SHEET_URL: 'SECRET4', folio_aiHubThread: 'SECRET5' });
  const t = s.bkFile({ holdings: {} });
  assert.ok(!t.includes('SECRET'));
  assert.deepEqual(JSON.parse(t).local, { folio_p10_targets: '{"us":50}', folio_yoy_snapshot_2026: '{"a":1}' });
});

test('เวลาของ Firestore ไป-กลับเป็นชนิดเดิม รวมที่ซ้อนอยู่ข้างใน', () => {
  const s = env();
  const data = { createdAt: { seconds: 5, nanoseconds: 7 }, list: [{ at: { seconds: 1, nanoseconds: 0 } }], n: null, seconds: 3 };
  const enc = plain(s.bkEncode(data));
  assert.deepEqual(enc, { createdAt: { __ts: [5, 7] }, list: [{ at: { __ts: [1, 0] } }], n: null, seconds: 3 });
  assert.deepEqual(plain(s.bkDecode(enc, (a, b) => ({ TS: [a, b] }))), { createdAt: { TS: [5, 7] }, list: [{ at: { TS: [1, 0] } }], n: null, seconds: 3 });
});

test('ไฟล์ที่ผิดถูกปฏิเสธทั้งไฟล์', () => {
  const s = env(), bad = (t, re) => assert.throws(() => s.bkParse(t), e => re.test(e.message));
  bad('{"app":"folio"', /ไม่ใช่ JSON/);
  bad('null', /ไม่ใช่ไฟล์สำรอง/);
  bad('{"holdings":[]}', /ไม่ใช่ไฟล์สำรอง/);
  bad(file({ dca: { a: {} } }, { version: 2 }), /รุ่นใหม่กว่า/);
  bad(file({ evil: { a: {} } }), /ไม่รู้จัก/);
  bad(file({ constructor: { a: {} } }), /ไม่รู้จัก/);
  for (const id of ['a/b', '..', '__x__', '']) bad(file({ dca: { [id]: {} } }), /เสียหาย/);
  bad(file({ dca: { a: [] } }), /เสียหาย/);
  bad(file({ dca: { a: { t: { __ts: ['x', 0] } } } }), /เสียหาย/);
  bad(file({ dca: {} }), /ไม่มีข้อมูล/);
});

test('ไฟล์กำหนด URL/รหัสของ Sheet หรือคีย์อื่นในเครื่องไม่ได้', () => {
  const s = env();
  const f = s.bkParse(file({ settings: { urls: { PORTFOLIO_SHEET_URL: 'https://evil.example' }, bill: { owner: 'x' } } }, { local: { folio_SHEET_KEY: '"x"', folio_PROXY_URL: '"y"', folio_peak_value: '100', folio_p10_targets: '{เสีย' } }));
  assert.deepEqual(plain(f.docs), [{ col: 'settings', id: 'bill', data: { owner: 'x' } }]);
  assert.deepEqual(plain(f.local), { folio_peak_value: '100' });
});

test('แผนกู้คืน: เขียนเฉพาะที่ต่าง ไม่แตะที่ไม่มีในไฟล์ และ transactions มาก่อน subscriptions', () => {
  const s = env();
  const f = s.bkParse(file({ subscriptions: { s1: { n: 1 } }, transactions: { same: { b: 1, a: { d: 1, c: 2 } }, changed: { v: 2 }, added: { v: 3 } } }));
  const p = s.bkPlan(f, { transactions: { same: { a: { c: 2, d: 1 }, b: 1 }, changed: { v: 1 }, extra: { v: 9 } } });
  assert.deepEqual(plain(p.rows.transactions), { add: 1, change: 1, same: 1, keep: 1 });
  assert.deepEqual(plain(p.write.map(d => d.col + '/' + d.id)), ['transactions/changed', 'transactions/added', 'subscriptions/s1']);
});

test('ล้างสำเนาตั้งค่าบัตรครบทุกคีย์ที่ billLoadSettings เขียนลงเครื่อง', () => {
  const bill = read('js/bill.js'), at = bill.indexOf("get('settings', 'bill')");
  const keys = [...bill.slice(at, bill.indexOf('\n}\n', at)).matchAll(/setItem\('folio_bill_(\w+)'/g)].map(m => m[1]);
  assert.ok(keys.length >= 10);
  const s = env(); vm.runInContext('globalThis.K = BK_BILL_LOCAL', s);
  assert.deepEqual([...new Set(keys)].sort(), plain(s.K).sort());
});
