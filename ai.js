// AI 분류. 다른 AI로 바꾸려면 같은 모양의 객체(models, classify)를 만들어 아래 ai에 넣으면 된다.
import { store, parseTags } from './util.js';
const BASE = 'https://generativelanguage.googleapis.com/v1beta/';
const BATCH = 10;
const b64 = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.onerror = no; r.readAsDataURL(blob); });

async function call(path, body, key = store.get('aiKey')) {
  let r;
  try { r = await fetch(BASE + path, { method: body ? 'POST' : 'GET', headers: { 'x-goog-api-key': key, ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body) }); }
  catch { throw new Error('AI에 연결하지 못했어요. 인터넷을 확인해 주세요.'); }
  if (r.ok) return r.json();
  if (r.status === 429) throw new Error('무료 사용 한도에 걸렸어요. 잠시 뒤나 내일 다시 해 주세요.');
  if ([400, 401, 403].includes(r.status)) throw new Error('AI 요청이 거절됐어요. 설정에서 API 키를 확인해 주세요.');
  if (r.status === 404) throw new Error('선택한 AI 모델을 쓸 수 없어요. 설정에서 다른 모델을 골라 주세요.');
  throw new Error('AI가 응답하지 않아요. 잠시 뒤 다시 해 주세요. (' + r.status + ')');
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
    const out = [];
    for (let i = 0; i < blobs.length; i += BATCH) {
      const part = blobs.slice(i, i + BATCH);
      try {
        const parts = [{ text: `사진 ${part.length}장을 분류해 태그를 달아 줘. 사진마다 어울리는 태그를 1~4개 고르고, 사용자 요청에 나온 태그 이름은 그대로 써. 이미 쓰는 태그를 우선하고, 맞는 것이 없으면 짧은 한국어 태그를 새로 만들어. index는 0부터 사진 순서야.\n이미 쓰는 태그: ${JSON.stringify(tags)}\n사용자 요청: ${JSON.stringify(request)}` }];
        for (const [k, b] of part.entries()) parts.push({ text: `사진 ${k}` }, { inlineData: { mimeType: 'image/jpeg', data: await b64(b) } });
        const d = await call(`models/${encodeURIComponent(store.get('aiModel'))}:generateContent`, { contents: [{ role: 'user', parts }], generationConfig: { responseMimeType: 'application/json',
          responseSchema: { type: 'ARRAY', items: { type: 'OBJECT', properties: { index: { type: 'INTEGER' }, tags: { type: 'ARRAY', items: { type: 'STRING' } } }, required: ['index', 'tags'] } } } });
        const text = (d.candidates?.[0]?.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join('');
        let list; try { list = JSON.parse(text); } catch { throw new Error('AI 답을 읽지 못했어요. 다시 해 주세요.'); }
        const got = part.map(() => []);
        if (Array.isArray(list)) list.forEach(x => { if (got[x?.index] && Array.isArray(x.tags)) got[x.index] = parseTags(x.tags.join(',')).map(t => t.slice(0, 20)).slice(0, 5); });
        out.push(...got); onProgress?.(out.length);
      } catch (error) { return { tags: out, error }; }
    }
    return { tags: out };
  },
};
export const ai = gemini;
