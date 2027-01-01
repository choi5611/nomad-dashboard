import { renderHook, act, waitFor } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { User } from '@supabase/supabase-js'
import { useStore, type City } from '@/store/useStore'
import { useAuth } from '@/store/useAuth'
import type { Profile } from '@/types/profile'
import { useInitialLocation } from './useInitialLocation'

type RpcResult = { data: unknown; error: unknown }
const h = vi.hoisted(() => ({
  rpcCalls: [] as string[],
  rpcArgs: [] as unknown[],
  // refresh_my_country 응답 (테스트가 늦추거나 실패시킬 수 있게)
  rpcResult: (): Promise<RpcResult> => Promise.resolve({ data: 'JP', error: null }),
  from: vi.fn(),
}))

vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (fn: string, args?: unknown) => {
      h.rpcCalls.push(fn)
      h.rpcArgs.push(args)
      return h.rpcResult()
    },
    // 프로필을 직접 쓰면 안 됨 (나라는 서버만 정함)
    from: (...args: unknown[]) => h.from(...args),
  },
}))

const city = (name: string, countryCode: string): City => ({ name, lat: 0, lng: 0, timezone: 'UTC', countryCode, currencyCode: 'USD' })
const SEOUL = city('Seoul', 'KR')
const TOKYO = city('Tokyo', 'JP')
const BANGKOK = city('Bangkok', 'TH')
const CITIES = [SEOUL, TOKYO, BANGKOK]
const KEY = 'nomad_location_detected'
const U1 = { id: 'u1' }
// 앱에서는 App이 useAuth의 user를 넘기므로 스토어에도 같은 사용자를 넣어 둔다 (프로필은 아직 불러오는 중)
const signIn = () => useAuth.setState({ user: U1 as User, loading: true })

// 서버 응답을 테스트가 정한 때에 돌려준다
function deferRpc() {
  let resolve!: (r: RpcResult) => void
  h.rpcResult = () => new Promise((r) => { resolve = r })
  return { respond: (data: unknown, error: unknown = null) => act(async () => resolve({ data, error })) }
}

const selected = () => useStore.getState().selectedCity?.name
// 화면에 드러나지 않는 처리가 끝날 때까지 (마이크로태스크를 모두 비운다)
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)) })
const loadCities = (cities: City[] = CITIES) => act(() => useStore.setState({ cities }))
const language = (locale: string) => vi.spyOn(navigator, 'language', 'get').mockReturnValue(locale)

const fetchProfile = vi.fn(async () => {})
const fetchMock = vi.fn()

