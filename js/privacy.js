// ซ่อนยอดเงิน + ล็อกแอป + ม่านบังตอนสลับแอป (แอปเฟส 3)
// โหลดใน <head> แบบไม่ defer: ต้องขึ้นหน้าล็อกก่อนที่ข้อมูลจะถูกวาดครั้งแรก
// เป็นการล็อก "หน้าจอ" บนเครื่องนี้ ไม่ใช่การเข้ารหัสข้อมูล

// ═══ ซ่อนยอด: เปลี่ยนเฉพาะตัวหนังสือที่แสดง (Text/title) และจำของจริงไว้ใน pvReal — state และ Firestore ไม่เปลี่ยน ═══
// .pv-public = ข้อมูลตลาด ไม่ต้องซ่อน · .pv-amt = ตัวเลขส่วนตัวที่ไม่มีหน่วยเงินกำกับ ซ่อนทุกตัว (ชนะ .pv-public)
const PV_HIDE = 'folio_hide_amounts', PV_LOCK = 'folio_lock', PV_VEIL = 'folio_veil', PV_RESET = 'folio_lock_reset', PV_SEEN = 'folio_lock_seen';
const PV_LOCK_AFTER = 60000; // พับแอปนานกว่านี้แล้วล็อก — สั้นกว่านี้การถ่ายบิล/เลือกรูปจะโดนล็อกทุกครั้ง
const PV_DOTS = '••••';
const PV_NUM = '\\d[\\d,]*(?:\\.\\d+)?(?:\\s?(?:[kKMB](?![A-Za-z])|ล้าน))?';
const PV_CUR = '(?:THB|USD|EUR|GBP|JPY|CNY|HKD|SGD|KRW|TWD|AUD|CAD|CHF|VND|MYR|IDR|INR)';
const PV_MONEY = new RegExp([
  '([฿$€£¥]\\s?)[-−+]?' + PV_NUM,
  '(\\b' + PV_CUR + '\\s?)[-−+]?' + PV_NUM,
  PV_NUM + '(?=\\s?(?:บาท|หุ้น|หน่วย|' + PV_CUR + '\\b))',
  '\\d{1,3}(?:,\\d{3})+(?![\\d,])(?:\\.\\d+)?(?!\\s?รายการ)'
].join('|'), 'g');
function pvMask(s, all) {
  return String(s).replace(all ? /()()\d[\d,]*(?:\.\d+)?/g : PV_MONEY, (m, a, b) => (a || b || '') + PV_DOTS);
}

const pvReal = new WeakMap(); // Text/Attr → { real, shown }
let pvHidden = localStorage.getItem(PV_HIDE) === '1', pvWatcher = null;
function pvNode(n) {
  const el = n.nodeType === 2 ? n.ownerElement : n.parentElement;
  const was = pvReal.get(n);
  const real = was && n.nodeValue === was.shown ? was.real : n.nodeValue;
  let shown = real;
  // <option> ที่ไม่มี value ใช้ข้อความเป็นค่า ห้ามแก้
  if (pvHidden && el && /\d/.test(real) && !el.closest('script,style,textarea,option:not([value])')) {
    const all = !!el.closest('.pv-amt');
    if (all || !el.closest('.pv-public')) shown = pvMask(real, all);
  }
  if (shown === real) pvReal.delete(n); else pvReal.set(n, { real, shown });
  if (n.nodeValue !== shown) n.nodeValue = shown;
}
function pvTree(root) {
  if (root.nodeType === 3) return pvNode(root);
  if (root.nodeType !== 1) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) pvNode(w.currentNode);
  if (root.hasAttribute('title')) pvNode(root.getAttributeNode('title'));
  root.querySelectorAll('[title]').forEach(e => pvNode(e.getAttributeNode('title')));
}
function pvSeen(list) {
  for (const m of list) {
    if (m.type === 'childList') m.addedNodes.forEach(pvTree);
    else if (m.type === 'characterData') pvNode(m.target);
    else if (m.target.hasAttribute('title')) pvNode(m.target.getAttributeNode('title'));
  }
}
function pvApply() {
  document.documentElement.classList.toggle('pv-hide', pvHidden);
  if (pvHidden && !pvWatcher) {
    pvWatcher = new MutationObserver(pvSeen); // ทำงานก่อนเบราว์เซอร์วาด ยอดจริงจึงไม่แวบขึ้นมา
    pvWatcher.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['title'] });
  }
  if (document.body) pvTree(document.body);
  if (typeof Chart !== 'undefined') Object.values(Chart.instances || {}).forEach(c => c.update('none'));
  pvButton();
}
function pvButton() {
  const b = document.getElementById('pvBtn'); if (!b) return;
  b.textContent = pvHidden ? '🙈' : '👁️';
  b.setAttribute('aria-label', pvHidden ? 'แสดงยอดเงิน' : 'ซ่อนยอดเงิน');
  b.setAttribute('aria-pressed', String(pvHidden));
}
function pvToggle() {
  pvHidden = !pvHidden;
  localStorage.setItem(PV_HIDE, pvHidden ? '1' : '0');
  pvApply();
}
// ข้อความบนกราฟ (canvas) ที่ตัวเฝ้าหน้าเว็บมองไม่เห็น
function pvText(s) { return pvHidden ? pvMask(s, true) : s; }
// อ่านข้อความจากหน้าจอไปใช้ต่อ (ส่งให้ AI / คัดลอกไปอีกที่) ต้องได้ยอดจริง ไม่ใช่จุด
function pvRead(el, prop) {
  if (!pvHidden) return el[prop];
  pvHidden = false; pvTree(el);
  const v = el[prop];
  pvHidden = true; pvTree(el);
  return v;
}

