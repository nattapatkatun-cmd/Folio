// สำรอง/กู้คืนข้อมูลทั้งหมดเป็นไฟล์ JSON ไฟล์เดียว (แอปเฟส 2)
// รูปแบบ: { app: 'folio', kind: 'backup', version, createdAt, collections: { <ชื่อ>: { <id>: ข้อมูล } }, local: { <คีย์>: ข้อความ } }
// เวลาของ Firestore เก็บเป็น { __ts: [วินาที, นาโนวินาที] } ให้กู้คืนกลับเป็นชนิดเดิม
// เพิ่ม collection ใหม่ในแอปเมื่อไร ต้องเพิ่มที่นี่ด้วย (tests/backup.test.js ตรวจให้)
const BK_VERSION = 1;
// ลำดับนี้คือลำดับที่เขียนตอนกู้คืน: transactions มาก่อน subscriptions เพื่อให้ตัวสร้างรายการ Subscription เห็นรายการเดิมและไม่สร้างซ้ำ
const BK_COLS = { holdings: 'หลักทรัพย์ในพอร์ต', trades: 'ประวัติซื้อขาย', dca: 'แผน DCA', portfolioSnapshots: 'มูลค่าพอร์ตรายวัน',
  transactions: 'บิล/รายการ', budget_expenses: 'งบรายจ่าย', budget_savings: 'เป้าออม', signals: 'Watchlist', networth_items: 'สินทรัพย์และหนี้ที่กรอกเอง', networth_months: 'ความมั่งคั่งรายเดือน', cashflow_items: 'รายการเงินล่วงหน้า', tax_items: 'สิทธิลดหย่อนภาษี', tax_years: 'รายได้และครอบครัวสำหรับภาษี', settings: 'ตั้งค่า (บัตร, รายได้, ความเสี่ยง)', subscriptions: 'Subscription' };
// settings/urls มีรหัสของ Sheet และเป็นตัวกำหนดว่ารหัสถูกส่งไปที่ไหน → ไม่ส่งออก และไม่รับจากไฟล์
// settings/due คำนวณใหม่ทุกครั้งที่เปิดแอป (billDuePush)
const bkSkip = (col, id) => col === 'settings' && (id === 'urls' || id === 'due');
// ค่าที่อยู่เฉพาะในเครื่อง ไม่มีใน Firestore · ไม่มี API key และ cache
const bkLocalOk = k => ['folio_p10_targets', 'folio_p10_fund_targets', 'folio_bmCustomTickers', 'folio_peak_value'].includes(k) || /^folio_yoy_snapshot_\d{4}$/.test(k);
// สำเนาในเครื่องของ settings/bill (คีย์ folio_bill_* ที่ billLoadSettings เขียน)
const BK_BILL_LOCAL = ['owner', 'cards', 'fx_fee', 'card_fees', 'card_profiles', 'card_last4', 'rw_mode2', 'rw_milebaht', 'statements', 'custom_cats'];

const bkIsObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
function bkEncode(v) {
  if (Array.isArray(v)) return v.map(bkEncode);
  if (!bkIsObj(v)) return v;
  if (typeof v.seconds === 'number' && typeof v.nanoseconds === 'number') return { __ts: [v.seconds, v.nanoseconds] };
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, bkEncode(x)]));
}
function bkDecode(v, ts) {
  if (Array.isArray(v)) return v.map(x => bkDecode(x, ts));
  if (!bkIsObj(v)) return v;
  if (Array.isArray(v.__ts)) return ts(v.__ts[0], v.__ts[1]);
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, bkDecode(x, ts)]));
}
// ข้อความที่เท่ากันเมื่อข้อมูลเท่ากัน ไม่ขึ้นกับลำดับคีย์
function bkSame(v) {
  return JSON.stringify(v, (k, x) => (bkIsObj(x) ? Object.fromEntries(Object.keys(x).sort().map(n => [n, x[n]])) : x));
}

