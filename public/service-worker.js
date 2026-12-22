// Nomad Dashboard Service Worker
// v3: 응답을 더 저장하지 않음. v2까지 배포마다 쌓인 옛 JS·텍스처 캐시는 activate에서 지운다
// 앱은 오프라인에서 어차피 못 쓰고(데이터가 전부 Supabase), 빌드 파일은 vercel.json이 HTTP 캐시로 1년 둔다
const CACHE_NAME = 'nomad-dashboard-v3'
const OFFLINE_URL = '/offline.html'

// 설치: 오프라인 안내 페이지 하나만 저장
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.add(OFFLINE_URL)))

  // 새 서비스 워커를 즉시 활성화
  self.skipWaiting()
})

// 활성화: 이 버전이 아닌 캐시를 모두 지우고 열려 있는 탭을 바로 넘겨받음
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((name) => name !== CACHE_NAME).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  )
})

// 페이지 이동만 처리: 네트워크가 안 되면 오프라인 안내. 나머지 요청은 가로채지 않음 (브라우저 기본 처리)
self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') return

  event.respondWith(fetch(event.request).catch(() => caches.match(OFFLINE_URL)))
})
