// 카카오 장소 검색: 가게 이름으로 실제 주소와 좌표를 찾는다. 사진은 보내지 않고 이름과 주소 글자만 보낸다.
import { store, fetchT } from './util.js';
const URL_ = 'https://dapi.kakao.com/v2/local/search/keyword.json';
const KINDS = { FD6: 'food', CE7: 'cafe', AD5: 'stay' };
export const kakaoKey = () => store.get('kakaoKey');

export async function searchPlaces(query, key = kakaoKey()) {
  let r;
  try { r = await fetchT(`${URL_}?${new URLSearchParams({ query: query.slice(0, 100), size: 15 })}`, { headers: { Authorization: 'KakaoAK ' + key } }, 20000); }
  catch (e) { throw new Error('카카오에 연결하지 못했어요. ' + e.message); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (d.code === -10 || r.status === 429) throw new Error('카카오 무료 제공량을 다 썼어요. 내일 다시 해 주세요.');
    if (r.status === 401) throw new Error('설정에서 카카오 REST API 키를 확인해 주세요.');
    if (r.status === 403) throw new Error('카카오 개발자 사이트에서 [카카오맵] 사용 설정을 켜 주세요.');
    throw new Error('카카오 검색이 실패했어요. (' + r.status + ')');
  }
  return (d.documents || []).map(x => ({ name: x.place_name, addr: x.road_address_name || x.address_name, la: +x.y, ln: +x.x, k: KINDS[x.category_group_code] || '',
    cat: String(x.category_name || '').split('>').pop().trim(), url: /^\d+$/.test(x.id) ? 'https://place.map.kakao.com/' + x.id : '' })).filter(x => x.addr && x.la && x.ln);
}
const flat = s => String(s || '').toLowerCase().replace(/\([^)]*\)/g, '').replace(/[^\p{L}\p{N}]/gu, '');
const core = s => flat(s).replace(/카페|커피|cafe|coffee|본점/g, '') || flat(s);
// 한글을 자모로 풀어 몇 획이나 다른지 센다 (흐린 글씨를 잘못 읽은 경우: 퀸 ↔ 퀀)
const jamo = s => [...flat(s)].flatMap(c => { const n = c.charCodeAt(0) - 0xac00; return n < 0 || n > 11171 ? [c] : [1000 + (n / 588 | 0), 2000 + (n % 588 / 28 | 0), ...(n % 28 ? [3000 + n % 28] : [])]; });
function gap(a, b) {
  a = jamo(a); b = jamo(b); let row = b.map((_, j) => j + 1); row.unshift(0);
  for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); row = next; }
  return row[b.length] / Math.max(a.length, b.length, 1);
}
// 흐릴 때 헷갈리는 모음을 하나씩 바꾼 이름들. 복잡한 모음부터
const MIX = { 16: [14, 11, 15], 14: [16], 10: [11, 15], 11: [10, 15], 15: [11, 10], 5: [1], 1: [5], 4: [0], 0: [4], 8: [13], 13: [8] };
function misread(name) {
  const c = [...name], out = [];
  c.forEach((ch, i) => { const n = ch.charCodeAt(0) - 0xac00; if (n < 0 || n > 11171) return; const v = n % 588 / 28 | 0; (MIX[v] || []).forEach((w, k) => out.push([(v >= 10 && v <= 16 && v !== 13 && v !== 12 ? 0 : 10) + k, c.with ? c.with(i, String.fromCharCode(ch.charCodeAt(0) + (w - v) * 28)).join('') : [...c.slice(0, i), String.fromCharCode(ch.charCodeAt(0) + (w - v) * 28), ...c.slice(i + 1)].join('')])); });
  const v = out.sort((a, b) => a[0] - b[0]).map(x => x[1]).slice(0, 6); if (c.length >= 5) v.splice(3, 0, c.slice(0, -2).join('')); return v;
}
// 이름이 얼마나 맞는지: 3 같음, 2 "카페" 같은 말을 빼면 같음, 1.5 한두 획만 다름, 1 한쪽이 다른 쪽을 포함, 0 다름
function match(a, b) {
  if (!flat(a) || !flat(b)) return 0; if (flat(a) === flat(b)) return 3;
  a = core(a); b = core(b); if (a === b) return 2; if (Math.min(a.length, b.length) >= 3 && gap(a, b) <= .2) return 1.5;
  return Math.min(a.length, b.length) >= 2 && (a.includes(b) || b.includes(a)) ? 1 : 0;
}
// 검색어를 바꿔 가며 찾아 잘 맞는 순서로 돌려준다. score가 없으면 이름은 안 맞고 검색에만 나온 곳, typo는 이름을 잘못 읽은 것으로 보이는 곳
export async function findPlaces(p, regionOf) {
  const names = [...new Set([p.name, ...(p.q || [])].map(s => String(s || '').trim()).filter(Boolean))], area = p.addr ? p.addr.split(/\s+/).slice(0, 2).join(' ') : p.rg || '';
  const base = [...new Set([area && p.name && `${area} ${p.name}`, ...names])].filter(Boolean).slice(0, 9), queries = [...new Set([...base, ...misread(p.name || '')])];
  const fits = x => !p.rg || p.guess || regionOf(x.addr) === p.rg; // 사진에 적힌 시·도와 다른 곳은 넣지 않는다
  const got = new Map(), rest = [];
  for (const group of [base.slice(0, 3), base.slice(3), queries.slice(base.length, base.length + 4), queries.slice(base.length + 4)]) {
    const top = Math.max(0, ...[...got.values()].map(x => x.score)), extra = !base.includes(group[0]); if (!group.length || top >= 14 || (extra && top >= 6)) continue;
    for (const x of (await Promise.all(group.map(q => searchPlaces(q)))).flat().filter(fits)) {
      const key = x.name + x.addr, m = Math.max(...names.map(n => match(x.name, n))); if (got.has(key)) continue;
      if (m && (x.k || m === 3)) got.set(key, { ...x, typo: m >= 1.5 && match(x.name, p.name) < 2, score: m * 4 + (x.k ? 2 : 0) + (p.rg && regionOf(x.addr) === p.rg ? 1 : 0) });
      else if (x.k && !extra && !rest.some(y => y.name + y.addr === key)) rest.push(x); // 이름은 안 맞지만 원래 검색어로 나온 곳
    }
  }
  return [...[...got.values()].sort((a, b) => b.score - a.score), ...rest];
}
