// เส้นทางส่วนตัวของ worker/folio-proxy.js (เฟส 4) ด้วยกุญแจ RS256 ที่สร้างเองและ fetch จำลอง
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const src = read('worker/folio-proxy.js');

const OWNER = 'owner-uid';
const alg = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' };
const b64 = b => Buffer.from(b).toString('base64url');
const now = () => Math.floor(Date.now() / 1000);
const GOOD = () => ({ aud: 'folio-5fcd0', iss: 'https://securetoken.google.com/folio-5fcd0', sub: OWNER, iat: now() - 10, auth_time: now() - 100, exp: now() + 3000 });
const pair = crypto.subtle.generateKey(alg, true, ['sign', 'verify']);
const other = crypto.subtle.generateKey(alg, true, ['sign', 'verify']);
async function sign(claims, o) {
  o = o || {};
  const input = b64(JSON.stringify(Object.assign({ alg: 'RS256', kid: 'k1' }, o.head))) + '.' + b64(JSON.stringify(claims));
  const key = (await (o.key || pair)).privateKey;
  return input + '.' + b64(new Uint8Array(await crypto.subtle.sign(alg.name, key, new TextEncoder().encode(input))));
}
let n = 0;
async function load(upstream, env) {
  const worker = (await import('data:text/javascript;base64,' + Buffer.from(src + '\n//' + n++).toString('base64'))).default; // โมดูลใหม่ทุกครั้ง (แคชกุญแจไม่ปน)
  const calls = [], store = new Map(), waits = [];
  const jwk = await crypto.subtle.exportKey('jwk', (await pair).publicKey);
  globalThis.caches = { default: { match: async r => store.get(r.url) && store.get(r.url).clone(), put: async (r, v) => { store.set(r.url, v); } } };
  globalThis.fetch = async (url, o) => {
    if (String(url).includes('/jwk/')) { calls.jwks = (calls.jwks || 0) + 1; return new Response(JSON.stringify({ keys: [{ ...jwk, kid: 'k1' }] }), { headers: { 'Cache-Control': 'public, max-age=1000' } }); }
    calls.push({ url: String(url), key: o && o.headers && o.headers['x-goog-api-key'], body: o && o.body && Buffer.from(o.body).toString() });
    return upstream(calls.length, String(url));
  };
  const E = Object.assign({ OWNER_UID: OWNER, GEMINI_KEYS: 'g1, g2\ng3', AV_KEYS: 'a1,a2' }, env);
  const call = async (q, o) => {
    o = o || {};
    const headers = { Origin: o.origin || 'https://nattapatkatun-cmd.github.io' };
    if (o.token !== null) headers.Authorization = 'Bearer ' + (o.token || await sign(GOOD()));
    const r = await worker.fetch(new Request('https://w.dev/?' + q, { method: o.method || 'GET', headers, body: o.body }), E, { waitUntil: p => waits.push(p) });
    const text = await r.text(); await Promise.all(waits);
    return { status: r.status, text, d: text ? JSON.parse(text) : null, h: r.headers };
  };
  return { call, calls };
}
const realFetch = globalThis.fetch;
test.after(() => { globalThis.fetch = realFetch; delete globalThis.caches; });
const J = (o, s) => new Response(JSON.stringify(o), { status: s || 200 });

test('check: เจ้าของเห็นแค่จำนวน key · กุญแจ Google ถูกแคช', async () => {
  const w = await load(() => J({}));
  const r = await w.call('check=1');
  assert.deepEqual(r.d, { ok: true, gemini: 3, av: 2 });
  assert.equal(r.h.get('Cache-Control'), 'no-store');
  await w.call('check=1');
  assert.equal(w.calls.jwks, 1);
});

test('token ที่ไม่ถูกต้องถูกปฏิเสธก่อนเรียก Gemini', async () => {
  const w = await load(() => J({}));
  const bad = {
    'ไม่มี token': null, 'ไม่ใช่ JWT': 'abc',
    หมดอายุ: await sign({ ...GOOD(), exp: now() - 1 }), 'ไม่มี exp': await sign({ ...GOOD(), exp: undefined }),
    'project อื่น': await sign({ ...GOOD(), aud: 'other' }), 'ผู้ออกอื่น': await sign({ ...GOOD(), iss: 'https://securetoken.google.com/other' }),
    'ออกในอนาคต': await sign({ ...GOOD(), iat: now() + 900 }), 'ไม่มี sub': await sign({ ...GOOD(), sub: '' }),
    'ลายเซ็นคนอื่น': await sign(GOOD(), { key: other }), 'alg none': await sign(GOOD(), { head: { alg: 'none' } }),
    'kid ไม่รู้จัก': await sign(GOOD(), { head: { kid: 'zz' } }), 'kid แปลก': await sign(GOOD(), { head: { kid: '__proto__' } }),
  };
  const good = (await sign(GOOD())).split('.');
  bad['แก้เนื้อหา'] = [good[0], b64(JSON.stringify({ ...GOOD(), exp: now() + 99999 })), good[2]].join('.');
  for (const [name, token] of Object.entries(bad)) {
    const r = await w.call('gemini=gemini-2.5-flash', { method: 'POST', body: '{}', token });
    assert.equal(r.status, 401, name); assert.equal(r.d.folio, 'signin', name);
  }
  const r = await w.call('gemini=gemini-2.5-flash', { method: 'POST', body: '{}', token: await sign({ ...GOOD(), sub: 'someone' }) });
  assert.equal(r.status, 403); assert.equal(r.d.folio, 'not_owner');
  assert.equal(w.calls.length, 0);
});

