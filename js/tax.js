// ลดหย่อนภาษีเงินได้บุคคลธรรมดา เฉพาะเงินเดือน 40(1) (แอปเฟส 8)
// tax_years/<ปี พ.ศ.> = { year, income, withheld (null = ยังไม่กรอก), sso, pvd, gpf, spouse, child, child2, parent, disabled }
// tax_items = สิทธิที่ผู้ใช้ยืนยันแล้ว { year, kind, name, amount, src: 'trade'|'bill'|'', srcId, date } · kind 'skip' = เลือกไม่นับ
// รายการซื้อกองทุนและบิลเป็นแค่ข้อเสนอจนกว่าจะกดยืนยัน ไม่เขียนทับของเดิม
// ลำดับการคิดและเพดานตามแบบและวิธีกรอก ภ.ง.ด.91 ปีภาษี 2568 ของกรมสรรพากร (rd.go.th/fileadmin/tax_pdf/pit/2568/Ins91_241268.pdf)
const TAX_RULES = {
  // sso = 875 × 12 (เพดานค่าจ้าง 17,500 ปี 2569–2571) · esgx = ส่วนที่เหลือจากการสับเปลี่ยน LTF ปี 2568: (500,000 − 300,000) ÷ 4 ปี
  2569: { sso: 10500, esg: 300000, esgHold: 5, esgx: 50000, solar: 200000, note: '' },
  2570: { sso: 10500, esg: 100000, esgHold: 8, esgx: 50000, solar: 200000, note: 'กติกาปี 2570 อาจเปลี่ยน ใช้กฎหมายที่มีผล ณ 1 ม.ค. 2570 ซึ่งยังไม่รวม THISA ที่คลังเตรียมเสนอ ครม.' }
};
const TAX_FIRST = 2569, TAX_LAST = 2570;
const TAX_BRACKETS = [[150000, 0], [300000, 0.05], [500000, 0.10], [750000, 0.15], [1000000, 0.20], [2000000, 0.25], [5000000, 0.30], [Infinity, 0.35]];
const TAX_KINDS = {
  rmf:      { icon: '🏖️', label: 'RMF', hint: 'ใช้ยอดตามหนังสือรับรองการซื้อหน่วยลงทุน' },
  esg:      { icon: '🌱', label: 'Thai ESG', hint: 'ใช้ยอดตามหนังสือรับรองการซื้อหน่วยลงทุน กอง Thai ESGX ที่ซื้อใหม่ใช้เพดานเดียวกัน' },
  esgx:     { icon: '🔄', label: 'สับเปลี่ยน LTF เป็น Thai ESGX (ทำไว้ปี 2568)', hint: 'ใส่เฉพาะส่วนที่ใช้สิทธิได้ในปีนี้ ตามหนังสือรับรอง' },
  life:     { icon: '🛡️', label: 'ประกันชีวิต', hint: 'กรมธรรม์ 10 ปีขึ้นไป ไม่รวมเบี้ยความคุ้มครองเพิ่มเติม' },
  health:   { icon: '🏥', label: 'ประกันสุขภาพตัวเอง', hint: 'ไม่รวมประกันรถหรือบ้าน' },
  annuity:  { icon: '👵', label: 'ประกันบำนาญ', hint: 'แอปใช้สิทธิประกันชีวิตที่เหลือให้ก่อน' },
  phealth:  { icon: '👨‍👩‍👦', label: 'ประกันสุขภาพพ่อแม่', hint: 'พ่อแม่มีรายได้ไม่เกิน 30,000 บาทต่อปี ถ้าพี่น้องช่วยกันจ่าย ใส่เฉพาะส่วนเฉลี่ยของเรา' },
  home:     { icon: '🏠', label: 'ดอกเบี้ยบ้าน', hint: 'เฉพาะดอกเบี้ย ถ้ากู้ร่วมใส่เฉพาะส่วนของเรา' },
  solar:    { icon: '☀️', label: 'โซลาร์รูฟท็อป', hint: 'ต้องมี e-Tax Invoice และใช้สิทธิในปีที่เชื่อมต่อกับการไฟฟ้าสำเร็จ ผู้ขอต้องมีชื่อเป็นผู้ใช้ไฟ ใช้ได้ครั้งเดียว' },
  birth:    { icon: '🤰', label: 'ฝากครรภ์และคลอดบุตร', hint: 'ไม่เกิน 60,000 บาทต่อการตั้งครรภ์' },
  party:    { icon: '🗳️', label: 'บริจาคพรรคการเมือง', hint: '' },
  donate2:  { icon: '🎓', label: 'บริจาคที่หักได้ 2 เท่า', hint: 'เช่น การศึกษา กีฬา โรงพยาบาลรัฐ ผ่าน e-Donation ใส่ยอดที่จ่ายจริง แอปคูณ 2 ให้' },
  donate:   { icon: '🙏', label: 'บริจาคทั่วไป', hint: 'ต้องมีหลักฐานจากวัดหรือองค์กรที่ใช้ลดหย่อนได้' }
};
const TAX_BILL_KINDS = { insurance: ['life', 'health', 'annuity', 'phealth'], donation: ['donate', 'donate2', 'party'] };
const TAX_COUNTS = { child: 30000, child2: 60000, parent: 30000, disabled: 60000 };

