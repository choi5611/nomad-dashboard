import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from 'sonner'
import { reloadOnceOnChunkError, watchForNewVersion } from './appUpdate'

vi.mock('sonner', () => ({ toast: vi.fn() }))

let cleanup: () => void

beforeEach(() => {
  sessionStorage.clear()
  vi.mocked(toast).mockClear()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('reloadOnceOnChunkError', () => {
  const chunkError = () => window.dispatchEvent(new Event('vite:preloadError', { cancelable: true }))

  it('청크 로드가 실패하면 새로고침한다', () => {
    const reload = vi.fn()
    cleanup = reloadOnceOnChunkError(reload)
    chunkError()
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('새로고침한 뒤 10초 안에 또 실패하면 다시 새로고침하지 않는다 (무한 새로고침 방지)', () => {
    vi.useFakeTimers({ now: 1_000_000 })
    const reload = vi.fn()
    cleanup = reloadOnceOnChunkError(reload)
    chunkError()
    vi.setSystemTime(1_000_000 + 9_999)
    chunkError() // 새로고침된 새 페이지를 흉내: 기록은 sessionStorage에 남아 있음
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('10초가 지난 뒤 실패(다음 배포)는 다시 새로고침한다', () => {
    vi.useFakeTimers({ now: 1_000_000 })
    const reload = vi.fn()
    cleanup = reloadOnceOnChunkError(reload)
    chunkError()
    vi.setSystemTime(1_000_000 + 10_000)
    chunkError()
    expect(reload).toHaveBeenCalledTimes(2)
  })
})

describe('watchForNewVersion', () => {
  const ENTRY = '/assets/index-OLD123.js'
  const html = (entry: string) => `<!doctype html><script type="module" crossorigin src="${entry}"></script>`
  const backToTab = () => document.dispatchEvent(new Event('visibilitychange'))
  // 확인은 비동기라 fetch·text가 끝날 때까지 기다린다
  const settle = () => new Promise((r) => setTimeout(r, 0))

  function serve(body: string | Error, ok = true) {
    const fetchMock = vi.fn(async () => {
      if (body instanceof Error) throw body
      return { ok, text: async () => body } as Response
    })
    vi.stubGlobal('fetch', fetchMock)
    return fetchMock
  }

  beforeEach(() => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  })

  it('index.html이 지금과 같은 진입 파일을 가리키면 안내하지 않는다', async () => {
    const fetchMock = serve(html(ENTRY))
    cleanup = watchForNewVersion(ENTRY)
    backToTab()
    await settle()
    expect(fetchMock).toHaveBeenCalledWith('/', { cache: 'no-store' })
    expect(toast).not.toHaveBeenCalled()
  })

  it('새 배포로 진입 파일이 바뀌었으면 새로고침 안내를 한 번만 띄운다', async () => {
    const fetchMock = serve(html('/assets/index-NEW456.js'))
    cleanup = watchForNewVersion(ENTRY)
    backToTab()
    await settle()
    expect(toast).toHaveBeenCalledTimes(1)
    expect(toast).toHaveBeenCalledWith(
      '새 버전이 있어요',
      expect.objectContaining({ action: expect.objectContaining({ label: '새로고침' }) }),
    )
    backToTab() // 이미 알렸으면 더 확인하지 않음
    await settle()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(toast).toHaveBeenCalledTimes(1)
  })

  it('오프라인·서버 오류면 안내하지 않고, 다음에 다시 확인한다', async () => {
    serve(new TypeError('Failed to fetch'))
    cleanup = watchForNewVersion(ENTRY)
    backToTab()
    await settle()
    expect(toast).not.toHaveBeenCalled()

    serve('<h1>error</h1>', false) // 500 페이지에는 진입 파일이 없지만 새 버전으로 보면 안 됨
    backToTab()
    await settle()
    expect(toast).not.toHaveBeenCalled()

    serve(html('/assets/index-NEW456.js'))
    backToTab()
    await settle()
    expect(toast).toHaveBeenCalledTimes(1)
  })

  it('탭이 가려질 때는 확인하지 않는다', async () => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    const fetchMock = serve(html('/assets/index-NEW456.js'))
    cleanup = watchForNewVersion(ENTRY)
    backToTab()
    await settle()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