test('ยังไม่ตั้ง secret → not_set และไม่เปิดให้ใครใช้', async () => {
  let w = await load(() => J({}), { OWNER_UID: '' });
  assert.equal((await w.call('check=1', { token: await sign({ ...GOOD(), sub: '' }) })).d.folio, 'not_set');
  w = await load(() => J({}), { GEMINI_KEYS: '', AV_KEYS: undefined });
  assert.equal((await w.call('gemini=gemini-2.5-flash', { method: 'POST', body: '{}' })).d.folio, 'not_set');
  assert.equal((await w.call('av=daily&symbol=SPY')).d.folio, 'not_set');
});

test('Gemini: ส่ง body เดิม สลับ key เมื่อเต็มหรือใช้ไม่ได้', async () => {
  const w = await load(i => i === 1 ? J({ error: { message: 'quota' } }, 429) : i === 2 ? J({ error: { message: 'API key not valid' } }, 400) : J({ candidates: [1] }));
  const r = await w.call('gemini=gemini-3.6-flash', { method: 'POST', body: '{"contents":"ก"}' });
  assert.deepEqual(r.d, { candidates: [1] });
  assert.deepEqual(w.calls.map(c => c.key), ['g1', 'g2', 'g3']);
  assert.ok(w.calls.every(c => c.body === '{"contents":"ก"}' && c.url.endsWith('/gemini-3.6-flash:generateContent')));
});

test('Gemini: เต็มบาง key + ใช้ไม่ได้บาง key → 429 · error อื่นไม่ลองซ้ำ · ไม่ส่ง key กลับ', async () => {
  let w = await load(i => i === 1 ? J({ error: { status: 'RESOURCE_EXHAUSTED' } }, 429) : J({ error: { message: 'denied' } }, 403));
  assert.equal((await w.call('gemini=gemini-2.5-flash', { method: 'POST', body: '{}' })).status, 429);
  w = await load(() => J({ error: { message: 'User location is not supported g1' } }, 400));
  const r = await w.call('gemini=gemini-2.5-flash', { method: 'POST', body: '{}' });
  assert.equal(r.status, 400); assert.equal(w.calls.length, 1); assert.ok(!r.text.includes('g1'));
  w = await load(() => { throw new Error('https://x/?key=g1'); });
  const e = await w.call('gemini=gemini-2.5-flash', { method: 'POST', body: '{}' });
  assert.equal(e.d.folio, 'upstream'); assert.ok(!e.text.includes('g1'));
});

test('รับเฉพาะรุ่นที่แอปใช้ และรายการตรงกับโค้ดในแอป', async () => {
  const w = await load(() => J({}));
  for (const m of ['gemini-3-pro', '../x', '']) assert.equal((await w.call('gemini=' + encodeURIComponent(m), { method: 'POST', body: '{}' })).status, 400);
  assert.equal((await w.call('gemini=gemini-2.5-flash')).status, 405);
  assert.equal(w.calls.length, 0);
  const used = (read('js/advisor.js') + read('js/bill.js')).match(/GEMINI_MODEL = '([^']+)'/g).map(s => s.split("'")[1]);
  assert.equal(used.length, 2);
  used.forEach(m => assert.ok(src.includes("'" + m + "'"), m));
});

test('Alpha Vantage: ไม่ส่งข้อความที่มี key กลับ สลับ key และแคชเฉพาะที่สำเร็จ', async () => {
  let w = await load(() => J({ Information: 'We have detected your API key as a1' }));
  let r = await w.call('av=daily&symbol=SPY');
  assert.deepEqual(r.d, { Information: 'rate limit' }); assert.equal(w.calls.length, 2);
  w = await load(i => i === 1 ? J({ Note: 'a1' }) : J({ 'Weekly Time Series': { '2026-12-01': { '4. close': '5' } } }));
  r = await w.call('av=weekly&symbol=SPY');
  assert.ok(r.d['Weekly Time Series']); assert.match(w.calls[1].url, /TIME_SERIES_WEEKLY&symbol=SPY&apikey=a2$/);
  await w.call('av=weekly&symbol=SPY'); assert.equal(w.calls.length, 2, 'ครั้งที่สองมาจากแคช');
  assert.equal((await w.call('av=weekly&symbol=SPY', { token: null })).status, 401, 'มีแคชแล้วก็ยังต้องล็อกอิน');
  for (const q of ['av=intraday&symbol=SPY', 'av=constructor&symbol=SPY', 'av=daily&symbol=' + encodeURIComponent('SPY&apikey=x')]) assert.equal((await w.call(q)).status, 400, q);
});

test('CORS: preflight รับ POST + Authorization เฉพาะเว็บ Folio · เส้นทางเดิมไม่ต้องล็อกอิน', async () => {
  const w = await load(() => J({ chart: { result: [{ meta: { regularMarketPrice: 11, previousClose: 10 } }] } }));
  const { h } = await (async () => { const r = await w.call('gemini=x', { method: 'OPTIONS', token: null }); return r; })();
  assert.match(h.get('Access-Control-Allow-Methods'), /POST/); assert.match(h.get('Access-Control-Allow-Headers'), /Authorization/);
  assert.equal(h.get('Access-Control-Allow-Origin'), 'https://nattapatkatun-cmd.github.io');
  assert.equal((await w.call('check=1', { origin: 'https://evil.example' })).status, 403);
  assert.deepEqual((await w.call('ticker=PTT.BK', { token: null })).d, { price: 11, change: 10, prev: 10 });
});
