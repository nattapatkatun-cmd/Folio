// Cashflow ล่วงหน้า 90 วัน และเงินสำรองฉุกเฉิน (แอปเฟส 7)
// cashflow_items    = รายการล่วงหน้าที่กรอกเอง { type: 'in'|'out', name, amount, date, repeat: 'once'|'monthly'|'yearly' }
// settings/cashflow = { target (เดือน), fixed (นับฝากประจำ), essential: [หมวด], spend (ค่าใช้จ่ายทั่วไปต่อเดือนที่กรอกเอง, 0 = ใช้ค่าเฉลี่ย) }
// อย่างอื่นคำนวณสดจากบิล บัตร Subscription DCA และความมั่งคั่งสุทธิ ไม่เขียนทับของเดิม
const CF_DAYS = 90, CF_STALE_DAYS = 7;
const CF_DEFAULTS = { target: 6, fixed: false, essential: ['food', 'transport', 'bills', 'housing', 'health', 'insurance', 'family'], spend: 0 };
const CF_REPEAT = { once: 'ครั้งเดียว', monthly: 'ทุกเดือน', yearly: 'ทุกปี' };
const CF_ICON = { in: '💰', out: '📤', card: '💳', inst: '🗓️', sub: '🔁', dca: '📈' };

// วันที่ของรายการซ้ำในช่วง (after, to] · ยึดวันเริ่มต้นเสมอ วันที่ 31 จึงกลับมาเป็น 31 ในเดือนที่มี
function cfDates(start, months, after, to) {
  if (!months) return start > after && start <= to ? [start] : [];
  const ym = s => Number(s.slice(0, 4)) * 12 + Number(s.slice(5, 7)), out = [];
  for (let k = Math.max(0, Math.floor((ym(after) - ym(start)) / months)); ; k++) {
    const d = billInstDate(start, k * months);
    if (d > to) return out;
    if (d > after) out.push(d);
  }
}
// เฉลี่ยเดือนที่จบแล้ว (ไม่เกิน 3 เดือน เฉพาะเดือนที่มีรายจ่าย) · งวดผ่อนแยกจากค่าใช้จ่ายทั่วไป
// ไม่รวม Subscription เพราะคิดจากรายการที่สมัครอยู่โดยตรง รายปีจึงไม่ไปกองในเดือนที่ตัด · byCard = ส่วนของค่าใช้จ่ายทั่วไปที่รูดบัตรแต่ละใบ
function cfAverage(txs, today, essential) {
  const sum = { everyday: 0, inst: 0, essential: 0 }, byCard = {};
  let months = 0;
  for (let i = 1; i <= 3; i++) {
    const ym = billAddMonths(today.slice(0, 7), -i), inM = t => billInPeriod(t, ym);
    if (!(billTotals(inM, txs).consumption > 0)) continue;
    months++;
    const day = billTotals(t => inM(t) && !t.installmentId && !t.subscriptionId, txs), inst = billTotals(t => inM(t) && !!t.installmentId, txs);
    sum.everyday += Math.max(0, day.consumption);
    sum.inst += Math.max(0, inst.consumption);
    essential.forEach(k => { sum.essential += Math.max(0, day.byCat[k] || 0) + Math.max(0, inst.byCat[k] || 0); });
    Object.keys(day.cards).forEach(c => { if (day.cards[c].spent) byCard[c] = (byCard[c] || 0) + day.cards[c].spent; });
  }
  const avg = v => (months ? v / months : 0);
  return { months, everyday: avg(sum.everyday), inst: avg(sum.inst), essential: avg(sum.essential), byCard: Object.fromEntries(Object.entries(byCard).map(([c, v]) => [c, avg(v)])) };
}

