// 구글드라이브 연결과 저장. 권한은 "이 앱이 만든 파일만"(drive.file).
import { CLIENT_ID } from './config.js';
import { store, sleep, parseTags, pool, fetchT } from './util.js';

const API = 'https://www.googleapis.com/drive/v3/files';
const UP = 'https://www.googleapis.com/upload/drive/v3/files';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const FOLDER = '캡처레스트', INDEX = 'tags.json', FOLDER_TYPE = 'application/vnd.google-apps.folder';
export class AuthError extends Error {}

/* ---- 로그인 ---- */
export const homeUrl = () => location.origin + location.pathname.replace(/index\.html$/, '');
export const connected = (minLeft = 0) => { const t = store.get('token'); return !!t && t.exp - Date.now() > minLeft * 60000; };
export function login() {
  const state = crypto.randomUUID(); store.set('state', state);
  const q = new URLSearchParams({ client_id: CLIENT_ID, redirect_uri: homeUrl(), response_type: 'token', scope: SCOPE, state });
  const hint = store.get('email'); if (hint) q.set('login_hint', hint);
  location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + q);
}
// 구글에서 돌아왔을 때 주소의 토큰을 받고 바로 지운다. 문제가 있으면 안내 문구를 돌려준다.
export function finishLogin() {
  const h = new URLSearchParams(location.hash.slice(1));
  if (!h.has('access_token') && !h.has('error')) return '';
  history.replaceState(null, '', homeUrl());
  const state = store.get('state'); store.set('state', null);
  if (!state || h.get('state') !== state) return '연결을 확인하지 못했어요. 다시 눌러 주세요.';
  if (h.has('error')) return '드라이브 연결이 취소됐어요.';
  if (!(h.get('scope') || '').split(' ').includes(SCOPE)) return '드라이브 권한을 허용해야 쓸 수 있어요.';
  store.set('token', { t: h.get('access_token'), exp: Date.now() + (+h.get('expires_in') - 60) * 1000 });
  return '';
}
export function forget() { ['token', 'email', 'ids', 'pins', 'lists'].forEach(k => store.set(k, null)); }

/* ---- 요청 ---- */
async function req(url, opt = {}, okStatus = []) {
  for (let n = 0; ; n++) {
    if (!connected()) throw new AuthError('드라이브에 다시 연결해 주세요.');
    let r;
    try { r = await fetchT(url, { ...opt, headers: { ...opt.headers, Authorization: 'Bearer ' + store.get('token').t } }); }
    catch (e) { if (n < (e.timeout ? 1 : 3)) { await sleep(500 * 2 ** n); continue; } throw e; }
    if (r.ok || okStatus.includes(r.status)) return r;
    if (r.status === 401) { store.set('token', null); throw new AuthError('드라이브에 다시 연결해 주세요.'); }
    const body = await r.text();
    if ((r.status === 429 || r.status >= 500 || /rateLimitExceeded/i.test(body)) && n < 4) { await sleep(700 * 2 ** n + Math.random() * 300); continue; }
    if (/storageQuotaExceeded/.test(body)) throw new Error('구글드라이브 용량이 가득 찼어요.');
    if (/accessNotConfigured|SERVICE_DISABLED/.test(body)) throw new Error('구글 클라우드에서 Drive API를 켜 주세요.');
    const e = new Error('드라이브 요청이 실패했어요. (' + r.status + ')'); e.status = r.status; throw e;
  }
}
const json = async (...a) => (await req(...a)).json();
const jsonBody = (method, o) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(o) });
function multipart(meta, blob, type) {
  const b = 'cr' + crypto.randomUUID();
  return { headers: { 'Content-Type': 'multipart/related; boundary=' + b },
    body: new Blob([`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\nContent-Type: ${type}\r\n\r\n`, blob, `\r\n--${b}--`]) };
}

