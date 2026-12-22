// AI 분류. 다른 AI로 바꾸려면 같은 모양의 객체(models, classify)를 만들어 아래 ai에 넣으면 된다.
import { store, parseTags, fetchT, sleep } from './util.js';
const BASE = 'https://generativelanguage.googleapis.com/v1beta/';
const BATCH = 10;
const b64 = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.onerror = no; r.readAsDataURL(blob); });

async function call(path, body, key = store.get('aiKey')) {
  let r;
  try { r = await fetchT(BASE + path, { method: body ? 'POST' : 'GET', headers: { 'x-goog-api-key': key, ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body) }, 120000); }
  catch (e) { throw new Error('AI에 연결하지 못했어요. ' + e.message); }
  if (r.ok) return r.json();
  const say = r.status === 429 ? '무료 사용 한도에 걸렸어요. 잠시 뒤나 내일 다시 해 주세요.' : [400, 401, 403].includes(r.status) ? 'AI 요청이 거절됐어요. 설정에서 API 키를 확인해 주세요.'
    : r.status === 404 ? '선택한 AI 모델을 쓸 수 없어요. 설정에서 다른 모델을 골라 주세요.' : `구글 AI 서버가 붐벼요. 몇 분 뒤 다시 해 주세요. (${r.status})`;
  throw Object.assign(new Error(say), { status: r.status });
}
// 서버가 붐비면 잠깐 기다려 다시 하고, 그래도 안 되거나 한도에 걸리면 다른 무료 모델로 넘어간다
let alt = null; // 이번에 앱을 켠 동안 대신 쓰는 모델
async function generate(body) {
  const chosen = store.get('aiModel'), go = m => call(`models/${encodeURIComponent(m)}:generateContent`, body);
  if (alt && alt.for !== chosen) alt = null;
  let first; const pass = e => e.status >= 500 || e.status === 429 || e.status === 404;
  for (const wait of [1500, 3500, 0]) {
    try { return await go(alt ? alt.name : chosen); } catch (e) { first = e; if (!pass(e)) throw e; if (e.status < 500 || !wait) break; await sleep(wait); }
  }
  const others = (await gemini.models(store.get('aiKey')).catch(() => [])).filter(m => m !== chosen && m !== alt?.name).slice(0, 4);
  for (const m of others) { try { const d = await go(m); alt = { for: chosen, name: m }; return d; } catch (e) { console.warn(m, e.message); } }
  alt = null; throw first;
}
const gemini = {
  name: '구글 Gemini',
  async models(key) {
    const d = await call('models?pageSize=1000', null, key);
    return (d.models || []).filter(m => m.supportedGenerationMethods?.includes('generateContent')).map(m => m.name.replace('models/', ''))
      .filter(n => /flash/.test(n) && !/image|tts|audio|live/.test(n))
      .sort((a, b) => (b === 'gemini-flash-lite-latest') - (a === 'gemini-flash-lite-latest') || /latest$/.test(b) - /latest$/.test(a) || b.localeCompare(a));
  },
  // blobs와 같은 순서의 태그 배열. 중간에 실패하면 그때까지의 결과와 error를 함께 돌려준다.
  async classify(blobs, request, tags, onProgress) {
    const r = await ask(blobs, n => `사진 ${n}장을 분류해 태그를 달아 줘. 사진마다 어울리는 태그를 1~4개 고르고, 사용자 요청에 나온 태그 이름은 그대로 써. 이미 쓰는 태그를 우선하고, 맞는 것이 없으면 짧은 한국어 태그를 새로 만들어.\n이미 쓰는 태그: ${JSON.stringify(tags)}\n사용자 요청: ${JSON.stringify(request)}`,
      { tags: { type: 'ARRAY', items: { type: 'STRING' } } }, onProgress);
    return { tags: r.list.map(x => (Array.isArray(x?.tags) ? parseTags(x.tags.join(',')).map(t => t.slice(0, 20)).slice(0, 5) : [])), error: r.error };
  },
  // 흐린 캡처에서 잘못 읽었을 수 있는 가게 이름을 글자만 보고 바로잡는다(사진은 보내지 않음). 항목마다 후보 이름 배열
  async fixNames(items) {
    const d = await generate({ contents: [{ role: 'user', parts: [{ text: `흐린 캡처에서 글자를 읽은 한국 가게 이름인데, 지도에서 검색되지 않아. 한두 획을 잘못 읽었거나 띄어쓰기, 외래어 표기가 다를 수 있어. text는 같은 캡처에서 읽은 다른 글자야. 항목마다 실제 상호로 그럴듯한 이름을 가능성 높은 순서로 3~6개 써. 영어 단어를 한글로 적은 이름이면 뜻이 통하는 영어를 떠올려 올바른 한글 표기와 영어 표기를 모두 넣어 (예: 오브시퀸스 → 오브시퀀스, of sequence). 원래 이름 그대로는 넣지 마.\n${JSON.stringify(items.map((x, index) => ({ index, ...x })))}` }] }],
      generationConfig: { responseMimeType: 'application/json', responseSchema: { type: 'ARRAY', items: { type: 'OBJECT', properties: { index: { type: 'INTEGER' }, names: { type: 'ARRAY', items: { type: 'STRING' } } }, required: ['index', 'names'] } } } });
    const out = items.map(() => []); let list; try { list = JSON.parse((d.candidates?.[0]?.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join('')); } catch { return out; }
    if (Array.isArray(list)) list.forEach(x => { if (out[x?.index] && Array.isArray(x.names)) out[x.index] = x.names.filter(n => typeof n === 'string').map(n => n.trim().slice(0, 60)).filter(Boolean).slice(0, 6); });
    return out;
  },
  // 캡처에서 장소(places)나 상품(wishes) 정보를 읽는다. 못 읽은 사진은 빈 객체
  async extract(type, blobs, hints, onProgress) {
    const T = { type: 'STRING' }, N = { type: 'NUMBER' }, common = '사진에 보이는 글자와 내용만 근거로 삼고, 보이지 않는 정보는 지어내지 말고 빈 문자열이나 0으로 둬.';
    const r = type === 'places'
      ? await ask(blobs, (n, at) => `사진 ${n}장은 가 보고 싶은 식당, 카페, 숙소를 캡처한 거야. address, guess, lat, lng를 빼고는 ${common}\n이미 아는 이름(사진 순서대로, 없으면 빈칸): ${JSON.stringify(hints.slice(at, at + n))}\nkind: 식당이면 food, 카페나 디저트면 cafe, 숙소면 stay, 모르면 빈 문자열\nname: 가게 이름. 간판, 로고, 메뉴판, 위치 태그, 본문, 해시태그, 가게 계정 이름에서 찾아. 게시물을 올린 매거진이나 개인 계정 이름은 쓰지 마\nsearch: 지도 앱에서 이 가게를 찾을 검색어 2~4개를 |로 구분해서. 한글 이름, 영어 이름, 영어를 한글로 읽은 이름, 지역과 이름을 합친 말처럼 서로 다르게\ntext: 사진에 보이는 본문, 위치 태그, 해시태그 글자를 그대로\naddress: 대한민국 주소. 반드시 시·도부터 써 (예: 강원 강릉시 사천면). 다음 순서로 찾아. 1) 사진에 적힌 주소 2) 사진 속 단서: 동네나 역 이름, 지점명(예: 강릉점), 해시태그, 위치 태그, 전화 지역번호. 성수동이면 서울 성동구 성수동처럼 시·도를 채워 3) 이름을 보고 확실히 아는 곳이면 그 지역. 2)와 3)은 시·군·구나 동까지만 쓰고 도로명이나 번지는 지어내지 마. 같은 이름이 여러 곳이거나 모르면 빈 문자열\nguess: 1)이면 false, 2)나 3)이면 true\nhours: 영업시간\nmemo: 메뉴나 특징을 한국어 한 줄로\nlat, lng: address가 있을 때만 그곳 시·군·구나 동의 대략적인 위도와 경도`,
        { kind: T, name: T, search: T, text: T, address: T, guess: { type: 'BOOLEAN' }, hours: T, memo: T, lat: N, lng: N }, onProgress)
      : await ask(blobs, n => `사진 ${n}장은 사고 싶은 상품을 캡처한 거야. ${common}\nname: 상품명 (글자가 없으면 보이는 물건을 짧게)\nshop: 판매처나 브랜드\nprice: 원화 판매가 숫자. 할인가가 있으면 할인가\ngroup: 상품 종류를 짧은 한국어로. 맞는 게 있으면 기존 그룹을 써: ${JSON.stringify(hints)}\nmemo: 색상, 옵션 같은 특징을 한국어 한 줄로`,
        { name: T, shop: T, price: N, group: T, memo: T }, onProgress);
    const text = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
    return { list: r.list.map(x => { const o = {}; for (const [k, v] of Object.entries(x || {})) o[k] = typeof v === 'number' || typeof v === 'boolean' ? v : text(v, k === 'text' ? 300 : k === 'memo' ? 200 : 80); return o; }), error: r.error };
  },
};
// 사진을 10장씩 보내고 사진 순서대로 답을 모은다
async function ask(blobs, prompt, properties, onProgress) {
  const list = [];
  for (let i = 0; i < blobs.length; i += BATCH) {
    const part = blobs.slice(i, i + BATCH);
    try {
      const parts = [{ text: prompt(part.length, i) + '\nindex는 0부터 사진 순서야.' }];
      for (const [k, b] of part.entries()) parts.push({ text: `사진 ${k}` }, { inlineData: { mimeType: 'image/jpeg', data: await b64(b) } });
      const d = await generate({ contents: [{ role: 'user', parts }], generationConfig: { responseMimeType: 'application/json',
        responseSchema: { type: 'ARRAY', items: { type: 'OBJECT', properties: { index: { type: 'INTEGER' }, ...properties }, required: ['index', ...Object.keys(properties)] } } } });
      const text = (d.candidates?.[0]?.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join('');
      let got; try { got = JSON.parse(text); } catch { throw new Error('AI 답을 읽지 못했어요. 다시 해 주세요.'); }
      const out = part.map(() => null); if (Array.isArray(got)) got.forEach(x => { if (x && x.index in out) out[x.index] = x; });
      list.push(...out); onProgress?.(list.length);
    } catch (error) { return { list, error }; }
  }
  return { list };
}
export const ai = gemini;
