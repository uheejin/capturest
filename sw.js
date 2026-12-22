// 앱 화면 파일만 보관한다. 인터넷이 되면 항상 새 파일을 먼저 쓴다.
const C = 'cr-app', F = ['./', 'style.css', 'app.js', 'drive.js', 'ai.js', 'util.js', 'extras.js', 'dup.js', 'kakao.js', 'kr.js', 'config.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(C).then(c => c.addAll(F.map(f => new Request(f, { cache: 'reload' }))))); });
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  // no-cache: 브라우저가 10분쯤 들고 있는 옛 파일 대신 서버에 새 파일이 있는지 매번 확인한다
  e.respondWith(fetch(e.request.url, { cache: 'no-cache' }).then(r => { if (!r.ok) return r;
    const k = r.clone(); e.waitUntil(caches.open(C).then(c => c.put(u.pathname, k)));
    const h = new Headers(r.headers); h.set('Cache-Control', 'no-store'); // 메모리에 남은 옛 파일을 다시 쓰지 않게
    return new Response(r.body, { status: r.status, headers: h }); })
    .catch(async () => (await caches.match(e.request, { ignoreSearch: true })) || Response.error()));
});