// ═══ หน้าล็อก/ม่าน: อยู่นอก <body> เพื่อปิด body ทั้งก้อน (inert) ระหว่างล็อก ═══
// หน้าโหลดใหม่ (แตะแจ้งเตือน/แชร์รูป/อัปเดตเวอร์ชัน) ใช้กติกาเดียวกับการพับแอป: ปลดไว้ไม่เกิน PV_LOCK_AFTER ไม่ถามซ้ำ
// PV_SEEN = เวลาล่าสุดที่หน้านี้เปิดอยู่แบบปลดล็อกแล้ว (ถ้าพับอยู่ = เวลาที่เริ่มพับ)
const pvFresh = () => { const ms = Date.now() - Number(localStorage.getItem(PV_SEEN) || NaN); return ms >= 0 && ms < PV_LOCK_AFTER; };
const pvMark = () => { if (!pvLocked && localStorage.getItem(PV_LOCK)) localStorage.setItem(PV_SEEN, String(pvAway || Date.now())); };
let pvLeaving = 0, pvAskTimer = 0, pvAbort = null;
let pvLocked = !!localStorage.getItem(PV_LOCK) && !pvFresh(), pvCovered = false, pvAway = document.visibilityState === 'hidden' ? Date.now() : 0, pvAsking = false, pvTried = false, pvWaiting = [];
let pvScreen = null;
function pvPaint() {
  const on = pvLocked || pvCovered;
  if (!pvScreen) {
    if (!on) return;
    pvScreen = document.createElement('div');
    pvScreen.id = 'pvScreen';
    pvScreen.setAttribute('role', 'dialog'); pvScreen.setAttribute('aria-label', 'Folio ถูกบังไว้');
    // สไตล์อยู่ในนี้ทั้งหมด: ต้องบังได้แม้ css/app.css ยังไม่มาหรือเป็นเวอร์ชันเก่า
    pvScreen.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#F7F1F4;color:#4A3B44;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:24px;text-align:center;font-family:system-ui,sans-serif;';
    pvScreen.innerHTML = '<img src="icons/icon-192.png" alt="" width="72" height="72" style="border-radius:18px;" onerror="this.remove()"><div style="font-size:22px;font-weight:600;">Folio</div>' +
      '<div id="pvLockUi" style="display:none;flex-direction:column;align-items:center;gap:12px;max-width:320px;">' +
      '<button type="button" id="pvUnlockBtn" style="font:inherit;font-size:15px;font-weight:600;min-height:48px;padding:0 26px;border:0;border-radius:99px;background:#C23F60;color:#fff;cursor:pointer;">🔓 ปลดล็อก</button>' +
      '<div id="pvMsg" role="status" style="font-size:13px;line-height:1.6;min-height:21px;"></div>' +
      '<button type="button" id="pvLostBtn" style="font:inherit;font-size:12.5px;min-height:44px;border:0;background:none;color:#6E5A65;text-decoration:underline;cursor:pointer;">สแกนไม่ได้? ออกจากระบบเพื่อตั้งใหม่</button></div>';
    pvScreen.querySelector('#pvUnlockBtn').onclick = () => pvUnlock();
    pvScreen.querySelector('#pvLostBtn').onclick = () => pvLost();
    // กันม่านค้าง: ถ้าเบราว์เซอร์ไม่ส่ง focus กลับมา แตะครั้งเดียวก็เปิด
    pvScreen.addEventListener('click', () => { if (!pvLocked) { pvCovered = false; pvPaint(); } });
    document.documentElement.appendChild(pvScreen);
  }
  pvScreen.style.display = on ? 'flex' : 'none';
  pvScreen.querySelector('#pvLockUi').style.display = pvLocked ? 'flex' : 'none';
  if (document.body) document.body.inert = pvLocked;
}
function pvMsg(t) { const m = document.getElementById('pvMsg'); if (m) m.textContent = t; }

