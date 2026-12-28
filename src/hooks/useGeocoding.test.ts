import { renderHook, act } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { toast } from 'sonner'
import { useStore, type City } from '@/store/useStore'
import { useGeocoding } from './useGeocoding'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))

// Open-Meteo 실제 응답 모양 (2026-12-28 geocoding-api.open-meteo.com/v1/search?name=Paris, /v1/get?id=… 에서 확인)
const place = (over: Record<string, unknown>) => ({
  id: 2988507, name: 'Paris', latitude: 48.85, longitude: 2.35, feature_code: 'PPLC', country_code: 'FR',
  timezone: 'Europe/Paris', country: 'France', admin1: 'Île-de-France Region', ...over,
})
const PARIS = place({})
const PARIS_TX = place({ id: 4717560, latitude: 33.66, longitude: -95.55, feature_code: 'PPLA2', country_code: 'US', timezone: 'America/Chicago', country: 'United States', admin1: 'Texas' })
const TOKYO = place({ id: 1850147, name: 'Tokyo', latitude: 35.68, longitude: 139.7, country_code: 'JP', timezone: 'Asia/Tokyo', country: 'Japan', admin1: 'Tokyo' })

const ok = (body: unknown) => ({ ok: true, json: async () => body }) as Response
const found = (results: unknown[]) => ok({ results, generationtime_ms: 1 })
// 검색은 name으로, 영어 이름 다시 받기(/get)는 id:번호로 응답을 기다린다
let pending: Record<string, (r: Response) => void>
const fetchMock = vi.fn((url: string) => {
  const u = new URL(url)
  const key = u.pathname.endsWith('/get') ? `id:${u.searchParams.get('id')}` : u.searchParams.get('name')!
  return new Promise<Response>((resolve) => (pending[key] = resolve))
})
const names = (cities: City[]) => cities.map((c) => c.name)
const urlOf = (i: number) => new URL(fetchMock.mock.calls[i][0])