/* ---- 폴더와 태그 목록 ---- */
let ids = store.get('ids') || {}, orphans = [];
async function locate(key, name, extra, parent) {
  if (ids[key]) {
    const r = await req(`${API}/${ids[key]}?fields=id,trashed,parents`, {}, [404]);
    if (r.ok) { const f = await r.json(); if (!f.trashed && (!parent || f.parents?.includes(parent))) return true; }
    delete ids[key];
  }
  const q = new URLSearchParams({ q: `name='${name}' and trashed=false and ${extra}`, orderBy: 'createdTime', fields: 'files(id)', pageSize: '1' });
  const f = (await json(API + '?' + q)).files[0];
  if (f) { ids[key] = f.id; store.set('ids', ids); }
  return !!f;
}
async function readIndex() {
  const r = await req(`${API}/${ids.index}?alt=media`);
  let d; try { d = JSON.parse(await r.text()); } catch {}
  // 읽지 못한 목록 위에 덮어쓰면 태그를 잃으므로 멈춘다
  if (!d || !Array.isArray(d.pins)) throw new Error('드라이브의 tags.json을 읽을 수 없어요. 파일이 바뀌었는지 확인해 주세요.');
  return d;
}
export const describe = p => (p.tags.map(t => '#' + t).join(' ') + (p.memo ? '\n메모: ' + p.memo : '')).trim();
function fromFile(f) {
  const [first = '', ...rest] = (f.description || '').split('\n'), memoOnly = first.startsWith('메모: ');
  const memo = (memoOnly ? [first, ...rest] : rest).join('\n').replace(/^메모: /, '');
  return { id: f.id, name: f.name, tags: memoOnly ? [] : parseTags(first), memo, at: f.createdTime, w: f.imageMediaMetadata?.width || 3, h: f.imageMediaMetadata?.height || 4 };
}
async function listImages() {
  const all = []; let page = '';
  do {
    const q = new URLSearchParams({ q: `'${ids.folder}' in parents and trashed=false and mimeType contains 'image/'`, pageSize: '1000',
      fields: 'nextPageToken,files(id,name,description,createdTime,imageMediaMetadata(width,height))' });
    if (page) q.set('pageToken', page);
    const d = await json(API + '?' + q); all.push(...d.files); page = d.nextPageToken;
  } while (page);
  return all;
}
const newest = l => l.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
export async function load() {
  if (!store.get('email')) json('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)').then(d => store.set('email', d.user.emailAddress)).catch(() => {});
  if (!await locate('folder', FOLDER, `mimeType='${FOLDER_TYPE}'`)) {
    ids = { folder: (await json(API + '?fields=id', jsonBody('POST', { name: FOLDER, mimeType: FOLDER_TYPE }))).id }; store.set('ids', ids);
  }
  if (!await locate('index', INDEX, `'${ids.folder}' in parents`, ids.folder)) {
    const m = multipart({ name: INDEX, parents: [ids.folder], mimeType: 'application/json' }, '{"version":1,"pins":[]}', 'application/json');
    ids.index = (await json(UP + '?uploadType=multipart&fields=id', { method: 'POST', ...m })).id; store.set('ids', ids);
  }
  const [idx, files] = await Promise.all([readIndex(), listImages()]);
  const known = new Set(idx.pins.map(p => p.id)), alive = new Set(files.map(f => f.id));
  orphans = files.filter(f => !known.has(f.id)).map(fromFile); // 업로드 도중 끊긴 사진은 설명 칸으로 복구
  const recent = Date.now() - 600000; // 방금 올린 사진은 드라이브 목록에 늦게 나타날 수 있다
  return newest([...idx.pins.filter(p => alive.has(p.id) || Date.parse(p.at) > recent), ...orphans]);
}
// 항상 드라이브의 최신 목록을 읽어 그 위에 바꾼 것만 적용한다(다른 기기의 변경 보존)
let chain = Promise.resolve();
export function change(fn) {
  const job = chain.then(async () => {
    const d = await readIndex(), map = new Map(d.pins.map(p => [p.id, p]));
    orphans.forEach(o => map.has(o.id) || map.set(o.id, o));
    fn(map);
    await req(`${UP}/${ids.index}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ version: 1, pins: [...map.values()] }, null, 1) });
    orphans = [];
  });
  chain = job.catch(() => {}); return job;
}
/* ---- 맛집·위시: 하위 폴더에 lists.json과 사진을 따로 둔다 ---- */
const SUB = '맛집·위시', LISTS = 'lists.json';
const findSub = () => locate('sub', SUB, `mimeType='${FOLDER_TYPE}' and '${ids.folder}' in parents`, ids.folder);
const findLists = () => locate('lists', LISTS, `'${ids.sub}' in parents`, ids.sub);
async function readLists() {
  const r = await req(`${API}/${ids.lists}?alt=media`);
  let d; try { d = JSON.parse(await r.text()); } catch {}
  if (!d || !Array.isArray(d.places) || !Array.isArray(d.wishes)) throw new Error('드라이브의 lists.json을 읽을 수 없어요. 파일이 바뀌었는지 확인해 주세요.');
  return d;
}
async function ensureSub() {
  if (await findSub()) return;
  ids.sub = (await json(API + '?fields=id', jsonBody('POST', { name: SUB, mimeType: FOLDER_TYPE, parents: [ids.folder] }))).id; store.set('ids', ids);
}
export const loadLists = async () => (await findSub() && await findLists() ? readLists() : { places: [], wishes: [] });
let listChain = Promise.resolve();
const inLine = fn => { const job = listChain.then(fn); listChain = job.catch(() => {}); return job; };
// change()처럼 드라이브의 최신 목록에 바꾼 것만 적용하고, 저장된 목록을 돌려준다
// 위치는 앱을 열 때 확인해 두고, 저장할 때는 읽기와 쓰기 두 번만 다녀온다. 기다리는 동안 쌓인 변경은 한 번에 저장한다
let waiting = [];
export const changeLists = fn => new Promise((ok, no) => { waiting.push({ fn, ok, no }); inLine(flush); });
async function flush() {
  const q = waiting; waiting = []; if (!q.length) return;
  try {
    let d = null;
    if (ids.lists) { try { d = await readLists(); } catch (e) { if (e.status !== 404) throw e; delete ids.lists; } }
    if (!d) { await ensureSub(); d = await findLists() ? await readLists() : { version: 1, places: [], wishes: [] }; }
    q.forEach(x => x.fn(d)); const text = JSON.stringify(d, null, 1);
    if (ids.lists) await req(`${UP}/${ids.lists}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: text });
    else { ids.lists = (await json(UP + '?uploadType=multipart&fields=id', { method: 'POST', ...multipart({ name: LISTS, parents: [ids.sub], mimeType: 'application/json' }, text, 'application/json') })).id; store.set('ids', ids); }
    q.forEach(x => x.ok(structuredClone(d)));
  } catch (e) { q.forEach(x => x.no(e)); }
}
// 폴더는 한 번만 준비하고 사진은 여러 장을 함께 올린다
let subReady = null;
const sub = () => (subReady ||= inLine(ensureSub).catch(e => { subReady = null; throw e; }));
export async function uploadPhoto(id, blob, name) {
  await sub();
  try { await req(UP + '?uploadType=multipart&fields=id', { method: 'POST', ...multipart({ id, name: name + '.jpg', parents: [ids.sub], mimeType: 'image/jpeg' }, blob, 'image/jpeg') }, [409]); }
  catch (e) { if (e.status === 404) subReady = null; throw e; } // 폴더가 지워졌으면 다음에 다시 만든다
}