// รอจนปลดล็อก (รูปที่แชร์มาและลิงก์จากแอป Android ทำต่อหลังจากนี้)
function pvUnlocked() { return pvLocked ? new Promise(r => pvWaiting.push(r)) : Promise.resolve(); }
function pvOpen() {
  pvLocked = false; pvCovered = false; pvPaint();
  pvAway = document.visibilityState === 'hidden' ? Date.now() : 0; // หน้าสแกนนิ้วพับเราไว้: เริ่มนับใหม่หลังปลด ไม่ใช่ตั้งแต่เริ่มถาม
  pvMark();
  pvWaiting.splice(0).forEach(r => r());
}

// ═══ สแกนนิ้ว/หน้า/PIN ของเครื่อง (WebAuthn) ═══
const pvRandom = n => crypto.getRandomValues(new Uint8Array(n));
const pvB64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const pvBytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function pvVerify() {
  const { id } = JSON.parse(localStorage.getItem(PV_LOCK));
  const c = await navigator.credentials.get({ signal: pvAbort ? pvAbort.signal : undefined, publicKey: {
    challenge: pvRandom(32), userVerification: 'required', timeout: 60000,
    allowCredentials: [{ type: 'public-key', id: pvBytes(id), transports: ['internal'] }]
  } });
  // บิต UV = เครื่องยืนยันตัวคนแล้วจริง ไม่ใช่แค่แตะ
  if (!c || !(new Uint8Array(c.response.authenticatorData)[32] & 4)) throw new Error('เครื่องไม่ได้ยืนยันตัวตน');
}
async function pvUnlock() {
  if (pvAsking || !pvLocked) return;
  pvAsking = true; pvAbort = new AbortController(); pvMsg('');
  try { await pvVerify(); pvOpen(); }
  catch (e) { if (!pvAbort.signal.aborted) pvMsg(e && e.name === 'NotAllowedError' ? 'ยังไม่ได้ปลดล็อก แตะปุ่มเพื่อลองอีกครั้ง' : 'ปลดล็อกไม่สำเร็จ: ' + ((e && e.message) || e)); }
  finally { pvAsking = false; pvAbort = null; }
}
// ถามเองครั้งเดียวต่อการล็อกหนึ่งครั้ง (เบราว์เซอร์ให้ถามได้เฉพาะตอนหน้านี้อยู่หน้าสุด)
function pvAutoAsk() {
  if (!pvLocked || pvTried || pvLeaving || document.visibilityState !== 'visible' || !document.hasFocus()) return;
  pvTried = true; pvUnlock();
}
async function pvLost() {
  if (!confirm('ออกจากระบบและยกเลิกการล็อกบนเครื่องนี้?\nจากนั้นล็อกอิน Google ใหม่ แล้วตั้งล็อกอีกครั้งใน ⚙️')) return;
  if (!window.FBAuth) { pvMsg('แอปยังโหลดไม่เสร็จ ลองอีกครั้งในอีกสักครู่'); return; }
  localStorage.setItem(PV_RESET, '1'); // onAuthStateChanged รีโหลดหน้าทันทีที่ออก จึงให้มันเป็นคนล้างล็อก
  try { await FBAuth.signOut(); pvSignedOut(); }
  catch (e) { localStorage.removeItem(PV_RESET); pvMsg('ออกจากระบบไม่สำเร็จ: ' + ((e && e.message) || e)); }
}
function pvSignedOut() {
  if (!localStorage.getItem(PV_RESET)) return;
  localStorage.removeItem(PV_RESET); localStorage.removeItem(PV_LOCK); localStorage.removeItem(PV_SEEN);
  pvOpen(); pvSettings();
}

