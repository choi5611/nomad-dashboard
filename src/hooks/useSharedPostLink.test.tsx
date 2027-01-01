import { renderHook, render, screen, fireEvent, act } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { User } from '@supabase/supabase-js'
import { toast } from 'sonner'
import { useStore, type City } from '@/store/useStore'
import { useAuth } from '@/store/useAuth'
import LoginModal from '@/components/auth/LoginModal'
import { useInitialLocation } from './useInitialLocation'
import { useSharedPostLink } from './useSharedPostLink'

type Result = { data: unknown; error: unknown }
const h = vi.hoisted(() => ({
  // posts 조회 응답 (테스트가 늦추거나 실패시킬 수 있게)
  postResult: (): Promise<Result> => Promise.resolve({ data: null, error: null }),
  // refresh_my_country 응답 (접속 국가)
  rpcResult: (): Promise<Result> => Promise.resolve({ data: 'JP', error: null }),
  queries: [] as { table: string; columns: string; eq: unknown[] }[],
}))

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) => ({
      select: (columns: string) => ({
        eq: (...eq: unknown[]) => {
          h.queries.push({ table, columns, eq })
          return { maybeSingle: () => h.postResult() }
        },
      }),
    }),
    rpc: () => h.rpcResult(),
    auth: { signInWithOAuth: vi.fn(async () => ({ error: null })) },
  },
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const POST_ID = '0b9a3e1c-5d2f-4a6b-8c7d-9e0f1a2b3c4d'
const city = (name: string, countryCode: string): City => ({ name, lat: 0, lng: 0, timezone: 'UTC', countryCode, currencyCode: 'USD' })
const SEOUL = city('Seoul', 'KR')
const TOKYO = city('Tokyo', 'JP')
const BANGKOK = city('Bangkok', 'TH')
const CITIES = [SEOUL, TOKYO, BANGKOK]
const LOGIN_KEY = 'nomad_shared_post'

// 응답을 테스트가 정한 때에 돌려준다
function defer(set: (fn: () => Promise<Result>) => void) {
  let resolve!: (r: Result) => void
  set(() => new Promise((r) => { resolve = r }))
  return { respond: (data: unknown, error: unknown = null) => act(async () => resolve({ data, error })) }
}
const deferPost = () => defer((fn) => { h.postResult = fn })
const deferRpc = () => defer((fn) => { h.rpcResult = fn })
const postIn = (cityId: string) => () => Promise.resolve({ data: { id: POST_ID, city_id: cityId }, error: null })

// 앱처럼 링크 → 첫 진입 자동 위치 순서로 (App.tsx)
const useBoth = (user: { id: string } | null) => useInitialLocation(user, useSharedPostLink())
const open = (url: string) => window.history.replaceState(null, '', url)
const here = () => window.location.pathname + window.location.search + window.location.hash
const selected = () => useStore.getState().selectedCity?.name
const target = () => useStore.getState().navigationTarget
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)) })
const loadCities = () => act(() => useStore.setState({ cities: CITIES }))

beforeEach(() => {
  vi.clearAllMocks()
  sessionStorage.clear()
  h.queries = []
  h.postResult = postIn('bangkok')
  h.rpcResult = () => Promise.resolve({ data: 'JP', error: null })
  vi.spyOn(navigator, 'language', 'get').mockReturnValue('ja-JP') // 링크가 없으면 첫 화면은 도쿄
  useStore.setState({ cities: [], selectedCity: SEOUL, isSidebarOpen: false, zoomToSelected: false, navigationTarget: null })
  useAuth.setState({ user: null, profile: null, loading: false, fetchProfile: vi.fn(async () => {}) })
})
afterEach(() => {
  open('/')
  vi.restoreAllMocks()
})

