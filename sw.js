// 한소리 × 하루 스튜디오 쇼룸 서비스 워커
// 전략: 캐시 먼저 보여주고, 뒤에서 새 버전으로 갱신 (stale-while-revalidate)
const CACHE = 'hansori-studio-v20261229a';

self.addEventListener('install', (e) => {
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // 같은 사이트 파일만 캐시 (폰트 등 외부 자원은 브라우저 캐시에 맡김)
  if (url.origin !== self.location.origin) return;
  // 배경음악은 캐시하지 않음
  if (url.pathname.endsWith('.mp3')) return;

  e.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(req);
      const network = fetch(req).then((res) => {
        if (res && res.status === 200) cache.put(req, res.clone());
        return res;
      }).catch(() => cached);
      return cached || network;
    })
  );
});
