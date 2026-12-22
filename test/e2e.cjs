// 가짜 구글드라이브·Gemini로 전체 흐름을 시험한다: node test/e2e.cjs
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const root = path.join(__dirname, '..'), OUT = process.env.SHOTS;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((q, s) => { let f = decodeURIComponent(q.url.split('?')[0]).replace('/app/', '/'); if (f === '/') f = '/index.html'; const p = path.join(root, f); if (!fs.existsSync(p)) { s.writeHead(404); return s.end(); } let b = fs.readFileSync(p); if (f === '/config.js') b = b.toString().replace(/CLIENT_ID = '[^']*'/, "CLIENT_ID = 'test-client'"); s.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'text/plain' }); s.end(b); });
(async () => {
  await new Promise(r => srv.listen(0, r)); const base = `http://localhost:${srv.address().port}/app/`;
  const files = new Map(); let n = 0, failUploads = 0, aiSent = 0, aiStatus = 200, posts = 0;
  const b = await chromium.launch(), ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' }), p = await ctx.newPage(); ctx.setDefaultTimeout(8000);
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (/Content Security/.test(m.text())) errs.push(m.text()); });
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
  await ctx.route('https://accounts.google.com/**', r => { const u = new URL(r.request().url()).searchParams; assert.equal(u.get('redirect_uri'), base); r.fulfill({ status: 302, headers: { Location: `${base}#access_token=tok&expires_in=3600&state=${u.get('state')}&scope=${encodeURIComponent(u.get('scope'))}` } }); });
  await ctx.route('https://www.googleapis.com/**', async r => {
    const q = r.request(), u = new URL(q.url()), m = q.method(), J = (o, status = 200) => r.fulfill({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(o) });
    if (m === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    if (q.headers().authorization !== 'Bearer tok') return J({}, 401);
    const id = u.pathname.split('/files/')[1], buf = q.postDataBuffer();
    if (u.pathname.endsWith('/about')) return J({ user: { emailAddress: 'me@example.com' } });
    if (id === 'generateIds') return J({ ids: Array.from({ length: +u.searchParams.get('count') }, () => 'g' + ++n) });
    if (u.pathname.startsWith('/upload')) {
      if (m === 'PATCH') { files.get(id).body = buf; return J({ id }); }
      posts++; if (failUploads-- > 0) return J({}, 503);
      const bd = Buffer.from('--' + q.headers()['content-type'].split('boundary=')[1]), h = '\r\n\r\n', a = buf.indexOf(h) + 4, e = buf.indexOf(bd, a), c = buf.indexOf(h, e) + 4, z = buf.lastIndexOf(bd);
      const f = { createdTime: new Date().toISOString(), ...JSON.parse(buf.slice(a, e)), body: buf.slice(c, z - 2) }; f.id ||= 'f' + ++n; if (files.has(f.id)) return J({}, 409); files.set(f.id, f); return J({ id: f.id });
    }
    if (m === 'POST') { const f = { ...q.postDataJSON(), id: 'd' + ++n }; files.set(f.id, f); return J({ id: f.id }); }
    if (id) { const f = files.get(id); if (!f) return J({}, 404); if (m === 'DELETE') { files.delete(id); return r.fulfill({ status: 204, headers: cors }); } if (m === 'PATCH') { Object.assign(f, q.postDataJSON()); return J({ id }); }
      return u.searchParams.get('alt') ? r.fulfill({ headers: cors, contentType: f.mimeType, body: f.body }) : J({ id, trashed: false, parents: f.parents }); }
    const s = u.searchParams.get('q'), nm = s.match(/name='(.*?)'/)?.[1];
    J({ files: [...files.values()].filter(f => (nm ? f.name === nm : /^image/.test(f.mimeType))).map(({ body, ...f }) => ({ ...f, imageMediaMetadata: { width: 390, height: 844 } })) });
  });
  await ctx.route('https://generativelanguage.googleapis.com/**', r => { const q = r.request(); if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors }); const J = (o, status = 200) => r.fulfill({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(o) });
    if (q.method() === 'GET') return J({ models: [{ name: 'models/gemini-x-flash', supportedGenerationMethods: ['generateContent'] }, { name: 'models/gemini-flash-lite-latest', supportedGenerationMethods: ['generateContent'] }] });
    if (aiStatus !== 200) return J({}, aiStatus); const k = q.postDataJSON().contents[0].parts.filter(x => x.inlineData).length; aiSent += k; J({ candidates: [{ content: { parts: [{ text: JSON.stringify(Array.from({ length: k }, (_, index) => ({ index, tags: ['인테리어', '<b>카페'] }))) }] } }] }); });
  const idx = () => JSON.parse([...files.values()].find(f => f.name === 'tags.json').body).pins, images = () => [...files.values()].filter(f => /^image/.test(f.mimeType));
  const click = a => p.click(`[data-a=${a}]:visible`), toast = t => p.waitForFunction(t => document.querySelector('#toast').textContent.includes(t), t), ok = m => console.log('✓', m);
  let shotN = 0; const shot = async () => { if (OUT) await p.waitForTimeout(350), await p.screenshot({ path: `${OUT}/a${++shotN}.png` }); };
  // 시험용 사진
  const g = await ctx.newPage(); const pics = [];
  for (let i = 0; i < 13; i++) pics.push({ name: `cap${i}.png`, mimeType: 'image/png', buffer: Buffer.from(await g.evaluate(i => { const c = document.createElement('canvas'); c.width = 1170; c.height = 1200 + i * 137 % 1300; const x = c.getContext('2d'); for (let y = 0; y < c.height; y += 6) for (let z = 0; z < 1170; z += 6) { x.fillStyle = `hsl(${i * 40 + Math.random() * 40} 60% ${40 + Math.random() * 40}%)`; x.fillRect(z, y, 6, 6); } return c.toDataURL().split(',')[1]; }, i), 'base64') });
  await g.close();
  const up = async (list, tags) => { await click('upload'); await p.setInputFiles('#u-file', list); await p.waitForSelector('#u-go:enabled', { timeout: 60000 }); await p.fill('#u-tags', tags); await shot(); await click('doup'); };

  await p.goto(base); await shot(); await click('login'); await p.waitForSelector('[data-a=upload]'); await p.waitForFunction(() => document.body.innerText.includes('첫 핀')); assert(!p.url().includes('access_token')); ok('로그인, 폴더와 tags.json 생성, 주소에서 토큰 제거');
  failUploads = 2; await up(pics.slice(0, 5), '그리드참고, 인테리어'); await toast('핀 5개'); assert.equal(images().length, 5); assert(images().every(f => f.body.length <= 140 * 1024 && f.description === '#그리드참고 #인테리어')); assert.equal(idx().length, 5); assert(idx().every(x => x.w <= 640)); ok('5장 업로드(일시 오류 2회 재시도), 640px·140KB 이하');
  await up(pics.slice(5), ''); await toast('핀 8개'); assert.equal(idx().filter(x => !x.tags.length).length, 8); await p.waitForSelector('.pin img.on'); await shot(); ok('태그 없이 올리면 미분류');
  await p.locator('.pin').first().click(); await p.fill('#d-tags', '모델컷 예쁨, <i>x'); await p.fill('#d-memo', '메모 & 시험'); await shot(); await click('save'); await toast('저장했어요'); assert.deepEqual(idx().find(x => x.memo).tags, ['모델컷 예쁨', '<i>x']); assert.equal(await p.locator('.tags i').count(), 0); ok('태그·메모 수정, 특수문자 안전');
  // 다른 기기에서 바꾼 내용 보존
  const other = [...files.values()].find(f => f.name === 'tags.json'), d = JSON.parse(other.body), t2 = d.pins.find(x => x.tags.includes('그리드참고')); t2.tags.push('다른기기'); other.body = Buffer.from(JSON.stringify(d));
  await click('aipick'); await p.locator('.pin').nth(0).click(); await p.locator('.pin').nth(1).click(); await click('aiask'); await p.fill('#s-key', 'k'); await click('models'); await p.waitForSelector('#s-model:visible'); assert.equal(await p.inputValue('#s-model'), 'gemini-flash-lite-latest'); await click('savekey');
  aiStatus = 429; await click('aiask'); await shot(); await click('airun'); await toast('무료 사용 한도'); aiStatus = 200;
  await click('aiask'); await p.fill('#a-req', '인테리어로'); await click('airun'); await p.waitForSelector('[data-a=aiok]'); assert.equal(aiSent, 2); await shot(); await p.locator('[data-a=ait]').nth(1).click(); await click('aiok'); await toast('2장에 태그'); assert.equal(idx().filter(x => !x.tags.length).length, 5); assert(idx().some(x => x.tags.includes('다른기기'))); ok('고른 2장만 AI로 전송, 한도 오류 안내, 다른 기기 변경 보존');
  await click('select'); await click('all'); await click('addtag'); await p.fill('#b-tags', '묶음'); await click('doadd'); await toast('5장에 태그'); assert.equal(await p.locator('#q').count(), 1); ok('여러 장에 태그 추가, 빈 미분류 보드에서 목록으로 복귀'); await shot();
  await click('home'); assert.equal(await p.locator('.util [data-a=login]:visible').count(), 0); await click('settings'); await p.waitForSelector('#s-key:visible'); await click('close'); await shot(); await click('saved'); ok('홈에서 설정 열기, 연결 중에는 연결 버튼 숨김');
  await p.fill('#q', '묶음'); assert.equal(await p.locator('.board').count(), 1); await p.locator('.board').click(); await click('select'); await click('all'); await shot(); const before = images().length; await click('untag'); await toast('5장에서'); assert.equal(images().length, before); assert(!idx().some(x => x.tags.includes('묶음'))); ok('태그 삭제는 사진 유지');
  await p.fill('#q', ''); await p.locator('.board', { hasText: '그리드참고' }).click(); await click('select'); await click('all'); await click('delsel'); await shot(); await click('yes'); await toast('5장을 삭제'); assert.equal(images().length, 8); assert.equal(idx().length, 8); assert.equal(await p.locator('#q').count(), 1); ok('사진 삭제는 드라이브 파일까지, 빈 보드 사라짐');
  // tags.json에 못 적힌 사진 복구
  const o = images()[0]; files.set('orph', { ...o, id: 'orph', description: '#복구됨 #인테리어\n메모: 안녕' }); await p.reload(); await p.waitForFunction(() => document.body.innerText.includes('#복구됨')); ok('중간에 끊긴 사진은 설명 칸으로 복구');
  // 손상된 목록은 덮어쓰지 않음
  const ix = [...files.values()].find(f => f.name === 'tags.json'), good = ix.body; ix.body = Buffer.from('{oops'); await p.locator('.pin').first().click(); await click('save'); await toast('읽을 수 없어요'); assert.equal(ix.body.toString(), '{oops'); ix.body = good; ok('손상된 tags.json은 덮어쓰지 않음');
  await p.evaluate(() => { const t = JSON.parse(localStorage['cr.token']); t.exp = 0; localStorage['cr.token'] = JSON.stringify(t); }); await p.reload(); await p.waitForSelector('.pin img.on'); { const s = await p.locator('.util [data-a=settings]').boundingBox(), l = await p.locator('.util [data-a=login]').boundingBox(); assert(s.x + s.width <= l.x && Math.abs(s.y - l.y) < 2); } await shot(); ok('연결이 끊기면 설정 오른쪽에 연결 버튼'); await click('upload'); await p.waitForSelector('dialog [data-a=login]'); await shot(); await p.locator('dialog [data-a=login]').click(); await p.waitForSelector('.pin'); assert.equal(await p.locator('.msg').count(), 0); ok('연결이 끝나도 보기 가능, 다시 연결');
  await p.setViewportSize({ width: 360, height: 700 }); assert(await p.evaluate(() => document.documentElement.scrollWidth) <= 360); await p.setViewportSize({ width: 1200, height: 800 }); await p.waitForFunction(() => document.querySelectorAll('.col').length === 4); ok('360px 넘침 없음, PC 4열');
  assert.deepEqual(errs, []); 
  // 2,000장
  ix.body = Buffer.from(JSON.stringify({ version: 1, pins: Array.from({ length: 2000 }, (_, i) => ({ id: 'z' + i, name: 'a', tags: ['t' + i % 30], memo: '', at: new Date().toISOString(), w: 390, h: 844 })) })); for (let i = 0; i < 2000; i++) files.set('z' + i, { ...o, id: 'z' + i });
  await p.reload(); await p.waitForFunction(() => /핀 2,0\d\d개/.test(document.body.innerText)); const c0 = await p.locator('.pin').count(); await p.evaluate(() => scrollTo(0, document.body.scrollHeight)); await p.waitForFunction(c => document.querySelectorAll('.pin').length > c, c0); ok(`2,000장: 처음 ${c0}장만 그리고 스크롤하면 이어서 표시`);
  // 오프라인 실행(서비스워커)
  const c2 = await b.newContext(), s = await c2.newPage(); await s.goto(base); await s.evaluate(() => navigator.serviceWorker.ready); await s.waitForTimeout(500); await c2.setOffline(true); await s.reload(); await s.waitForSelector('.start h1'); ok('인터넷이 없어도 앱 화면 실행');
  await b.close(); srv.close();
})().catch(e => { console.error('✗', e); process.exit(1); });
