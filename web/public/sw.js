/* 화면 파일만 보관해, 서버가 꺼져 있어도 앱이 열리고 기기에 있는 그림을 볼 수 있게 한다. 시세와 자료는 보관하지 않는다. */
const C = 'fibo-shell-2';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((k) => Promise.all(k.filter((x) => x.startsWith('fibo-shell-') && x !== C).map((x) => caches.delete(x))))
      .then(() => self.clients.claim()),
  ),
);
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (
    e.request.method !== 'GET' ||
    u.origin !== location.origin ||
    u.pathname.startsWith('/api/') ||
    u.pathname === '/ws'
  )
    return;
  const keep = (r) => {
    if (r.ok) {
      const c = r.clone();
      e.waitUntil(caches.open(C).then((x) => x.put(e.request, c)));
    }
    return r;
  };
  if (u.pathname.startsWith('/assets/'))
    e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request).then(keep)));
  else
    e.respondWith(
      fetch(e.request)
        .then(keep)
        .catch(() => caches.match(e.request).then((r) => r || caches.match('/'))),
    );
});
