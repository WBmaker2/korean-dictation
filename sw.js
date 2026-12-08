// 앱 셸을 캐시해서 오프라인에서도 실행되게 한다.
// 파일 구성이 바뀌면 CACHE_VERSION을 올린다(이전 캐시는 활성화 때 지워진다).

const CACHE_VERSION = 'korean-dictation-v2';

const APP_SHELL = [
  './',
  './index.html',
  './styles.css',
  './manifest.webmanifest',
  './js/app.js',
  './js/diff.js',
  './js/data.js',
  './js/i18n.js',
  './js/learning.js',
  './js/storage.js',
  './js/tts.js',
  './js/ui.js',
  './data/sentences.json',
  './data/words.json',
  './data/updatelog.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then((cache) => cache.addAll(APP_SHELL)),
  );
});

// 새 버전은 페이지가 "새로고침"을 눌러 SKIP_WAITING을 보낼 때까지 기다린다.
self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key !== CACHE_VERSION).map((key) => caches.delete(key)),
      ))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // 화면 이동은 네트워크 우선, 오프라인이면 캐시된 index.html로.
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => caches.match('./index.html')));
    return;
  }

  // 나머지는 캐시 우선(stale-while-revalidate): 빠르게 보여 주고 다음 방문 때 갱신.
  event.respondWith(
    caches.match(request).then((cached) => {
      const network = fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached);
      return cached ?? network;
    }),
  );
});

