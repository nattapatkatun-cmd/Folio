// ความมั่งคั่งสุทธิ = สินทรัพย์ − หนี้ (แอปเฟส 6)
// networth_items  = สิ่งที่กรอกเอง { kind, name, value, asOf, goldBaht, goldForm, goldPrice, card }
// networth_months = เดือนละ 1 เอกสาร (id = YYYY-MM) { month, date, assets, debts, net, by } ค่าล่าสุดที่เปิดแอปในเดือนนั้น
// พอร์ต หนี้บัตร และงวดผ่อน คำนวณสดจากข้อมูลเดิมทุกครั้ง ไม่เขียนทับของเดิม
const NW_KINDS = {
  portfolio: { side: 'asset', label: 'พอร์ตลงทุน', icon: '📈' },
  cash:      { side: 'asset', label: 'เงินสด', icon: '💵', manual: true },
  savings:   { side: 'asset', label: 'ออมทรัพย์', icon: '🏦', manual: true },
  fixed:     { side: 'asset', label: 'ฝากประจำ', icon: '🔒', manual: true },
  pvd:       { side: 'asset', label: 'กองทุนสำรองเลี้ยงชีพ (PVD)', icon: '🧑‍💼', manual: true, hint: 'ใช้ยอดรวมจากใบแจ้งยอด ทั้งส่วนของเราและส่วนนายจ้างที่ได้สิทธิ์แล้ว' },
  gold:      { side: 'asset', label: 'ทอง', icon: '🪙', manual: true, hint: 'ถ้าใส่ทองไว้ในพอร์ตแล้ว ไม่ต้องกรอกซ้ำที่นี่' },
  insurance: { side: 'asset', label: 'ประกันสะสมทรัพย์', icon: '🛡️', manual: true, hint: 'ใช้มูลค่าเวนคืนปีนี้จากตารางในกรมธรรม์ ไม่ใช่เบี้ยที่จ่ายหรือทุนประกัน' },
  card:      { side: 'debt', label: 'บัตรเครดิต', icon: '💳' },
  inst:      { side: 'debt', label: 'ผ่อนคงเหลือ', icon: '🗓️' },
  loan:      { side: 'debt', label: 'เงินกู้', icon: '🏠', manual: true, hint: 'ใช้เงินต้นคงเหลือ ไม่รวมงวดผ่อนที่บันทึกไว้ในบิลแล้ว' }
};
const NW_STALE_DAYS = 30;
// 1 บาททอง: ทองแท่ง 15.244 กรัม, รูปพรรณ 15.16 กรัม ความบริสุทธิ์ 96.5% · ราคาทองโลกเป็นทองบริสุทธิ์ต่อทรอยออนซ์
const NW_GOLD_GRAM = { bar: 15.244, jewelry: 15.16 };
const nwRound = v => Math.round(v * 100) / 100;
function nwGoldPrice(thbPerOz, form) { return thbPerOz > 0 ? thbPerOz / 31.1034768 * (NW_GOLD_GRAM[form] || NW_GOLD_GRAM.bar) * 0.965 : null; }
function nwDays(a, b) { return Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 86400000); }

// ยอดที่เพิ่มหนี้บัตรในช่วง [from, to]: รูด − เงินคืนเข้าบัตร (จ่ายบิลคิดแยก)
function nwCardSpend(txs, card, from, to) {
  return txs.reduce((s, t) => {
    if (t.payMethod !== 'card' || (t.card || '').trim() !== card || !(t.date >= from && t.date <= to)) return s;
    if (t.type === 'expense' && !BILL_NON_SPEND.includes(t.category)) return s + billAmtThb(t);
    return t.type === 'income' && t.category === 'refund' ? s - billAmtThb(t) : s;
  }, 0);
}
function nwCardPaid(txs, card, after, to) {
  return txs.reduce((s, t) => t.category === 'cc_payment' && (t.card || '').trim() === card && t.date > after && t.date <= to ? s + billAmtThb(t) : s, 0);
}
// หนี้ของบัตรหนึ่งใบวันนี้ · มียอดที่กรอกเอง = เริ่มจากยอดนั้นแล้วบวก/ลบรายการหลังวันที่กรอก
// ไม่มี = รอบที่ปิดล่าสุด (statement ถ้ากรอกไว้) + รอบนี้ถึงวันนี้ − ที่จ่ายหลังวันตัดรอบ · null = ไม่รู้วันตัดรอบ
function nwCardOwed(c, fix, txs, statements, today) {
  if (fix) {
    const next = billIsoAdd(fix.asOf, 1);
    return Math.max(0, Number(fix.value) + nwCardSpend(txs, c.card, next, today) - nwCardPaid(txs, c.card, fix.asOf, today));
  }
  if (!c.stmtDay) return null;
  const cur = billRwCycle(c.stmtDay, today), closed = billRwCycle(c.stmtDay, billIsoAdd(cur.start, -1));
  const st = (statements[c.card] || {})[closed.end];
  const base = typeof st === 'number' ? st : nwCardSpend(txs, c.card, closed.start, closed.end);
  return Math.max(0, base + nwCardSpend(txs, c.card, cur.start, today) - nwCardPaid(txs, c.card, closed.end, today));
}

