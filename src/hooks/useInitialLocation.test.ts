import { renderHook, act, waitFor } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { User } from '@supabase/supabase-js'
import { useStore, type City } from '@/store/useStore'
import { useAuth } from '@/store/useAuth'
import { useInitialLocation } from './useInitialLocation'

const h = vi.hoisted(() => ({ updates: [] as Array<{ id: string; country_code: string }> }))

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => ({
      update: (values: { country_code: string }) => ({
        eq: (_col: string, id: string) => {
          h.updates.push({ id, ...values })
          return Promise.resolve({ error: null })
        },
      }),
    }),
  },
}))

const city = (name: string, countryCode: string): City => ({ name, lat: 0, lng: 0, timezone: 'UTC', countryCode, currencyCode: 'USD' })
const SEOUL = city('Seoul', 'KR')
const TOKYO = city('Tokyo', 'JP')
const CITIES = [SEOUL, TOKYO]
const KEY = 'nomad_location_detected'
const U1 = { id: 'u1' }
// 앱에서는 App이 useAuth의 user를 넘기므로 스토어에도 같은 사용자를 넣어 둔다
const signIn = () => useAuth.setState({ user: U1 as User })

// ipapi 응답을 테스트가 정한 때에 돌려준다 (마지막 요청에 응답)
function stubIpapi() {
  let resolve!: (r: Response) => void
  let reject!: (e: unknown) => void
  const fetchMock = vi.fn(() => new Promise<Response>((res, rej) => { resolve = res; reject = rej }))
  vi.stubGlobal('fetch', fetchMock)
  return {
    fetchMock,
    respond: (body: object) => act(async () => resolve({ ok: true, json: async () => body } as Response)),
    fail: () => act(async () => reject(new TypeError('Failed to fetch'))),
  }
}

const selected = () => useStore.getState().selectedCity?.name
// 감지 결과처럼 화면에 드러나지 않는 처리가 끝날 때까지 (마이크로태스크를 모두 비운다)
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)) })
const loadCities = (cities: City[] = CITIES) => act(() => useStore.setState({ cities }))

beforeEach(() => {
  sessionStorage.clear()
  h.updates = []
  useStore.setState({ cities: [], selectedCity: SEOUL, isAutoRotating: true })
  useAuth.setState({ user: null })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('useInitialLocation', () => {
  it('새로고침: 세션에 저장된 나라는 도시 목록이 온 뒤에 적용하고 ipapi는 다시 부르지 않는다', () => {
    sessionStorage.setItem(KEY, 'JP')
    const { fetchMock } = stubIpapi()
    renderHook(() => useInitialLocation(null))
    expect(selected()).toBe('Seoul')

    loadCities()

    expect(selected()).toBe('Tokyo')
    expect(useStore.getState().isAutoRotating).toBe(true) // 자동 이동은 지구본 회전을 멈추지 않는다
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('첫 방문: ipapi 응답이 도시 목록보다 먼저 와도 목록이 오면 그 나라 도시로 간다', async () => {
    const ipapi = stubIpapi()
    renderHook(() => useInitialLocation(null))

    await ipapi.respond({ country_code: 'JP' })
    await waitFor(() => expect(sessionStorage.getItem(KEY)).toBe('JP'))
    expect(selected()).toBe('Seoul')

    loadCities()
    expect(selected()).toBe('Tokyo')
    expect(ipapi.fetchMock).toHaveBeenCalledTimes(1)
  })

  it('첫 방문: 도시 목록이 ipapi보다 먼저 와도 ipapi 요청은 한 번', async () => {
    const ipapi = stubIpapi()
    renderHook(() => useInitialLocation(null))

    loadCities()
    await ipapi.respond({ country_code: 'JP' })

    await waitFor(() => expect(selected()).toBe('Tokyo'))
    expect(ipapi.fetchMock).toHaveBeenCalledTimes(1)
  })

  it('로그인 사용자 첫 방문: ipapi 한 번, 프로필 나라 저장 한 번 (토큰 갱신으로 user 객체가 바뀌어도 다시 쓰지 않음)', async () => {
    const ipapi = stubIpapi()
    const { rerender } = renderHook(({ user }) => useInitialLocation(user), {
      initialProps: { user: null as { id: string } | null },
    })

    signIn()
    rerender({ user: U1 })
    loadCities()
    await ipapi.respond({ country_code: 'JP' })

    await waitFor(() => expect(h.updates).toEqual([{ id: 'u1', country_code: 'JP' }]))
    expect(selected()).toBe('Tokyo')
    expect(ipapi.fetchMock).toHaveBeenCalledTimes(1)

    rerender({ user: { id: 'u1' } })
    await act(async () => {})
    expect(h.updates).toHaveLength(1)
  })

  it('새로고침 + 로그인: 저장된 나라로 프로필을 갱신하고 ipapi는 부르지 않는다', async () => {
    sessionStorage.setItem(KEY, 'JP')
    signIn()
    const { fetchMock } = stubIpapi()
    renderHook(() => useInitialLocation(U1))

    await waitFor(() => expect(h.updates).toEqual([{ id: 'u1', country_code: 'JP' }]))
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('ipapi가 실패·차단되면 브라우저 언어의 지역으로 정한다', async () => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('ja-JP')
    const ipapi = stubIpapi()
    renderHook(() => useInitialLocation(null))

    loadCities()
    await ipapi.fail()

    await waitFor(() => expect(selected()).toBe('Tokyo'))
    expect(sessionStorage.getItem(KEY)).toBe('JP')
  })

  it('ipapi 실패 + 언어에 지역이 없으면 기본 도시 그대로, 세션·프로필에 저장하지 않는다', async () => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('en')
    useStore.setState({ cities: CITIES })
    signIn()
    const ipapi = stubIpapi()
    renderHook(() => useInitialLocation(U1))

    await ipapi.fail()
    await flush()

    expect(selected()).toBe('Seoul')
    expect(sessionStorage.getItem(KEY)).toBeNull()
    expect(h.updates).toEqual([])
    expect(ipapi.fetchMock).toHaveBeenCalledTimes(1)
  })

  it('ipapi가 나라 코드 없이 응답하면 언어로 추측하지 않고 기본 도시 그대로', async () => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('ja-JP')
    useStore.setState({ cities: CITIES })
    const ipapi = stubIpapi()
    renderHook(() => useInitialLocation(null))

    await ipapi.respond({})
    await flush()

    expect(selected()).toBe('Seoul')
    expect(sessionStorage.getItem(KEY)).toBeNull()
  })

  it('맞는 도시가 없는 나라면 기본 도시 그대로, 나중에 목록이 다시 와도 옮기지 않는다', () => {
    sessionStorage.setItem(KEY, 'ZZ')
    stubIpapi()
    renderHook(() => useInitialLocation(null))

    loadCities()
    expect(selected()).toBe('Seoul')

    loadCities([...CITIES, city('Zedville', 'ZZ')])
    expect(selected()).toBe('Seoul')
  })

  it('한 번 옮긴 뒤 사용자가 다른 도시를 고르면 도시 목록이 다시 와도 되돌리지 않는다', () => {
    sessionStorage.setItem(KEY, 'JP')
    stubIpapi()
    renderHook(() => useInitialLocation(null))
    loadCities()
    expect(selected()).toBe('Tokyo')

    act(() => useStore.getState().setSelectedCity(SEOUL, false))
    loadCities([...CITIES])

    expect(selected()).toBe('Seoul')
  })
})
