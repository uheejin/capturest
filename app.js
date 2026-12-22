import { VERSION, CLIENT_ID, MAX_WIDTH, MAX_BYTES, MAX_FILES } from './config.js';
import { UNSORTED as U, esc, parseTags, store, pool } from './util.js';
import * as drive from './drive.js';
import { ai } from './ai.js';
import { createExtras } from './extras.js';
import { findDuplicates } from './dup.js';

const $ = s => document.querySelector(s), D = $('#dlg');
const PAGE = 60;
let pins = store.get('pins') || [], view = 'home', filter = new Set(), board = null, q = '', sort = 'count', sel = null, aiMode = false;
let shown = PAGE, loading = false, busy = false, notice = '', cur, yes, files = [], results = [];

/* ---- 데이터 ---- */
const has = (p, t) => (t === U ? !p.tags.length : p.tags.includes(t));
const unsorted = () => pins.filter(p => !p.tags.length);
const counts = () => { const m = new Map(); pins.forEach(p => p.tags.forEach(t => m.set(t, (m.get(t) || 0) + 1))); return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ko')); };
const keep = () => store.set('pins', pins);
const plural = n => n.toLocaleString('ko');

/* ---- 사진 불러오기(보일 때만) ---- */
const urls = new Map(), waiting = []; let active = 0;
const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { io.unobserve(e.target); show(e.target); } }), { rootMargin: '600px' });
function show(im) {
  const id = im.dataset.img, u = urls.get(id);
  if (u) { urls.delete(id); urls.set(id, u); im.src = u; im.classList.add('on'); } else { waiting.push(im); pump(); }
}
async function pump() {
  while (active < 6 && waiting.length) {
    const im = waiting.shift(); if (!im.isConnected) continue;
    active++;
    drive.imageBlob(im.dataset.img).then(b => { if (!urls.has(im.dataset.img)) urls.set(im.dataset.img, URL.createObjectURL(b)); if (im.isConnected) show(im); trim(); }).catch(() => {}).finally(() => { active--; pump(); });
  }
}
function trim() { if (urls.size < 400) return; const used = new Set([...document.querySelectorAll('img[data-img]')].map(i => i.dataset.img)); for (const [id, u] of urls) { if (urls.size < 300) break; if (!used.has(id)) { URL.revokeObjectURL(u); urls.delete(id); } } }
const pic = (id, alt = '', cls = '') => `<img ${cls && `class="${cls}"`} data-img="${esc(id)}" alt="${esc(alt)}">`;
const img = (p, cls) => pic(p.id, (p.tags.join(', ') || U) + ' 핀', cls);
const watch = root => root.querySelectorAll('img[data-img]:not(.on)').forEach(i => (urls.has(i.dataset.img) ? show(i) : io.observe(i)));

