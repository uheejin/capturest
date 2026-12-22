// 중복 사진 찾기. 사진을 24x24 흑백으로 줄여 기기 안에서만 비교한다(밖으로 보내지 않음).
import { pool } from './util.js';
import * as drive from './drive.js';
const N = 24;
async function signature(blob) {
  const u = URL.createObjectURL(blob), im = new Image();
  try {
    await new Promise((ok, no) => { im.onload = ok; im.onerror = no; im.src = u; });
    const draw = (from, s) => { const c = document.createElement('canvas'); c.width = c.height = s; const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(from, 0, 0, s, s); return c; };
    const d = draw(draw(im, N * 4), N).getContext('2d').getImageData(0, 0, N, N).data, v = [Math.round(im.naturalWidth / im.naturalHeight * 1000)];
    for (let i = 0; i < d.length; i += 4) v.push(Math.round(d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11));
    return v; // [비율, 밝기 576개]
  } finally { URL.revokeObjectURL(u); }
}
// 0 다름, 1 비슷함, 2 같은 사진
function compare(a, b) {
  if (Math.abs(a[0] - b[0]) > a[0] * .02) return 0; let sum = 0, max = 0;
  for (let i = 1; i < a.length; i++) { const d = Math.abs(a[i] - b[i]); sum += d; if (d > max) max = d; if (max > 40 || sum > 3 * N * N) return 0; }
  return sum <= 1.2 * N * N && max <= 14 ? 2 : 1;
}
// items: [{ photo, group, at, info }]. 같은 group 안에서만 비교해 묶음 배열을 돌려준다. 첫 항목이 남길 사진
export async function findDuplicates(items, onProgress) {
  const sigs = await drive.loadSigs(); let n = 0, fresh = 0;
  const bad = (await pool(items, 5, async x => {
    if (!sigs[x.photo]) { sigs[x.photo] = await signature(await drive.imageBlob(x.photo)); if (++fresh % 100 === 0) await drive.saveSigs(sigs); }
    if (++n % 5 === 0 || n === items.length) onProgress(n);
  })).filter(r => r.err).length;
  const live = new Set(items.map(x => x.photo)); for (const k in sigs) if (!live.has(k)) delete sigs[k]; await drive.saveSigs(sigs);
  const out = [];
  for (const group of new Set(items.map(x => x.group))) {
    // 정보가 많은 것, 그다음 먼저 올린 것을 남길 사진으로
    const list = items.filter(x => x.group === group && sigs[x.photo]).sort((a, b) => b.info - a.info || (a.at < b.at ? -1 : 1)), used = new Set();
    for (const [i, a] of list.entries()) {
      if (used.has(a)) continue; const same = [];
      for (let j = i + 1; j < list.length; j++) { const b = list[j]; if (used.has(b)) continue; const c = compare(sigs[a.photo], sigs[b.photo]); if (c) { used.add(b); same.push({ ...b, same: c === 2 }); } }
      if (same.length) out.push([a, ...same]);
      if (i % 50 === 0) await new Promise(r => setTimeout(r));
    }
  }
  return { groups: out, bad };
}
