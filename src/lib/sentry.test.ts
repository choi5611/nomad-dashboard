import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Breadcrumb, ErrorEvent } from '@sentry/browser'
import { scrubBreadcrumb, scrubEvent, stripUrl } from './sentry'

const init = vi.fn()
const captureException = vi.fn()

async function freshModule(dsn: string) {
  vi.resetModules()
  vi.stubEnv('VITE_SENTRY_DSN', dsn)
  vi.doMock('@sentry/browser', () => ({ init, captureException }))
  return import('./sentry')
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.doUnmock('@sentry/browser')
  init.mockClear()
  captureException.mockClear()
  Reflect.deleteProperty(navigator, 'webdriver')
})

describe('stripUrl', () => {
  it.each([
    ['https://nomad.app/?q=서울', 'https://nomad.app/'],
    ['https://nomad.app/#access_token=abc&refresh_token=def', 'https://nomad.app/'],
    ['https://x.supabase.co/rest/v1/posts?select=*&search_blob=ilike.*카페*#top', 'https://x.supabase.co/rest/v1/posts'],
    ['/feed', '/feed'],
    ['', ''],
  ])('%s → %s', (url, expected) => {
    expect(stripUrl(url)).toBe(expected)
  })
})

describe('scrubBreadcrumb', () => {
  it('콘솔 기록은 버린다 (메시지 내용이 찍힐 수 있음)', () => {
    expect(scrubBreadcrumb({ category: 'console', message: '안녕하세요' })).toBeNull()
  })

  it('요청·이동 주소의 쿼리와 # 뒤를 뗀다', () => {
    const fetchCrumb: Breadcrumb = { category: 'fetch', data: { method: 'GET', url: 'https://x.supabase.co/rest/v1/posts?q=비밀', status_code: 200 } }
    expect(scrubBreadcrumb(fetchCrumb)?.data).toEqual({ method: 'GET', url: 'https://x.supabase.co/rest/v1/posts', status_code: 200 })

    const nav: Breadcrumb = { category: 'navigation', data: { from: '/#access_token=abc', to: '/?tag=카페' } }
    expect(scrubBreadcrumb(nav)?.data).toEqual({ from: '/', to: '/' })
  })

  it('data가 없거나 주소가 문자열이 아니면 그대로 둔다', () => {
    expect(scrubBreadcrumb({ category: 'ui.click', message: 'button' })).toEqual({ category: 'ui.click', message: 'button' })
    expect(scrubBreadcrumb({ category: 'xhr', data: { url: 42 } })?.data).toEqual({ url: 42 })
  })
})

describe('scrubEvent', () => {
  it('오류가 난 페이지 주소에서 로그인 토큰을 뗀다', () => {
    const event = { type: undefined, request: { url: 'https://nomad.app/#access_token=abc' } } as ErrorEvent
    expect(scrubEvent(event).request?.url).toBe('https://nomad.app/')
  })

  it('request가 없어도 깨지지 않는다', () => {
    const event = { type: undefined, message: 'x' } as ErrorEvent
    expect(scrubEvent(event)).toEqual({ type: undefined, message: 'x' })
  })
})

describe('loadSentry', () => {
  it('DSN이 없는 빌드에선 SDK를 불러오지 않는다', async () => {
    const m = await freshModule('')
    expect(m.loadSentry()).toBeUndefined()
    m.captureError(new Error('x'))
    expect(init).not.toHaveBeenCalled()
  })

  it('자동화 브라우저(e2e)에선 DSN이 있어도 켜지 않는다', async () => {
    Object.defineProperty(navigator, 'webdriver', { value: true, configurable: true })
    const m = await freshModule('https://k@o1.ingest.de.sentry.io/1')
    expect(m.loadSentry()).toBeUndefined()
    expect(init).not.toHaveBeenCalled()
  })

  it('한 번만 초기화하고, 개인 정보를 보내지 않는 설정으로 켠다', async () => {
    const m = await freshModule('https://k@o1.ingest.de.sentry.io/1')
    await m.loadSentry()
    await m.loadSentry()
    expect(init).toHaveBeenCalledTimes(1)
    expect(init).toHaveBeenCalledWith(
      expect.objectContaining({
        dsn: 'https://k@o1.ingest.de.sentry.io/1',
        dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false },
        beforeSend: m.scrubEvent,
        beforeBreadcrumb: m.scrubBreadcrumb,
      }),
    )
  })

  it('성능 기록은 켜지 않는다 (beforeSend를 안 거쳐 주소의 # 토큰·검색어를 가릴 수 없음, D-70 ②)', async () => {
    const m = await freshModule('https://k@o1.ingest.de.sentry.io/1')
    await m.loadSentry()
    const options = init.mock.calls[0][0]
    expect(options).not.toHaveProperty('tracesSampleRate')
    expect(options).not.toHaveProperty('tracesSampler')
    expect(options).not.toHaveProperty('integrations')
  })

  it('captureError는 컴포넌트 위치를 같이 보낸다 (없으면 생략)', async () => {
    const m = await freshModule('https://k@o1.ingest.de.sentry.io/1')
    const error = new Error('boom')
    m.captureError(error, '\n    at Feed')
    m.captureError(error)
    await m.loadSentry()
    expect(captureException).toHaveBeenNthCalledWith(1, error, { contexts: { react: { componentStack: '\n    at Feed' } } })
    expect(captureException).toHaveBeenNthCalledWith(2, error, undefined)
  })
})