// x = { today, rows (จาก nwCalc), txs, cards: [{ card, stmtDay, dueDay }], subs, dca: [{ name, amount, date }], items, cfg }
// ยอดเริ่ม = สิ้นวันนี้ → นับเฉพาะรายการหลังวันนี้ ยกเว้นหนี้บัตรและ DCA ที่ยังค้างอยู่ ซึ่งนับเป็นวันนี้
function cfCalc(x) {
  const today = x.today, end = billIsoAdd(today, CF_DAYS), cfg = { ...CF_DEFAULTS, ...x.cfg }, events = [], undated = [];
  const add = (date, kind, name, amount, late, est) => { if (amount && date <= end) events.push({ date: date < today ? today : date, kind, name, amount: nwRound(amount), late: !!late, est: nwRound(est || 0) }); };
  const cash = x.rows.filter(r => r.kind === 'cash' || r.kind === 'savings'), start = nwRound(cash.reduce((s, r) => s + r.value, 0));
  const avg = cfAverage(x.txs, today, cfg.essential), everyday = cfg.spend > 0 ? cfg.spend : avg.everyday, perDay = everyday * 12 / 365;
  // ส่วนที่รูดบัตรตามสัดส่วนเดิมไปออกวันครบกำหนดของบัตร ไม่งั้นเดือนแรกโดนหักทั้งบิลเก่าและยอดที่ยังไม่ถึงกำหนด
  const ownCards = x.cards.filter(c => c.stmtDay && c.dueDay), cardSum = ownCards.reduce((s, c) => s + (avg.byCard[c.card] || 0), 0), base = Math.max(avg.everyday, cardSum);
  const cardDay = name => (base > 0 ? perDay * (avg.byCard[name] || 0) / base : 0), cashDay = base > 0 ? perDay * (1 - cardSum / base) : perDay;
  const subs = [];
  let subMonthly = 0, subEssential = 0;
  x.subs.forEach(s => {
    if (!s.active || !/^\d{4}-\d{2}-\d{2}$/.test(s.startDate || '')) return;
    const amount = Number(s.amountThb) || (Number(s.amount) || 0) * (Number(s.fxToThb) || 1);
    subMonthly += amount / billSubStep(s.cycle);
    if (cfg.essential.includes(s.category)) subEssential += amount / billSubStep(s.cycle);
    cfDates(s.startDate, billSubStep(s.cycle), today, end).forEach(date => subs.push({ date, name: s.name || 'Subscription', amount, card: s.payMethod === 'card' ? (s.card || '').trim() : '' }));
  });
  // บัตร: เงินออกวันครบกำหนดของรอบ ไม่ใช่วันที่รูด
  const known = new Set();
  x.cards.forEach(c => {
    const r = x.rows.find(o => o.kind === 'card' && o.card === c.card), owed = r && r.value !== null ? r.value : 0;
    if (!c.stmtDay || !c.dueDay) return;
    known.add(c.card);
    let cyc = billRwCycle(c.stmtDay, today);
    const open = Math.min(owed, Math.max(0, nwCardSpend(x.txs, c.card, cyc.start, today))), closed = nwRound(owed - open);
    const due = billRwDue(billIsoAdd(cyc.start, -1), c.dueDay);
    if (closed > 0) add(due, 'card', c.card, -closed, due < today);
    for (let first = true; ; first = false, cyc = billRwCycle(c.stmtDay, billIsoAdd(cyc.end, 1))) {
      const pay = billRwDue(cyc.end, c.dueDay);
      if (pay > end) break;
      const from = first ? billIsoAdd(today, 1) : cyc.start;
      const sum = (first ? open : 0) + nwCardSpend(x.txs, c.card, from, cyc.end) + subs.filter(s => s.card === c.card && s.date >= from && s.date <= cyc.end).reduce((a, s) => a + s.amount, 0);
      const est = cardDay(c.card) * (nwDays(from, cyc.end) + 1);
      if (sum + est > 0) add(pay, 'card', c.card, -(Math.max(0, sum) + est), false, est);
    }
  });
  x.rows.filter(r => r.kind === 'card' && !known.has(r.card) && r.value !== 0).forEach(r => undated.push(r.card));
  subs.filter(s => !known.has(s.card)).forEach(s => add(s.date, 'sub', s.name, -s.amount));
  // รายการที่ลงวันล่วงหน้าไว้ (งวดผ่อน ฯลฯ) · จ่ายบิลบัตรล่วงหน้าไม่นับ เพราะอยู่ในยอดครบกำหนดแล้ว
  x.txs.forEach(t => {
    if (!(t.date > today) || t.category === 'cc_payment' || (t.payMethod === 'card' && known.has((t.card || '').trim()))) return;
    add(t.date, t.installmentId ? 'inst' : t.type === 'income' ? 'in' : 'out', t.merchant || 'รายการล่วงหน้า', (t.type === 'income' ? 1 : -1) * billAmtThb(t));
  });
  x.dca.forEach(d => add(d.date, 'dca', d.name, -d.amount, d.date < today));
  x.items.forEach(i => {
    if (!CF_REPEAT[i.repeat] || !/^\d{4}-\d{2}-\d{2}$/.test(i.date || '')) return;
    const dir = i.type === 'in' ? 1 : -1;
    cfDates(i.date, { once: 0, monthly: 1, yearly: 12 }[i.repeat], today, end).forEach(date => add(date, dir > 0 ? 'in' : 'out', i.name || (dir > 0 ? 'รายรับ' : 'รายจ่าย'), dir * (Number(i.amount) || 0)));
  });
  events.sort((a, b) => a.date.localeCompare(b.date) || b.amount - a.amount);

  const points = [];
  let bal = start, i = 0;
  for (let n = 0; n <= CF_DAYS; n++) {
    const date = billIsoAdd(today, n);
    if (n) bal -= cashDay;
    while (i < events.length && events[i].date === date) bal += events[i++].amount;
    points.push({ date, bal: nwRound(bal) });
  }
  const min = points.reduce((a, p) => (p.bal < a.bal ? p : a)), neg = points.find(p => p.bal < 0) || null;
  const stale = cash.reduce((a, r) => (r.asOf && (!a || r.asOf < a) ? r.asOf : a), '');

  // เงินสำรอง: หักหนี้บัตรก่อน เพราะต้องจ่ายไม่ว่ารายได้จะหยุดหรือไม่
  const funds = nwRound(start + (cfg.fixed ? x.rows.filter(r => r.kind === 'fixed').reduce((s, r) => s + r.value, 0) : 0));
  const cardDebt = nwRound(x.rows.filter(r => r.kind === 'card' && r.value !== null).reduce((s, r) => s + r.value, 0)), net = Math.max(0, nwRound(funds - cardDebt));
  // ยังไม่มีเดือนที่จบ → ใช้งวดผ่อนที่จะถึงแทนค่าเฉลี่ย
  const inst = avg.months ? avg.inst
    : x.txs.filter(t => t.installmentId && t.type === 'expense' && t.date > today && t.date <= end).reduce((s, t) => s + billAmtThb(t), 0) / 3;
  const monthly = nwRound(everyday + inst + subMonthly), essential = Math.min(monthly, nwRound(avg.essential + subEssential));
  return {
    hasCash: cash.length > 0, hasIncome: events.some(e => e.kind === 'in'), start, points, events, min, neg, undated, avgMonths: avg.months, onCard: cardSum > 0, everyday: nwRound(everyday), autoSpend: nwRound(avg.everyday),
    oldest: stale && nwDays(stale, today) > CF_STALE_DAYS ? stale : '', cfg,
    fund: { funds, cardDebt, net, monthly, essential, months: monthly > 0 ? net / monthly : null, monthsEssential: essential > 0 ? net / essential : null, target: cfg.target, goal: nwRound(cfg.target * monthly), short: Math.max(0, nwRound(cfg.target * monthly - net)) }
  };
}

