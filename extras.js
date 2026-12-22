// 맛집(지도)과 위시 탭. 화면 공통 도구는 app.js가 ctx로 넘겨준다.
import { KR } from './kr.js';
import { esc, store } from './util.js';
import * as drive from './drive.js';
import { kakaoKey, searchPlaces, findPlaces } from './kakao.js';

const COS = Math.cos(36 * Math.PI / 180);
const project = (la, ln) => [(ln - 124.5) * COS * 100, (38.7 - la) * 100];
const FULL = { 서울특별시: '서울', 부산광역시: '부산', 대구광역시: '대구', 인천광역시: '인천', 광주광역시: '광주', 대전광역시: '대전', 울산광역시: '울산', 세종특별자치시: '세종', 경기도: '경기', 강원도: '강원', 강원특별자치도: '강원', 충청북도: '충북', 충청남도: '충남', 전라북도: '전북', 전북특별자치도: '전북', 전라남도: '전남', 경상북도: '경북', 경상남도: '경남', 제주특별자치도: '제주', 제주도: '제주' };
// 시·도만 알 때 핀을 놓을 자리(시청·도청)
const CENTER = { 서울: [37.5665, 126.978], 부산: [35.1796, 129.0756], 대구: [35.8714, 128.6014], 인천: [37.4563, 126.7052], 광주: [35.1595, 126.8526], 대전: [36.3504, 127.3845], 울산: [35.5384, 129.3114], 세종: [36.48, 127.289], 경기: [37.2752, 127.0095], 강원: [37.8854, 127.7298], 충북: [36.6357, 127.4913], 충남: [36.6588, 126.6728], 전북: [35.8203, 127.1088], 전남: [34.8161, 126.4629], 경북: [36.576, 128.5056], 경남: [35.2383, 128.6924], 제주: [33.4889, 126.4983] };
const spot = p => (p.la ? [p.la, p.ln] : CENTER[p.rg]);
// 주소 → 시·도 이름. 알 수 없으면 ''
export function regionOf(addr) {
  const w = String(addr || '').replace(/^\s*(\(?\d{5}\)?\s*)?(대한민국\s*)?/, '').split(/\s+/)[0];
  return FULL[w] || (KR[w] ? w : Object.values(FULL).find(v => w === v + '시') || '');
}
// 구글 지도 긴 링크에 들어 있는 좌표. 짧은 링크에는 좌표가 없다
export function coordsOf(url) {
  const m = /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/.exec(url) || /@(-?\d+\.\d+),(-?\d+\.\d+)/.exec(url); if (!m) return null;
  const la = +m[1], ln = +m[2]; return la > 32.5 && la < 39 && ln > 124 && ln < 132.5 ? [la, ln] : null;
}
const link = u => { u = String(u || '').trim(); if (!u) return ''; if (!/^[a-z][a-z\d+.-]*:/i.test(u)) u = 'https://' + u; try { return /^https?:$/.test(new URL(u).protocol) ? u : ''; } catch { return ''; } };
const NONE = ['📍', '구분 미정'], NOWHERE = '지역 미정', area = p => p.rg || NOWHERE, group = w => w.g || '기타';
const KIND = { food: ['🍽️', '식당'], cafe: ['☕', '카페'], stay: ['🛏️', '숙소'] };
const chev = '<svg class="ic" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>';
const won = n => (n ? Number(n).toLocaleString('ko') + '원' : '가격 미정');
const $ = s => document.querySelector(s), val = id => $('#' + id).value.trim();