const taxNum = v => Math.max(0, Number(v) || 0);
// พ่อแม่คู่สมรสนับได้เฉพาะคู่สมรสที่ไม่มีรายได้ (คู่มือ ภ.ง.ด.91 ข้อ 4.3–4.4)
const taxParentMax = spouse => (spouse ? 4 : 2);
const taxRules = year => TAX_RULES[year] || TAX_RULES[year > TAX_LAST ? TAX_LAST : TAX_FIRST];
const taxYearOf = iso => (/^\d{4}-\d{2}-\d{2}/.test(iso || '') ? Number(iso.slice(0, 4)) + 543 : 0);
// ถึง 8 เม.ย. ยังเป็นช่วงยื่นของปีก่อน จึงเปิดปีก่อนให้
function taxDefaultYear(today) { const y = taxYearOf(today); return Math.max(TAX_FIRST, today.slice(5) <= '04-08' ? y - 1 : y); }
function taxYearList(today) { const y = taxYearOf(today); return [y - 1, y].filter(n => n >= TAX_FIRST); }
function taxOn(net) {
  let tax = 0, from = 0;
  for (const [to, rate] of TAX_BRACKETS) { if (net > from) tax += (Math.min(net, to) - from) * rate; from = to; }
  return nwRound(tax);
}
// Thai ESGX ที่ซื้อใหม่ตั้งแต่ปี 2569 ใช้วงเงินเดียวกับ Thai ESG จึงตั้งใจให้ตรงกับ THAIESG ด้วย
// RMF / Thai ESG จากชื่อกองหรือประเภทที่ตั้งไว้ในพอร์ต · SSF ซื้อใหม่ลดหย่อนไม่ได้แล้วตั้งแต่ปี 2568
function taxFundKind(name, taxType) {
  const n = String(name || '').toUpperCase();
  return taxType === 'RMF' || n.includes('RMF') ? 'rmf' : /THAI[\s_-]*ESG|TESG/.test(n) ? 'esg' : '';
}

// รายการที่ยืนยันแล้ว + ยอดปัจจุบันของต้นทาง · ซื้อกองทุนใช้ยอดในประวัติเสมอ ส่วนบิลใช้ยอดที่ยืนยัน (อาจไม่เท่าบิล)
// ต้นทางถูกลบ = gone ไม่นับจนกว่าผู้ใช้จะจัดการ
function taxResolve(items, trades, txs, loaded) {
  const tr = new Map(trades.map(t => [t.id, t])), bl = new Map(txs.map(t => [t.id, t]));
  return items.map(i => {
    if (i.src === 'trade') {
      const t = tr.get(i.srcId);
      if (t) return t.type === 'BUY' ? { ...i, amount: taxNum(t.totalThb), date: t.dateISO, year: taxYearOf(t.dateISO) } : { ...i, gone: true };
      return loaded.trades ? { ...i, gone: true } : i;
    }
    return i.src === 'bill' && loaded.txs && !bl.has(i.srcId) ? { ...i, gone: true } : i;
  });
}
// สิ่งที่อาจใช้สิทธิได้และยังไม่ตัดสิน · กองเดียวกันรวมเป็นก้อนเดียว บิลแยกใบเพราะหมวดบอกไม่ได้ว่าเป็นสิทธิไหน
function taxSuggest(x) {
  const done = new Set(x.items.map(i => i.src + ':' + i.srcId)), groups = {}, out = [];
  const inYear = d => taxYearOf(d) === x.year && d <= x.today;
  x.trades.forEach(t => {
    if (t.type !== 'BUY' || !t.id || !inYear(t.dateISO) || done.has('trade:' + t.id) || !(taxNum(t.totalThb) > 0)) return;
    const asset = String(t.asset || '').toUpperCase(), h = x.holdings.find(o => String(o.ticker || o.name || '').toUpperCase() === asset) || {}, kind = taxFundKind(asset + ' ' + (h.name || ''), h.taxType);
    if (!kind) return;
    const g = groups[asset] || (groups[asset] = { src: 'trade', key: 'trade:' + asset, name: asset, kind, kinds: ['rmf', 'esg'], amount: 0, list: [] });
    g.amount = nwRound(g.amount + taxNum(t.totalThb)); g.list.push({ id: t.id, date: t.dateISO, amount: taxNum(t.totalThb) });
  });
  Object.values(groups).forEach(g => { g.list.sort((a, b) => a.date.localeCompare(b.date)); out.push(g); });
  x.txs.filter(t => t.type === 'expense' && TAX_BILL_KINDS[t.category] && t.id && inYear(t.date) && !done.has('bill:' + t.id) && billAmtThb(t) > 0)
    .sort((a, b) => a.date.localeCompare(b.date))
    .forEach(t => out.push({ src: 'bill', key: 'bill:' + t.id, name: t.merchant || (t.category === 'donation' ? 'บริจาค' : 'ประกัน/ภาษี'), kind: '', kinds: TAX_BILL_KINDS[t.category], amount: nwRound(billAmtThb(t)), inst: !!t.installmentId, list: [{ id: t.id, date: t.date, amount: nwRound(billAmtThb(t)), inst: !!t.installmentId }] }));
  return out;
}

