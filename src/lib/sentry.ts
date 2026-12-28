import type { Breadcrumb, ErrorEvent } from '@sentry/browser'

const dsn: string | undefined = import.meta.env.VITE_SENTRY_DSN

/** 주소의 ?검색어·#로그인 토큰을 떼고 보낸다 (D-70) */
export const stripUrl = (url: string) => url.split(/[?#]/, 1)[0]

export function scrubBreadcrumb(crumb: Breadcrumb): Breadcrumb | null {
  // 콘솔 기록에는 메시지 내용이 찍힐 수 있음
  if (crumb.category === 'console') return null
  const { data } = crumb
  if (data) {
    for (const key of ['url', 'from', 'to']) {
      if (typeof data[key] === 'string') data[key] = stripUrl(data[key])
    }
  }
  return crumb
}

export function scrubEvent(event: ErrorEvent): ErrorEvent {
  if (event.request?.url) event.request.url = stripUrl(event.request.url)
  return event
}

let sentry: Promise<Pick<typeof import('@sentry/browser'), 'captureException'>> | undefined

/**
 * 오류 모니터링. 첫 번들을 키우지 않게 따로 불러온다 (첫 화면 뒤, 또는 첫 오류 때).
 * DSN이 없는 빌드(개발·단위 테스트)와 자동화 브라우저(e2e)에선 켜지 않는다.
 */
export function loadSentry() {
  if (!dsn || navigator.webdriver) return undefined
  // 쓰는 함수만 꺼내야 나머지 SDK가 빌드에서 빠짐
  sentry ??= import('@sentry/browser').then(({ init, browserTracingIntegration, captureException }) => {
    init({
      dsn,
      // Vercel이 빌드 때 넣어 주는 값 (로컬 빌드엔 없음)
      environment: import.meta.env.VITE_VERCEL_ENV ?? import.meta.env.MODE,
      release: import.meta.env.VITE_VERCEL_GIT_COMMIT_SHA,
      integrations: [browserTracingIntegration()],
      tracesSampleRate: import.meta.env.DEV ? 1 : 0.1,
      // IP·헤더·쿠키·요청 본문·주소 쿼리는 보내지 않음
      dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false },
      beforeSend: scrubEvent,
      beforeBreadcrumb: scrubBreadcrumb,
      // 새 배포 직후 옛 청크를 못 받는 오류: appUpdate가 한 번 새로고침해 해결
      ignoreErrors: [
        'Failed to fetch dynamically imported module',
        'Importing a module script failed',
        'error loading dynamically imported module',
      ],
    })
    return { captureException }
  })
  return sentry
}

export function captureError(error: unknown, componentStack?: string | null) {
  void loadSentry()?.then(({ captureException }) =>
    captureException(error, componentStack ? { contexts: { react: { componentStack } } } : undefined),
  )
}