beforeEach(() => {
  sessionStorage.clear()
  h.rpcCalls = []
  h.rpcArgs = []
  h.rpcResult = () => Promise.resolve({ data: 'JP', error: null })
  h.from.mockClear()
  fetchProfile.mockClear()
  fetchMock.mockClear()
  vi.stubGlobal('fetch', fetchMock)
  useStore.setState({ cities: [], selectedCity: SEOUL, isAutoRotating: true, zoomToSelected: false })
  // 로그인 안 한 것으로 확인된 상태 (onAuthStateChange의 첫 세션이 없음)
  useAuth.setState({ user: null, profile: null, loading: false, fetchProfile })
})
afterEach(() => {
  // 어떤 경우에도 브라우저가 IP 조회 API를 부르거나 프로필을 직접 쓰지 않는다
  expect(fetchMock).not.toHaveBeenCalled()
  expect(h.from).not.toHaveBeenCalled()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('useInitialLocation', () => {
  describe('로그인 안 한 사람: 브라우저 언어로만 추측 (IP를 외부로 보내지 않음)', () => {
    it('되어야 함: ja-JP면 도시 목록이 온 뒤 도쿄, 서버도 부르지 않는다', () => {
      language('ja-JP')
      renderHook(() => useInitialLocation(null))
      expect(selected()).toBe('Seoul')

      loadCities()

      expect(selected()).toBe('Tokyo')
      expect(useStore.getState().isAutoRotating).toBe(true) // 자동 이동은 지구본 회전을 멈추지 않는다
      expect(h.rpcCalls).toEqual([])
      expect(sessionStorage.getItem(KEY)).toBeNull() // 세션에는 서버 값만
    })

    it('막혀야 함: 로그인 여부를 알기 전에는 언어로 정하지 않는다 (로그인 사용자의 첫 도시를 가로채지 않게)', () => {
      language('ja-JP')
      useAuth.setState({ loading: true })
      useStore.setState({ cities: CITIES })
      renderHook(() => useInitialLocation(null))
      expect(selected()).toBe('Seoul')

      act(() => useAuth.setState({ loading: false }))
      expect(selected()).toBe('Tokyo')
    })

    it.each([
      ['zh-Hans-CN', 'CN'],
      ['zh-Hant-TW', 'TW'],
      ['en-us', 'US'],
      ['th-TH', 'TH'],
    ])('되어야 함 (BUG-41): %s → 지역 칸 %s', (locale, expected) => {
      language(locale)
      const cn = city('Beijing', 'CN'), tw = city('Taipei', 'TW'), us = city('NYC', 'US')
      renderHook(() => useInitialLocation(null))
      loadCities([...CITIES, cn, tw, us])
      expect(useStore.getState().selectedCity?.countryCode).toBe(expected)
    })

    it.each(['en', 'ko', 'es-419', 'x-y-z', 'ko_KR', ''])('막혀야 함 (BUG-41): %j 는 나라를 모르는 것으로 (오류 없이 기본 도시)', (locale) => {
      language(locale)
      renderHook(() => useInitialLocation(null))
      loadCities()
      expect(selected()).toBe('Seoul')
      expect(sessionStorage.getItem(KEY)).toBeNull()
    })

    it('새로고침: 세션에 저장된 서버 값이 있으면 언어보다 그것', () => {
      sessionStorage.setItem(KEY, 'TH')
      language('ja-JP')
      renderHook(() => useInitialLocation(null))
      loadCities()
      expect(selected()).toBe('Bangkok')
    })

    it('엣지: 예전 버전이 세션에 남긴 깨진 값(HANS)은 버리고 언어로', () => {
      sessionStorage.setItem(KEY, 'HANS')
      language('ja-JP')
      renderHook(() => useInitialLocation(null))
      loadCities()
      expect(selected()).toBe('Tokyo')
    })
  })

  describe('로그인 사용자: 서버(refresh_my_country)가 요청 IP로 정한 나라', () => {
    it('되어야 함: 서버를 한 번 부르고 그 나라 도시로, 세션에 저장 (토큰 갱신으로 user 객체가 바뀌어도 다시 안 부름)', async () => {
      language('th-TH')
      const rpc = deferRpc()
      signIn()
      const { rerender } = renderHook(({ user }) => useInitialLocation(user), { initialProps: { user: U1 as { id: string } | null } })
      loadCities()
      // 서버 응답 전에는 언어(TH)로 정하지 않는다
      expect(selected()).toBe('Seoul')

      await rpc.respond('JP')

      expect(selected()).toBe('Tokyo')
      expect(sessionStorage.getItem(KEY)).toBe('JP')
      expect(h.rpcCalls).toEqual(['refresh_my_country'])

      rerender({ user: { id: 'u1' } })
      await flush()
      expect(h.rpcCalls).toHaveLength(1)
    })

    it('C28: 기기 시간대(IANA 이름)를 p_time_zone으로 넘긴다 (신고된 계정의 시간대 나라 비교용)', async () => {
      const real = Intl.DateTimeFormat.prototype.resolvedOptions
      const spy = vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(function (this: Intl.DateTimeFormat) {
        return { ...real.call(this), timeZone: 'Asia/Seoul' }
      })
      signIn()
      renderHook(() => useInitialLocation(U1))
      await flush()
      spy.mockRestore()
      expect(h.rpcCalls).toEqual(['refresh_my_country'])
      expect(h.rpcArgs).toEqual([{ p_time_zone: 'Asia/Seoul' }])
    })

    it('새로고침: 세션의 나라로 바로 옮기고, 서버는 그래도 불러 나라를 갱신한다', async () => {
      sessionStorage.setItem(KEY, 'TH')
      const rpc = deferRpc()
      signIn()
      renderHook(() => useInitialLocation(U1))
      loadCities()
      expect(selected()).toBe('Bangkok')

      await rpc.respond('JP')

      expect(h.rpcCalls).toEqual(['refresh_my_country'])
      expect(sessionStorage.getItem(KEY)).toBe('JP')
      expect(selected()).toBe('Bangkok') // 이미 옮긴 뒤라 다시 옮기지 않음
    })

    it('막혀야 함: 서버 호출이 실패하면 조용히 언어로 첫 도시만 (세션·프로필은 그대로)', async () => {
      language('ja-JP')
      h.rpcResult = () => Promise.resolve({ data: null, error: { message: 'Could not find the function' } })
      signIn()
      renderHook(() => useInitialLocation(U1))
      loadCities()

      await waitFor(() => expect(selected()).toBe('Tokyo'))
      expect(sessionStorage.getItem(KEY)).toBeNull()
      expect(fetchProfile).not.toHaveBeenCalled()
    })

    it.each([[null], ['HANS'], ['kr'], [123], ['']])('막혀야 함: 서버가 두 글자 대문자가 아닌 %j 를 주면 저장하지 않고 언어로', async (data) => {
      language('en')
      h.rpcResult = () => Promise.resolve({ data, error: null })
      signIn()
      renderHook(() => useInitialLocation(U1))
      loadCities()
      await flush()

      expect(selected()).toBe('Seoul')
      expect(sessionStorage.getItem(KEY)).toBeNull()
      expect(fetchProfile).not.toHaveBeenCalled()
    })

    it('엣지: 실패해도 세션에 이미 나라가 있으면 그대로', async () => {
      sessionStorage.setItem(KEY, 'TH')
      language('ja-JP')
      h.rpcResult = () => Promise.resolve({ data: null, error: { message: 'boom' } })
      signIn()
      renderHook(() => useInitialLocation(U1))
      await flush()
      loadCities()
      expect(selected()).toBe('Bangkok')
    })

    it('맞는 도시가 없는 나라면 기본 도시 그대로, 나중에 목록이 다시 와도 옮기지 않는다', async () => {
      h.rpcResult = () => Promise.resolve({ data: 'ZZ', error: null })
      signIn()
      renderHook(() => useInitialLocation(U1))
      loadCities()
      await flush()
      expect(selected()).toBe('Seoul')

      loadCities([...CITIES, city('Zedville', 'ZZ')])
      expect(selected()).toBe('Seoul')
    })

    it('한 번 옮긴 뒤 사용자가 다른 도시를 고르면 도시 목록이 다시 와도 되돌리지 않는다', async () => {
      signIn()
      renderHook(() => useInitialLocation(U1))
      loadCities()
      await waitFor(() => expect(selected()).toBe('Tokyo'))

      act(() => useStore.getState().setSelectedCity(SEOUL, false))
      loadCities([...CITIES])

      expect(selected()).toBe('Seoul')
    })
  })

  describe('서버가 나라를 정한 뒤 화면의 내 프로필 (BUG-40)', () => {
    it('되어야 함: 화면의 나라와 다르면 내 프로필을 조용히 다시 불러온다', async () => {
      signIn()
      useAuth.setState({ profile: { id: 'u1', country_code: 'KR' } as Profile })
      renderHook(() => useInitialLocation(U1))

      await waitFor(() => expect(fetchProfile).toHaveBeenCalledWith('u1', true))
      expect(fetchProfile).toHaveBeenCalledTimes(1)
    })

    it('엣지: 화면의 프로필이 이미 그 나라면 다시 부르지 않는다', async () => {
      signIn()
      useAuth.setState({ profile: { id: 'u1', country_code: 'JP' } as Profile })
      renderHook(() => useInitialLocation(U1))

      await flush()
      expect(h.rpcCalls).toHaveLength(1)
      expect(fetchProfile).not.toHaveBeenCalled()
    })

    it('막혀야 함: 서버 응답 전에 로그아웃하면 앞사람 나라를 세션·프로필에 반영하지 않는다', async () => {
      const rpc = deferRpc()
      signIn()
      const { rerender } = renderHook(({ user }) => useInitialLocation(user), {
        initialProps: { user: U1 as { id: string } | null },
      })
      await flush()
      expect(h.rpcCalls).toHaveLength(1)

      act(() => useAuth.setState({ user: null }))
      rerender({ user: null })
      await rpc.respond('JP')

      expect(fetchProfile).not.toHaveBeenCalled()
      expect(sessionStorage.getItem(KEY)).toBeNull()
    })
  })
})

describe('첫 진입 자동 위치와 피드 (D-20)', () => {
  const screen = (phone: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({ matches: phone && q.includes('max-width'), addEventListener() {}, removeEventListener() {} }))
  beforeEach(() => useStore.setState({ isSidebarOpen: false }))

  it('회귀: 휴대폰은 나라 도시를 고르되 피드는 열지 않음 (첫 화면 지구본)', () => {
    screen(true)
    language('ja-JP')
    renderHook(() => useInitialLocation(null))
    loadCities()
    expect(selected()).toBe('Tokyo')
    expect(useStore.getState().isSidebarOpen).toBe(false)
  })

  it('데스크톱은 지금처럼 피드를 연다', () => {
    screen(false)
    language('ja-JP')
    renderHook(() => useInitialLocation(null))
    loadCities()
    expect(selected()).toBe('Tokyo')
    expect(useStore.getState().isSidebarOpen).toBe(true)
  })

  it('엣지: matchMedia가 없는 환경은 데스크톱으로', () => {
    vi.stubGlobal('matchMedia', undefined)
    language('ja-JP')
    renderHook(() => useInitialLocation(null))
    loadCities()
    expect(useStore.getState().isSidebarOpen).toBe(true)
  })

  it('휴대폰이어도 사용자가 고르면(검색·핀·알림) 피드를 연다', () => {
    screen(true)
    act(() => useStore.getState().setSelectedCity(BANGKOK))
    expect(useStore.getState().isSidebarOpen).toBe(true)
  })
})

it('막혀야 함: 도시 목록이 오기 전에 사용자가 고른 도시를 첫 위치로 덮어쓰지 않는다 (느린 망)', async () => {
  language('ko-KR')
  renderHook(() => useInitialLocation(null))
  act(() => useStore.getState().setSelectedCity(TOKYO))
  loadCities()
  await flush()
  expect(selected()).toBe('Tokyo')
})