// x = { year, info (tax_years), items (ผ่าน taxResolve แล้ว) } · ทุกบรรทัดเรียงตามหน้าคำนวณของ ภ.ง.ด.91
function taxCalc(x) {
  const R = taxRules(x.year), f = x.info || {}, paid = {}, cap = {}, used = {};
  Object.keys(TAX_KINDS).forEach(k => { paid[k] = nwRound(x.items.filter(i => i.kind === k && i.year === x.year && !i.gone).reduce((s, i) => s + taxNum(i.amount), 0)); });
  const income = taxNum(f.income), take = (k, limit) => { cap[k] = nwRound(Math.max(0, limit)); used[k] = Math.min(paid[k], cap[k]); return used[k]; };

  // PVD: 10,000 แรกเป็นค่าลดหย่อน ส่วนเกินยกเว้นจากเงินได้ก่อนหักค่าใช้จ่าย · ทั้งก้อนไม่เกิน 15% ของค่าจ้าง (กฎกระทรวง 126 ข้อ 2(35)) · กบข. ยกเว้นก่อนทั้งก้อน
  const pvdIn = Math.min(taxNum(f.pvd), 500000, income * 0.15), pvdFirst = Math.min(pvdIn, 10000), pvdMore = pvdIn - pvdFirst;
  const gpf = Math.min(taxNum(f.gpf), 500000 - pvdFirst - pvdMore);
  const exempt = nwRound(Math.min(income, pvdMore + gpf)), base = nwRound(income - exempt);
  const expense = Math.min(base * 0.5, 100000), afterExpense = nwRound(base - expense);

  const life = take('life', 100000);
  const health = take('health', Math.min(25000, 100000 - life));
  // บำนาญ: เติมสิทธิประกันชีวิตให้เต็ม 100,000 ก่อน ที่เหลือจึงเข้าเพดาน 15% / 200,000 / กลุ่มเกษียณ 500,000
  const spill = Math.max(0, 100000 - life - health), pool = Math.max(0, 500000 - pvdFirst - pvdMore - gpf);
  const annuity = take('annuity', spill + Math.min(base * 0.15, 200000, pool)), annuityPool = Math.max(0, annuity - spill);
  // เงินได้ที่ใช้คิด % = หลังหักส่วนที่ยกเว้นแล้ว (เงินได้ที่ "ต้องเสียภาษี") จึงไม่บอกสิทธิเกินจริง
  take('rmf', Math.min(base * 0.3, pool - annuityPool));
  take('esg', Math.min(base * 0.3, R.esg));
  take('esgx', R.esgx); take('phealth', 15000); take('home', 100000); take('solar', R.solar); take('birth', 60000); take('party', 10000);

  const family = { self: 60000, spouse: f.spouse ? 60000 : 0 };
  Object.entries(TAX_COUNTS).forEach(([k, v]) => { family[k] = Math.min(Math.floor(taxNum(f[k])), k === 'parent' ? taxParentMax(f.spouse) : Infinity) * v; });
  const familySum = Object.values(family).reduce((a, b) => a + b, 0), sso = Math.min(taxNum(f.sso), R.sso);
  const allow = nwRound(familySum + sso + pvdFirst + ['life', 'health', 'annuity', 'rmf', 'esg', 'esgx', 'phealth', 'home', 'solar', 'birth', 'party'].reduce((s, k) => s + used[k], 0));
  const before = nwRound(Math.max(0, afterExpense - allow));
  // บริจาค 2 เท่าหักก่อน แล้วบริจาคทั่วไปคิด 10% จากยอดที่เหลือ · cap ของ donate2 เป็นยอดที่จ่ายจริง
  const d2 = Math.min(paid.donate2 * 2, before * 0.1); cap.donate2 = nwRound(before * 0.05); used.donate2 = nwRound(d2);
  const mid = before - d2, d1 = take('donate', mid * 0.1);
  const net = nwRound(Math.max(0, mid - d1)), tax = taxOn(net);
  const withheld = f.withheld === null || f.withheld === undefined || f.withheld === '' ? null : taxNum(f.withheld);
  const kinds = Object.keys(TAX_KINDS).map(k => ({ kind: k, paid: paid[k], used: used[k], cap: cap[k], left: nwRound(Math.max(0, cap[k] - paid[k])), over: paid[k] > cap[k] + 0.005 }));
  // สิทธิที่ใช้เพดานร่วมกัน: เหลือเท่าที่เพดานรวมยังว่างจริง
  const left = (k, v) => { kinds.find(o => o.kind === k).left = nwRound(Math.max(0, v)); };
  const poolLeft = Math.max(0, Math.min(Math.min(base * 0.15, 200000) - annuityPool, pool - annuityPool - used.rmf));
  // บำนาญที่ยืมสิทธิประกันชีวิตอยู่ ต้องย้ายเข้ากลุ่มเกษียณได้ ประกันชีวิตหรือสุขภาพที่ซื้อเพิ่มจึงลดภาษีได้จริง
  const lent = Math.min(annuity, spill), lifeLeft = spill - lent + Math.min(lent, poolLeft);
  left('life', lifeLeft); left('health', Math.min(25000 - health, lifeLeft));
  left('annuity', spill - lent + poolLeft);
  return {
    year: x.year, rules: R, hasIncome: income > 0, income, exempt, base, expense, afterExpense, family, familySum, sso, pvd: nwRound(pvdFirst + pvdMore), pvdFirst, gpf: nwRound(gpf), allow, before, donate2: nwRound(d2), donate: nwRound(d1), net, tax,
    rate: (TAX_BRACKETS.find(([to]) => net <= to) || [0, 0.35])[1], withheld, diff: withheld === null ? null : nwRound(tax - withheld), kinds,
    // รวมสิทธิทั้งหมดที่ใช้ได้ ไม่รวมค่าใช้จ่าย 50%
    total: nwRound(exempt + allow + d2 + d1)
  };
}
// ภาษีที่ลดลงถ้าจ่ายสิทธินี้เพิ่มอีก amount
function taxSaving(x, kind, amount) {
  return nwRound(taxCalc(x).tax - taxCalc({ ...x, items: x.items.concat({ year: x.year, kind, amount }) }).tax);
}