/* ---- 화면 ---- */
const cols = () => (innerWidth < 700 ? 2 : innerWidth < 1040 ? 3 : 4);
const check = '<svg class="ic" viewBox="0 0 24 24" style="color:#fff;width:18px"><path d="m5 12 5 5 9-10"/></svg>';
const gear = '<svg class="ic" viewBox="0 0 24 24"><path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="3"/><circle cx="8" cy="17" r="3"/></svg>';
const card = p => `<button class="pin" data-a="pin" data-id="${esc(p.id)}" style="aspect-ratio:${+p.w || 3}/${+p.h || 4}" ${sel ? `aria-pressed="${sel.has(p.id)}"` : ''}>${img(p)}<span class="tags" ${p.tags.length ? '' : 'hidden'}>${p.tags.map(t => `<span>#${esc(t)}</span>`).join('')}</span>${sel ? `<i>${sel.has(p.id) ? check : ''}</i>` : ''}</button>`;
function masonry(list, empty = '아직 핀이 없어요.') {
  if (!list.length) return `<p class="empty">${loading ? '드라이브에서 불러오는 중이에요.' : empty}</p>`;
  const c = Array.from({ length: cols() }, () => ({ h: 0, x: [] }));
  list.slice(0, shown).forEach(p => { const m = c.reduce((a, b) => (b.h < a.h - .01 ? b : a)); m.x.push(p); m.h += (p.h / p.w || 1.3) + .05; });
  return `<div class="grid">${c.map(o => `<div class="col">${o.x.map(card).join('')}</div>`).join('')}</div>${list.length > shown ? '<div id="more"></div>' : ''}`;
}
const banner = () => (notice || !drive.connected() ? `<div class="msg"><span>${esc(notice || '사진을 올리거나 고치려면 드라이브에 연결하세요.')}</span><button data-a="${drive.connected() ? 'reload' : 'login'}">${drive.connected() ? '다시 시도' : '연결'}</button></div>` : '');
const setBtn = `<button class="row" data-a="settings">${gear}설정</button>`;
// 홈 제목 오른쪽: [구글 연결] [설정] [+ 핀 올리기]. 구글 연결은 끊겼을 때만 보인다
function homeHead() {
  const on = drive.connected();
  return `${notice ? (on ? banner() : `<div class="msg"><span>${esc(notice)}</span></div>`) : ''}<header class="row sp wrap"><h1>캡처레스트</h1><div class="row tools"><button class="dark" data-a="login" ${on ? 'hidden' : ''}>구글 연결</button><button data-a="settings">설정</button><button class="red" data-a="upload">+ 핀 올리기</button></div></header>`;
}
function start() {
  return `<div class="start"><img src="icon-192.png" alt=""><h1>캡처레스트</h1>${CLIENT_ID
    ? `<p>${esc(notice || '사진과 태그는 내 구글드라이브에만 저장돼요. 이 앱은 자기가 올린 파일만 볼 수 있어요.')}</p><div class="row wrap" style="justify-content:center">${setBtn}<button class="red" data-a="login">구글드라이브 연결</button></div>`
    : '<p>아직 구글 연결 설정이 안 됐어요. config.js에 클라이언트 ID를 넣어 주세요.</p>'}</div>`;
}
function home() {
  const u = unsorted().length, all = !filter.size, list = inHome();
  const chip = (t, l, n, on) => `<button data-a="chip" data-t="${esc(t)}" aria-pressed="${on}">${esc(l)}<small>${plural(n)}</small></button>`;
  return `${sel ? `${banner()}<header class="row sp"><h1>선택</h1>${selHead(list)}</header>` : homeHead()}
  <div class="chips" id="chips">${chip('', '전체', pins.length, all)}${counts().map(([t, n]) => chip(t, '#' + t, n, filter.has(t))).join('')}${u ? chip(U, U, u, filter.has(U)) : ''}</div>
  <div class="row sp info"><span>핀 ${plural(list.length)}개</span>${sel ? '' : `<span class="row" style="gap:0"><button class="line" data-a="pick" ${list.length ? '' : 'disabled'}>선택</button><button class="line" data-a="aipick" ${u ? '' : 'disabled'}>AI 분류</button></span>`}</div>${masonry(list, '첫 핀을 올려 보세요.')}${selBar()}`;
}
const term = () => q.trim().replace(/^#/, '').toLowerCase();
function boardsHtml() {
  let c = counts(); const s = term(), u = unsorted();
  if (sort === 'name') c.sort((a, b) => a[0].localeCompare(b[0], 'ko'));
  if (u.length) c.push([U, u.length]);
  if (s) c = c.filter(([t]) => t.toLowerCase().includes(s));
  const f = s ? pins.filter(p => (p.tags.join(' ') + ' ' + p.memo).toLowerCase().includes(s)) : [];
  return `${c.length ? `<div class="boards">${c.map(([t, n]) => { const x = pins.filter(p => has(p, t)); return `<button class="board" data-a="board" data-t="${esc(t)}"><span class="col3">${[0, 1, 2].map(i => (x[i] ? img(x[i]) : '<span></span>')).join('')}</span><b>${esc(t)}</b><small>핀 ${plural(n)}개</small></button>`; }).join('')}</div>` : ''}${f.length ? `<h2 style="margin:28px 0 12px">핀 ${plural(f.length)}개</h2>${masonry(f)}` : ''}${!c.length && !f.length ? `<p class="empty">${s ? '찾는 보드나 핀이 없어요.' : '핀에 태그를 달면 보드가 생겨요.'}</p>` : ''}`;
}
const saved = () => `${banner()}<header class="row sp"><h1>저장됨</h1></header>
  <div style="margin:14px 0 10px"><input id="q" type="search" placeholder="보드, 핀 검색" aria-label="보드, 핀 검색" value="${esc(q)}"></div>
  <div class="row"><button data-a="sort" data-t="count" aria-pressed="${sort === 'count'}">많은 순</button><button data-a="sort" data-t="name" aria-pressed="${sort === 'name'}">이름순</button></div><div id="res">${boardsHtml()}</div>`;
const inBoard = () => pins.filter(p => has(p, board));
const inHome = () => pins.filter(p => !filter.size || [...filter].some(t => has(p, t)));
const scope = () => (view === 'home' ? inHome() : inBoard()); // 지금 화면에서 고를 수 있는 사진
// 선택 화면의 위쪽 버튼과 아래쪽 막대. aiMode면 AI 태그 등록만, 아니면 태그 수정과 삭제만 나온다
const selHead = l => `<div class="row tools">${sel ? `<button data-a="all">${sel.size && sel.size === allOf(l).length ? '전체 해제' : '전체 선택'}</button>` : ''}<button data-a="select" class="${sel ? 'dark' : ''}">${sel ? '선택 취소' : '일괄 선택'}</button></div>`;
const allOf = l => (aiMode ? l.slice(0, MAX_FILES) : l);
function selBar() {
  if (!sel) return ''; const off = sel.size ? '' : 'disabled';
  return `<div style="height:90px"></div><div class="bar"><span>${plural(sel.size)}장 선택</span>${aiMode ? `<button class="red" data-a="aiask" ${off}>AI 태그 등록</button>`
    : `<button data-a="addtag" ${off}>${board === U && view !== 'home' ? '태그 추가' : '태그 수정'}</button>${view === 'home' || board === U ? '' : `<button data-a="untag" ${off}>태그 삭제</button>`}<button class="red" data-a="delsel" ${off}>사진 삭제</button>`}</div>`;
}
function inside() {
  const l = inBoard();
  return `${banner()}<header class="row sp"><button data-a="back">${aiMode && sel ? '← 홈으로' : '← 보드로'}</button>${selHead(l)}</header><h1 style="margin:18px 0 2px">${aiMode && sel ? 'AI 분류' : esc(board)}</h1><p class="info" style="margin:0">${aiMode && sel ? '미분류 ' : ''}핀 ${plural(l.length)}개</p>${masonry(l)}${selBar()}`;
}
const moreIo = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { shown += PAGE; draw(); } }, { rootMargin: '1200px' });
function draw(top) {
  if (top) shown = PAGE;
  if (view === 'saved' && board && !pins.some(p => has(p, board))) { board = null; sel = null; top = 1; }
  for (const t of filter) if (!pins.some(p => has(p, t))) filter.delete(t);
  const app = $('#app'), first = !pins.length && extras.isEmpty() && !drive.connected();
  if (first || !CLIENT_ID) { app.innerHTML = start(); $('#nav').hidden = true; return; }
  const x = $('#chips')?.scrollLeft, y = scrollY, typing = document.activeElement?.id === 'q';
  app.innerHTML = view === 'home' ? home() : extras.views[view] ? extras.views[view]() : board ? inside() : saved();
  if ($('#chips')) $('#chips').scrollLeft = x || 0;
  if (typing && $('#q')) { $('#q').focus(); $('#q').setSelectionRange(q.length, q.length); }
  $('#nav').hidden = !!sel;
  document.querySelectorAll('#nav button').forEach(b => (b.dataset.a === view ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  if (view === 'food') extras.pins();
  scrollTo(0, top ? 0 : y); after(app);
}
function after(root) { watch(root); moreIo.disconnect(); const m = $('#more'); if (m) moreIo.observe(m); }

/* ---- 알림과 창 ---- */
let tt; const toast = m => { const e = $('#toast'); e.textContent = m; try { if (e.matches(':popover-open')) e.hidePopover(); e.showPopover(); } catch {} e.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => e.classList.remove('on'), 3200); };
const open = h => { D.innerHTML = `<div class="box">${h}</div>`; if (!D.open) D.showModal(); D.focus(); D.scrollTop = 0; watch(D); };
const foot = (...b) => `<div class="row wrap" style="justify-content:flex-end">${b.join('')}</div>`;
const cancel = '<button data-a="close">취소</button>';
const sug = id => `<div class="edit">${counts().slice(0, 20).map(([t]) => `<button data-a="add" data-for="${id}" data-t="${esc(t)}">#${esc(t)}</button>`).join('')}</div>`;
const progress = (title, n, max) => { const p = $('#pg'); if (p && D.open) { p.value = n; $('#pn').textContent = `${n} / ${max}`; } else open(`<h2>${title}</h2><progress id="pg" max="${max}" value="${n}"></progress><p id="pn">${n} / ${max}</p><p>끝날 때까지 앱을 닫지 마세요.</p>`); };
// 저장 작업 공통: 겹쳐 누르기 방지, 오류 안내
async function work(fn) {
  if (busy) return toast('앞의 작업을 마무리하고 있어요. 잠시만 기다려 주세요.'); busy = true; D.querySelectorAll('button').forEach(b => { b.disabled = true; });
  try { await fn(); } catch (e) { console.error(e); if (D.open) D.close(); if (e instanceof drive.AuthError) notice = ''; toast(e.message || '문제가 생겼어요.'); draw(); }
  finally { busy = false; D.querySelectorAll('button').forEach(b => { b.disabled = false; }); }
}
// 연결이 곧 끊길 상태면 작업을 시작하기 전에 먼저 다시 연결한다
function ready() { if (drive.connected(5)) return true; open(`<h2>드라이브에 다시 연결해 주세요</h2><p>구글 연결은 보안 때문에 1시간마다 끝나요. 연결한 뒤 이어서 할 수 있어요.</p>${foot(cancel, '<button class="red" data-a="login">연결</button>')}`); return false; }

/* ---- 저장 ---- */
// edits: Map(id -> {tags?, memo?}를 돌려주는 함수). 드라이브에 저장된 뒤에만 화면을 바꾼다.
async function editPins(idList, fn) {
  const changed = new Map();
  await drive.change(map => idList.forEach(id => { const p = map.get(id); if (p) { Object.assign(p, fn(p)); changed.set(id, p); } }));
  pins = pins.map(p => changed.get(p.id) || p); keep();
  drive.syncDescriptions([...changed.values()]).then(n => { if (n) console.warn('설명 칸 갱신 실패', n); });
  return changed.size;
}
async function removePins(idList) {
  progress('사진을 삭제하고 있어요', 0, idList.length); let n = 0;
  const r = await pool(idList, 4, async id => { await drive.removeImage(id); progress('', ++n, idList.length); return id; });
  const gone = new Set(r.filter(x => !x.err).map(x => x.ok));
  if (gone.size) { pins = pins.filter(p => !gone.has(p.id)); keep(); gone.forEach(drive.uncacheImage); await drive.change(m => gone.forEach(id => m.delete(id))); }
  D.close(); sel = null; draw();
  const bad = r.find(x => x.err); toast(bad ? `${gone.size}장을 삭제했고 ${idList.length - gone.size}장은 남았어요. ${bad.err.message}` : `사진 ${gone.size}장을 삭제했어요`);
}
// 원본은 첫 축소 뒤 바로 놓아준다. 휴대폰에서 큰 사진 여러 장이 메모리에 쌓이면 앱이 멈춘다
async function shrink(f) {
  const u = URL.createObjectURL(f), im = new Image(); let c, t;
  try {
    await new Promise((ok, no) => { t = setTimeout(() => no(new Error('사진을 여는 데 너무 오래 걸려요.')), 30000); im.onload = ok; im.onerror = () => no(new Error('열 수 없는 사진이에요.')); im.src = u; });
    const paint = (from, w, h) => { const x = document.createElement('canvas'); x.width = w; x.height = h; const g = x.getContext('2d'); if (!g) throw new Error('휴대폰 메모리가 부족해요.'); g.imageSmoothingQuality = 'high'; g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(from, 0, 0, w, h); return x; };
    const r = im.naturalHeight / im.naturalWidth; let w = Math.min(MAX_WIDTH, im.naturalWidth);
    c = paint(im, w, Math.max(1, Math.round(w * r))); im.onload = im.onerror = null; im.removeAttribute('src');
    for (; w >= 80; w = Math.round(w * .8)) {
      if (w < c.width) { const s = paint(c, w, Math.max(1, Math.round(w * r))); c.width = c.height = 0; c = s; }
      for (let k = .86; k > .45; k -= .1) {
        const b = await new Promise(o => c.toBlob(o, 'image/jpeg', k)); if (!b) throw new Error('휴대폰 메모리가 부족해요.');
        if (b.size <= MAX_BYTES) return { blob: b, w: c.width, h: c.height, name: (f.name || '사진').replace(/\.[^.]*$/, '') + '.jpg' };
      }
    }
    throw new Error('사진을 줄이지 못했어요.');
  } finally { clearTimeout(t); URL.revokeObjectURL(u); if (c) c.width = c.height = 0; }
}
// 사진 여러 장 올리기. 홈·맛집·위시가 함께 쓰고, 무엇으로 저장할지는 job이 정한다
let job = null;
function openUpload(j) {
  if (!ready()) return; job = j; files = [];
  open(`<h2>${j.title}</h2><label class="drop"><input id="u-file" type="file" accept="image/*" multiple><span>앨범에서 사진 고르기</span><span style="color:var(--sub);font-weight:400;font-size:15px">한 번에 ${MAX_FILES}장까지, 용량은 자동으로 줄여요</span></label><div class="th" id="u-th"></div>${j.fields()}${foot(cancel, '<button class="red" data-a="doup" id="u-go" disabled>올리기</button>')}`);
}
const pinJob = {
  title: '핀 올리기', fields: () => `<label>태그<input id="u-tags" placeholder="비워 두면 미분류로 저장돼요"></label>${sug('u-tags')}`, read: () => parseTags($('#u-tags').value),
  make: (f, tags) => ({ id: f.id, name: f.name, tags: [...tags], memo: '', at: f.at, w: f.w, h: f.h }), send: (p, f) => drive.uploadImage(p, f.blob),
  async commit(done) { await drive.change(m => done.forEach(p => m.set(p.id, p))); pins = [...done, ...pins.filter(p => !done.some(d => d.id === p.id))]; keep(); },
  after() { view = 'home'; filter.clear(); }, done: n => `핀 ${n}개를 올렸어요`,
};
async function doUpload() {
  if ($('#u-file')) files.v = job.read();
  const list = files, v = list.v, total = list.length, at = Date.now(); let n = 0, lock, r = [], err;
  progress('사진을 올리고 있어요', 0, total);
  try { lock = await navigator.wakeLock?.request('screen'); } catch {} // 올리는 동안 화면이 꺼지지 않게
  try {
    const fresh = list.filter(f => !f.id), ids = fresh.length ? await drive.newIds(fresh.length) : []; fresh.forEach((f, i) => { f.id = ids[i]; f.at = new Date(at - i).toISOString(); });
    r = await pool(list, 5, async f => { const p = job.make(f, v); await job.send(p, f); await drive.cacheImage(f.id, f.blob); progress('', ++n, total); return p; });
    err = r.find(x => x.err)?.err; const done = r.filter(x => x.ok).map(x => x.ok);
    if (done.length) await job.commit(done);
  } catch (e) { err = e; r = []; } finally { lock?.release().catch(() => {}); }
  if (err) console.error(err);
  // 실패한 사진은 버리지 않고 이유와 함께 남겨 다시 올릴 수 있게 한다(같은 id라 두 번 올라가지 않는다)
  const left = list.filter((f, i) => !r[i]?.ok); left.v = v; files = left; job.after();
  if (!left.length) { D.close(); draw(1); return toast(job.done(total)); }
  draw(1); const relog = err instanceof drive.AuthError;
  open(`<h2>${total}장 중 ${total - left.length}장을 올렸어요</h2><p class="warn">${left.length}장이 남았어요.<br>이유: ${esc(err?.message || '알 수 없는 오류')}</p>${relog ? '<p>다시 연결한 뒤 남은 사진을 골라 올려 주세요.</p>' : ''}${foot('<button data-a="close">닫기</button>', relog ? '<button class="red" data-a="login">구글 연결</button>' : `<button class="red" data-a="doup">남은 ${left.length}장 다시 올리기</button>`)}`);
}
async function refresh() {
  if (!drive.connected() || loading) return;
  loading = true; notice = ''; draw();
  try { pins = await drive.load(); keep(); draw(); await extras.load(); } catch (e) { console.error(e); notice = e.message; }
  loading = false; if (sel) sel = new Set([...sel].filter(id => pins.some(p => p.id === id))); draw();
}

/* ---- 창 내용 ---- */
const detail = p => { cur = p; open(`${img(p, 'hero')}<label>태그<input id="d-tags" value="${esc(p.tags.join(', '))}" placeholder="쉼표로 여러 개 입력"></label>${sug('d-tags')}<label>메모<textarea id="d-memo" rows="2" placeholder="기억할 내용">${esc(p.memo)}</textarea></label><div class="row sp"><button class="line" data-a="del1">삭제</button><div class="row"><button data-a="close">닫기</button><button class="red" data-a="save">저장</button></div></div>`); };
const ask = (n, fn) => { yes = fn; open(`<h2>사진 ${plural(n)}장을 삭제할까요?</h2><p>구글드라이브의 파일까지 완전히 삭제되고, 휴지통에도 남지 않아요.</p>${foot(cancel, '<button class="red" data-a="yes">삭제</button>')}`); };
const upload = () => openUpload(pinJob);
const settings = () => open(`<h2>설정</h2><p>구글드라이브 ${drive.connected() ? '연결됨' : '연결 끊김'}${store.get('email') ? ' · ' + esc(store.get('email')) : ''}</p><div class="row">${drive.connected() ? '<button data-a="logout">이 기기에서 연결 해제</button>' : '<button class="dark" data-a="login">다시 연결</button>'}</div>
  <button data-a="dups" ${pins.length || extras.photos().length ? '' : 'disabled'}>중복 사진 찾기</button>
  <label>Gemini API 키<input id="s-key" type="password" autocomplete="off" value="${esc(store.get('aiKey') || '')}" placeholder="AI 태그 정리를 쓸 때만 필요해요"></label><button data-a="models">모델 불러오기</button>
  <label id="s-ml" ${store.get('aiModel') ? '' : 'hidden'}>AI 모델<select id="s-model">${store.get('aiModel') ? `<option>${esc(store.get('aiModel'))}</option>` : ''}</select></label>
  <p style="font-size:15px">키는 이 기기에만 저장돼요. 결제를 연결하지 않은 프로젝트의 키를 쓰면 요금이 나오지 않아요.</p>
  <label>카카오 REST API 키<input id="s-kakao" type="password" autocomplete="off" value="${esc(store.get('kakaoKey') || '')}" placeholder="맛집 주소와 핀을 찾을 때 필요해요"></label>
  <p style="font-size:15px">가게 이름과 주소 글자만 카카오로 보내고, 사진은 보내지 않아요.<br>앱 버전 ${esc(VERSION)}</p>${foot('<button data-a="close">닫기</button>', '<button class="red" data-a="savekey">저장</button>')}`);
function aiAsk() {
  if (sel.size > MAX_FILES) return toast(`AI에는 한 번에 ${MAX_FILES}장까지 보낼 수 있어요.`);
  if (!store.get('aiKey') || !store.get('aiModel')) { settings(); return toast('먼저 Gemini API 키를 넣어 주세요.'); }
  if (!ready()) return;
  open(`<h2>사진 ${sel.size}장을 AI로 정리할까요?</h2><div class="th">${pins.filter(p => sel.has(p.id)).map(p => img(p)).join('')}</div><p class="warn">이 사진들은 ${ai.name}로 전송돼요. 무료 등급은 사진이 구글의 AI 개선에 쓰이거나 사람이 볼 수 있으니, 아기나 인물 사진이 있으면 취소하고 빼 주세요.</p><label>어떻게 나눌까요?<textarea id="a-req" rows="3" placeholder="예: 그리드참고, 인테리어, 카페로 나눠줘"></textarea></label>${sug('a-req')}${foot(cancel, '<button class="red" data-a="airun">보내고 정리하기</button>')}`);
}
async function aiRun() {
  const list = pins.filter(p => sel.has(p.id)), request = $('#a-req').value.trim() || '사진 내용에 맞게 나눠줘';
  progress('AI가 사진을 보고 있어요', 0, list.length);
  const blobs = await pool(list, 4, p => drive.imageBlob(p.id)), bad = blobs.find(b => b.err); if (bad) throw bad.err;
  const r = await ai.classify(blobs.map(b => b.ok), request, counts().map(c => c[0]), n => progress('', n, list.length));
  if (r.error && !r.tags.length) throw r.error;
  results = r.tags.map((t, i) => ({ p: list[i], t: t.map(x => [x, true]) }));
  open(`<h2>이렇게 정리할까요?</h2><p>빼고 싶은 태그는 눌러서 끄세요.</p>${r.error ? `<p class="warn">${list.length}장 중 ${results.length}장만 정리됐어요. ${esc(r.error.message)}</p>` : ''}${results.map((o, i) => `<div class="res">${img(o.p)}<div class="edit">${o.t.map(([t], j) => `<button data-a="ait" data-i="${i}" data-j="${j}" aria-pressed="true">#${esc(t)}</button>`).join('') || '맞는 태그를 못 찾았어요'}</div></div>`).join('')}${foot(cancel, '<button class="red" data-a="aiok">적용</button>')}`);
}

/* ---- 중복 사진 찾기 ---- */
let dups = [];
const DUP = { pins: '홈', places: '맛집', wishes: '위시' };
async function dupRun() {
  const items = [...pins.map(p => ({ id: p.id, photo: p.id, group: 'pins', at: p.at, label: p.tags.map(t => '#' + t).join(' ') || U, info: p.tags.length + (p.memo ? 1 : 0) })), ...extras.photos()];
  progress('사진을 비교하고 있어요', 0, items.length);
  const r = await findDuplicates(items, n => progress('', n, items.length)), miss = r.bad ? `<p class="warn">${plural(r.bad)}장은 불러오지 못해 비교하지 못했어요.</p>` : '';
  dups = r.groups.map(g => g.map((x, i) => ({ ...x, on: i > 0 && x.same })));
  if (!dups.length) return open(`<h2>중복 사진이 없어요</h2><p>${plural(items.length - r.bad)}장을 비교했어요.</p>${miss}${foot('<button class="red" data-a="close">확인</button>')}`);
  open(`<h2>겹치는 사진 ${plural(dups.length)}묶음</h2><p>체크된 사진을 지워요. 눌러서 바꿀 수 있어요.</p>${miss}${dups.map((g, i) => `<div><b>${DUP[g[0].group]} · ${g.slice(1).every(x => x.same) ? '같은 사진' : '비슷한 사진, 확인 필요'}</b><div class="dup">${g.map((x, j) => `<button data-a="dup" data-i="${i}" data-j="${j}" aria-pressed="${x.on}">${pic(x.photo, x.label)}<i>${check}</i><small>${esc(x.label)}</small></button>`).join('')}</div></div>`).join('')}${foot(cancel, '<button class="red" data-a="dupdel" id="dup-go"></button>')}`);
  dupCount();
}
const dupCount = () => { const n = dups.flat().filter(x => x.on).length, b = $('#dup-go'); b.textContent = `${plural(n)}장 삭제`; b.dataset.off = n ? '' : '1'; };

/* ---- 버튼 동작 ---- */
const extras = createExtras({ draw, open, close: () => D.open && D.close(), foot, toast, work, ready, pic, shrink, watch, banner, loading: () => loading, ai, pool, progress, settings, openUpload, max: MAX_FILES, busyView: () => busy || D.open,
  confirmDelete: (title, fn) => { yes = fn; open(`<h2>${esc(title)}</h2><p>사진과 내용이 드라이브에서 완전히 삭제되고, 되돌릴 수 없어요.</p>${foot(cancel, '<button class="red" data-a="yes">삭제</button>')}`); } });
const A = {
  ...extras.actions,
  dups() { if (ready()) work(dupRun); },
  dup(b) { const g = dups[b.dataset.i], x = g[b.dataset.j]; if (!x.on && g.filter(y => !y.on).length === 1) return toast('묶음마다 한 장은 남겨 주세요.'); x.on = !x.on; b.setAttribute('aria-pressed', x.on); dupCount(); },
  dupdel() {
    const del = dups.flat().filter(x => x.on), of = g => del.filter(x => x.group === g).map(x => x.id); if (!del.length) return toast('지울 사진을 골라 주세요.');
    ask(del.length, async () => { const home = of('pins'); for (const g of ['places', 'wishes']) if (of(g).length) extras.removeMany(g, of(g)); if (home.length) await removePins(home); else D.close(); });
  },
  food() { view = 'food'; sel = null; draw(1); }, wish() { view = 'wish'; sel = null; draw(1); },
  home() { view = 'home'; sel = null; draw(1); }, saved() { view = 'saved'; board = null; sel = null; draw(1); },
  login() { drive.login(); }, reload: refresh, upload, settings, aiask: aiAsk,
  chip(b) { const t = b.dataset.t; t ? (filter.has(t) ? filter.delete(t) : filter.add(t)) : filter.clear(); if (sel) { const ok = new Set(inHome().map(p => p.id)); sel = new Set([...sel].filter(id => ok.has(id))); } shown = PAGE; draw(); },
  pin(b) { const id = b.dataset.id; if (sel) { sel.has(id) ? sel.delete(id) : sel.add(id); draw(); } else detail(pins.find(p => p.id === id)); },
  board(b) { board = b.dataset.t; draw(1); }, back() { if (aiMode && sel) return A.home(); board = null; sel = null; draw(1); }, sort(b) { sort = b.dataset.t; draw(); },
  select() { if (aiMode && sel) return A.home(); aiMode = false; sel = sel ? null : new Set(); draw(); },
  pick() { aiMode = false; sel = new Set(); draw(); },
  all() { const full = scope(), l = allOf(full); sel = new Set(sel.size === l.length ? [] : l.map(p => p.id)); draw(); if (sel.size && l.length < full.length) toast(`AI에는 한 번에 ${MAX_FILES}장까지라 앞의 ${MAX_FILES}장을 골랐어요.`); },
  aipick() { aiMode = true; view = 'saved'; board = U; sel = new Set(); draw(1); toast('AI에 보낼 사진만 골라 주세요. 아기·인물 사진은 빼는 게 좋아요.'); },
  // 고른 사진에 달린 태그를 보여주고, 끈 태그는 빼고 적은 태그는 더한다
  addtag() {
    if (!ready()) return; const m = new Map(); pins.forEach(p => { if (sel.has(p.id)) p.tags.forEach(t => m.set(t, (m.get(t) || 0) + 1)); });
    open(`<h2>${plural(sel.size)}장의 태그 ${m.size ? '수정' : '추가'}</h2>${m.size ? `<div><b>지금 달린 태그</b><p style="font-size:15px;margin:2px 0 8px">누르면 고른 사진에서 빠져요.</p><div class="edit">${[...m].sort((a, b) => b[1] - a[1]).map(([t, n]) => `<button data-a="tagoff" data-t="${esc(t)}" aria-pressed="true">#${esc(t)} ${plural(n)}</button>`).join('')}</div></div>` : ''}<label>추가할 태그<input id="b-tags" placeholder="쉼표로 여러 개 입력"></label>${sug('b-tags')}${foot(cancel, '<button class="red" data-a="doadd">저장</button>')}`);
  },
  tagoff(b) { b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true'); },
  doadd() {
    const add = parseTags($('#b-tags').value), off = new Set([...D.querySelectorAll('[data-a=tagoff][aria-pressed=false]')].map(b => b.dataset.t));
    if (!add.length && !off.size) return toast('바꿀 태그를 골라 주세요.');
    work(async () => { const n = await editPins([...sel], p => ({ tags: [...new Set([...p.tags.filter(t => !off.has(t)), ...add])] })); D.close(); sel = null; draw(); toast(off.size ? `${n}장의 태그를 바꿨어요` : `${n}장에 태그를 달았어요`); });
  },
  untag() { if (!ready()) return; const t = board; work(async () => { toast('저장하고 있어요'); const n = await editPins([...sel], p => ({ tags: p.tags.filter(x => x !== t) })); sel = null; draw(); toast(`${n}장에서 #${t} 태그를 뺐어요`); }); },
  delsel() { if (ready()) ask(sel.size, () => removePins([...sel])); }, del1() { const id = cur.id; if (ready()) ask(1, () => removePins([id])); },
  yes() { const f = yes; work(f); }, close() { D.close(); },
  save() { if (!drive.connected()) return toast('드라이브 연결이 끝났어요. 닫고 다시 연결해 주세요.'); const v = { tags: parseTags($('#d-tags').value), memo: $('#d-memo').value.trim() }; work(async () => { const n = await editPins([cur.id], () => v); D.close(); draw(); toast(n ? '저장했어요' : '이미 삭제된 사진이에요'); }); },
  add(b) { const e = $('#' + b.dataset.for), t = b.dataset.t; if (e.id === 'a-req') { if (!e.value.includes(t)) e.value = e.value ? e.value + ', ' + t : t; } else { const l = parseTags(e.value); e.value = (l.includes(t) ? l.filter(x => x !== t) : [...l, t]).join(', '); } },
  doup() { work(doUpload); }, airun() { work(aiRun); },
  ait(b) { const x = results[b.dataset.i].t[b.dataset.j]; x[1] = !x[1]; b.setAttribute('aria-pressed', x[1]); },
  aiok() { const m = new Map(results.map(o => [o.p.id, o.t.filter(x => x[1]).map(x => x[0])]).filter(x => x[1].length)); if (!m.size) return D.close(); work(async () => { const n = await editPins([...m.keys()], p => ({ tags: [...new Set([...p.tags, ...m.get(p.id)])] })); D.close(); A.home(); toast(`${n}장에 태그를 달았어요`); }); },
  models() { const k = $('#s-key').value.trim(); if (!k) return toast('API 키를 먼저 넣어 주세요.'); work(async () => { const l = await ai.models(k); if (!l.length) throw new Error('쓸 수 있는 모델이 없어요.'); $('#s-model').innerHTML = l.map(m => `<option>${esc(m)}</option>`).join(''); $('#s-ml').hidden = false; }); },
  savekey() { const k = $('#s-key').value.trim(), m = $('#s-model').value; if (k && !m) return toast('모델 불러오기를 눌러 주세요.'); store.set('aiKey', k || null); store.set('aiModel', k ? m : null); store.set('kakaoKey', $('#s-kakao').value.trim() || null); D.close(); draw(); toast('저장했어요'); },
  logout() { drive.forget(); drive.clearCache(); location.replace(drive.homeUrl()); },
};
document.addEventListener('click', e => { if (busy) { if (e.target.closest('[data-a]')) toast('앞의 작업을 마무리하고 있어요. 잠시만 기다려 주세요.'); return; } if (e.target === D) return D.close(); const b = e.target.closest('[data-a]'); if (b) A[b.dataset.a](b, e); });
D.addEventListener('cancel', e => { if (busy) e.preventDefault(); });
document.addEventListener('input', e => { if (e.target.id === 'q') { q = e.target.value; shown = PAGE; $('#res').innerHTML = boardsHtml(); after($('#res')); } });
document.addEventListener('change', async e => {
  if (e.target.id !== 'u-file') return;
  const l = [...e.target.files], pick = l.slice(0, MAX_FILES), go = $('#u-go'), th = $('#u-th'), mine = files = [], why = new Set(); let bad = 0; go.disabled = true; th.innerHTML = '';
  for (const f of pick) {
    go.textContent = `준비 중 ${mine.length + bad + 1} / ${pick.length}`;
    try { const o = await shrink(f); if (files !== mine) return; mine.push(o); const i = new Image(); i.src = URL.createObjectURL(o.blob); i.onload = () => URL.revokeObjectURL(i.src); i.alt = ''; th.append(i); } catch (x) { console.error(x); bad++; why.add(x.message); }
    await new Promise(r => setTimeout(r)); // 화면을 그리고 메모리를 비울 틈
  }
  if (files !== mine) return; go.textContent = mine.length ? `${mine.length}장 올리기` : '올리기'; go.disabled = !mine.length;
  if (l.length > MAX_FILES || bad) { const m = document.createElement('p'); m.className = 'warn'; m.style.gridColumn = '1/-1'; m.textContent = (l.length > MAX_FILES ? `앞의 ${MAX_FILES}장만 골랐어요. ` : '') + (bad ? `${bad}장은 읽지 못했어요. 이유: ${[...why].join(' ')}` : ''); th.append(m); }
});
let lc = cols(); addEventListener('resize', () => { if (cols() !== lc) { lc = cols(); draw(); } });
document.addEventListener('visibilitychange', () => { if (!document.hidden && !busy && !D.open && !sel && view !== 'food') draw(); });

// 예상 못 한 오류도 화면에 보여준다
addEventListener('error', e => { if (e.message) toast('오류: ' + e.message); });
addEventListener('unhandledrejection', e => toast('오류: ' + (e.reason?.message || e.reason)));
notice = drive.finishLogin();
draw(1); refresh();
navigator.storage?.persist?.().catch(() => {});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