// x = { items, txs, cards: [{ card, stmtDay }], statements, portfolio, goldOz, today } · value null = ยังคิดไม่ได้
function nwCalc(x) {
  const rows = [], today = x.today;
  if (x.portfolio > 0) rows.push({ kind: 'portfolio', name: NW_KINDS.portfolio.label, value: x.portfolio, auto: true });
  x.items.forEach(it => {
    const k = NW_KINDS[it.kind];
    if (!k || !k.manual) return;
    let value = Number(it.value) || 0, est = false;
    if (it.kind === 'gold') {
      const p = Number(it.goldPrice) > 0 ? Number(it.goldPrice) : nwGoldPrice(x.goldOz, it.goldForm);
      est = !(Number(it.goldPrice) > 0);
      value = p === null ? null : p * (Number(it.goldBaht) || 0);
    }
    rows.push({ kind: it.kind, id: it.id, name: it.name || k.label, value, est, asOf: it.asOf, stale: !est && !!it.asOf && nwDays(it.asOf, today) > NW_STALE_DAYS, item: it });
  });
  const fixes = {};
  x.items.filter(i => i.kind === 'card' && i.card && i.asOf && i.asOf <= today).forEach(i => { if (!fixes[i.card] || i.asOf > fixes[i.card].asOf) fixes[i.card] = i; });
  const cards = x.cards.concat(Object.keys(fixes).filter(n => !x.cards.some(c => c.card === n)).map(card => ({ card, stmtDay: null })));
  cards.forEach(c => {
    const fix = fixes[c.card];
    rows.push({ kind: 'card', id: fix && fix.id, name: c.card, card: c.card, value: nwCardOwed(c, fix, x.txs, x.statements, today), auto: !fix, asOf: fix && fix.asOf,
      stale: !!fix && nwDays(fix.asOf, today) > NW_STALE_DAYS, item: fix });
  });
  const left = x.txs.filter(t => t.installmentId && t.type === 'expense' && t.date > today);
  if (left.length) rows.push({ kind: 'inst', name: NW_KINDS.inst.label, value: left.reduce((s, t) => s + billAmtThb(t), 0), auto: true, count: left.length });
  const by = {};
  rows.forEach(r => { if (r.value !== null) { r.value = nwRound(r.value); by[r.kind] = nwRound((by[r.kind] || 0) + r.value); } });
  const sum = side => nwRound(Object.keys(by).filter(k => NW_KINDS[k].side === side).reduce((s, k) => s + by[k], 0));
  const assets = sum('asset'), debts = sum('debt');
  return { rows, by, assets, debts, net: nwRound(assets - debts), missing: rows.filter(r => r.value === null) };
}
// จุดบนกราฟ: เดือนแรกที่มีข้อมูลถึงเดือนนี้ (ไม่เกิน 12 เดือน) เดือนที่ไม่ได้เปิดแอปเป็น null ไม่เดาค่า
function nwSeries(months, now, ym) {
  const by = Object.fromEntries(months.map(m => [m.month || m.id, m]));
  by[ym] = now;
  const out = [];
  for (let i = 11; i >= 0; i--) { const k = billAddMonths(ym, -i); if (out.length || by[k]) out.push({ month: k, d: by[k] || null }); }
  return out;
}