// ─── ต่อกับข้อมูลในแอป ───
const taxState = { items: [], itemsLoaded: false, yearsLoaded: false, years: [], year: 0, form: null };
function taxOnItems(docs) { taxState.items = docs; taxState.itemsLoaded = true; renderAlerts(); }
function taxOnYears(docs) { taxState.years = docs; taxState.yearsLoaded = true; renderAlerts(); } // renderAlerts วาดการ์ดภาษีให้ด้วย
// ม.ค.–8 เม.ย. = เรื่องที่ค้างของปีก่อนก่อนยื่น · พ.ย.–ธ.ค. = ยังซื้อ RMF / Thai ESG ลดภาษีปีนี้ได้อีก
function taxAlert() {
  const today = todayISO(), md = today.slice(5), now = taxYearOf(today);
  if (window.FB && !(taxState.itemsLoaded && taxState.yearsLoaded && window._tradesLoaded && window._billTxLoaded)) return null;
  const alert = (key, end, text) => ({ key: 'tax:' + key, level: 'warn', sort: 20 + nwDays(today, end), go: ['overview', 'tax'], text });
  if (md <= '04-08') {
    if (now - 1 < TAX_FIRST) return null;
    const y = now - 1, x = taxInput(y), wait = taxSuggest(x).length, end = today.slice(0, 4) + '-04-08';
    if (wait) return alert(y + ':check', end, `🏛️ ภาษีปี ${y} มี ${wait} เรื่องรอตรวจก่อนยื่น`);
    return taxCalc(x).hasIncome ? null : alert(y + ':income', end, `🏛️ ยังไม่ได้ใส่รายได้ปี ${y} ใส่แล้วแอปจะคำนวณภาษีให้`);
  }
  if (md < '11-01') return null;
  const x = taxInput(now), c = taxCalc(x);
  if (!c.hasIncome) return null;
  // ซื้อทั้งสองอย่างพร้อมกัน ไม่เอายอดที่คิดแยกมาบวกกัน เพราะเงินก้อนหลังอาจตกไปอยู่ขั้นภาษีที่ต่ำกว่า
  const add = c.kinds.filter(k => (k.kind === 'rmf' || k.kind === 'esg') && k.left >= 1).map(k => ({ year: now, kind: k.kind, amount: k.left }));
  const save = nwRound(c.tax - taxCalc({ ...x, items: x.items.concat(add) }).tax);
  return save >= 1 ? alert(now + ':room', today.slice(0, 4) + '-12-31', `🏛️ ซื้อ ${add.map(a => TAX_KINDS[a.kind].label).join(' / ')} เต็มสิทธิก่อนสิ้นปี ลดภาษีได้อีกประมาณ ${billFmt0(save)}`) : null;
}
// ไม่ระบุปี = ปีที่เปิดดูอยู่
function taxInput(pick) {
  const today = todayISO(), list = taxYearList(today), year = pick || (list.includes(taxState.year) ? taxState.year : taxDefaultYear(today)), trades = state.trades || [], txs = state.transactions || [];
  const items = taxResolve(taxState.items, trades, txs, { trades: !window.FB || !!window._tradesLoaded, txs: !window.FB || !!window._billTxLoaded });
  return { today, year, trades, txs, holdings: state.holdings || [], items, info: taxState.years.find(d => Number(d.id) === year) || null };
}
function taxWrite(id, data) {
  if (window.FB) return window.FB.replace('tax_items', id, data);
  taxOnItems(taxState.items.filter(i => i.id !== id).concat({ id, ...data }));
}
function taxRemove(id) {
  if (window.FB) return window.FB.del('tax_items', id);
  taxOnItems(taxState.items.filter(i => i.id !== id));
}

