const lib=require('./ui-lib');(async()=>{const s=await lib.open();
await s.p.evaluate(async()=>{
state.holdings=[{id:'h1',type:'us',ticker:'VOO',name:'VOO',shares:12.5,avgPrice:480,currentPrice:530,currency:'USD',broker:'IB'},{id:'h2',type:'fund',name:'K-US500X-A(A)',shares:10000,avgPrice:12,currentPrice:14.9,currency:'THB',broker:'KBank'}];
state.trades=[{id:'t1',type:'BUY',asset:'VOO',qty:2,price:500,totalThb:33000,totalStr:'฿33,000',dateISO:'2026-12-01',date:'1 ธ.ค.',currency:'USD'}];
state.dcaSchedules=[{id:'d',ticker:'VOO',amount:5000,freq:'รายเดือน',nextISO:'2027-01-05'}];state.budgetSavings=[{id:'s',name:'เงินฉุกเฉิน',target:300000,current:120000,amount:120000}];state.budgetIncome=85000;
document.querySelectorAll('.ai-section-body').forEach(e=>e.classList.add('open'));
for(const f of ['renderHoldings','updatePortfolioSummary','renderAllocation','renderTrades','renderDCA','renderBudget','initPhase9','initPhase10','initPhase11','initPhase12'])try{window[f]&&window[f]()}catch(e){console.log(f,e.message)}
pvToggle();});
const r=await s.p.evaluate(async()=>{const out={};
const txt=el=>{const w=document.createTreeWalker(el,4),a=[];let n;while(n=w.nextNode()){if(/\d/.test(n.data)&&!/SCRIPT|STYLE|OPTION/.test(n.parentNode.tagName)&&n.parentElement.offsetParent)a.push(n.data.trim().slice(0,60))}return [...new Set(a)]};
for(const g of ['overview','trading','benchmark','signals']){showPage(g);await new Promise(r=>setTimeout(r,300));out[g]=txt(document.getElementById('page-'+g))}
showPage('bills');for(const t of ['overview','list','cards','budget']){billSetTab(t);await new Promise(r=>setTimeout(r,200));out['b/'+t]=txt(document.getElementById('page-bills'))}return out});
for(const k in r)console.log('##',k,r[k].join(' ¦ '));
await s.p.evaluate(()=>{showPage('bills');billSetTab('overview')});await s.p.waitForTimeout(300);await s.p.screenshot({path:process.env.S+'/hide.png'});
await s.p.setViewportSize({width:360,height:800});await s.p.evaluate(()=>showPage('overview'));await s.p.waitForTimeout(300);await s.p.screenshot({path:process.env.S+'/hide2.png'});
await s.p.evaluate(()=>showPage('settings'));await s.p.locator('#pvCard').scrollIntoViewIfNeeded();await s.p.screenshot({path:process.env.S+'/set.png'});
process.exit()})();