describe('useSharedPostLink (D-52)', () => {
  it('되어야 함: ?post=<uuid>면 id·city_id만 읽어 글의 도시를 고르고 피드를 열어 알림 이동과 같은 대상으로 강조', async () => {
    open(`/?post=${POST_ID}`)
    renderHook(() => useBoth(null))
    loadCities()
    await flush()

    expect(h.queries).toEqual([{ table: 'posts', columns: 'id, city_id', eq: ['id', POST_ID] }])
    expect(selected()).toBe('Bangkok')
    expect(target()).toEqual({ postId: POST_ID })
    expect(useStore.getState().isSidebarOpen).toBe(true)
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('엣지: 글이 첫 화면 도시(서울)에 있어도 닫혀 있던 피드를 열고 강조', async () => {
    h.postResult = postIn('seoul')
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('ko-KR')
    open(`/?post=${POST_ID}`)
    renderHook(() => useBoth(null))
    loadCities()
    await flush()

    expect(selected()).toBe('Seoul')
    expect(useStore.getState().isSidebarOpen).toBe(true)
    expect(target()).toEqual({ postId: POST_ID })
  })

  it('엣지: 글의 도시가 목록에 없어도 피드는 열고 대상은 정함 (지금 도시 그대로)', async () => {
    h.postResult = postIn('atlantis')
    open(`/?post=${POST_ID}`)
    renderHook(() => useBoth(null))
    loadCities()
    await flush()

    expect(selected()).toBe('Seoul')
    expect(useStore.getState().isSidebarOpen).toBe(true)
    expect(target()).toEqual({ postId: POST_ID })
  })

  it('되어야 함: 처리 뒤 주소에서 post만 지우고 다른 쿼리·해시는 그대로 (history.replaceState)', async () => {
    open(`/?ref=kakao&post=${POST_ID}&lang=ko#top`)
    const replace = vi.spyOn(window.history, 'replaceState')
    renderHook(() => useBoth(null))
    loadCities()
    await flush()

    expect(here()).toBe('/?ref=kakao&lang=ko#top')
    expect(replace).toHaveBeenCalled()
    expect(target()).toEqual({ postId: POST_ID })
  })

  it('되어야 함: 글이 도시 목록보다 먼저 와도 목록이 온 뒤 연다', async () => {
    open(`/?post=${POST_ID}`)
    renderHook(() => useBoth(null))
    await flush()
    expect(target()).toBeNull()

    loadCities()
    expect(selected()).toBe('Bangkok')
    expect(target()).toEqual({ postId: POST_ID })
  })

  it('경쟁: 로그인 여부를 알기 전에는 열지 않는다 (피드가 계정이 정해질 때 위에 붙인 글을 내리지 않게)', async () => {
    open(`/?post=${POST_ID}`)
    useAuth.setState({ loading: true })
    useStore.setState({ cities: CITIES })
    renderHook(() => useBoth(null))
    await flush()
    expect(target()).toBeNull()

    act(() => useAuth.setState({ user: { id: 'u1' } as User, loading: false }))
    expect(target()).toEqual({ postId: POST_ID })
  })

  it('경쟁 (회귀): 링크 도시를 연 뒤 접속 국가(자동 위치)가 늦게 와도 링크 도시를 덮어쓰지 않는다', async () => {
    open(`/?post=${POST_ID}`)
    useAuth.setState({ user: { id: 'u1' } as User })
    const country = deferRpc()
    useStore.setState({ cities: CITIES })
    renderHook(() => useBoth({ id: 'u1' }))
    await flush()
    expect(selected()).toBe('Bangkok')

    await country.respond('JP')
    expect(selected()).toBe('Bangkok')
    expect(target()).toEqual({ postId: POST_ID })
  })

  it('경쟁: 자동 위치가 먼저 끝나도 글을 읽는 동안 도시를 바꾸지 않고, 글이 오면 링크 도시', async () => {
    open(`/?post=${POST_ID}`)
    const post = deferPost()
    renderHook(() => useBoth(null))
    loadCities()
    await flush()
    expect(selected()).toBe('Seoul') // ja-JP지만 도쿄로 가지 않음

    await post.respond({ id: POST_ID, city_id: 'bangkok' })
    expect(selected()).toBe('Bangkok')
  })

  it('되어야 함: 연 뒤 도시 목록을 다시 받아도(다시 연결) 또 이동하지 않는다', async () => {
    open(`/?post=${POST_ID}`)
    renderHook(() => useBoth(null))
    loadCities()
    await flush()
    act(() => useStore.setState({ navigationTarget: null, selectedCity: SEOUL })) // 강조가 끝나고 다른 도시로

    act(() => useStore.setState({ cities: [...CITIES] }))
    expect(target()).toBeNull()
    expect(selected()).toBe('Seoul')
  })

  it('막혀야 함: 글이 없거나 볼 수 없으면 "삭제되었거나 볼 수 없는 글이에요", 평소 첫 화면대로', async () => {
    open(`/?post=${POST_ID}`)
    h.postResult = () => Promise.resolve({ data: null, error: null })
    renderHook(() => useBoth(null))
    loadCities()
    await flush()

    expect(toast.error).toHaveBeenCalledWith('삭제되었거나 볼 수 없는 글이에요')
    expect(target()).toBeNull()
    expect(selected()).toBe('Tokyo')
    expect(here()).toBe('/')
  })

  it('막혀야 함: 조회 오류면 "글을 불러오지 못했어요", 평소 첫 화면대로', async () => {
    open(`/?post=${POST_ID}`)
    h.postResult = () => Promise.resolve({ data: null, error: { message: 'network' } })
    renderHook(() => useBoth(null))
    loadCities()
    await flush()

    expect(toast.error).toHaveBeenCalledWith('글을 불러오지 못했어요')
    expect(target()).toBeNull()
    expect(selected()).toBe('Tokyo')
  })

  it.each([
    ['abc'],
    [`${POST_ID}x`],
    [POST_ID.replace(/-/g, '')],
    ["' or 1=1 --"],
    [''],
  ])('막혀야 함: uuid가 아니면(%j) 조회하지 않고 평소 첫 화면대로 (주소의 post는 지움)', async (bad) => {
    open(`/?post=${encodeURIComponent(bad)}&ref=x`)
    renderHook(() => useBoth(null))
    loadCities()
    await flush()

    expect(h.queries).toEqual([])
    expect(toast.error).not.toHaveBeenCalled()
    expect(target()).toBeNull()
    expect(selected()).toBe('Tokyo')
    expect(here()).toBe('/?ref=x')
  })

  it('되어야 함: 링크가 없으면 조회도, 주소 변경도 없이 평소대로', async () => {
    open('/?ref=x#h')
    const replace = vi.spyOn(window.history, 'replaceState')
    renderHook(() => useBoth(null))
    loadCities()
    await flush()

    expect(h.queries).toEqual([])
    expect(replace).not.toHaveBeenCalled()
    expect(selected()).toBe('Tokyo')
  })

  describe('소셜 로그인으로 다른 사이트를 다녀와도 같은 글 (쿼리가 사라짐)', () => {
    const clickGoogle = () => {
      const modal = render(<LoginModal isOpen onClose={() => {}} />)
      fireEvent.click(screen.getByRole('button', { name: /Google로 시작하기/ }))
      modal.unmount()
    }

    it('되어야 함: 연 글에서 로그인 → 돌아오면(주소엔 토큰만) 같은 글을 다시 열고, 그 뒤 새로고침하면 안 연다', async () => {
      open(`/?post=${POST_ID}`)
      const first = renderHook(() => useBoth(null))
      loadCities()
      await flush()
      expect(target()).toEqual({ postId: POST_ID })

      clickGoogle()
      expect(sessionStorage.getItem(LOGIN_KEY)).toBe(POST_ID)

      // 돌아옴: 새 페이지(도시·선택 초기화), 주소엔 post 없이 로그인 결과만
      first.unmount()
      useStore.setState({ cities: [], selectedCity: SEOUL, navigationTarget: null, isSidebarOpen: false })
      open('/#access_token=t&refresh_token=r')
      h.queries = []
      useAuth.setState({ user: { id: 'u1' } as User })
      const country = deferRpc()
      const back = renderHook(() => useBoth({ id: 'u1' }))
      loadCities()
      await flush()
      await country.respond('JP')

      expect(h.queries).toEqual([{ table: 'posts', columns: 'id, city_id', eq: ['id', POST_ID] }])
      expect(selected()).toBe('Bangkok')
      expect(target()).toEqual({ postId: POST_ID })
      expect(sessionStorage.getItem(LOGIN_KEY)).toBeNull()
      expect(here()).toBe('/#access_token=t&refresh_token=r') // 로그인 결과는 건드리지 않음

      // 새로고침
      back.unmount()
      useStore.setState({ navigationTarget: null })
      h.queries = []
      renderHook(() => useBoth({ id: 'u1' }))
      await flush()
      expect(h.queries).toEqual([])
      expect(target()).toBeNull()
    })

    it('되어야 함: 글을 읽는 중에 로그인해도 그 글을 적어 둔다', async () => {
      open(`/?post=${POST_ID}`)
      deferPost()
      renderHook(() => useBoth(null))
      await flush()

      clickGoogle()
      expect(sessionStorage.getItem(LOGIN_KEY)).toBe(POST_ID)
    })

    it('막혀야 함: 링크 없이 들어왔거나 글을 못 열었으면 로그인해도 아무것도 적지 않는다', async () => {
      open('/')
      const plain = renderHook(() => useBoth(null))
      await flush()
      clickGoogle()
      expect(sessionStorage.getItem(LOGIN_KEY)).toBeNull()
      plain.unmount()

      open(`/?post=${POST_ID}`)
      h.postResult = () => Promise.resolve({ data: null, error: null })
      renderHook(() => useBoth(null))
      await flush()
      clickGoogle()
      expect(sessionStorage.getItem(LOGIN_KEY)).toBeNull()
    })

    it('막혀야 함: 세션에 남은 값이 uuid가 아니면 조회하지 않고 지운다', async () => {
      sessionStorage.setItem(LOGIN_KEY, 'not-a-uuid')
      renderHook(() => useBoth(null))
      await flush()
      expect(h.queries).toEqual([])
      expect(sessionStorage.getItem(LOGIN_KEY)).toBeNull()
    })
  })
})