// ─── หน้าจอ ───
const taxEl = k => document.getElementById('tax-' + k);
const taxArg = v => esc(JSON.stringify(v));
function taxResult(c) {
  if (c.diff === null) return ['ภาษีโดยประมาณ', billFmt0(c.tax)];
  return c.diff < 0 ? ['ได้คืนประมาณ', billFmt0(-c.diff)] : c.diff > 0 ? ['ต้องจ่ายเพิ่มประมาณ', billFmt0(c.diff)] : ['ไม่ต้องจ่ายเพิ่ม', billFmt0(0)];
}
function taxPaint() {
  const el = document.getElementById('ovTax');
  if (!el) return;
  const x = taxInput(), c = taxCalc(x), sug = taxSuggest(x), wait = sug.length ? 'รอตรวจ ' + sug.length + ' เรื่อง' : '';
  const kind = c.diff === null ? 'ภาษีทั้งปี' : c.diff < 0 ? 'ได้คืน' : c.diff > 0 ? 'จ่ายเพิ่ม' : 'ไม่ต้องจ่ายเพิ่ม';
  el.innerHTML = ovCard('🏛️ ภาษีปี ' + c.year, c.hasIncome ? taxResult(c)[1] : '—', c.hasIncome ? kind + (wait ? ' · ' + wait : 'โดยประมาณ') : wait || 'ใส่รายได้ก่อน', wait ? 'warn' : c.hasIncome && c.diff < 0 ? 'ok' : '');
  if (document.getElementById('tax-modal').classList.contains('open')) taxPaintBody(x, c, sug);
}
function taxPaintBody(x, c, sug) {
  const past = x.year < taxYearOf(x.today), r = taxResult(c), unknown = !TAX_RULES[x.year];
  taxEl('years').innerHTML = taxYearList(x.today).map(y => `<button type="button" class="bill-chip ${y === x.year ? 'active' : ''}" aria-pressed="${y === x.year}" onclick="taxPick(${y})">ปีภาษี ${y}${TAX_RULES[y] && !TAX_RULES[y].note ? '' : ' · อาจเปลี่ยน'}</button>`).join('');
  const gone = x.items.filter(i => i.gone && i.kind !== 'skip' && i.year === x.year);
  const warn = [
    unknown ? 'ยังไม่ได้ตรวจกติกาของปี ' + x.year + ' ตัวเลขนี้ใช้กติกาปี ' + TAX_LAST + ' แทน' : c.rules.note,
    gone.length ? 'ต้นทางของ ' + gone.length + ' รายการถูกลบหรือเปลี่ยนไปแล้ว จึงไม่นับให้ เปิดดูแล้วลบหรือเพิ่มใหม่' : ''
  ].filter(Boolean).map(t => `<div class="cf-warn pv-public">⚠️ ${esc(t)}</div>`).join('');
  taxEl('top').innerHTML = (c.hasIncome
    ? `<div class="nw-net"><small>${r[0]}</small><span>${r[1]}</span></div>
      <div class="ovc-n">${c.diff === null ? 'ใส่ภาษีที่ถูกหักไว้ แล้วจะบอกได้ว่าได้คืนหรือต้องจ่ายเพิ่ม' : 'ภาษีทั้งปี ' + billFmt0(c.tax) + ' − ถูกหักไว้แล้ว ' + billFmt0(c.withheld)}</div>
      <div class="ovc-n">เงินได้สุทธิ ${billFmt0(c.net)} · ฐานภาษีสูงสุด ${Math.round(c.rate * 100)}%</div>`
    : '<div class="empty">ใส่รายได้ทั้งปีก่อน ใช้ตัวเลขจากหนังสือรับรองเงินเดือน (50 ทวิ)<br><button type="button" class="btn-primary" style="margin-top:10px;min-height:44px;" onclick="taxOpenYear()">+ ใส่รายได้</button></div>')
    + (past ? `<div class="ovc-n">ยื่นแบบกระดาษได้ถึง 31 มี.ค. ${x.year + 1} ส่วนออนไลน์มักขยายถึงต้นเดือน เม.ย. ให้ดูประกาศกรมสรรพากร</div>` : '') + warn;

  taxEl('sug').innerHTML = sug.length ? '<div class="nw-head"><b>รอตรวจ ยังไม่นับ</b></div>' + sug.map(g => `<button type="button" class="nw-row" onclick="taxOpenSug(${taxArg(g.key)})"><span class="nw-ic">${g.kind ? TAX_KINDS[g.kind].icon : '❔'}</span><span class="nw-main"><b>${esc(g.name)}</b><small>${g.kind ? 'น่าจะเป็น ' + TAX_KINDS[g.kind].label + ' · ซื้อ ' + g.list.length + ' ครั้ง' : 'บิลวันที่ ' + nwDate(g.list[0].date) + (g.inst ? ' · งวดผ่อน' : '') + ' · เลือกว่าเป็นสิทธิไหน'}</small></span><strong>${billFmt0(g.amount)}</strong></button>`).join('') : '';

  const f = x.info || {}, people = [f.spouse ? 'คู่สมรส' : '', taxNum(f.child) + taxNum(f.child2) ? 'บุตร ' + (taxNum(f.child) + taxNum(f.child2)) + ' คน' : '', taxNum(f.parent) ? 'พ่อแม่ ' + Math.min(taxNum(f.parent), taxParentMax(f.spouse)) + ' คน' : '', taxNum(f.disabled) ? 'ผู้พิการ ' + taxNum(f.disabled) + ' คน' : ''].filter(Boolean);
  const info = (icon, name, sub, v) => `<button type="button" class="nw-row" onclick="taxOpenYear()"><span class="nw-ic">${icon}</span><span class="nw-main"><b>${name}</b><small>${sub}</small></span><strong>${v}</strong></button>`;
  taxEl('info').innerHTML = info('💼', 'เงินเดือนและโบนัสทั้งปี', 'ก่อนหักภาษีและประกันสังคม', c.hasIncome ? billFmt0(c.income) : 'ยังไม่ใส่')
    + info('👪', 'ส่วนตัวและครอบครัว', 'ตัวเอง' + (people.length ? ' · ' + people.join(' · ') : ''), billFmt0(c.familySum))
    + info('🏛️', 'ประกันสังคม PVD และ กบข.', 'หักจากเงินเดือนในปีนี้ ไม่ใช่ยอดสะสม', billFmt0(c.sso + c.pvd + c.gpf));

  const opened = new Set([...taxEl('kinds').querySelectorAll('details[open]')].map(d => d.dataset.k));
  taxEl('kinds').innerHTML = c.kinds.map(k => {
    const K = TAX_KINDS[k.kind], list = x.items.filter(i => i.kind === k.kind && i.year === x.year).sort((a, b) => String(a.date || '').localeCompare(b.date || ''));
    if (!list.length && !['rmf', 'esg'].includes(k.kind)) return '';
    let sub = !c.hasIncome ? (k.paid > 0 ? 'ใส่รายได้ก่อนจึงจะรู้เพดาน' : 'ยังไม่มีรายการ')
      : k.over ? `<em>เกินสิทธิ ใช้ได้ ${billFmt0(k.cap)}</em>` : `เพดาน${k.kind === 'donate2' ? 'ยอดจ่ายจริง' : ''} ${billFmt0(k.cap)} · ${past ? 'ไม่ได้ใช้' : 'เหลือ'} ${billFmt0(k.left)}`;
    if (!past && c.hasIncome && k.left >= 1 && (k.kind === 'rmf' || k.kind === 'esg')) { const s = taxSaving(x, k.kind, k.left); if (s >= 1) sub += `<br>ถ้าใช้ที่เหลือเต็ม ภาษีลดอีกประมาณ ${billFmt0(s)}`; }
    if (k.kind === 'esg') sub += `<br>ถือครบ ${c.rules.esgHold} ปีนับจากวันซื้อ`;
    return `<details data-k="${k.kind}" ${opened.has(k.kind) ? 'open' : ''}><summary class="nw-row"><span class="nw-ic">${K.icon}</span><span class="nw-main"><b>${K.label}</b><small>${sub}</small></span><strong>${billFmt0(k.paid)}</strong></summary>
      ${list.map(i => `<button type="button" class="nw-row tax-sub" onclick="taxOpenItem(${taxArg(i.id)})"><span class="nw-main"><b>${esc(i.name || K.label)}</b><small>${i.date ? nwDate(i.date) : 'กรอกเอง'}${i.src === 'trade' ? ' · จากประวัติซื้อขาย' : i.src === 'bill' ? ' · จากบิล' : ''}${i.gone ? ' <em>ต้นทางหายไป ไม่นับ</em>' : ''}</small></span><strong>${billFmt0(i.amount)}</strong></button>`).join('') || '<div class="ovc-n">ยังไม่มีรายการ</div>'}</details>`;
  }).join('');

  const skip = x.items.filter(i => i.kind === 'skip' && i.year === x.year && !i.gone), openSkip = (taxEl('skip').querySelector('details') || {}).open;
  taxEl('skip').innerHTML = skip.length ? `<details ${openSkip ? 'open' : ''}><summary class="cf-more">เลือกไม่นับไว้ ${skip.length} รายการ</summary>${skip.map(i => `<button type="button" class="nw-row" onclick="taxRestore(${taxArg(i.id)})"><span class="nw-ic">🚫</span><span class="nw-main"><b>${esc(i.name || '')}</b><small>${i.date ? nwDate(i.date) + ' · ' : ''}แตะเพื่อนำกลับมาตรวจ</small></span><strong>${billFmt0(i.amount)}</strong></button>`).join('')}</details>` : '';

  const line = (t, v, b) => `<div class="tax-line${b ? ' tax-b' : ''}"><span>${t}</span><span>${v < 0 ? '−' : ''}${billFmt0(Math.abs(v))}</span></div>`;
  taxEl('calc').innerHTML = line('เงินเดือนและโบนัส', c.income) + line('หัก PVD ส่วนเกิน 10,000 และ กบข.', -c.exempt) + line('หักค่าใช้จ่าย 50% ไม่เกิน 100,000', -c.expense) + line('หักค่าลดหย่อน', -c.allow)
    + line('หักบริจาค 2 เท่า', -c.donate2) + line('หักบริจาคทั่วไป', -c.donate) + line('เงินได้สุทธิ', c.net, 1) + line('ภาษีทั้งปี', c.tax, 1);
}
function taxOpen() { openModal('tax-modal'); taxPaint(); }
function taxPick(y) { taxState.year = y; taxPaint(); }