// อ่านและตรวจไฟล์ทั้งหมดก่อนเขียนอะไร — ผิดจุดเดียว = ไม่กู้คืนเลย
function bkParse(text) {
  let f;
  try { f = JSON.parse(text); } catch (e) { throw new Error('ไฟล์ไม่ใช่ JSON หรือโหลดมาไม่ครบ'); }
  if (!bkIsObj(f) || f.app !== 'folio' || f.kind !== 'backup' || !bkIsObj(f.collections)) throw new Error('ไม่ใช่ไฟล์สำรองของ Folio');
  if (!Number.isInteger(f.version) || f.version < 1) throw new Error('ไม่รู้เวอร์ชันของไฟล์');
  if (f.version > BK_VERSION) throw new Error('ไฟล์มาจาก Folio รุ่นใหม่กว่า รีเฟรชแอปแล้วลองใหม่');
  const tsOk = v => !bkIsObj(v) && !Array.isArray(v) ? true
    : !Array.isArray(v) && '__ts' in v ? Array.isArray(v.__ts) && v.__ts.length === 2 && v.__ts.every(Number.isInteger) && v.__ts[1] >= 0 && v.__ts[1] < 1e9 && Math.abs(v.__ts[0]) < 6e10
    : Object.values(v).every(tsOk);
  const docs = [];
  for (const col of Object.keys(f.collections)) {
    if (!Object.hasOwn(BK_COLS, col) || !bkIsObj(f.collections[col])) throw new Error('ไฟล์มีข้อมูลที่ไม่รู้จัก: ' + col.slice(0, 40));
  }
  for (const col of Object.keys(BK_COLS)) {
    for (const [id, data] of Object.entries(f.collections[col] || {})) {
      if (bkSkip(col, id)) continue;
      if (!id || id.length > 500 || id.includes('/') || /^\.\.?$|^__.*__$/.test(id) || !bkIsObj(data) || !tsOk(data)) throw new Error('ข้อมูลใน ' + col + ' เสียหาย');
      docs.push({ col, id, data });
    }
  }
  const local = {};
  for (const [k, v] of Object.entries(bkIsObj(f.local) ? f.local : {})) {
    if (!bkLocalOk(k) || typeof v !== 'string') continue;
    try { JSON.parse(v); } catch (e) { continue; }
    local[k] = v;
  }
  if (!docs.length) throw new Error('ไฟล์ไม่มีข้อมูล');
  return { createdAt: String(f.createdAt || ''), docs, local };
}
// เทียบไฟล์กับของที่มีตอนนี้ → จำนวนต่อชนิด และเฉพาะรายการที่ต้องเขียน
function bkPlan(file, now) {
  const rows = {}, write = [];
  for (const col of Object.keys(BK_COLS)) rows[col] = { add: 0, change: 0, same: 0, keep: Object.keys(now[col] || {}).filter(id => !bkSkip(col, id)).length };
  for (const d of file.docs) {
    const r = rows[d.col], cur = (now[d.col] || {}), has = Object.hasOwn(cur, d.id);
    if (has) r.keep--;
    if (has && bkSame(cur[d.id]) === bkSame(d.data)) { r.same++; continue; }
    r[has ? 'change' : 'add']++;
    write.push(d);
  }
  return { rows, write };
}

// ─── ทำงานกับ Firestore และหน้าจอ ───
async function bkReadAll() {
  const FB = await whenFB(), cols = {};
  await Promise.all(Object.keys(BK_COLS).map(async col => {
    cols[col] = Object.fromEntries((await FB.dump(col)).filter(d => !bkSkip(col, d.id)).map(d => [d.id, bkEncode(d.data)]));
  }));
  return cols;
}
function bkFile(collections) {
  const local = {};
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (bkLocalOk(k)) local[k] = localStorage.getItem(k); }
  return JSON.stringify({ app: 'folio', kind: 'backup', version: BK_VERSION, createdAt: new Date().toISOString(), collections, local }, null, 1);
}
function bkDownload(text, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
const bkStamp = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return todayISO() + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()); };
function bkSay(html, ok) {
  const el = document.getElementById('bkOut');
  el.innerHTML = html; el.style.color = ok === true ? 'var(--green)' : ok === false ? 'var(--amber)' : 'var(--text2)';
}
const bkWhy = e => (e && e.code === 'unavailable') || navigator.onLine === false ? 'ต้องต่ออินเทอร์เน็ตก่อน' : esc((e && e.message) || String(e));