// ─── ต่อกับข้อมูลในแอป ───
const cfState = { items: [], itemsLoaded: false, cfg: {}, cfgLoaded: false, cfgLoading: false, chart: null, form: null };
// DCA: รอบที่เลยกำหนดและยังไม่กดซื้อนับครั้งเดียว แล้วต่อด้วยรอบถัดไปตามความถี่
function cfDca(today) {
  const end = billIsoAdd(today, CF_DAYS), out = [];
  (state.dcaSchedules || []).forEach(d => {
    const amount = Number(d.amount) || 0;
    if (!(amount > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(d.nextISO || '')) return;
    let date = d.nextISO, late = date <= today ? date : '';
    while (date <= today) date = dcaNextFrom(date, d.freq, d.anchorDay);
    if (late) out.push({ name: 'DCA ' + d.ticker, amount, date: late });
    for (; date <= end; date = dcaNextFrom(date, d.freq, d.anchorDay)) out.push({ name: 'DCA ' + d.ticker, amount, date });
  });
  return out;
}
function cfNow() {
  const today = todayISO();
  return cfCalc({
    today, rows: nwNow().rows, txs: state.transactions || [], subs: state.subscriptions || [], dca: cfDca(today), items: cfState.items, cfg: cfState.cfg,
    cards: billCards().map(card => { const p = billRwProfile(card) || {}; return { card, stmtDay: p.stmtDay || null, dueDay: p.dueDay || null }; })
  });
}
function cfOnItems(docs) { cfState.items = docs; cfState.itemsLoaded = true; cfLoadCfg(); renderAlerts(); }
async function cfLoadCfg() {
  if (cfState.cfgLoaded || cfState.cfgLoading || !window.FB) return;
  cfState.cfgLoading = true;
  try { const d = await window.FB.get('settings', 'cashflow'); if (d) cfSetCfg(d); cfState.cfgLoaded = true; renderAlerts(); } catch (e) { console.warn('cashflow settings', e); }
  cfState.cfgLoading = false;
}
function cfSetCfg(d) {
  const c = cfState.cfg;
  if (Number(d.target) >= 1 && Number(d.target) <= 36) c.target = Number(d.target);
  if (typeof d.fixed === 'boolean') c.fixed = d.fixed;
  if (Array.isArray(d.essential)) c.essential = d.essential.filter(k => typeof k === 'string');
  if (Number(d.spend) >= 0) c.spend = Number(d.spend);
}
// เขียนเฉพาะช่องที่เปลี่ยน (merge) ค่าที่อีกเครื่องตั้งไว้จึงไม่ถูกทับ
function cfSave(patch) { cfSetCfg(patch); if (window.FB) window.FB.setDoc('settings', 'cashflow', patch); renderAlerts(); }
// เตือนเมื่อมีทั้งยอดเงินและรายรับแล้วเท่านั้น ไม่งั้นติดลบเสมอเพราะข้อมูลไม่ครบ
function cfAlert() {
  if (window.FB && !(cfState.itemsLoaded && cfState.cfgLoaded && nwState.itemsLoaded && window._billTxLoaded && window._billSettingsLoaded)) return null;
  const c = cfNow();
  if (!c.hasCash || !c.hasIncome || !c.neg) return null;
  const days = nwDays(todayISO(), c.neg.date);
  return { key: 'cash:' + c.neg.date, level: days <= 14 ? 'danger' : 'warn', sort: days, go: ['overview', 'cashflow'], text: `📉 เงินอาจติดลบ ${days ? 'วันที่ ' + nwDate(c.neg.date) : 'วันนี้'} · ต่ำสุด ${nwMoney(c.min.bal)}` };
}

// ─── หน้าจอ ───
const cfEl = k => document.getElementById('cf-' + k);
const cfMonths = v => (v === null ? '—' : v >= 99 ? '99+ เดือน' : (Math.floor(v * 10) / 10).toLocaleString('th-TH') + ' เดือน');
function cfPaint() {
  const el = document.getElementById('ovCf');
  if (!el) return;
  const c = cfNow(), f = c.fund;
  el.innerHTML = `<div class="ovc-h"><span>🔮 เงิน ${CF_DAYS} วันข้างหน้า</span><i>ดูรายละเอียด ›</i></div>` + (c.hasCash
    ? `<div class="ovc-row" style="margin:8px 0 0;"><div><span>ต่ำสุด ${nwDate(c.min.date)}</span><b class="${c.min.bal < 0 ? 'cf-neg' : ''}">${nwMoney(c.min.bal)}</b></div><div><span>เงินสำรองอยู่ได้</span><b>${cfMonths(f.months)}</b></div></div>
      <div class="ovc-n">${!c.hasIncome ? 'ยังไม่ได้ใส่เงินเดือน แตะเพื่อเพิ่ม' : c.oldest ? 'ยอดเงินฝากเก่ากว่า ' + CF_STALE_DAYS + ' วัน ควรอัปเดต' : f.months === null ? 'ยังไม่มีค่าใช้จ่ายให้คำนวณ' : f.short > 0 ? 'เป้า ' + f.target + ' เดือน ขาดอีก ' + billFmt0(f.short) : '✅ ถึงเป้า ' + f.target + ' เดือนแล้ว'}</div>`
    : '<div class="ovc-n">ใส่ยอดเงินสดหรือออมทรัพย์ก่อน แล้วแอปจะคาดการณ์ให้ แตะเพื่อเริ่ม</div>');
  if (document.getElementById('cf-modal').classList.contains('open')) cfPaintBody(c);
}
function cfRow(icon, name, sub, amount, open) {
  const tag = open ? 'button' : 'div';
  return `<${tag} class="nw-row" ${open ? `type="button" onclick="${open}"` : ''}><span class="nw-ic">${icon}</span><span class="nw-main"><b>${esc(name)}</b><small>${sub}</small></span><strong class="${amount > 0 ? 'cf-pos' : ''}">${(amount > 0 ? '+' : '−') + billFmt0(Math.abs(amount))}</strong></${tag}>`;
}
function cfPaintBody(c) {
  const f = c.fund, ev = e => cfRow(CF_ICON[e.kind], e.name, nwDate(e.date) + (e.late ? ' <em>' + (e.kind === 'card' ? 'เลยกำหนด ถ้าจ่ายแล้วให้บันทึกจ่ายบิลบัตร' : 'เลยกำหนด') + '</em>' : '') + (e.est ? ' · รวมยอดที่คาดว่าจะรูดอีก ' + billFmt0(e.est) : ''), e.amount);
  const pct = f.goal > 0 ? Math.min(100, Math.round(f.net / f.goal * 100)) : 0;
  const warn = [
    c.hasIncome ? '' : 'ยังไม่มีรายรับใน ' + CF_DAYS + ' วันนี้ กราฟจึงมีแต่เงินออก เพิ่มเงินเดือนก่อน',
    c.oldest ? 'ยอดเงินบางบัญชีเป็นของวันที่ ' + nwDate(c.oldest) + ' ควรอัปเดตก่อนดูผล' : '',
    c.undated.length ? 'ไม่รู้วันตัดรอบหรือวันครบกำหนดของ ' + c.undated.map(esc).join(', ') + ' จึงยังไม่อยู่ในกราฟ' : '',
    c.everyday > 0 ? '' : 'ยังไม่มีเดือนที่จบแล้วให้เฉลี่ย ใส่ค่าใช้จ่ายทั่วไปต่อเดือนในตั้งค่าด้านล่าง'
  ].filter(Boolean).map(t => `<div class="cf-warn">⚠️ ${t}</div>`).join('');
  cfEl('top').innerHTML = c.hasCash
    ? `<div class="nw-net"><small>ต่ำสุดวันที่ ${nwDate(c.min.date)}</small><span class="${c.min.bal < 0 ? 'cf-neg' : ''}">${nwMoney(c.min.bal)}</span></div>
      <div class="ovc-n">เริ่มจาก ${billFmt0(c.start)} · อีก ${CF_DAYS} วันเหลือ ${nwMoney(c.points[CF_DAYS].bal)}${c.neg ? ' · <span class="cf-neg">เริ่มติดลบ ' + nwDate(c.neg.date) + '</span>' : ''}</div>
      <div class="ovc-n">ใช้ยอดที่กรอกไว้ ไม่หักบิลที่จดเพิ่มทีหลัง ถ้าเพิ่งใช้เงินก้อนใหญ่ให้อัปเดตยอดก่อน</div>${warn}`
    : '<div class="empty">ใส่ยอดเงินสดหรือออมทรัพย์ เพื่อใช้เป็นยอดเริ่มต้น<br><button type="button" class="btn-primary" style="margin-top:10px;min-height:44px;" onclick="nwOpenItem(\'\', \'savings\')">+ ใส่ยอดเงิน</button></div>';
  cfEl('fund').innerHTML = `<div class="nw-net"><small>อยู่ได้ถ้ารายได้หยุด</small><span>${cfMonths(f.months)}</span></div>
    <div class="cf-bar"><i style="width:${pct}%"></i></div>
    <div class="ovc-n">${f.months === null ? 'ยังไม่มีค่าใช้จ่ายให้คำนวณ' : f.short > 0 ? `เป้า ${f.target} เดือน = ${billFmt0(f.goal)} ขาดอีก ${billFmt0(f.short)}` : `✅ ถึงเป้า ${f.target} เดือน (${billFmt0(f.goal)}) แล้ว`}</div>
    <div class="ovc-n">เงินสำรอง ${billFmt0(f.funds)} − หนี้บัตร ${billFmt0(f.cardDebt)} = ${billFmt0(f.net)} · ใช้เดือนละ ${billFmt0(f.monthly)}</div>
    ${f.monthsEssential === null ? '' : `<div class="ovc-n">ถ้าใช้เฉพาะหมวดจำเป็น เดือนละ ${billFmt0(f.essential)} อยู่ได้ ${cfMonths(f.monthsEssential)}</div>`}`;
  const items = cfState.items.slice().sort((a, b) => (a.type === b.type ? String(a.date).localeCompare(b.date) : a.type === 'in' ? -1 : 1));
  cfEl('items').innerHTML = items.map(i => cfRow(CF_ICON[i.type === 'in' ? 'in' : 'out'], i.name || (i.type === 'in' ? 'รายรับ' : 'รายจ่าย'),
    CF_REPEAT[i.repeat] + ' · ' + (i.repeat === 'monthly' ? 'วันที่ ' + Number(String(i.date).slice(8, 10)) : nwDate(i.date)) + (i.repeat === 'once' && i.date <= todayISO() ? ' <em>ผ่านไปแล้ว</em>' : ''),
    (i.type === 'in' ? 1 : -1) * i.amount, `cfOpenItem(${esc(JSON.stringify(i.id))})`)).join('') || '<div class="empty">เริ่มจากเพิ่มเงินเดือน แล้วใส่รายการใหญ่ที่รู้ล่วงหน้า เช่น โบนัส เบี้ยประกัน ค่าเทอม</div>';
  const opened = (cfEl('events').querySelector('details') || {}).open;
  cfEl('events').innerHTML = `<div class="nw-row"><span class="nw-ic">🛒</span><span class="nw-main"><b>ค่าใช้จ่ายทั่วไป</b><small>${c.cfg.spend > 0 ? 'ยอดที่กรอกเอง' : c.avgMonths ? 'เฉลี่ย ' + c.avgMonths + ' เดือนที่จบแล้ว ไม่รวมผ่อนและ Subscription' : 'ยังไม่มีข้อมูล'} · ${c.onCard ? 'ส่วนที่รูดบัตรรวมในบิลบัตร ที่เหลือเฉลี่ยลงทุกวัน' : 'เฉลี่ยลงทุกวัน'}</small></span><strong>−${billFmt0(c.everyday)}/ด.</strong></div>`
    + c.events.slice(0, 6).map(ev).join('') + (c.events.length > 6 ? `<details ${opened ? 'open' : ''}><summary class="cf-more">ดูอีก ${c.events.length - 6} รายการ</summary>${c.events.slice(6).map(ev).join('')}</details>` : '');
  cfPaintCfg(c);
  cfDrawChart(c);
}
function cfPaintCfg(c) {
  const a = document.activeElement;
  if (a && a.tagName === 'INPUT' && cfEl('set').contains(a) && a.type === 'number') return; // กำลังพิมพ์อยู่ ห้ามทับ
  cfEl('spend').value = c.cfg.spend > 0 ? c.cfg.spend : '';
  cfEl('spend').placeholder = c.autoSpend > 0 ? 'เว้นว่าง = ค่าเฉลี่ย' : 'เช่น 20000';
  cfEl('target').value = c.cfg.target;
  cfEl('fixed').checked = c.cfg.fixed;
  cfEl('cats').innerHTML = billOffsetCats().map(k => `<button type="button" class="bill-chip ${c.cfg.essential.includes(k.key) ? 'active' : ''}" aria-pressed="${c.cfg.essential.includes(k.key)}" onclick="cfToggleCat(${esc(JSON.stringify(k.key))})">${esc(k.icon)} ${esc(k.label)}</button>`).join('');
}
function cfToggleCat(key) {
  const cur = cfState.cfg.essential || CF_DEFAULTS.essential;
  cfSave({ essential: cur.includes(key) ? cur.filter(k => k !== key) : cur.concat(key) });
}
function cfSetNum(key, el) {
  const v = el.value.trim() === '' && key === 'spend' ? 0 : Number(el.value), ok = key === 'target' ? v >= 1 && v <= 36 : v >= 0;
  if (el.value.trim() === '' && key === 'target' || !ok) { showToast(key === 'target' ? 'ใส่เป้า 1–36 เดือน' : 'ยอดต้องไม่ติดลบ'); el.value = key === 'target' ? cfState.cfg.target || CF_DEFAULTS.target : cfState.cfg.spend || ''; return; }
  cfSave({ [key]: v });
}
function cfDrawChart(c) {
  if (cfState.chart) { cfState.chart.destroy(); cfState.chart = null; }
  document.getElementById('cfChartWrap').style.display = c.hasCash ? '' : 'none';
  if (!c.hasCash || typeof Chart === 'undefined') return;
  const col = billCssVar('--text3', '#9E9AAA'), low = c.points.indexOf(c.min);
  cfState.chart = new Chart(document.getElementById('cfChart').getContext('2d'), {
    type: 'line',
    data: {
      labels: c.points.map(p => billRwShort(p.date)),
      datasets: [{ label: 'ยอดเงิน', data: c.points.map(p => Math.round(p.bal)), borderColor: '#2563EB', borderWidth: 2, tension: 0,
        pointRadius: c.points.map((p, i) => (i === low ? 4 : 0)), pointBackgroundColor: c.min.bal < 0 ? '#DC2626' : '#2563EB',
        segment: { borderColor: s => (s.p1.parsed.y < 0 ? '#DC2626' : undefined) }, fill: { target: 'origin', above: 'rgba(37,99,235,0.10)', below: 'rgba(220,38,38,0.14)' } }]
    },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: 'index', intersect: false },
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: t => pvText(nwMoney(t.parsed.y)) } } },
      scales: {
        y: { ticks: { font: { size: 10 }, color: col, callback: v => pvText(Math.abs(v) >= 1e6 ? (v / 1e6) + 'M' : Math.abs(v) >= 1000 ? (v / 1000) + 'k' : String(v)) }, grid: { color: 'rgba(128,128,128,0.12)' } },
        x: { ticks: { font: { size: 10 }, color: col, maxTicksLimit: 6, maxRotation: 0 }, grid: { display: false } }
      }
    }
  });
}
function cfOpen() { openModal('cf-modal'); cfPaint(); }