// ─── ต่อกับข้อมูลในแอป ───
const nwState = { items: [], months: [], itemsLoaded: false, monthsLoaded: false, chart: null, form: null, timer: 0 };
const NW_GOLD_KEY = 'folio_nw_gold_oz'; // { thb, date } ราคาทองต่อออนซ์ล่าสุดที่ดึงได้ — ใช้ตอนออฟไลน์
function nwGoldOz() { try { const o = JSON.parse(localStorage.getItem(NW_GOLD_KEY) || 'null'); return o && o.thb > 0 ? o.thb : null; } catch (e) { return null; } }
function nwOnMacro() {
  const m = window._sgMacro || {}, g = m.GOLD, fx = m.USDTHB;
  if (!g || !(g.price > 0)) return;
  const rate = fx && fx.price > 0 ? fx.price : usdThbRate();
  try { localStorage.setItem(NW_GOLD_KEY, JSON.stringify({ thb: g.price * rate, date: todayISO() })); } catch (e) {}
  nwRefresh();
}
function nwNow() {
  return nwCalc({
    items: nwState.items, txs: state.transactions || [], statements: billStatements(), portfolio: portfolioValueThb(), goldOz: nwGoldOz(), today: todayISO(),
    cards: billCards().map(card => ({ card, stmtDay: (billRwProfile(card) || {}).stmtDay || null }))
  });
}
function nwOnItems(docs) { nwState.items = docs; nwState.itemsLoaded = true; nwRefresh(); renderAlerts(); }
// จุดที่มาจากเครื่องอื่นต้องไม่กระตุ้นให้เขียนกลับ ไม่งั้นสองเครื่องที่ราคาต่างกันจะเขียนทับกันไม่จบ
function nwOnMonths(docs) { const first = !nwState.monthsLoaded; nwState.months = docs; nwState.monthsLoaded = true; nwPaint(); if (first) nwSaveSoon(); }
function nwRefresh() { nwPaint(); nwSaveSoon(); }
function nwSaveSoon() { clearTimeout(nwState.timer); nwState.timer = setTimeout(nwSaveMonth, 3000); }
// เก็บจุดของเดือนนี้เมื่อข้อมูลทุกส่วนมาครบแล้วเท่านั้น ไม่งั้นกราฟจะได้ยอดที่ขาดบางก้อน
function nwSaveMonth() {
  const s = nwState, hs = state.holdings || [];
  if (!window.FB || navigator.onLine === false || !s.itemsLoaded || !s.monthsLoaded || !s.items.length) return;
  if (!window._holdingsLoaded || !window._billTxLoaded || !window._billSettingsLoaded) return;
  if (hs.length && !(state.sheetTotals && state.sheetTotals.count) && !hs.some(h => h.livePrice)) return;
  const c = nwNow(), month = todayISO().slice(0, 7), old = s.months.find(m => m.id === month);
  // บัตรที่ไม่รู้วันตัดรอบไม่กันการบันทึก (ผู้ใช้อาจไม่ตั้งเลย) แต่ทองที่ยังไม่มีราคาจะมาเองเมื่อโหลดตลาดเสร็จ
  if (c.missing.some(r => r.kind === 'gold') || (old && old.net === c.net && old.assets === c.assets && old.debts === c.debts)) return;
  window.FB.replace('networth_months', month, { month, date: todayISO(), assets: c.assets, debts: c.debts, net: c.net, by: c.by });
}