beforeEach(() => {
  pending = {}
  fetchMock.mockClear()
  vi.mocked(toast.error).mockClear()
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  useStore.setState({
    cities: [
      { name: 'Paris', lat: 48.85, lng: 2.35, timezone: 'Europe/Paris', countryCode: 'FR', currencyCode: 'EUR' },
    ],
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function search(result: { current: ReturnType<typeof useGeocoding> }, q: string, response: Response) {
  let out: City[] | null = []
  await act(async () => {
    const p = result.current.searchCity(q)
    pending[q](response)
    out = await p
  })
  return out
}

describe('useGeocoding', () => {
  it('결과를 도시로 바꾸고 시간대는 응답 값, 통화는 같은 나라 도시에서 빌린다 (영어 검색은 en으로 한 번만 요청)', async () => {
    const { result } = renderHook(() => useGeocoding())

    await search(result, 'Paris', found([PARIS, PARIS_TX]))

    expect(result.current.results).toEqual([
      { name: 'Paris (Île-de-France Region, France)', lat: 48.85, lng: 2.35, timezone: 'Europe/Paris', countryCode: 'FR', currencyCode: 'EUR', priority: 3 },
      { name: 'Paris (Texas, United States)', lat: 33.66, lng: -95.55, timezone: 'America/Chicago', countryCode: 'US', currencyCode: 'USD', priority: 3 },
    ])
    expect(result.current.loading).toBe(false)
    expect(toast.error).not.toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(urlOf(0).host).toBe('geocoding-api.open-meteo.com')
    expect(urlOf(0).searchParams.get('language')).toBe('en')
  })

  it('공항·산은 빼고 섬(발리)·나라는 남긴다, 국가 코드가 없으면 국가명으로 추정하지 않는다 (Germany → GE 문제)', async () => {
    const { result } = renderHook(() => useGeocoding())

    await search(result, 'Bali', found([
      place({ id: 1, name: 'Chiang Mai International Airport', feature_code: 'AIRP', country_code: 'TH' }),
      place({ id: 2, name: 'Tenerife', feature_code: 'MT', country_code: 'ES' }),
      place({ id: 3, name: 'Berlin', country_code: undefined, country: 'Germany', admin1: undefined }),
      place({ id: 4, name: 'Bali', feature_code: 'ISL', country_code: 'ID', timezone: 'Asia/Makassar', country: 'Indonesia', admin1: 'Bali' }),
      place({ id: 5, name: 'France', feature_code: 'PCLI', country: 'France', admin1: undefined }),
    ]))

    expect(names(result.current.results)).toEqual(['Bali (Indonesia)', 'France'])
    expect(result.current.results.some((c) => c.countryCode === 'GE')).toBe(false)
  })

  it('두 글자 영문이 아닌 국가 코드, 좌표·이름·장소 종류가 빠진 결과는 빼고 나머지는 보여 준다', async () => {
    const { result } = renderHook(() => useGeocoding())

    await search(result, 'odd', found([
      place({ name: 'A', country_code: 'FRA' }),
      place({ name: 'B', country_code: '' }),
      place({ name: 'C', country_code: 'K1' }),
      place({ name: 'D', latitude: undefined }),
      place({ name: undefined }),
      place({ name: 'E', feature_code: undefined }),
      place({ name: 'Osaka', country_code: 'jp', country: 'Japan', admin1: 'Osaka', timezone: 'Asia/Tokyo' }),
    ]))

    expect(result.current.results).toHaveLength(1)
    expect(result.current.results[0]).toMatchObject({ name: 'Osaka (Japan)', countryCode: 'JP', timezone: 'Asia/Tokyo' })
  })

  it('엣지: 브라우저가 모르는 시간대면 같은 나라 도시 시간대, 그것도 없으면 UTC (시계가 깨지지 않게)', async () => {
    const { result } = renderHook(() => useGeocoding())

    await search(result, 'Lyon', found([
      place({ id: 1, name: 'Lyon', timezone: 'Mars/Olympus' }),
      place({ id: 2, name: 'Austin', country_code: 'US', timezone: '', country: 'United States', admin1: 'Texas' }),
    ]))

    expect(result.current.results.map((c) => c.timezone)).toEqual(['Europe/Paris', 'UTC'])
  })

  it('한글 검색은 ko로 찾고, 장소만 영어 이름으로 다시 받아 영어로 보여 준다 (도시 채팅방이 영어 사용자와 같게)', async () => {
    const { result } = renderHook(() => useGeocoding())
    let out: City[] | null = null

    await act(async () => {
      const p = result.current.searchCity('도쿄')
      pending['도쿄'](found([
        place({ id: 1850147, name: '도쿄', country_code: 'JP', country: '일본', admin1: '도쿄도', timezone: 'Asia/Tokyo' }),
        place({ id: 9, name: '도쿄 국제공항', feature_code: 'AIRP', country_code: 'JP' }),
      ]))
      await vi.waitFor(() => expect(pending['id:1850147']).toBeDefined())
      pending['id:1850147'](ok(TOKYO))
      out = await p
    })

    expect(urlOf(0).searchParams.get('language')).toBe('ko')
    expect(fetchMock).toHaveBeenCalledTimes(2) // 공항은 다시 받지 않음
    expect(urlOf(1).searchParams.get('language')).toBe('en')
    expect(names(out!)).toEqual(['Tokyo (Japan)'])
    expect(names(result.current.results)).toEqual(['Tokyo (Japan)'])
  })

  it('막혀야 함: 한글 검색에서 영어 이름 받기가 실패하면 한글 이름으로 저장하지 않고 실패를 알린다', async () => {
    const { result } = renderHook(() => useGeocoding())
    let out: City[] | null = []

    await act(async () => {
      const p = result.current.searchCity('도쿄')
      pending['도쿄'](found([place({ id: 1850147, name: '도쿄', country_code: 'JP' })]))
      await vi.waitFor(() => expect(pending['id:1850147']).toBeDefined())
      pending['id:1850147']({ ok: false, status: 500, json: async () => ({}) } as Response)
      out = await p
    })

    expect(out).toBeNull()
    expect(result.current.results).toEqual([])
    expect(toast.error).toHaveBeenCalledTimes(1)
  })

  it('이름이 똑같은 결과(같은 이름 마을 여러 곳)는 첫 번째만', async () => {
    const { result } = renderHook(() => useGeocoding())
    const canggu = (id: number, latitude: number) => place({ id, name: 'Canggu', latitude, feature_code: 'PPL', country_code: 'ID', country: 'Indonesia', admin1: 'Bali' })

    await search(result, 'Canggu', found([canggu(1, -8.64), canggu(2, -8.65), canggu(3, -8.66)]))

    expect(result.current.results).toHaveLength(1)
    expect(result.current.results[0]).toMatchObject({ name: 'Canggu (Bali, Indonesia)', lat: -8.64 })
  })

  it('응답이 오류(400 등)면 실패를 알리고 결과는 비운다', async () => {
    const { result } = renderHook(() => useGeocoding())

    const out = await search(result, 'Paris', { ok: false, status: 400, json: async () => ({ reason: 'bad' }) } as Response)

    expect(out).toBeNull() // 실패는 못 찾음([])과 구분
    expect(result.current.results).toEqual([])
    expect(result.current.loading).toBe(false)
    expect(toast.error).toHaveBeenCalledTimes(1)
  })

  it('네트워크가 끊겨도 실패를 알리고 로딩을 끈다', async () => {
    fetchMock.mockImplementationOnce(() => Promise.reject(new TypeError('Failed to fetch')))
    const { result } = renderHook(() => useGeocoding())

    await act(async () => {
      await result.current.searchCity('Paris')
    })

    expect(toast.error).toHaveBeenCalledTimes(1)
    expect(result.current.loading).toBe(false)
  })

  it('못 찾으면 results 칸이 없는데, 죽지 않고 빈 결과(실패 아님)', async () => {
    const { result } = renderHook(() => useGeocoding())

    const out = await search(result, 'zzz', ok({ generationtime_ms: 0.5 }))

    expect(out).toEqual([])
    expect(result.current.results).toEqual([])
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('Paris 검색 뒤 바로 Tokyo를 검색하고 Paris 응답이 나중에 와도 Tokyo 결과만 남는다', async () => {
    const { result } = renderHook(() => useGeocoding())

    await act(async () => {
      const paris = result.current.searchCity('Paris')
      const tokyo = result.current.searchCity('Tokyo')
      pending.Tokyo(found([TOKYO]))
      await tokyo
      pending.Paris(found([PARIS]))
      await paris
    })

    expect(names(result.current.results)).toEqual(['Tokyo (Japan)'])
    expect(result.current.loading).toBe(false)
  })

  it('검색 중에 결과를 비우면(검색창 닫기) 늦게 온 결과·실패 알림이 다시 나타나지 않는다', async () => {
    const { result } = renderHook(() => useGeocoding())

    await act(async () => {
      const paris = result.current.searchCity('Paris')
      const tokyo = result.current.searchCity('Tokyo')
      result.current.setResults([])
      pending.Paris(found([PARIS]))
      pending.Tokyo({ ok: false, status: 503, json: async () => ({}) } as Response)
      await Promise.all([paris, tokyo])
    })

    expect(result.current.results).toEqual([])
    expect(result.current.loading).toBe(false)
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('두 글자 미만은 요청하지 않는다', async () => {
    const { result } = renderHook(() => useGeocoding())

    let out: unknown[] | null = []
    await act(async () => {
      out = await result.current.searchCity('P')
      await result.current.searchCity('')
    })

    expect(fetchMock).not.toHaveBeenCalled()
    expect(out).toBeNull() // 검색 안 함은 못 찾음([])이 아님
  })
})
