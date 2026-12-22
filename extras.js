// 맛집(지도)과 위시 탭. 화면 공통 도구는 app.js가 ctx로 넘겨준다.
import { KR } from './kr.js';
import { esc, store } from './util.js';
import * as drive from './drive.js';

const COS = Math.cos(36 * Math.PI / 180);
const project = (la, ln) => [(ln - 124.5) * COS * 100, (38.7 - la) * 100];
const FULL = { 서울특별시: '서울', 부산광역시: '부산', 대구광역시: '대구', 인천광역시: '인천', 광주광역시: '광주', 대전광역시: '대전', 울산광역시: '울산', 세종특별자치시: '세종', 경기도: '경기', 강원도: '강원', 강원특별자치도: '강원', 충청북도: '충북', 충청남도: '충남', 전라북도: '전북', 전북특별자치도: '전북', 전라남도: '전남', 경상북도: '경북', 경상남도: '경남', 제주특별자치도: '제주', 제주도: '제주' };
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
const KIND = { food: ['🍽️', '식당'], cafe: ['☕', '카페'], stay: ['🛏️', '숙소'] };
const chev = '<svg class="ic" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>';
const won = n => (n ? Number(n).toLocaleString('ko') + '원' : '가격 미정');
const $ = s => document.querySelector(s), val = id => $('#' + id).value.trim();