// ─── ฟอร์มรายได้และครอบครัว ───
const TAX_YEAR_MONEY = ['income', 'withheld', 'sso', 'pvd', 'gpf'];
function taxOpenYear() {
  const x = taxInput(), d = x.info, prev = taxState.years.find(y => Number(y.id) === x.year - 1), fam = d || prev || {}, R = taxRules(x.year);
  taxState.form = { year: x.year };
  taxEl('year-title').textContent = 'รายได้และครอบครัว ปี ' + x.year;
  TAX_YEAR_MONEY.forEach(k => { const v = d ? d[k] : null; taxEl(k).value = v === null || v === undefined || (v === 0 && k !== 'withheld') ? '' : v; });
  taxEl('sso').placeholder = 'สูงสุด ' + R.sso.toLocaleString();
  taxEl('spouse').checked = !!fam.spouse;
  Object.keys(TAX_COUNTS).forEach(k => { taxEl(k).value = taxNum(fam[k]) || ''; });
  taxEl('year-hint').textContent = (x.year < taxYearOf(x.today) ? 'ใช้ตัวเลขจากหนังสือรับรองเงินเดือน (50 ทวิ) ถ้าเปลี่ยนงานระหว่างปีให้รวมทุกที่' : 'ปีนี้ยังไม่จบ ให้ใส่ยอดที่คาดว่าจะได้ทั้งปี แล้วแก้เมื่อได้ 50 ทวิ')
    + (!d && prev ? ' · ข้อมูลครอบครัวเติมจากปีก่อนให้ ตรวจอีกครั้ง' : '');
  openModal('tax-year-modal');
}
async function taxSaveYear() {
  const data = { year: taxState.form.year, spouse: taxEl('spouse').checked };
  for (const k of TAX_YEAR_MONEY) {
    const raw = taxEl(k).value.trim(), v = Number(raw);
    if (!Number.isFinite(v) || v < 0) { showToast('ยอดเงินต้องไม่ติดลบ'); return; }
    data[k] = raw === '' && k === 'withheld' ? null : v;
  }
  if (!(data.income > 0)) { showToast('ใส่รายได้ทั้งปี'); return; }
  for (const k of Object.keys(TAX_COUNTS)) {
    const v = Number(taxEl(k).value || 0);
    if (!Number.isInteger(v) || v < 0 || v > (k === 'parent' ? taxParentMax(data.spouse) : 20)) { showToast(k === 'parent' ? (data.spouse ? 'พ่อแม่ใส่ได้ 0–4 คน' : 'พ่อแม่ใส่ได้ 0–2 คน ถ้าคู่สมรสไม่มีรายได้ให้ติ๊กก่อน') : 'จำนวนคนไม่ถูกต้อง'); return; }
    data[k] = v;
  }
  if (window.FB) await window.FB.replace('tax_years', String(data.year), data);
  else taxOnYears(taxState.years.filter(y => Number(y.id) !== data.year).concat({ id: String(data.year), ...data }));
  closeModal('tax-year-modal');
  showToast('บันทึกแล้ว');
}

