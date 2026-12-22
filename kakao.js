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
// 이름이 얼마나 맞는지: 3 같음, 2 "카페" 같은 말을 빼면 같음, 1 한쪽이 다른 쪽을 포함, 0 다름
function match(a, b) {
  if (!flat(a) || !flat(b)) return 0; if (flat(a) === flat(b)) return 3;
  a = core(a); b = core(b); return a === b ? 2 : Math.min(a.length, b.length) >= 2 && (a.includes(b) || b.includes(a)) ? 1 : 0;
}
// 검색어를 바꿔 가며 가장 잘 맞는 곳을 찾는다. 이름이 맞는 곳이 없으면 검색 첫 결과라도 쓴다
export async function findPlace(p, regionOf) {
  const names = [...new Set([p.name, ...(p.q || [])].map(s => String(s || '').trim()).filter(Boolean))], area = p.addr ? p.addr.split(/\s+/).slice(0, 2).join(' ') : p.rg || '';
  const queries = [...new Set([area && `${area} ${p.name}`, ...names])].filter(Boolean).slice(0, 6);
  const fits = x => !p.rg || p.guess || regionOf(x.addr) === p.rg; // 사진에 적힌 시·도와 다른 곳은 넣지 않는다
  let best = null, top = 0, any = null;
  for (const query of queries) {
    for (const x of (await searchPlaces(query)).filter(fits)) {
      const m = Math.max(...names.map(n => match(x.name, n))); if (x.k) any ||= x;
      const score = m && (x.k || m === 3) ? m * 4 + (x.k ? 2 : 0) + (p.rg && regionOf(x.addr) === p.rg ? 1 : 0) : 0;
      if (score > top) { best = x; top = score; }
    }
    if (top >= 14) break; // 이름이 같은 식당·카페·숙소를 찾으면 더 찾지 않는다
  }
  return best || any;
}