export function createExtras(ctx) {
  const { draw, open, close, foot, toast, work, ready, pic, shrink, confirmDelete, banner, loading } = ctx;
  let data = store.get('lists') || { places: [], wishes: [] };
  let kind = '', rg = '', openId = '', wq = '', wg = '', cur = null, tmp = null, shot = null;
  const keep = () => store.set('lists', data);
  const photoBox = p => (p.photo ? pic(p.photo) : '<span class="noimg"></span>');

  /* ---- 저장: 드라이브에 저장된 뒤에만 화면을 바꾼다 ---- */
  async function save(list, item, isNew) {
    const old = item.photo; let up = '';
    if (shot) { [up] = await drive.newIds(1); await drive.uploadPhoto(up, shot.blob, item.name); await drive.cacheImage(up, shot.blob); item.photo = up; }
    let found = true;
    try {
      data = await drive.changeLists(d => { const i = d[list].findIndex(x => x.id === item.id); if (i >= 0) d[list][i] = item; else if (isNew) d[list].unshift(item); else found = false; });
    } catch (e) { if (up) drive.removeImage(up).catch(() => {}); throw e; }
    keep();
    const unused = found ? up && old : up; // 바뀐 옛 사진, 또는 저장할 곳이 없어진 새 사진
    if (unused) { drive.removeImage(unused).catch(e => console.warn('사진 정리 실패', e)); drive.uncacheImage(unused); }
    shot = null; close(); return found;
  }
  function remove(list, item) {
    if (!ready()) return;
    confirmDelete(`${item.name} 항목을 삭제할까요?`, async () => {
      if (item.photo) { await drive.removeImage(item.photo); drive.uncacheImage(item.photo); }
      data = await drive.changeLists(d => { d[list] = d[list].filter(x => x.id !== item.id); }); keep(); close(); draw(); toast('삭제했어요');
    });
  }
  const photoPick = item => `<label class="drop" style="padding:18px"><input type="file" accept="image/*" id="x-photo"><span id="x-prev">${item.photo ? pic(item.photo, '', 'prev') : '사진 고르기'}</span></label>`;

  /* ---- 맛집 ---- */
  const byKind = () => data.places.filter(p => !kind || p.k === kind), visible = () => byKind().filter(p => !rg || p.rg === rg);
  const paths = (sel, act) => Object.entries(KR).map(([n, d]) => `<path d="${d}" data-t="${n}" ${act ? `data-a="prov" tabindex="0" role="button" aria-label="${n}"` : ''} class="${sel ? (sel === n ? 'on' : 'off') : ''}"/>`).join('');
  const query = p => encodeURIComponent(p.addr ? `${p.name} ${p.addr}` : `${p.la},${p.ln}`);
  function row(p) {
    const o = openId === p.id, K = KIND[p.k] || KIND.food;
    return `<div class="pl" id="pl-${esc(p.id)}"><button data-a="place" data-id="${esc(p.id)}" aria-expanded="${o}">${photoBox(p)}<span><b>${esc(p.name)}</b><small>${K.join(' ')} · ${esc(p.addr || p.rg)}</small></span>${chev}</button>${o ? `<div class="more"><div class="gm"><iframe title="${esc(p.name)} 구글 지도" loading="lazy" referrerpolicy="no-referrer-when-downgrade" src="https://maps.google.com/maps?q=${query(p)}&z=16&hl=ko&output=embed"></iframe></div><dl><dt>영업시간</dt><dd>${esc(p.hours || '미입력')}</dd><dt>메모</dt><dd>${esc(p.memo || '없음')}</dd></dl><div class="row wrap"><a class="btn red" href="${esc(link(p.map) || 'https://www.google.com/maps/search/?api=1&query=' + query(p))}" target="_blank" rel="noopener">지도 열기</a>${link(p.insta) ? `<a class="btn" href="${esc(link(p.insta))}" target="_blank" rel="noopener">인스타</a>` : ''}<button data-a="pedit" data-id="${esc(p.id)}">수정</button><button class="line" data-a="pdel" data-id="${esc(p.id)}">삭제</button></div></div>` : ''}</div>`;
  }
  function food() {
    const c = new Map(); byKind().forEach(p => c.set(p.rg, (c.get(p.rg) || 0) + 1)); if (rg && !c.has(rg)) c.set(rg, 0);
    const l = visible();
    return `${banner()}<header class="row sp"><h1>맛집</h1><button class="red" data-a="padd">+ 장소 추가</button></header>
    <div class="seg">${[['', '전체'], ...Object.entries(KIND).map(([k, v]) => [k, v.join(' ')])].map(([k, t]) => `<button data-a="kind" data-t="${k}" aria-pressed="${kind === k}">${t}</button>`).join('')}</div>
    <div class="chips" id="chips"><button data-a="rg" data-t="" aria-pressed="${!rg}">전국<small>${byKind().length}</small></button>${[...c].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ko')).map(([t, n]) => `<button data-a="rg" data-t="${esc(t)}" aria-pressed="${rg === t}">${esc(t)}<small>${n}</small></button>`).join('')}</div>
    <div class="map" id="map"><svg class="kr">${paths(rg, true)}</svg><span class="cap">${esc(rg || '대한민국')}</span>${rg ? '<button class="all" data-a="rg" data-t="">전국 보기</button>' : ''}<div id="mks"></div></div>
    <p class="row info" style="margin:6px 0 0">장소 ${l.length}곳</p>${l.map(row).join('') || `<p class="empty">${loading() ? '드라이브에서 불러오는 중이에요.' : data.places.length ? '여기에 저장한 장소가 없어요.' : '첫 장소를 추가해 보세요.'}</p>`}`;
  }
  function fit(svg, name) {
    let b = (name ? svg.querySelector(`[data-t="${name}"]`) : svg).getBBox();
    if (name === '경북') b = { x: b.x, y: b.y, width: Math.min(b.width, 170), height: b.height }; // 울릉도·독도에 장소가 있으면 아래에서 넓힌다
    if (name === '경북' && visible().some(p => p.rg === name && p.ln > 130)) b = svg.querySelector('[data-t="경북"]').getBBox();
    const m = Math.max(b.width, b.height) * (name ? .16 : .05); svg.setAttribute('viewBox', `${b.x - m} ${b.y - m} ${b.width + 2 * m} ${b.height + 2 * m}`);
  }
  const toScreen = (svg, box, la, ln) => { const M = svg.getScreenCTM(), R = box.getBoundingClientRect(), [x, y] = project(la, ln); return [M.a * x + M.e - R.left, M.d * y + M.f - R.top]; };
  // 핀을 그린다. 겹치는 핀은 살짝 벌린다
  function pins() {
    const m = $('#map'); if (!m) return; const svg = m.querySelector('svg'); fit(svg, rg);
    const W = m.clientWidth, H = m.clientHeight, q = visible().filter(p => p.la).map(p => { const [x, y] = toScreen(svg, m, p.la, p.ln); return { p, x, y }; });
    const rounds = q.length > 150 ? 8 : 60;
    for (let k = 0; k < rounds; k++) for (let i = 0; i < q.length; i++) for (let j = 0; j < i; j++) {
      const a = q[i], b = q[j]; let dx = a.x - b.x, dy = a.y - b.y; if (!dx && !dy) { dx = Math.cos(i); dy = Math.sin(i); }
      const d = Math.hypot(dx, dy); if (d < 33) { const s = (33 - d) / 2 / d; a.x += dx * s; a.y += dy * s; b.x -= dx * s; b.y -= dy * s; }
    }
    $('#mks').innerHTML = q.map(({ p, x, y }) => `<button class="mk" data-a="mk" data-id="${esc(p.id)}" aria-pressed="${openId === p.id}" aria-label="${esc(p.name)}" style="left:${Math.max(18, Math.min(W - 18, x))}px;top:${Math.max(42, Math.min(H - 2, y))}px"><span>${(KIND[p.k] || KIND.food)[0]}</span></button>`).join('');
  }
  function placeForm(p) {
    if (!ready()) return; cur = p || null; shot = null; tmp = p ? { rg: p.rg, la: p.la, ln: p.ln } : { rg, la: 0, ln: 0 }; const v = p || { k: kind || 'food' };
    open(`<h2>${p ? '장소 수정' : '장소 추가'}</h2>${photoPick(v)}<label>구분<select id="f-k">${Object.entries(KIND).map(([k, t]) => `<option value="${k}" ${v.k === k ? 'selected' : ''}>${t.join(' ')}</option>`).join('')}</select></label><label>이름<input id="f-n" value="${esc(v.name)}" placeholder="가게나 숙소 이름"></label><label>주소<input id="f-a" value="${esc(v.addr)}" placeholder="예: 강원 강릉시 사천면"></label>
    <label>지도 링크<input id="f-u" type="url" value="${esc(v.map)}" placeholder="구글·네이버 지도 링크 (선택)"></label><div><b>위치</b><p style="font-size:15px;margin:2px 0 8px" id="f-r"></p><div class="map pick" id="pick"><svg class="kr">${paths('')}</svg><span id="pp"></span></div>${''}<button data-a="pall" style="margin-top:8px">시·도 다시 고르기</button></div>
    <label>영업시간<input id="f-h" value="${esc(v.hours)}" placeholder="예: 매일 10:00~21:00"></label><label>인스타 링크<input id="f-i" type="url" value="${esc(v.insta)}" placeholder="https://www.instagram.com/..."></label><label>메모<textarea id="f-m" rows="2">${esc(v.memo)}</textarea></label>${foot('<button data-a="close">취소</button>', '<button class="red" data-a="psave">저장</button>')}`);
    pick();
  }
  function pick() {
    const s = $('#pick svg'); fit(s, tmp.rg);
    s.querySelectorAll('path').forEach(e => { e.classList.toggle('on', e.dataset.t === tmp.rg); e.classList.toggle('off', !!tmp.rg && e.dataset.t !== tmp.rg); });
    $('#f-r').textContent = !tmp.rg ? '지도에서 시·도를 눌러 주세요.' : tmp.la ? `지역: ${tmp.rg} · 다시 누르면 핀이 옮겨져요.` : `지역: ${tmp.rg} · 이제 위치를 눌러 핀을 놓아 주세요.`;
    if (tmp.la) { const [x, y] = toScreen(s, $('#pick'), tmp.la, tmp.ln); $('#pp').innerHTML = `<span class="mk" style="left:${x}px;top:${y}px"><span>${KIND[val('f-k')][0]}</span></span>`; } else $('#pp').innerHTML = '';
  }
  const regionAt = (la, ln) => { const s = $('#pick svg'), pt = s.createSVGPoint(); [pt.x, pt.y] = project(la, ln); return [...s.querySelectorAll('path')].find(e => e.isPointInFill(pt))?.dataset.t || ''; };

  /* ---- 위시 ---- */
  const wlist = () => { const s = wq.trim().toLowerCase(); return data.wishes.filter(w => (!wg || w.g === wg) && (!s || `${w.name} ${w.shop}`.toLowerCase().includes(s))); };
  const cards = () => { const l = wlist(); return l.length ? `<div class="wish">${l.map(w => `<article class="w ${w.done ? 'done' : ''}"><button data-a="wopen" data-id="${esc(w.id)}"><span class="ph">${photoBox(w)}<span>${esc(w.g)}</span></span><b>${esc(w.name)}</b><strong>${won(w.price)}</strong><small>${esc(w.shop)}</small></button><button class="buy" data-a="buy" data-id="${esc(w.id)}" aria-pressed="${!!w.done}">${w.done ? '✓ 구매완료' : '체크'}</button></article>`).join('')}</div>` : `<p class="empty">${loading() ? '드라이브에서 불러오는 중이에요.' : data.wishes.length ? '찾는 위시가 없어요.' : '첫 위시를 추가해 보세요.'}</p>`; };
  function wish() {
    const c = new Map(); data.wishes.forEach(w => c.set(w.g, (c.get(w.g) || 0) + 1)); if (wg && !c.has(wg)) wg = '';
    return `${banner()}<header class="row sp"><h1>위시</h1><button class="red" data-a="wadd">+ 위시 추가</button></header><div style="margin-top:14px"><input id="wq" type="search" placeholder="상품명, 판매처 검색" aria-label="상품명, 판매처 검색" value="${esc(wq)}"></div><div class="chips" id="chips"><button data-a="wg" data-t="" aria-pressed="${!wg}">전체<small>${data.wishes.length}</small></button>${[...c].map(([t, n]) => `<button data-a="wg" data-t="${esc(t)}" aria-pressed="${wg === t}">${esc(t)}<small>${n}</small></button>`).join('')}</div><div id="wr">${cards()}</div>`;
  }
  function wishForm(w) {
    cur = w || null; shot = null; const v = w || { g: wg };
    open(`<h2>${w ? '위시 정보' : '위시 추가'}</h2>${photoPick(v)}${w && link(w.url) ? `<a class="btn red" style="justify-content:center" href="${esc(link(w.url))}" target="_blank" rel="noopener">판매 페이지 바로가기</a>` : ''}<label>상품명<input id="w-n" value="${esc(v.name)}"></label><div class="f2"><label>판매처<input id="w-s" value="${esc(v.shop)}"></label><label>가격<input id="w-p" inputmode="numeric" value="${esc(v.price || '')}" placeholder="숫자만"></label></div><label>링크<input id="w-u" type="url" value="${esc(v.url)}" placeholder="https://"></label><label>그룹<input id="w-g" value="${esc(v.g)}" placeholder="예: 인테리어" list="w-gl"><datalist id="w-gl">${[...new Set(data.wishes.map(x => x.g))].map(g => `<option>${esc(g)}</option>`).join('')}</datalist></label><label>메모<textarea id="w-m" rows="2">${esc(v.memo)}</textarea></label><div class="row sp">${w ? '<button class="line" data-a="wdel">삭제</button>' : '<span></span>'}<div class="row"><button data-a="close">닫기</button><button class="red" data-a="wsave">저장</button></div></div>`);
  }
  const place = id => data.places.find(p => p.id === id), online = () => drive.connected() || (toast('드라이브 연결이 끝났어요. 닫고 다시 연결해 주세요.'), false);
  // 링크 칸: 비었거나 올바른 주소면 통과
  const badLink = (...ids) => { const id = ids.find(i => val(i) && !link(val(i))); if (id) { toast('링크 주소를 확인해 주세요.'); $('#' + id).focus(); } return !!id; };

  const actions = {
    kind(b) { kind = b.dataset.t; draw(); }, rg(b) { rg = b.dataset.t; draw(); }, prov(b) { rg = rg === b.dataset.t ? '' : b.dataset.t; draw(); },
    place(b) { openId = openId === b.dataset.id ? '' : b.dataset.id; draw(); },
    mk(b) { openId = b.dataset.id; draw(); document.getElementById('pl-' + openId).scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth', block: 'start' }); },
    padd() { placeForm(); }, pedit(b) { placeForm(place(b.dataset.id)); }, pdel(b) { remove('places', place(b.dataset.id)); },
    pall() { tmp = { rg: '', la: 0, ln: 0 }; pick(); },
    psave() {
      if (!val('f-n')) { toast('이름을 입력해 주세요.'); return $('#f-n').focus(); }
      if (badLink('f-u', 'f-i')) return;
      if (!tmp.la) { toast('지도에서 위치를 눌러 주세요.'); return $('#pick').scrollIntoView({ block: 'center' }); }
      if (!online()) return;
      const item = { ...(cur || { id: crypto.randomUUID(), at: new Date().toISOString() }), k: val('f-k'), name: val('f-n'), addr: val('f-a'), rg: tmp.rg, la: +tmp.la.toFixed(5), ln: +tmp.ln.toFixed(5), map: link(val('f-u')), insta: link(val('f-i')), hours: val('f-h'), memo: val('f-m') };
      const isNew = !cur; work(async () => { const ok = await save('places', item, isNew); if (ok) { openId = item.id; if (kind && kind !== item.k) kind = ''; if (rg) rg = item.rg; } draw(); toast(ok ? '저장했어요' : '이미 삭제된 장소예요'); });
    },
    wg(b) { wg = b.dataset.t; draw(); }, wopen(b) { wishForm(data.wishes.find(w => w.id === b.dataset.id)); }, wadd() { if (ready()) wishForm(); }, wdel() { remove('wishes', cur); },
    buy(b) {
      if (!ready()) return; const id = b.dataset.id, done = !data.wishes.find(w => w.id === id).done;
      const set = d => { const w = d.wishes.find(x => x.id === id); if (w) w.done = done; };
      const before = data; data = structuredClone(data); set(data); draw();
      work(async () => { try { data = await drive.changeLists(set); keep(); } catch (e) { data = before; throw e; } draw(); });
    },
    wsave() {
      if (!val('w-n')) { toast('상품명을 입력해 주세요.'); return $('#w-n').focus(); }
      if (badLink('w-u') || !online()) return;
      const item = { ...(cur || { id: crypto.randomUUID(), at: new Date().toISOString(), done: false }), name: val('w-n'), shop: val('w-s'), price: +val('w-p').replace(/\D/g, '') || 0, url: link(val('w-u')), g: val('w-g') || '기타', memo: val('w-m') };
      const isNew = !cur; work(async () => { const ok = await save('wishes', item, isNew); draw(); toast(ok ? '저장했어요' : '이미 삭제된 위시예요'); });
    },
  };
  document.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('#map path')) { e.preventDefault(); actions.prov(e.target); } });
  document.addEventListener('click', e => {
    const box = e.target.closest('#pick'), t = e.target.closest('path')?.dataset.t; if (!box || !t) return;
    if (tmp.rg !== t) tmp = { rg: t, la: 0, ln: 0 };
    else { const M = box.querySelector('svg').getScreenCTM(); tmp.ln = (e.clientX - M.e) / M.a / 100 / COS + 124.5; tmp.la = 38.7 - (e.clientY - M.f) / M.d / 100; }
    pick();
  });
  document.addEventListener('input', e => { if (e.target.id === 'wq') { wq = e.target.value; $('#wr').innerHTML = cards(); ctx.watch($('#wr')); } });
  document.addEventListener('change', async e => {
    const id = e.target.id;
    if (id === 'f-k') pick();
    if (id === 'f-a') { const r = regionOf(e.target.value); if (r && r !== tmp.rg) { tmp = { rg: r, la: 0, ln: 0 }; pick(); } }
    if (id === 'f-u') { const c = coordsOf(e.target.value), r = c && regionAt(...c); if (r) { tmp = { rg: r, la: c[0], ln: c[1] }; pick(); toast('링크에서 위치를 찾았어요'); } }
    if (id === 'x-photo' && e.target.files[0]) {
      const box = $('#x-prev');
      try { const o = await shrink(e.target.files[0]); if (!box.isConnected) return; shot = o; const i = new Image(); i.className = 'prev'; i.alt = ''; i.src = URL.createObjectURL(o.blob); i.onload = () => URL.revokeObjectURL(i.src); box.replaceChildren(i); }
      catch { toast('이 사진은 읽지 못했어요. 다른 사진을 골라 주세요.'); }
    }
  });
  addEventListener('resize', pins);
  return { views: { food, wish }, actions, pins, isEmpty: () => !data.places.length && !data.wishes.length, async load() { data = await drive.loadLists(); keep(); } };
}