// ─── ฟอร์มรายการล่วงหน้า ───
function cfOpenItem(id) {
  const it = id ? cfState.items.find(i => i.id === id) : null;
  if (id && !it) return;
  const first = !it && !cfState.items.some(i => i.type === 'in'); // รายการแรก = เงินเดือน
  cfState.form = { id: id || '' };
  cfEl('title').textContent = it ? 'แก้ไขรายการล่วงหน้า' : 'เพิ่มรายการล่วงหน้า';
  cfEl('type').value = it ? it.type : first ? 'in' : 'out';
  cfEl('name').value = it ? it.name || '' : first ? 'เงินเดือน' : '';
  cfEl('amount').value = it ? it.amount : first && state.budgetIncome > 0 ? state.budgetIncome : '';
  cfEl('repeat').value = it ? it.repeat : first ? 'monthly' : 'once';
  cfEl('date').value = it ? it.date : '';
  cfEl('del').style.display = it ? '' : 'none';
  cfFormHint();
  openModal('cf-item-modal');
}
function cfFormHint() {
  cfEl('date-label').textContent = cfEl('repeat').value === 'once' ? 'วันที่' : 'วันที่ของครั้งใดก็ได้ แอปจะนับครั้งต่อไปให้';
  cfEl('hint').textContent = cfEl('type').value === 'in' ? 'ใช้ยอดที่เข้าบัญชีจริง หลังหักภาษีและประกันสังคม'
    : 'ใส่เฉพาะรายการใหญ่ที่ไม่ได้จ่ายทุกเดือน ค่าเช่า ค่ากิน และอื่น ๆ ที่บันทึกในบิลประจำอยู่ในค่าเฉลี่ยแล้ว ถ้าใส่อีกจะนับซ้ำ';
}
async function cfSaveItem() {
  const raw = cfEl('amount').value.trim(), amount = Number(raw), date = cfEl('date').value, repeat = cfEl('repeat').value, id = cfState.form.id;
  if (!raw || !(amount > 0)) { showToast('ใส่ยอดเงิน'); return; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { showToast('เลือกวันที่'); return; }
  if (repeat === 'once' && date <= todayISO()) { showToast('รายการครั้งเดียวต้องเป็นวันหลังจากวันนี้'); return; }
  const data = { type: cfEl('type').value, name: cfEl('name').value.trim(), amount, date, repeat };
  if (window.FB) await (id ? window.FB.update('cashflow_items', id, data) : window.FB.add('cashflow_items', data));
  else cfOnItems(id ? cfState.items.map(i => (i.id === id ? { ...i, ...data } : i)) : cfState.items.concat({ id: 'cf' + Date.now(), ...data }));
  closeModal('cf-item-modal');
  showToast('บันทึกแล้ว');
}
async function cfDeleteItem() {
  const id = cfState.form.id;
  if (!id || !confirm('ลบรายการนี้?')) return;
  if (window.FB) await window.FB.del('cashflow_items', id); else cfOnItems(cfState.items.filter(i => i.id !== id));
  closeModal('cf-item-modal');
}

if (typeof module !== 'undefined') module.exports = { cfCalc, cfDates, cfAverage, CF_DAYS };
