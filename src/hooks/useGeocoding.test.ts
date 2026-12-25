import { renderHook, act } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { toast } from 'sonner'
import { useStore, type City } from '@/store/useStore'
import { useGeocoding } from './useGeocoding'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))

// Photon 실제 응답 모양 (2026-12-22 photon.komoot.io/api/?q=Paris 등에서 확인)
const feature = (properties: Record<string, unknown>, coordinates: unknown[] = [2.35, 48.85]) => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates },
  properties,
})
const PARIS = feature({ name: 'Paris', countrycode: 'FR', country: 'France', state: 'Île-de-France', type: 'city' })
const PARIS_TX = feature({ name: 'Paris', countrycode: 'US', country: 'United States', state: 'Texas' }, [-95.55, 33.66])
const OCEAN = feature({ name: 'Pacific Ocean', type: 'other' }, [-150, 0])
const TOKYO = feature({ name: 'Tokyo', countrycode: 'JP', country: 'Japan' }, [139.7, 35.68])

const ok = (features: unknown[]) => ({ ok: true, json: async () => ({ type: 'FeatureCollection', features }) }) as Response
let pending: Record<string, (r: Response) => void>
const fetchMock = vi.fn((url: string) => {
  const q = new URL(url).searchParams.get('q')!
  return new Promise<Response>((resolve) => (pending[q] = resolve))
})
const names = (cities: City[]) => cities.map((c) => c.name)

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
  let found: City[] | null = []
  await act(async () => {
    const p = result.current.searchCity(q)
    pending[q](response)
    found = await p
  })
  return found
}

describe('useGeocoding', () => {
  it('국가 코드가 있는 결과를 도시로 바꾸고, 같은 나라 도시의 시간대·통화를 빌린다', async () => {
    const { result } = renderHook(() => useGeocoding())

    await search(result, 'Paris', ok([PARIS, PARIS_TX]))

    expect(result.current.results).toEqual([
      { name: 'Paris (Île-de-France, France)', lat: 48.85, lng: 2.35, timezone: 'Europe/Paris', countryCode: 'FR', currencyCode: 'EUR', priority: 3 },
      { name: 'Paris (Texas, United States)', lat: 33.66, lng: -95.55, timezone: 'UTC', countryCode: 'US', currencyCode: 'USD', priority: 3 },
    ])
    expect(result.current.loading).toBe(false)
    expect(toast.error).not.toHaveBeenCalled()
    // 가게·역(amenity·railway) 대신 지명만 (D-19)
    expect(new URL(fetchMock.mock.calls[0][0]).searchParams.get('osm_tag')).toBe('place')
  })

  it('국가 코드가 없으면 국가명으로 추정하지 않고 뺀다 (Germany → GE 조지아가 되던 문제)', async () => {
    const { result } = renderHook(() => useGeocoding())
    const noCode = feature({ name: 'Berlin', country: 'Germany' }, [13.4, 52.5])

    await search(result, 'Berlin', ok([noCode, OCEAN, TOKYO]))

    expect(names(result.current.results)).toEqual(['Tokyo (Japan)'])
    expect(result.current.results.some((c) => c.countryCode === 'GE' || c.countryCode === 'UN')).toBe(false)
  })

  it('두 글자 영문이 아닌 국가 코드, 좌표·이름이 빠진 결과는 빼고 나머지는 보여 준다', async () => {
    const { result } = renderHook(() => useGeocoding())

    await search(
      result,
      'odd',
      ok([
        feature({ name: 'A', countrycode: 'FRA' }),
        feature({ name: 'B', countrycode: '' }),
        feature({ name: 'C', countrycode: 'K1' }),
        feature({ name: 'D', countrycode: 'jp' }, []),
        feature({ countrycode: 'JP' }),
        { properties: { name: 'E', countrycode: 'JP' } },
        feature({ name: 'Osaka', countrycode: 'jp' }, [135.5, 34.69]),
      ]),
    )

    expect(result.current.results).toHaveLength(1)
    expect(result.current.results[0]).toMatchObject({ name: 'Osaka', countryCode: 'JP' })
  })

  it('응답이 오류(400 등)면 실패를 알리고 결과는 비운다', async () => {
    const { result } = renderHook(() => useGeocoding())

    const found = await search(result, 'Paris', { ok: false, status: 400, json: async () => ({ message: 'bad' }) } as Response)

    expect(found).toBeNull() // 실패는 못 찾음([])과 구분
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

  it('features가 없는 응답이어도 죽지 않고 빈 결과', async () => {
    const { result } = renderHook(() => useGeocoding())

    await search(result, 'zzz', { ok: true, json: async () => ({}) } as Response)

    expect(result.current.results).toEqual([])
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('Paris 검색 뒤 바로 Tokyo를 검색하고 Paris 응답이 나중에 와도 Tokyo 결과만 남는다', async () => {
    const { result } = renderHook(() => useGeocoding())

    await act(async () => {
      const paris = result.current.searchCity('Paris')
      const tokyo = result.current.searchCity('Tokyo')
      pending.Tokyo(ok([TOKYO]))
      await tokyo
      pending.Paris(ok([PARIS]))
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
      pending.Paris(ok([PARIS]))
      pending.Tokyo({ ok: false, status: 503, json: async () => ({}) } as Response)
      await Promise.all([paris, tokyo])
    })

    expect(result.current.results).toEqual([])
    expect(result.current.loading).toBe(false)
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('두 글자 미만은 요청하지 않는다', async () => {
    const { result } = renderHook(() => useGeocoding())

    let found: unknown[] | null = []
    await act(async () => {
      found = await result.current.searchCity('P')
      await result.current.searchCity('')
    })

    expect(fetchMock).not.toHaveBeenCalled()
    expect(found).toBeNull() // 검색 안 함은 못 찾음([])이 아님
  })
})
