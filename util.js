export const UNSORTED = '미분류';
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
export const parseTags = s => [...new Set(String(s).split(/[,#\n]/).map(t => t.trim()).filter(t => t && t !== UNSORTED))];
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const store = {
  get(k) { try { return JSON.parse(localStorage.getItem('cr.' + k)); } catch { return null; } },
  set(k, v) { try { v == null ? localStorage.removeItem('cr.' + k) : localStorage.setItem('cr.' + k, JSON.stringify(v)); } catch {} },
};
// 동시에 n개씩 처리. 결과는 {ok} 또는 {err}
export async function pool(items, n, fn) {
  const out = Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; try { out[k] = { ok: await fn(items[k], k) }; } catch (err) { out[k] = { err }; } }
  }));
  return out;
}
// 응답이 없으면 기다리지 않고 끊는 fetch
export async function fetchT(url, opt = {}, ms = 45000) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try { // 본문까지 받아야 끝난 것으로 본다
    const r = await fetch(url, { ...opt, signal: c.signal }), b = await r.arrayBuffer();
    return new Response(b.byteLength ? b : null, { status: r.status, headers: r.headers });
  }
  catch (e) { throw Object.assign(new Error(c.signal.aborted ? '응답이 없어요. 인터넷 상태를 확인하고 다시 해 주세요.' : '인터넷 연결을 확인해 주세요.'), { timeout: c.signal.aborted }); }
  finally { clearTimeout(t); }
}