/* ---- 사진 ---- */
export const newIds = async n => (await json(`${API}/generateIds?count=${n}&type=files`)).ids;
export async function uploadImage(p, blob) {
  // id를 미리 받아 두면 재시도해도 같은 사진이 두 번 올라가지 않는다(409 = 이미 올라감)
  await req(UP + '?uploadType=multipart&fields=id', { method: 'POST', ...multipart({ id: p.id, name: p.name, parents: [ids.folder], description: describe(p), mimeType: 'image/jpeg' }, blob, 'image/jpeg') }, [409]);
}
export const syncDescriptions = async pins => (await pool(pins, 4, p => req(`${API}/${p.id}?fields=id`, jsonBody('PATCH', { description: describe(p) }), [404]))).filter(r => r.err).length;
export const removeImage = id => req(`${API}/${id}`, { method: 'DELETE' }, [404]);

const cacheKey = id => new URL('__img/' + id, homeUrl()).href;
const openCache = () => ('caches' in self ? caches.open('cr-img').catch(() => null) : Promise.resolve(null));
export async function cacheImage(id, blob) { const c = await openCache(); await c?.put(cacheKey(id), new Response(blob, { headers: { 'Content-Type': 'image/jpeg' } })).catch(() => {}); }
export async function uncacheImage(id) { (await openCache())?.delete(cacheKey(id)); }
export async function imageBlob(id) {
  const hit = await (await openCache())?.match(cacheKey(id)); if (hit) return hit.blob();
  const b = await (await req(`${API}/${id}?alt=media`)).blob(); cacheImage(id, b); return b;
}
// 중복 찾기용 사진 요약값(다시 계산하지 않으려고 기기에 보관)
export async function loadSigs() { const r = await (await openCache())?.match(cacheKey('_sigs')); return r ? r.json().catch(() => ({})) : {}; }
export async function saveSigs(o) { await (await openCache())?.put(cacheKey('_sigs'), new Response(JSON.stringify(o))).catch(() => {}); }
export async function clearCache() { if ('caches' in self) await caches.delete('cr-img'); }