export function createExtras(ctx) {
  const { draw, open, close, foot, toast, work, ready, pic, shrink, confirmDelete, banner, loading, ai, pool, progress } = ctx;
  let data = store.get('lists') || { places: [], wishes: [] };
  let kind = '', rg = '', openId = '', wq = '', wg = '', cur = null, tmp = null, shot = null;
  const keep = () => store.set('lists', data);
  const photoBox = p => (p.photo ? pic(p.photo) : '<span class="noimg"></span>');

  /* ---- 저장: 화면을 먼저 바꾸고 드라이브에는 뒤에서 저장한다. 실패한 변경은 남겨 두고 알린다 ---- */
  let saving = 0, unsaved = [];
  // task: 실행할 일 { fn: 목록을 바꾸는 함수, before?: 목록보다 먼저 할 일, after?: 저장된 뒤 할 일 }
  function commit(task, msg) {
    data = structuredClone(data); task.fn(data); keep(); draw(); push(task, msg);
  }
  async function push(task, msg) {
    saving++;
    try {
      await task.before?.(); const d = await drive.changeLists(task.fn); saving--;
      if (!saving && !unsaved.length) { const same = JSON.stringify(d) === JSON.stringify(data); data = d; keep(); if (!same && !ctx.busyView()) draw(); }
      if (msg) toast(msg); task.after?.();
    } catch (e) { saving--; console.error(e); unsaved.push(task); toast('저장하지 못했어요. ' + e.message); if (!ctx.busyView()) draw(); }
  }
  const status = () => banner() + (unsaved.length ? `<div class="msg"><span>아직 드라이브에 저장되지 않은 변경이 ${unsaved.length}개 있어요.</span><button data-a="resave">다시 저장</button></div>` : '');
  const putItem = (list, item) => d => { const i = d[list].findIndex(x => x.id === item.id); if (i >= 0) d[list][i] = structuredClone(item); };
  // 사진을 바꿨을 때만 올리기를 기다린다
  async function save(list, item) {
    const old = item.photo; let up = '';
    if (shot) { progress('사진을 올리고 있어요', 0, 1); [up] = await drive.newIds(1); await drive.uploadPhoto(up, shot.blob, item.name || '사진'); await drive.cacheImage(up, shot.blob); item.photo = up; }
    shot = null; close();
    commit({ fn: putItem(list, item), after: up && old ? () => { drive.removeImage(old).catch(e => console.warn('사진 정리 실패', e)); drive.uncacheImage(old); } : null }, '저장했어요');
  }
  function remove(list, item) {
    if (!ready()) return;
    confirmDelete(`${item.name || '이 사진'} 항목을 삭제할까요?`, async () => { close(); commit({ before: item.photo ? () => drive.removeImage(item.photo) : null, fn: d => { d[list] = d[list].filter(x => x.id !== item.id); }, after: () => item.photo && drive.uncacheImage(item.photo) }, '삭제했어요'); });
  }
  // 여러 장 올리기: 사진마다 항목 하나. 자세한 내용은 수정에서 적는다. id를 사진 id로 만들어 다시 올려도 겹치지 않는다
  const batch = (type, o) => ({ ...o, send: (it, f) => drive.uploadPhoto(it.photo, f.blob, f.name.replace(/\.jpg$/, '')),
    async commit(done) { data = await drive.changeLists(d => { const have = new Set(d[type].map(x => x.id)); d[type].unshift(...done.filter(x => !have.has(x.id))); }); keep(); } });
  const placeJob = batch('places', { title: '장소 추가', fields: () => `<label>구분<select id="u-k"><option value="">${NONE.join(' ')}</option>${Object.entries(KIND).map(([k, t]) => `<option value="${k}" ${kind === k ? 'selected' : ''}>${t.join(' ')}</option>`).join('')}</select></label>`, read: () => val('u-k'),
    make: (f, k) => ({ id: 'p-' + f.id, at: f.at, photo: f.id, k, name: '', addr: '', rg: '', la: 0, ln: 0, hours: '', memo: '' }), after() { openId = ''; rg = ''; kind = ''; }, done: n => `장소 ${n}곳을 올렸어요` });
  const wishJob = batch('wishes', { title: '위시 추가', fields: () => `<label>그룹<input id="u-g" value="${esc(wg === '기타' ? '' : wg)}" placeholder="비워 두면 기타로 저장돼요"></label><div class="edit">${groups().map(g => `<button data-a="ugroup" data-t="${esc(g)}">${esc(g)}</button>`).join('')}</div>`, read: () => val('u-g'),
    make: (f, g) => ({ id: 'w-' + f.id, at: f.at, photo: f.id, g, name: '', shop: '', price: 0, url: '', memo: '', done: false }), after() { wg = ''; wq = ''; }, done: n => `위시 ${n}개를 올렸어요` });
  const photoPick = item => `<label class="drop" style="padding:18px"><input type="file" accept="image/*" id="x-photo"><span id="x-prev">${item.photo ? pic(item.photo, '', 'prev') : '사진 고르기'}</span></label>`;

  /* ---- AI로 빈칸 채우기: 이미 적은 내용은 건드리지 않는다 ---- */
  const regionAt = (la, ln) => { const s = $('dialog[open] #pick svg') || $('#map svg'), pt = s.createSVGPoint(); [pt.x, pt.y] = project(la, ln); return [...s.querySelectorAll('path')].find(e => e.isPointInFill(pt))?.dataset.t || ''; };
  // 좌표가 그 시·도에 맞는지. 해안은 단순화한 경계 밖으로 조금 나갈 수 있어 여유를 둔다
  function fits(la, ln, name) {
    const at = regionAt(la, ln); if (at) return at === name;
    const b = ($('dialog[open] #pick svg') || $('#map svg')).querySelector(`[data-t="${name}"]`).getBBox(), [x, y] = project(la, ln);
    return x > b.x - 5 && x < b.x + b.width + 5 && y > b.y - 5 && y < b.y + b.height + 5;
  }
  function blanks(type, item, r) {
    const o = {}, put = (k, v) => { if (!item[k] && v) o[k] = v; };
    put('name', r.name); put('memo', r.memo);
    if (type === 'wishes') { put('shop', r.shop); put('price', r.price > 0 ? Math.round(r.price) : 0); put('g', r.group); return o; }
    if (KIND[r.kind]) put('k', r.kind);
    if (r.search) o.q = r.search.split('|').map(s => s.trim()).filter(Boolean).slice(0, 4);
    if (r.text) o.txt = r.text;
    put('addr', regionOf(r.address) ? r.address : ''); if (o.addr && r.guess) o.guess = true; put('hours', r.hours); put('rg', regionOf(item.addr || r.address));
    // AI가 준 좌표는 대략값이라, 주소의 시·도 안에 들어올 때만 쓴다
    const rgn = item.rg || o.rg; if (!item.la && rgn && r.lat && r.lng && regionOf(r.address) === rgn && fits(r.lat, r.lng, rgn)) Object.assign(o, { la: +r.lat.toFixed(5), ln: +r.lng.toFixed(5), approx: true });
    return o;
  }
  const groups = () => [...new Set(data.wishes.map(w => w.g).filter(Boolean))];
  const hasKey = () => store.get('aiKey') && store.get('aiModel');
  // 맛집은 이름이나 지역이 없으면 대상. seen은 이미 AI로 읽어 본 표시
  const todo = type => data[type].filter(x => x.photo && (type === 'places' ? (!x.name || !x.rg) && x.seen !== 3 : !x.name && !x.tried));
  const hints = (type, list) => (type === 'places' ? list.map(x => [x.name, x.addr].filter(Boolean).join(' ')) : groups());
  // 맛집은 사진을 읽을 것(AI)과 위치만 찾을 것(카카오)을 한 버튼으로 처리한다
  const targets = type => (type === 'places' ? data.places.filter(p => todo('places').includes(p) || (kakaoKey() && lost().includes(p))) : todo(type));
  const aiBtn = type => { const n = targets(type).length; return `<button class="line" data-a="aifill" data-t="${type}" ${n ? '' : 'disabled'}>AI 분류${n ? ` (${n})` : ''}</button>`; };
  const privacy = `<p class="warn">사진이 ${ai.name}로 전송돼요. 무료 등급은 사진이 구글의 AI 개선에 쓰이거나 사람이 볼 수 있어요.</p>`;
  function aiFill(b) {
    const type = b.dataset.t, list = todo(type).slice(0, ctx.max);
    if (!list.length || (type === 'places' && !hasKey() && kakaoKey() && lost().length)) { if (ready()) work(() => placesGo([])); return; }
    if (!hasKey()) { ctx.settings(); return toast('먼저 Gemini API 키를 넣어 주세요.'); }
    if (!ready()) return;
    open(`<h2>사진 ${list.length}장을 AI로 분류할까요?</h2><div class="th">${list.map(x => pic(x.photo)).join('')}</div><p>${type === 'places' ? '이름이나 지역이' : '이름이'} 없는 사진의 빈칸만 채워요.${type === 'places' ? (kakaoKey() ? ' 이어서 카카오에서 주소와 위치를 찾아요.' : ' 설정에 카카오 키를 넣으면 주소와 위치도 찾아요.') : ''} 채운 뒤에 직접 고칠 수 있어요.</p>${privacy}${foot('<button data-a="close">취소</button>', `<button class="red" data-a="aigo" data-t="${type}">보내고 분류하기</button>`)}`);
  }
  async function aiGo(type) {
    const list = todo(type).slice(0, ctx.max); if (type === 'places') return placesGo(list);
    const r = await readPhotos(type, list); if (r.error && !r.done) throw r.error;
    close(); draw(); const named = list.filter(x => data[type].find(y => y.id === x.id)?.name).length, miss = r.done - named;
    toast(r.error ? `${list.length}장 중 ${r.done}장만 읽었어요. ${r.error.message}` : `${named}장을 채웠어요.${miss ? ` ${miss}장은 이름을 못 찾았어요.` : ' 내용이 맞는지 확인해 주세요.'}`);
  }
  // 사진을 AI로 읽어 빈칸을 채워 저장한다
  async function readPhotos(type, list) {
    progress('AI가 사진을 읽고 있어요', 0, list.length);
    const blobs = await pool(list, 4, x => drive.imageBlob(x.photo)), bad = blobs.find(b => b.err); if (bad) throw bad.err;
    const r = await ai.extract(type, blobs.map(b => b.ok), hints(type, list), n => progress('', n, list.length));
    if (r.list.length) { data = await drive.changeLists(d => r.list.forEach((x, i) => { const it = d[type].find(y => y.id === list[i].id); if (it) Object.assign(it, blanks(type, it, x), type === 'places' ? { seen: 3 } : { tried: true }); })); keep(); }
    return { done: r.list.length, error: r.error };
  }
  // 맛집: 사진 읽기(AI) → 위치 찾기(카카오) → 결과. 못 찾은 곳은 이유와 함께 보여준다
  async function placesGo(list) {
    let err = null; const ids = new Set(list.map(p => p.id));
    if (list.length) { try { err = (await readPhotos('places', list)).error; } catch (e) { err = e; } if (err && !(kakaoKey() && lost().length)) throw err; }
    const go = kakaoKey() ? lost() : []; go.forEach(p => ids.add(p.id));
    if (go.length) {
      const r = await locate(go, !hasKey()); err ||= r.err; const left = lost().filter(p => go.some(g => g.id === p.id));
      if (left.length && hasKey() && !r.err) {
        progress('이름을 바로잡아 다시 찾고 있어요', 0, left.length); let names = [];
        try { names = await ai.fixNames(left.map(p => ({ name: p.name, text: p.txt || p.memo || '' }))); } catch (e) { err ||= e; }
        const again = await locate(left.map((p, i) => ({ ...p, q: [...new Set([...(names[i] || []), ...(p.q || [])])].slice(0, 8) })), true); err ||= again.err;
      }
    }
    const all = data.places.filter(p => ids.has(p.id)), ok = all.filter(p => (kakaoKey() ? !unsure(p) : p.rg)), bad = all.filter(p => !ok.includes(p)); draw();
    const msg = `${all.length}곳 중 ${ok.length}곳의 ${kakaoKey() ? '위치' : '지역'}를 찾았어요`.replace('지역를', '지역을');
    if (!bad.length && !err) { close(); return toast(msg + (kakaoKey() ? '' : '. 설정에 카카오 키를 넣으면 정확한 위치도 찾아요.')); }
    const why = p => (!p.name ? '사진에서 가게 이름을 못 읽었어요.' : !kakaoKey() ? '지역을 알 수 없어요. 설정에 카카오 키를 넣으면 이름으로 찾아요.' : p.kx === 5 ? `카카오에 맞는 곳이 없어요. 검색어: ${[...new Set([p.name, ...(p.q || [])])].join(', ')}` : '아직 찾지 못했어요. 다시 해 주세요.');
    open(`<h2>${msg}</h2>${err ? `<p class="warn">${esc(err.message)}</p>` : ''}${bad.length ? `<p>누르면 이름이나 주소를 직접 고칠 수 있어요.</p><div class="klist">${bad.map(p => `<button data-a="pedit" data-id="${esc(p.id)}"><b>${esc(p.name || '이름 없음')}</b><small>${esc(why(p))}</small></button>`).join('')}</div>` : ''}${foot('<button class="red" data-a="close">확인</button>')}`);
  }

  /* ---- 카카오로 실제 위치 찾기 ---- */
  const unsure = p => !p.la || p.approx || p.guess;
  const lost = () => data.places.filter(p => p.name && unsure(p) && p.kx !== 5);
  // 직접 적은 주소와 직접 놓은 핀은 바꾸지 않는다
  function fromKakao(p, x) {
    const o = { kurl: x.url }; if (x.typo) o.name = x.name; if (!p.k && x.k) o.k = x.k;
    if (!p.addr || p.guess) Object.assign(o, { addr: x.addr, guess: false });
    if (!p.la || p.approx || o.addr) Object.assign(o, { rg: regionOf(x.addr), la: +x.la.toFixed(5), ln: +x.ln.toFixed(5), approx: false });
    return o;
  }
  // 찾은 곳은 채우고, 못 찾은 곳도 kx로 표시해 되풀이해 찾지 않는다. 찾은 수를 돌려준다
  // last가 아니면 이름이 맞는 곳만 받고, 못 찾은 곳은 글자를 바로잡아 다시 찾을 기회를 남긴다
  async function locate(list, last) {
    progress('카카오에서 위치를 찾고 있어요', 0, list.length); let n = 0;
    const r = await pool(list, 3, async p => { const [x] = await findPlaces(p, regionOf); progress('', ++n, list.length); return x && (last || x.score) ? x : null; });
    const err = r.find(x => x.err)?.err; if (err && r.every(x => x.err)) throw err;
    let hit = 0;
    data = await drive.changeLists(d => { hit = 0; r.forEach((x, i) => { const p = d.places.find(y => y.id === list[i].id); if (!p || x.err) return; if (x.ok) { Object.assign(p, fromKakao(p, x.ok)); hit++; } if (x.ok || last) p.kx = 5; if (list[i].q) p.q = list[i].q; }); });
    keep(); return { hit, err };
  }
  let found = [];
  async function kakaoForm() {
    if (!kakaoKey()) return toast('홈의 설정에서 카카오 REST API 키를 먼저 넣어 주세요.');
    const name = val('f-n'), addr = val('f-a'); if (!name && !addr) return toast('이름이나 주소를 먼저 적어 주세요.');
    const box = $('#k-list'); if (box.dataset.on) return; box.dataset.on = 1; box.innerHTML = '<p>찾고 있어요</p>';
    try {
      const old = name === cur.name ? cur.q : []; // 지역이 달라도 후보에는 보여준다
      found = name ? await findPlaces({ name, q: old, addr, rg: regionOf(addr), guess: true }, regionOf) : await searchPlaces(addr);
      if (name && hasKey() && !found.some(x => x.score)) { const [q] = await ai.fixNames([{ name, text: cur.txt || '' }]).catch(() => [[]]); const more = q.length ? await findPlaces({ name, q, addr, rg: regionOf(addr), guess: true }, regionOf) : []; if (more.length) found = more; }
      if (!box.isConnected) return; found = found.slice(0, 6);
      box.innerHTML = found.map((x, i) => `<button data-a="kpick" data-i="${i}"><b>${esc(x.name)}</b><small>${esc([x.cat, x.addr].filter(Boolean).join(' · '))}</small></button>`).join('') || '<p>카카오에 없는 이름이에요. 사진 속 이름과 글자가 같은지 확인해 주세요.</p>';
    } catch (e) { box.innerHTML = ''; toast(e.message); } finally { delete box.dataset.on; }
  }

  /* ---- 맛집 ---- */
  const byKind = () => data.places.filter(p => !kind || p.k === kind), visible = () => byKind().filter(p => !rg || area(p) === rg);
  const paths = (sel, act) => Object.entries(KR).map(([n, d]) => `<path d="${d}" data-t="${n}" ${act ? `data-a="prov" tabindex="0" role="button" aria-label="${n}"` : ''} class="${sel ? (sel === n ? 'on' : 'off') : ''}"/>`).join('');
  const query = p => encodeURIComponent(p.addr || !p.la ? `${p.name || ''} ${p.addr || ''}`.trim() : `${p.la},${p.ln}`);
  function row(p) {
    const o = openId === p.id, K = KIND[p.k] || NONE, q = query(p), go = link(p.map) || link(p.kurl) || (q && 'https://www.google.com/maps/search/?api=1&query=' + q);
    return `<div class="pl" id="pl-${esc(p.id)}"><button data-a="place" data-id="${esc(p.id)}" aria-expanded="${o}">${photoBox(p)}<span><b>${esc(p.name || '이름 없음')}</b><small>${K.join(' ')} · ${esc(p.addr || area(p))}</small></span>${chev}</button>${o ? `<div class="more">${q ? `<div class="gm"><iframe title="${esc(p.name)} 구글 지도" loading="lazy" referrerpolicy="no-referrer-when-downgrade" src="https://maps.google.com/maps?q=${q}&z=16&hl=ko&output=embed"></iframe></div>` : `<p style="margin:0;color:var(--sub)">이름이나 주소를 채우면 지도가 나와요.</p>`}<dl><dt>영업시간</dt><dd>${esc(p.hours || '미입력')}</dd><dt>메모</dt><dd>${esc(p.memo || '없음')}</dd></dl><div class="row wrap">${go ? `<a class="btn red" href="${esc(go)}" target="_blank" rel="noopener">지도 열기</a>` : ''}${link(p.insta) ? `<a class="btn" href="${esc(link(p.insta))}" target="_blank" rel="noopener">인스타</a>` : ''}<button data-a="pedit" data-id="${esc(p.id)}">수정</button><button class="line" data-a="pdel" data-id="${esc(p.id)}">삭제</button></div></div>` : ''}</div>`;
  }
  function food() {
    const c = new Map(); byKind().forEach(p => c.set(area(p), (c.get(area(p)) || 0) + 1)); if (rg && !c.has(rg)) c.set(rg, 0);
    const l = visible();
    return `${status()}<header class="row sp"><h1>맛집</h1><button class="red" data-a="padd">+ 장소 추가</button></header>
    <div class="seg">${[['', '전체'], ...Object.entries(KIND).map(([k, v]) => [k, v.join(' ')])].map(([k, t]) => `<button data-a="kind" data-t="${k}" aria-pressed="${kind === k}">${t}</button>`).join('')}</div>
    <div class="chips" id="chips"><button data-a="rg" data-t="" aria-pressed="${!rg}">전국<small>${byKind().length}</small></button>${[...c].sort((a, b) => (a[0] === NOWHERE) - (b[0] === NOWHERE) || b[1] - a[1] || a[0].localeCompare(b[0], 'ko')).map(([t, n]) => `<button data-a="rg" data-t="${esc(t)}" aria-pressed="${rg === t}">${esc(t)}<small>${n}</small></button>`).join('')}</div>
    <div class="map" id="map"><svg class="kr"></svg><span class="cap">${esc(rg || '대한민국')}</span>${rg ? '<button class="all" data-a="rg" data-t="">전국 보기</button>' : ''}<div id="mks"></div></div>
    <div class="row sp info" style="margin-top:6px"><span>장소 ${l.length}곳</span>${aiBtn('places')}</div>${l.map(row).join('') || `<p class="empty">${loading() ? '드라이브에서 불러오는 중이에요.' : data.places.length ? '여기에 저장한 장소가 없어요.' : '첫 장소를 추가해 보세요.'}</p>`}`;
  }
  function toggle(id) {
    const old = openId; openId = id;
    for (const x of new Set([old, id])) { const el = x && document.getElementById('pl-' + x), p = x && place(x); if (el && p) { const t = document.createElement('div'); t.innerHTML = row(p); ctx.watch(t); el.replaceWith(t.firstChild); } }
    document.querySelectorAll('#mks .mk').forEach(m => m.setAttribute('aria-pressed', m.dataset.id === id));
  }
  // 지도 그림은 한 번만 만들어 계속 쓴다
  let mapSvg = null;
  function useMap(sel) {
    if (!mapSvg) { const t = document.createElement('div'); t.innerHTML = `<svg class="kr">${paths('', true)}</svg>`; mapSvg = t.firstChild; }
    mapSvg.querySelectorAll('path').forEach(e => { e.setAttribute('class', sel ? (sel === e.dataset.t ? 'on' : 'off') : ''); }); return mapSvg;
  }
  function fit(svg, name) {
    if (!KR[name]) name = '';
    let b = (name ? svg.querySelector(`[data-t="${name}"]`) : svg).getBBox();
    if (name === '경북') b = { x: b.x, y: b.y, width: Math.min(b.width, 170), height: b.height }; // 울릉도·독도에 장소가 있으면 아래에서 넓힌다
    if (name === '경북' && visible().some(p => p.rg === name && p.ln > 130)) b = svg.querySelector('[data-t="경북"]').getBBox();
    const m = Math.max(b.width, b.height) * (name ? .16 : .05); svg.setAttribute('viewBox', `${b.x - m} ${b.y - m} ${b.width + 2 * m} ${b.height + 2 * m}`);
  }
  const toScreen = (svg, box, la, ln) => { const M = svg.getScreenCTM(), R = box.getBoundingClientRect(), [x, y] = project(la, ln); return [M.a * x + M.e - R.left, M.d * y + M.f - R.top]; };
  // 핀을 그린다. 겹치는 핀은 살짝 벌린다
  function pins() {
    const m = $('#map'); if (!m) return; const svg = useMap(KR[rg] ? rg : ''); if (svg.parentNode !== m) m.querySelector('svg').replaceWith(svg); fit(svg, rg);
    const W = m.clientWidth, H = m.clientHeight, q = visible().filter(spot).map(p => { const [x, y] = toScreen(svg, m, ...spot(p)); return { p, x, y }; });
    const rounds = q.length > 150 ? 8 : 60;
    for (let k = 0; k < rounds; k++) for (let i = 0; i < q.length; i++) for (let j = 0; j < i; j++) {
      const a = q[i], b = q[j]; let dx = a.x - b.x, dy = a.y - b.y; if (!dx && !dy) { dx = Math.cos(i); dy = Math.sin(i); }
      const d = Math.hypot(dx, dy); if (d < 33) { const s = (33 - d) / 2 / d; a.x += dx * s; a.y += dy * s; b.x -= dx * s; b.y -= dy * s; }
    }
    $('#mks').innerHTML = q.map(({ p, x, y }) => `<button class="mk" data-a="mk" data-id="${esc(p.id)}" aria-pressed="${openId === p.id}" aria-label="${esc(p.name || '이름 없음')}" style="left:${Math.max(18, Math.min(W - 18, x))}px;top:${Math.max(42, Math.min(H - 2, y))}px"><span>${(KIND[p.k] || NONE)[0]}</span></button>`).join('');
  }
  function placeForm(p) {
    if (!ready()) return; cur = p; shot = null; tmp = { rg: p.rg, la: p.la, ln: p.ln, approx: p.approx, guess: p.guess ? p.addr : '', kurl: p.kurl }; const v = p;
    open(`<h2>장소 수정</h2>${photoPick(v)}<label>구분<select id="f-k"><option value="">${NONE.join(' ')}</option>${Object.entries(KIND).map(([k, t]) => `<option value="${k}" ${v.k === k ? 'selected' : ''}>${t.join(' ')}</option>`).join('')}</select></label><label>이름<input id="f-n" value="${esc(v.name)}" placeholder="가게나 숙소 이름"></label><label>주소<input id="f-a" value="${esc(v.addr)}" placeholder="예: 강원 강릉시 사천면"></label><button data-a="kform">카카오에서 위치 찾기</button><div id="k-list" class="klist"></div>
    <label>지도 링크<input id="f-u" type="url" value="${esc(v.map)}" placeholder="구글·네이버 지도 링크 (선택)"></label><div><b>위치</b><p style="font-size:15px;margin:2px 0 8px" id="f-r"></p><div class="map pick" id="pick"><svg class="kr">${paths('')}</svg><span id="pp"></span></div>${''}<button data-a="pall" style="margin-top:8px">시·도 다시 고르기</button></div>
    <label>영업시간<input id="f-h" value="${esc(v.hours)}" placeholder="예: 매일 10:00~21:00"></label><label>인스타 링크<input id="f-i" type="url" value="${esc(v.insta)}" placeholder="https://www.instagram.com/..."></label><label>메모<textarea id="f-m" rows="2">${esc(v.memo)}</textarea></label>${foot('<button data-a="close">취소</button>', '<button class="red" data-a="psave">저장</button>')}`);
    pick();
  }
  function pick() {
    const s = $('#pick svg'); fit(s, tmp.rg);
    s.querySelectorAll('path').forEach(e => { e.classList.toggle('on', e.dataset.t === tmp.rg); e.classList.toggle('off', !!tmp.rg && e.dataset.t !== tmp.rg); });
    $('#f-r').textContent = !tmp.rg ? '비워 둬도 돼요. 넣으려면 시·도를 눌러 주세요.' : tmp.la ? `지역: ${tmp.rg} · 다시 누르면 핀이 옮겨져요.` : `지역: ${tmp.rg} · 위치를 누르면 핀이 놓여요.`;
    if (tmp.la) { const [x, y] = toScreen(s, $('#pick'), tmp.la, tmp.ln); $('#pp').innerHTML = `<span class="mk" style="left:${x}px;top:${y}px"><span>${(KIND[val('f-k')] || NONE)[0]}</span></span>`; } else $('#pp').innerHTML = '';
  }

  /* ---- 위시 ---- */
  const wlist = () => { const s = wq.trim().toLowerCase(); return data.wishes.filter(w => (!wg || group(w) === wg) && (!s || `${w.name || ''} ${w.shop || ''}`.toLowerCase().includes(s))); };
  const cards = () => { const l = wlist(); return l.length ? `<div class="wish">${l.map(w => `<article class="w ${w.done ? 'done' : ''}"><button data-a="wopen" data-id="${esc(w.id)}"><span class="ph">${photoBox(w)}<span>${esc(group(w))}</span></span><b>${esc(w.name || '이름 없음')}</b><strong>${won(w.price)}</strong><small>${esc(w.shop)}</small></button><button class="buy" data-a="buy" data-id="${esc(w.id)}" aria-pressed="${!!w.done}">${w.done ? '✓ 구매완료' : '체크'}</button></article>`).join('')}</div>` : `<p class="empty">${loading() ? '드라이브에서 불러오는 중이에요.' : data.wishes.length ? '찾는 위시가 없어요.' : '첫 위시를 추가해 보세요.'}</p>`; };
  function wish() {
    const c = new Map(); data.wishes.forEach(w => c.set(group(w), (c.get(group(w)) || 0) + 1)); if (wg && !c.has(wg)) wg = '';
    return `${status()}<header class="row sp"><h1>위시</h1><button class="red" data-a="wadd">+ 위시 추가</button></header><div style="margin-top:14px"><input id="wq" type="search" placeholder="상품명, 판매처 검색" aria-label="상품명, 판매처 검색" value="${esc(wq)}"></div><div class="chips" id="chips"><button data-a="wg" data-t="" aria-pressed="${!wg}">전체<small>${data.wishes.length}</small></button>${[...c].map(([t, n]) => `<button data-a="wg" data-t="${esc(t)}" aria-pressed="${wg === t}">${esc(t)}<small>${n}</small></button>`).join('')}</div><div class="row sp info"><span>위시 ${data.wishes.length}개</span>${aiBtn('wishes')}</div><div id="wr">${cards()}</div>`;
  }
  function wishForm(w) {
    cur = w; shot = null; const v = w;
    open(`<h2>위시 수정</h2>${photoPick(v)}${link(w.url) ? `<a class="btn red" style="justify-content:center" href="${esc(link(w.url))}" target="_blank" rel="noopener">판매 페이지 바로가기</a>` : ''}<label>상품명<input id="w-n" value="${esc(v.name)}"></label><div class="f2"><label>판매처<input id="w-s" value="${esc(v.shop)}"></label><label>가격<input id="w-p" inputmode="numeric" value="${esc(v.price || '')}" placeholder="숫자만"></label></div><label>링크<input id="w-u" type="url" value="${esc(v.url)}" placeholder="https://"></label><label>그룹<input id="w-g" value="${esc(v.g)}" placeholder="예: 인테리어" list="w-gl"><datalist id="w-gl">${groups().map(g => `<option>${esc(g)}</option>`).join('')}</datalist></label><label>메모<textarea id="w-m" rows="2">${esc(v.memo)}</textarea></label><div class="row sp"><button class="line" data-a="wdel">삭제</button><div class="row"><button data-a="close">닫기</button><button class="red" data-a="wsave">저장</button></div></div>`);
  }
  const place = id => data.places.find(p => p.id === id), online = () => drive.connected() || (toast('드라이브 연결이 끝났어요. 닫고 다시 연결해 주세요.'), false);
  // 링크 칸: 비었거나 올바른 주소면 통과
  const badLink = (...ids) => { const id = ids.find(i => val(i) && !link(val(i))); if (id) { toast('링크 주소를 확인해 주세요.'); $('#' + id).focus(); } return !!id; };

  const actions = {
    kform: kakaoForm, resave() { if (!ready()) return; const q = unsaved; unsaved = []; draw(); q.forEach(t => push(t, '저장했어요')); },
    kpick(b) { const x = found[b.dataset.i]; $('#f-n').value = x.name; $('#f-a').value = x.addr; if (x.k) $('#f-k').value = x.k; tmp = { rg: regionOf(x.addr), la: x.la, ln: x.ln, approx: false, kurl: x.url }; $('#k-list').innerHTML = ''; pick(); toast('주소와 핀을 넣었어요. 저장을 눌러 주세요.'); },
    ugroup(b) { $('#u-g').value = b.dataset.t; },
    aifill: aiFill, aigo(b) { const t = b.dataset.t; work(() => aiGo(t)); },
    kind(b) { kind = b.dataset.t; draw(); }, rg(b) { rg = b.dataset.t; draw(); }, prov(b) { rg = rg === b.dataset.t ? '' : b.dataset.t; draw(); },
    // 펼친 상태에서 사진을 누르면 크게 보여준다
    place(b, e) {
      const p = place(b.dataset.id);
      if (openId === p.id && p.photo && e.target.closest('img')) return open(`<button class="zoom" data-a="close" aria-label="닫기">${pic(p.photo, `${p.name || '장소'} 사진`, 'big')}</button>${foot('<button data-a="close">닫기</button>')}`);
      toggle(openId === b.dataset.id ? '' : b.dataset.id);
    },
    mk(b) { toggle(b.dataset.id); document.getElementById('pl-' + openId).scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth', block: 'start' }); },
    padd() { ctx.openUpload(placeJob); }, pedit(b) { placeForm(place(b.dataset.id)); }, pdel(b) { remove('places', place(b.dataset.id)); },
    pall() { tmp = { rg: '', la: 0, ln: 0 }; pick(); },
    psave() {
      if (badLink('f-u', 'f-i')) return;
      if (!online()) return;
      const item = { ...cur, k: val('f-k'), name: val('f-n'), addr: val('f-a'), rg: tmp.rg || regionOf(val('f-a')), la: +(tmp.la || 0).toFixed(5), ln: +(tmp.ln || 0).toFixed(5), approx: !!tmp.approx, guess: !!tmp.guess && tmp.guess === val('f-a'), kurl: tmp.kurl || '', kx: cur.name !== val('f-n') ? 0 : cur.kx || 0, map: link(val('f-u')), insta: link(val('f-i')), hours: val('f-h'), memo: val('f-m') };
      work(async () => { openId = item.id; if (kind && kind !== item.k) kind = ''; if (rg) rg = area(item); await save('places', item); });
    },
    wg(b) { wg = b.dataset.t; draw(); }, wopen(b) { wishForm(data.wishes.find(w => w.id === b.dataset.id)); }, wadd() { ctx.openUpload(wishJob); }, wdel() { remove('wishes', cur); },
    buy(b) {
      if (!ready()) return; const id = b.dataset.id, done = !data.wishes.find(w => w.id === id).done;
      const set = d => { const w = d.wishes.find(x => x.id === id); if (w) w.done = done; };
      commit({ fn: set });
    },
    wsave() {
      if (badLink('w-u') || !online()) return;
      const item = { ...cur, name: val('w-n'), shop: val('w-s'), price: +val('w-p').replace(/\D/g, '') || 0, url: link(val('w-u')), g: val('w-g'), memo: val('w-m') };
      work(() => save('wishes', item));
    },
  };
  document.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('#map path')) { e.preventDefault(); actions.prov(e.target); } });
  document.addEventListener('click', e => {
    const box = e.target.closest('#pick'), t = e.target.closest('path')?.dataset.t; if (!box || !t) return;
    if (tmp.rg !== t) tmp = { rg: t, la: 0, ln: 0, guess: tmp.guess };
    else { const M = box.querySelector('svg').getScreenCTM(); tmp.ln = (e.clientX - M.e) / M.a / 100 / COS + 124.5; tmp.la = 38.7 - (e.clientY - M.f) / M.d / 100; tmp.approx = false; }
    pick();
  });
  document.addEventListener('input', e => { if (e.target.id === 'wq') { wq = e.target.value; $('#wr').innerHTML = cards(); ctx.watch($('#wr')); } });
  document.addEventListener('change', async e => {
    const id = e.target.id;
    if (id === 'f-k') pick();
    if (id === 'f-a') { const r = regionOf(e.target.value); if (r && r !== tmp.rg) { tmp = { rg: r, la: 0, ln: 0, guess: tmp.guess }; pick(); } }
    if (id === 'f-u') { const c = coordsOf(e.target.value), r = c && regionAt(...c); if (r) { tmp = { rg: r, la: c[0], ln: c[1] }; pick(); toast('링크에서 위치를 찾았어요'); } }
    if (id === 'x-photo' && e.target.files[0]) {
      const box = $('#x-prev');
      try { const o = await shrink(e.target.files[0]); if (!box.isConnected) return; shot = o; const i = new Image(); i.className = 'prev'; i.alt = ''; i.src = URL.createObjectURL(o.blob); i.onload = () => URL.revokeObjectURL(i.src); box.replaceChildren(i); }
      catch { toast('이 사진은 읽지 못했어요. 다른 사진을 골라 주세요.'); }
    }
  });
  addEventListener('resize', pins);
  const photos = () => [...data.places.filter(p => p.photo).map(p => ({ id: p.id, photo: p.photo, group: 'places', at: p.at || '', label: p.name || '이름 없음', info: ['name', 'addr', 'hours', 'memo', 'insta', 'map', 'la', 'k'].filter(k => p[k]).length })),
    ...data.wishes.filter(w => w.photo).map(w => ({ id: w.id, photo: w.photo, group: 'wishes', at: w.at || '', label: w.name || '이름 없음', info: ['name', 'shop', 'price', 'url', 'memo', 'g', 'done'].filter(k => w[k]).length }))];
  function removeMany(list, idList) {
    const gone = new Set(idList), pics = data[list].filter(x => gone.has(x.id) && x.photo).map(x => x.photo);
    commit({ before: async () => { const bad = (await pool(pics, 4, drive.removeImage)).find(r => r.err); if (bad) throw bad.err; }, fn: d => { d[list] = d[list].filter(x => !gone.has(x.id)); }, after: () => pics.forEach(drive.uncacheImage) }, `${gone.size}장을 삭제했어요`);
  }
  return { photos, removeMany, views: { food, wish }, actions, pins, isEmpty: () => !data.places.length && !data.wishes.length, async load() { const d = await drive.loadLists(); if (saving) return; unsaved.forEach(t => t.fn(d)); data = d; keep(); } };
}