// ─── ฟอร์มสิทธิ (เพิ่มเอง / ยืนยันข้อเสนอ / แก้ไข) ───
function taxShowItem(form, v) {
  taxState.form = form;
  const trade = form.src === 'trade';
  taxEl('item-title').textContent = v.title;
  taxEl('kind').innerHTML = '<option value="">เลือกสิทธิ</option>' + v.kinds.map(k => `<option value="${k}">${TAX_KINDS[k].icon} ${TAX_KINDS[k].label}</option>`).join('');
  taxEl('kind').value = v.kind;
  taxEl('name').value = v.name;
  taxEl('amount').value = v.amount;
  taxEl('name').disabled = taxEl('amount').disabled = trade;
  taxEl('list').innerHTML = (form.list || []).length > 1 ? form.list.map(t => `<div class="tax-line"><span>${nwDate(t.date)}</span><span>${billFmt0(t.amount)}</span></div>`).join('') : '';
  taxEl('skip-btn').style.display = form.list ? '' : 'none';
  taxEl('del').style.display = form.id ? '' : 'none';
  taxEl('del').textContent = form.src ? '↩️ เอาออก กลับไปรอตรวจ' : '🗑️ ลบรายการนี้';
  taxItemHint();
  openModal('tax-item-modal');
}
function taxItemHint() {
  const k = TAX_KINDS[taxEl('kind').value], f = taxState.form;
  taxEl('hint').textContent = [k ? k.hint : 'ถ้าไม่แน่ใจ ดูจากหนังสือรับรองก่อน', f.src === 'trade' ? 'ยอดมาจากประวัติซื้อขาย ถ้าผิดให้แก้ที่นั่น' : f.src === 'bill' ? 'แก้ยอดให้ตรงกับหนังสือรับรองได้ บิลเดิมไม่เปลี่ยน' + ((f.list || []).some(t => t.inst) ? ' · บิลนี้เป็นงวดผ่อน ให้ใส่ยอดเบี้ยตามหนังสือรับรองในงวดเดียว แล้วเลือกไม่นับงวดอื่น' : '') : ''].filter(Boolean).join(' · ');
}
function taxAdd() { taxShowItem({ id: '', src: '', year: taxInput().year }, { title: 'เพิ่มสิทธิลดหย่อน', kinds: Object.keys(TAX_KINDS), kind: '', name: '', amount: '' }); }
function taxOpenSug(key) {
  const x = taxInput(), g = taxSuggest(x).find(s => s.key === key);
  if (g) taxShowItem({ id: '', src: g.src, year: x.year, list: g.list }, { title: 'ตรวจก่อนนับ', kinds: g.kinds, kind: g.kind, name: g.name, amount: g.amount });
}
function taxOpenItem(id) {
  const i = taxInput().items.find(o => o.id === id);
  if (!i) return;
  const kinds = i.src === 'trade' ? ['rmf', 'esg'] : Object.keys(TAX_KINDS);
  taxShowItem({ id, src: i.src || '', srcId: i.srcId || '', year: i.year, date: i.date || '' }, { title: 'แก้ไขสิทธิลดหย่อน', kinds, kind: i.kind, name: i.name || '', amount: i.amount });
}
async function taxSaveItem() {
  const f = taxState.form, kind = taxEl('kind').value, name = taxEl('name').value.trim(), amount = Number(taxEl('amount').value);
  if (!TAX_KINDS[kind]) { showToast('เลือกว่าเป็นสิทธิไหน'); return; }
  if (!(amount > 0)) { showToast('ใส่ยอดเงิน'); return; }
  await taxStore(f, kind, name, amount);
  closeModal('tax-item-modal');
  showToast('บันทึกแล้ว');
}
async function taxSkip() { const f = taxState.form; await taxStore(f, 'skip', taxEl('name').value.trim(), Number(taxEl('amount').value) || 0); closeModal('tax-item-modal'); }
// รหัสเอกสารมาจากต้นทาง กดซ้ำหรือกดจากสองเครื่องจึงไม่นับซ้ำ
async function taxStore(f, kind, name, amount) {
  if (f.list) for (const t of f.list) await taxWrite(f.src + '_' + t.id, { year: f.year, kind, name, amount: f.src === 'trade' || kind === 'skip' ? t.amount : amount, date: t.date, src: f.src, srcId: t.id });
  else await taxWrite(f.id || 'm_' + Date.now() + Math.random().toString(36).slice(2, 7), { year: f.year, kind, name, amount, date: f.date || '', src: f.src, srcId: f.srcId || '' });
}
async function taxDeleteItem() {
  const f = taxState.form;
  if (!f.id || !confirm(f.src ? 'เอารายการนี้ออกจากการลดหย่อน?' : 'ลบรายการนี้?')) return;
  await taxRemove(f.id);
  closeModal('tax-item-modal');
}
function taxRestore(id) { taxRemove(id); }

if (typeof module !== 'undefined') module.exports = { taxCalc, taxOn, taxResolve, taxSuggest, taxSaving, taxFundKind, taxDefaultYear, taxYearList, TAX_KINDS };
