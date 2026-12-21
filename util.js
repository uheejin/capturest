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