// ─── หน้าจอ ───
const nwMoney = v => (v < 0 ? '−' : '') + billFmt0(Math.abs(v));
const nwDate = iso => new Date(iso + 'T00:00:00').toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' });
function nwPaint() {
  if (typeof cfPaint === 'function') cfPaint(); // ใช้ยอดเงินและหนี้บัตรชุดเดียวกัน
  const el = document.getElementById('ovNw');
  if (!el) return;
  const c = nwNow(), stale = c.rows.filter(r => r.stale).length, prev = nwState.months.find(m => m.id === billAddMonths(todayISO().slice(0, 7), -1));
  const diff = prev ? c.net - prev.net : 0;
  const [note, tone] = !nwState.items.length ? ['แตะเพื่อใส่เงินฝาก'] : c.missing.length ? ['ยังไม่รวม ' + c.missing.length + ' รายการ', 'warn'] : stale ? [stale + ' รายการควรอัปเดต', 'warn']
    : prev ? [(diff >= 0 ? '▲ ' : '▼ ') + billFmt0(Math.abs(diff)) + ' เดือนนี้', diff >= 0 ? 'ok' : 'bad'] : ['หนี้ ' + billFmt0(c.debts)];
  el.innerHTML = ovCard('💎 ความมั่งคั่งสุทธิ', nwMoney(c.net), note, tone, c.net < 0);
  // ยังไม่ได้กรอกอะไร = ยอดสุทธิคือพอร์ตลบหนี้บัตร ซึ่งไม่ใช่ความมั่งคั่งจริง จึงไม่โชว์ในการ์ดใหญ่
  const hero = document.getElementById('heroNw');
  hero.style.display = nwState.items.length ? '' : 'none';
  hero.textContent = nwState.items.length ? 'ความมั่งคั่งสุทธิ ' + nwMoney(c.net) : '';
  if (document.getElementById('nw-modal').classList.contains('open')) nwPaintList(c);
}
function nwRow(r) {
  const k = NW_KINDS[r.kind], open = r.kind === 'card' ? `nwOpenCard(${esc(JSON.stringify(r.card))})` : r.id ? `nwOpenItem(${esc(JSON.stringify(r.id))})` : '';
  const g = r.item && r.kind === 'gold' ? `${r.item.goldForm === 'jewelry' ? 'รูปพรรณ' : 'ทองแท่ง'} ${Number(r.item.goldBaht).toLocaleString()} บาททอง · ${r.est ? 'ราคาประมาณ' : 'ราคาที่กรอก'}` : '';
  const sub = [r.name === k.label ? '' : esc(k.label), g, r.kind === 'inst' ? r.count + ' งวดที่ยังไม่ถึงวัน' : '', r.kind === 'card' && !r.auto ? 'ยอดที่กรอก + รายการหลังจากนั้น' : '',
    r.auto && r.value !== null ? 'คิดให้อัตโนมัติ' : '', r.asOf && !r.est ? 'ณ ' + nwDate(r.asOf) : ''].filter(Boolean).join(' · ');
  const tag = open ? 'button' : 'div';
  return `<${tag} class="nw-row" ${open ? `type="button" onclick="${open}"` : ''}><span class="nw-ic">${k.icon}</span><span class="nw-main"><b>${esc(r.name)}</b><small>${sub}${r.stale ? ' <em>ควรอัปเดต</em>' : ''}${
    r.value === null ? (r.kind === 'gold' ? ' <em>ยังไม่มีราคาทอง แตะเพื่อใส่เอง</em>' : ' <em>ไม่รู้วันตัดรอบ แตะเพื่อใส่ยอด</em>') : ''}</small></span><strong>${r.value === null ? '—' : billFmt0(r.value)}</strong></${tag}>`;
}
function nwPaintList(c) {
  const side = s => c.rows.filter(r => NW_KINDS[r.kind].side === s).map(nwRow).join('');
  // รายการรูดบัตรที่ไม่ได้ผูกกับบัตรในตั้งค่า จะไม่ถูกนับเป็นหนี้ → บอกให้รู้
  const known = new Set(c.rows.filter(r => r.kind === 'card').map(r => r.card)), from = billIsoAdd(todayISO(), -45);
  const lost = (state.transactions || []).filter(t => t.type === 'expense' && t.payMethod === 'card' && t.date >= from && t.date <= todayISO() && !known.has((t.card || '').trim())).length;
  document.getElementById('nwBody').innerHTML = `<div class="nw-net"><small>สุทธิ</small><span class="${c.net < 0 ? 'neg' : ''}">${nwMoney(c.net)}</span></div>
    <div class="nw-head"><span>สินทรัพย์ <b>${billFmt0(c.assets)}</b></span><button type="button" class="bill-chip" onclick="nwOpenItem('', 'savings')">+ เพิ่มสินทรัพย์</button></div>${side('asset') || '<div class="empty">ยังไม่มีสินทรัพย์</div>'}
    <div class="nw-head"><span>หนี้ <b>${billFmt0(c.debts)}</b></span><button type="button" class="bill-chip" onclick="nwOpenItem('', 'loan')">+ เพิ่มเงินกู้</button></div>${side('debt') || '<div class="empty">ไม่มีหนี้</div>'}
    ${lost ? `<div class="ovc-n">⚠️ มี ${lost} รายการรูดบัตรใน 45 วันที่ไม่ได้ระบุบัตรหรือบัตรไม่อยู่ในตั้งค่า จึงยังไม่นับเป็นหนี้</div>` : ''}`;
  nwDrawChart(c);
}
function nwDrawChart(c) {
  if (nwState.chart) { nwState.chart.destroy(); nwState.chart = null; }
  const pts = nwState.items.length ? nwSeries(nwState.months, c, todayISO().slice(0, 7)) : [];
  document.getElementById('nwChartWrap').style.display = pts.length ? '' : 'none';
  if (!pts.length || typeof Chart === 'undefined') return;
  const col = billCssVar('--text3', '#9E9AAA'), blue = billCssVar('--ch-blue', '#2563EB'), val = k => pts.map(p => p.d ? Math.round(p.d[k]) : null);
  nwState.chart = new Chart(document.getElementById('nwChart').getContext('2d'), {
    data: {
      labels: pts.map(p => { const [y, m] = p.month.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString('th-TH', { month: 'short', year: '2-digit' }); }),
      datasets: [
        { type: 'line', label: 'สุทธิ', data: val('net'), borderColor: blue, backgroundColor: blue, tension: 0.3, pointRadius: 3, borderWidth: 2, order: 1 },
        { type: 'bar', label: 'สินทรัพย์', data: val('assets'), backgroundColor: billCssVar('--ch-green', '#16A34A'), borderRadius: 4, maxBarThickness: 28, order: 2 },
        { type: 'bar', label: 'หนี้', data: val('debts'), backgroundColor: billCssVar('--ch-red', '#D95070'), borderRadius: 4, maxBarThickness: 28, order: 2 }
      ]
    },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      plugins: {
        legend: { position: 'top', labels: { font: { size: 10 }, boxWidth: 12, padding: 10, color: col } },
        tooltip: { callbacks: { label: t => t.dataset.label + ': ' + pvText(nwMoney(t.parsed.y)) } }
      },
      scales: {
        y: { ticks: { font: { size: 10 }, color: col, callback: v => pvText(Math.abs(v) >= 1e6 ? (v / 1e6) + 'M' : Math.abs(v) >= 1000 ? (v / 1000) + 'k' : String(v)) }, grid: { color: 'rgba(128,128,128,0.12)' } },
        x: { ticks: { font: { size: 10 }, color: col }, grid: { display: false } }
      }
    }
  });
}
function nwOpen() { openModal('nw-modal'); nwPaint(); }