let _bkBusy = false, _bkPending = null;
async function bkOnce(fn) {
  if (_bkBusy) return;
  _bkBusy = true;
  try { await fn(); } finally { _bkBusy = false; }
}
function backupExport() {
  return bkOnce(async () => {
    _bkPending = null;
    bkSay('กำลังอ่านข้อมูลทั้งหมด...');
    try {
      const cols = await bkReadAll();
      const n = Object.values(cols).reduce((s, c) => s + Object.keys(c).length, 0);
      if (!n) { bkSay('⚠️ ไม่พบข้อมูลให้สำรอง', false); return; }
      bkDownload(bkFile(cols), 'folio-backup-' + bkStamp() + '.json');
      bkSay('✅ สร้างไฟล์สำรองแล้ว ' + n.toLocaleString() + ' รายการ เช็กในโฟลเดอร์ดาวน์โหลด', true);
    } catch (e) { bkSay('⚠️ สำรองไม่สำเร็จ: ' + bkWhy(e), false); }
  });
}
function backupPick(file) {
  if (!file) return;
  return bkOnce(async () => {
    _bkPending = null;
    bkSay('กำลังตรวจไฟล์...');
    try {
      const parsed = bkParse(await file.text());
      const plan = bkPlan(parsed, await bkReadAll());
      const localN = Object.keys(parsed.local).filter(k => localStorage.getItem(k) !== parsed.local[k]).length;
      if (!plan.write.length && !localN) { bkSay('✅ ข้อมูลตรงกับไฟล์อยู่แล้ว ไม่ต้องกู้คืน', true); return; }
      _bkPending = { parsed };
      const when = new Date(parsed.createdAt);
      bkSay('<div style="margin-bottom:6px;"><strong>ไฟล์สำรองเมื่อ ' + (isNaN(when) ? 'ไม่ทราบวันที่' : esc(when.toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' }))) + '</strong></div>' +
        '<div style="overflow-x:auto;"><table style="width:100%;border-collapse:collapse;font-size:11.5px;"><tr style="color:var(--text3);text-align:right;"><th style="text-align:left;font-weight:500;">ข้อมูล</th><th style="font-weight:500;">เพิ่ม</th><th style="font-weight:500;">เขียนทับ</th><th style="font-weight:500;">คงไว้</th></tr>' +
        Object.entries(plan.rows).filter(([, r]) => r.add + r.change + r.same + r.keep).map(([c, r]) =>
          '<tr style="border-top:0.5px solid var(--border);text-align:right;"><td style="text-align:left;padding:4px 0;">' + BK_COLS[c] + '</td><td>' + r.add + '</td><td>' + r.change + '</td><td>' + (r.same + r.keep) + '</td></tr>').join('') + '</table></div>' +
        '<div style="font-size:11px;color:var(--text3);margin:6px 0;line-height:1.6;">รายการที่ไม่มีในไฟล์จะไม่ถูกลบ' + (localN ? ' · ค่าในเครื่องนี้ที่จะเปลี่ยน ' + localN + ' ค่า (เช่น เป้าสัดส่วนพอร์ต)' : '') + ' · Google Sheet ไม่ถูกแก้</div>' +
        '<div style="display:flex;gap:8px;"><button class="btn-primary" style="flex:1;font-size:12px;" onclick="backupRestore()">สำรองของปัจจุบัน แล้วกู้คืน</button><button class="btn-ghost" style="font-size:12px;" onclick="backupCancel()">ยกเลิก</button></div>');
    } catch (e) { bkSay('⚠️ ใช้ไฟล์นี้ไม่ได้: ' + bkWhy(e), false); }
  });
}
function backupCancel() { if (_bkBusy) return; _bkPending = null; bkSay('ยกเลิกแล้ว ไม่มีอะไรเปลี่ยน'); }
function backupRestore() {
  if (!_bkPending) return;
  return bkOnce(async () => {
    const { parsed } = _bkPending;
    _bkPending = null;
    let done = 0, total = 0;
    try {
      bkSay('กำลังสำรองข้อมูลปัจจุบัน...');
      const now = await bkReadAll(); // อ่านใหม่: ข้อมูลอาจเปลี่ยนไประหว่างดูสรุป
      bkDownload(bkFile(now), 'folio-before-restore-' + bkStamp() + '.json');
      const FB = await whenFB(), write = bkPlan(parsed, now).write;
      total = write.length;
      bkSay('กำลังกู้คืน 0/' + total + ' — อย่าเพิ่งปิดหน้านี้');
      await FB.writeDocs(write.map(d => ({ col: d.col, id: d.id, data: bkDecode(d.data, FB.ts) })), n => { done = n; bkSay('กำลังกู้คืน ' + n + '/' + total + ' — อย่าเพิ่งปิดหน้านี้'); });
      Object.entries(parsed.local).forEach(([k, v]) => localStorage.setItem(k, v));
      // billLoadSettings เขียนเฉพาะฟิลด์ที่มีในเอกสาร → ล้างของเดิมก่อน ไม่งั้นค่าที่ไฟล์เก่าไม่มีจะค้างและถูกส่งขึ้นไปทับทีหลัง
      if (parsed.docs.some(d => d.col === 'settings' && d.id === 'bill')) BK_BILL_LOCAL.forEach(k => localStorage.removeItem('folio_bill_' + k));
      localStorage.removeItem('folio_bill_settings_dirty'); // ให้เปิดใหม่แล้วดึงตั้งค่าบัตรจากที่กู้คืน ไม่ใช่ส่งของเก่าในเครื่องขึ้นไปทับ
      bkSay('✅ กู้คืนแล้ว ' + total.toLocaleString() + ' รายการ กำลังเปิดแอปใหม่...', true);
      setTimeout(() => location.reload(), 1500);
    } catch (e) {
      bkSay('⚠️ กู้คืนไม่ครบ (' + done + '/' + total + '): ' + bkWhy(e) + ' · เลือกไฟล์เดิมแล้วกู้คืนซ้ำได้ รายการจะไม่ซ้ำ', false);
    }
  });
}