// ═══ พับ/สลับแอป ═══
// blur ใช้เฉพาะจอสัมผัส: บนคอมแค่คลิกหน้าต่างอื่นก็ blur แล้ว
const pvVeilOn = () => localStorage.getItem(PV_VEIL) !== '0';
function pvLeave() { if (pvVeilOn()) { pvCovered = true; pvPaint(); } }
function pvBack() {
  if (document.visibilityState !== 'visible') return;
  const away = pvAway ? Date.now() - pvAway : 0;
  pvAway = 0;
  if (localStorage.getItem(PV_LOCK) && !pvLocked && (away < 0 || away >= PV_LOCK_AFTER)) { pvLocked = true; pvTried = false; pvMsg(''); }
  if (document.hasFocus()) pvCovered = false;
  pvPaint();
  // แตะแจ้งเตือนตอนแอปเปิดค้าง: หน้าเก่าโผล่แวบเดียวแล้วถูกแทนด้วยหน้าใหม่ — รอให้รู้ก่อน ไม่งั้นถามทั้งสองหน้า
  clearTimeout(pvAskTimer); pvAskTimer = setTimeout(pvAutoAsk, 400);
}
// หน้านี้กำลังจะถูกแทน: หน้าใหม่เป็นคนถาม · ถ้าสุดท้ายไม่ได้ไปไหน ค่อยกลับมาถามเอง
window.addEventListener('beforeunload', () => {
  pvMark();
  if (pvLocked) pvTried = false;
  if (pvAbort) pvAbort.abort();
  clearTimeout(pvLeaving); pvLeaving = setTimeout(() => { pvLeaving = 0; pvAutoAsk(); }, 10000);
});
window.addEventListener('pagehide', pvMark);
// กลับมาจาก bfcache: ตัวจับเวลาถูกแช่ไว้ ต้องล้างเอง
window.addEventListener('pageshow', e => { if (e.persisted) { clearTimeout(pvLeaving); pvLeaving = 0; pvBack(); } });
// อีกหน้าหนึ่งของแอปเพิ่งปลดล็อก → หน้านี้ไม่ต้องถามซ้ำ
window.addEventListener('storage', e => { if (e.key === PV_SEEN && pvLocked && pvFresh()) { if (pvAbort) pvAbort.abort(); pvOpen(); } });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { pvAway = pvAway || Date.now(); pvMark(); pvLeave(); } else pvBack();
});
window.addEventListener('blur', () => { if (matchMedia('(pointer: coarse)').matches && !document.hasFocus()) pvLeave(); });
window.addEventListener('focus', pvBack);

// ═══ การ์ดใน ⚙️ ═══
function pvSettings(msg) {
  const on = !!localStorage.getItem(PV_LOCK), b = document.getElementById('pvLockBtn');
  if (!b) return;
  b.textContent = on ? 'ปิดการล็อก' : 'เปิดการล็อก';
  document.getElementById('pvLockState').textContent = msg || (on ? '✅ ล็อกอยู่บนเครื่องนี้' : 'ยังไม่ได้ล็อก');
  document.getElementById('pvVeilBox').checked = pvVeilOn();
}
async function pvLockToggle() {
  if (pvAsking) return;
  pvAsking = true;
  try {
    if (localStorage.getItem(PV_LOCK)) {
      await pvVerify(); // คนที่ปิดล็อกได้ต้องเป็นคนที่ปลดล็อกได้
      localStorage.removeItem(PV_LOCK); localStorage.removeItem(PV_SEEN);
      return pvSettings();
    }
    if (!window.PublicKeyCredential || !await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())
      return pvSettings('⚠️ เครื่องหรือเบราว์เซอร์นี้ใช้ไม่ได้ ตั้งล็อกหน้าจอของเครื่องก่อน แล้วลองใหม่');
    const c = await navigator.credentials.create({ publicKey: {
      challenge: pvRandom(32), rp: { name: 'Folio' }, user: { id: pvRandom(16), name: 'Folio', displayName: 'ล็อกแอป Folio' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }], timeout: 60000,
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' }
    } });
    localStorage.setItem(PV_LOCK, JSON.stringify({ id: pvB64(c.rawId) }));
    pvSettings();
  } catch (e) {
    pvSettings((e && e.name === 'NotAllowedError' ? '⚠️ ยังไม่ได้ยืนยันตัวตน ไม่มีอะไรเปลี่ยน' : '⚠️ ไม่สำเร็จ: ' + ((e && e.message) || e)));
  } finally { pvAsking = false; }
}
function pvVeilSet(on) { localStorage.setItem(PV_VEIL, on ? '1' : '0'); }

pvPaint();
if (pvHidden) pvApply();
document.addEventListener('DOMContentLoaded', () => { pvPaint(); pvButton(); pvSettings(); pvAutoAsk(); });
