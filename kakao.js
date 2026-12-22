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
const flat = s => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
export const sameName = (a, b) => { a = flat(a); b = flat(b); return !!a && !!b && (a === b || (Math.min(a.length, b.length) >= 3 && (a.includes(b) || b.includes(a)))); };
// 이름이 맞는 곳 중 가장 나은 하나: 같은 이름 → 같은 시·도 → 카카오 정확도 순. 이름이 맞는 곳이 없으면 null
export function pickBest(list, place, regionOf) {
  let c = list.filter(x => x.k && sameName(x.name, place.name));
  const exact = c.filter(x => flat(x.name) === flat(place.name)); if (exact.length) c = exact;
  const near = place.rg ? c.filter(x => regionOf(x.addr) === place.rg) : [];
  if (near.length) return near[0];
  return place.rg && !place.guess ? null : c[0] || null; // 사진에 적힌 시·도와 다른 곳은 넣지 않는다
}