// ─── ฟอร์ม ───
function nwOpenItem(id, kind) {
  const it = id ? nwState.items.find(x => x.id === id) : null;
  if (id && !it) return;
  nwState.form = { id: id || '', kind: it ? it.kind : kind, card: '', dateSet: false };
  nwFillForm(it || {});
}
function nwOpenCard(card) {
  const it = (nwNow().rows.find(r => r.kind === 'card' && r.card === card) || {}).item;
  nwState.form = { id: it ? it.id : '', kind: 'card', card, dateSet: false };
  nwFillForm(it || {});
}
const nwEl = k => document.getElementById('nw-' + k);
function nwFillForm(it) {
  const f = nwState.form, isCard = f.kind === 'card', num = v => (Number(v) > 0 || v === 0 ? String(v) : '');
  nwEl('title').textContent = isCard ? 'ยอดค้างบัตร ' + f.card : (f.id ? 'แก้ไข' : 'เพิ่ม') + (NW_KINDS[f.kind].side === 'debt' ? 'เงินกู้' : 'สินทรัพย์');
  const side = NW_KINDS[f.kind].side;
  nwEl('kind').innerHTML = Object.keys(NW_KINDS).filter(k => NW_KINDS[k].manual && NW_KINDS[k].side === side).map(k => `<option value="${k}">${NW_KINDS[k].icon} ${esc(NW_KINDS[k].label)}</option>`).join('');
  if (!isCard) nwEl('kind').value = f.kind;
  nwEl('name').value = it.name || '';
  nwEl('value').value = num(it.value);
  nwEl('gold-baht').value = num(it.goldBaht);
  nwEl('gold-form').value = it.goldForm || 'bar';
  nwEl('gold-price').value = num(it.goldPrice);
  nwEl('date').max = todayISO();
  nwEl('date').value = it.asOf || todayISO();
  nwEl('del').style.display = f.id ? '' : 'none';
  nwEl('del').textContent = isCard ? 'กลับไปใช้ยอดอัตโนมัติ' : '🗑️ ลบรายการนี้';
  nwFormKind();
  openModal('nw-item-modal');
}
function nwFormKind() {
  const f = nwState.form;
  if (f.kind !== 'card') f.kind = nwEl('kind').value;
  const isCard = f.kind === 'card', gold = f.kind === 'gold', show = (k, on) => { nwEl(k).style.display = on ? '' : 'none'; };
  show('g-kind', !isCard && NW_KINDS[f.kind].side === 'asset'); show('g-name', !isCard); show('g-value', !gold); show('g-gold', gold);
  nwEl('value-label').textContent = isCard ? 'ยอดค้างจริง (฿)' : f.kind === 'insurance' ? 'มูลค่าเวนคืน (฿)' : f.kind === 'loan' ? 'เงินต้นคงเหลือ (฿)' : 'ยอดเงิน (฿)';
  nwEl('hint').textContent = isCard ? 'ใช้ยอดค้างทั้งหมดของวันนั้นจากแอปธนาคาร ไม่รวมงวดผ่อนที่ยังไม่เรียกเก็บ หลังวันนั้นแอปจะบวกรายการรูดและหักยอดที่จ่ายให้เอง' : NW_KINDS[f.kind].hint || '';
  nwGoldHint();
}
function nwGoldHint() {
  const p = nwGoldPrice(nwGoldOz(), nwEl('gold-form').value);
  nwEl('gold-hint').textContent = p ? 'เว้นว่าง = ประมาณจากราคาทองโลก ตอนนี้ราว ' + billFmt0(p) + ' ต่อบาททอง อาจต่างจากราคาสมาคมค้าทองคำ' : 'ยังดึงราคาทองไม่ได้ ใส่ราคารับซื้อต่อบาททองเองได้';
}
// แก้ยอด = ยอดของวันนี้ เว้นแต่เลือกวันที่เอง · แก้แค่ชื่อไม่เปลี่ยนวันที่
function nwTouched(isDate) { if (isDate) nwState.form.dateSet = true; else if (!nwState.form.dateSet) nwEl('date').value = todayISO(); }
async function nwSaveItem() {
  const f = nwState.form, isCard = f.kind === 'card', gold = f.kind === 'gold';
  const n = k => { const s = nwEl(k).value.trim(); return s === '' ? NaN : Number(s); }, asOf = nwEl('date').value;
  if (gold ? !(n('gold-baht') > 0) : !(n('value') >= 0)) { showToast(gold ? 'ใส่น้ำหนักทอง' : 'ใส่ยอดเงิน (0 ขึ้นไป)'); return; }
  if (gold && n('gold-price') < 0) { showToast('ราคาทองต้องไม่ติดลบ'); return; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf) || asOf > todayISO()) { showToast('วันที่ต้องไม่เกินวันนี้'); return; }
  const data = { kind: f.kind, name: isCard ? f.card : nwEl('name').value.trim(), asOf, value: gold ? 0 : n('value') };
  if (isCard) data.card = f.card;
  Object.assign(data, gold ? { goldBaht: n('gold-baht'), goldForm: nwEl('gold-form').value, goldPrice: n('gold-price') || 0 } : f.id && !isCard ? { goldBaht: 0, goldForm: '', goldPrice: 0 } : {});
  if (window.FB) await (f.id ? window.FB.update('networth_items', f.id, data) : window.FB.add('networth_items', data));
  else { nwOnItems(f.id ? nwState.items.map(i => i.id === f.id ? { ...i, ...data } : i) : nwState.items.concat({ id: 'nw' + Date.now(), ...data })); }
  closeModal('nw-item-modal');
  showToast('บันทึกแล้ว');
}
async function nwDeleteItem() {
  const f = nwState.form;
  if (!f.id || !confirm(f.kind === 'card' ? 'ลบยอดที่กรอก แล้วให้แอปคิดจากบิล?' : 'ลบรายการนี้? เดือนก่อน ๆ ในกราฟจะไม่เปลี่ยน')) return;
  if (window.FB) await window.FB.del('networth_items', f.id); else nwOnItems(nwState.items.filter(i => i.id !== f.id));
  closeModal('nw-item-modal');
}

if (typeof module !== 'undefined') module.exports = { nwCalc, nwCardOwed, nwCardSpend, nwGoldPrice, nwSeries, nwRound, nwDays, NW_KINDS };
