import { renderHook, act } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { toast } from 'sonner'
import { useStore, type City } from '@/store/useStore'
import { loadPlaces, type Place } from '@/utils/places'
import { findPlace, useGeocoding } from './useGeocoding'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))
vi.mock('@/utils/places', async (original) => ({ ...(await original<typeof import('@/utils/places')>()), loadPlaces: vi.fn(async () => []) }))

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
  it('결과를 도시로 바꾸고 시간대는 응답 값, 통화는 나라로 정한다 (영어 검색은 en으로 한 번만 요청)', async () => {
    const { result } = renderHook(() => useGeocoding())

    await search(result, 'Paris', found([PARIS, PARIS_TX]))

    expect(result.current.results).toEqual([
      { name: 'Paris (Île-de-France Region, France)', lat: 48.85, lng: 2.35, timezone: 'Europe/Paris', countryCode: 'FR', currencyCode: 'EUR', priority: 3, address: 'France > Île-de-France Region' },
      { name: 'Paris (Texas, United States)', lat: 33.66, lng: -95.55, timezone: 'America/Chicago', countryCode: 'US', currencyCode: 'USD', priority: 3, address: 'United States > Texas' },
    ])
    expect(result.current.loading).toBe(false)
    expect(toast.error).not.toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(urlOf(0).host).toBe('geocoding-api.open-meteo.com')
    expect(urlOf(0).searchParams.get('language')).toBe('en')
  })

  it('회귀: 같은 나라 도시가 아직 없어도 그 나라 통화 (전에는 USD라 환율이 "1 USD = 1.00 USD")', async () => {
    const { result } = renderHook(() => useGeocoding())
    await search(result, 'Paris', found([{ ...PARIS, name: 'Warsaw', country: 'Poland', country_code: 'PL' }, { ...PARIS, name: 'Base', country: 'Antarctica', country_code: 'AQ' }]))
    expect(result.current.results.map((c) => c.currencyCode)).toEqual(['PLN', 'USD']) // 자기 통화가 없는 남극만 USD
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

  describe('이름만 같은 작은 마을 (여수로 찾으면 평택의 마을 Yeosu가 나오던 것)', () => {
    const village = (over: Record<string, unknown>) => place({ id: 6575528, name: 'Yeosu', latitude: 37.02, longitude: 126.96, feature_code: 'PPL', country_code: 'KR', country: 'South Korea', admin1: 'Gyeonggi-do', ...over })
    const yeosu = { id: 1884138, name: 'Yeosu', countryCode: 'KR', admin1: '', lat: 34.8, lng: 127.7, names: ['Yeosu', '여수'], keys: ['yeosu', '여수'] } satisfies Place

    it('사전에 그 이름의 도시가 있으면 뺀다', async () => {
      vi.mocked(loadPlaces).mockResolvedValueOnce([yeosu])
      const { result } = renderHook(() => useGeocoding())
      expect(await search(result, 'Yeosu', found([village({}), village({ id: 2, feature_code: 'PPLL' })]))).toEqual([])
    })
    it('등록 도시나 결과 안에 그 이름의 도시가 있어도 뺀다, 인구가 있는 곳은 남긴다', async () => {
      const { result } = renderHook(() => useGeocoding())
      expect(names((await search(result, 'paris', found([village({ name: 'Paris' }), PARIS_TX])))!)).toEqual(['Paris (Texas, United States)'])
      useStore.setState({ cities: [] })
      expect(names((await search(result, 'Yeosu', found([village({}), village({ id: 3, feature_code: 'PPLA2', admin1: 'Jeollanam-do' }), village({ id: 4, name: 'Yeosu-ri', population: 900 })])))!))
        .toEqual(['Yeosu (Jeollanam-do, South Korea)', 'Yeosu-ri (Gyeonggi-do, South Korea)'])
    })
    it('막혀야 함: 그 이름의 도시가 없거나 사전을 못 받으면 마을도 그대로 (작은 곳도 찾을 수 있게)', async () => {
      const { result } = renderHook(() => useGeocoding())
      vi.mocked(loadPlaces).mockResolvedValueOnce([{ ...yeosu, keys: ['yeosudong'] }])
      expect(await search(result, 'Yeosu', found([village({})]))).toHaveLength(1)
      vi.mocked(loadPlaces).mockRejectedValueOnce(new Error('404'))
      expect(await search(result, 'Yeosu', found([village({})]))).toHaveLength(1)
      expect(toast.error).not.toHaveBeenCalled()
    })
  })

  describe('이름이 같은 곳 구분 (여수: 전남 여수시, 전남 해남·경기 평택의 마을)', () => {
    // 2027-01-01 Open-Meteo 실제 응답의 행정구역
    const kr = (id: number, name: string, latitude: number, admin: (string | undefined)[], over = {}) =>
      place({ id, name, latitude, longitude: 127, feature_code: 'PPL', country_code: 'KR', country: 'South Korea', admin1: admin[0], admin2: admin[1], admin3: admin[2], ...over })
    const HAENAM = kr(6395892, 'Yeosu', 34.65, ['Jeollanam-do', 'Haenam-gun', 'Gyegok-myeon'])
    const PYEONGTAEK = kr(6575528, 'Yeosu', 37.02, ['Gyeonggi-do', 'Pyeongtaek-si', 'Oseong-myeon'])
    const CITY = kr(1884138, 'Yeosu', 34.76, ['Jeollanam-do', 'Yeosu-si'], { feature_code: 'PPLA2', population: 268823 })

    it('되어야 함: 그 이름의 도시가 없어 마을이 나올 때도 이름에 읍·면과 시·군이 붙어 서로 다르다. 자기 이름이 든 시·군은 안 붙인다', async () => {
      const { result } = renderHook(() => useGeocoding())
      const out = await search(result, 'Yeosu', found([{ ...CITY, name: 'Yeosu', population: 9 }, { ...HAENAM, population: 9 }, { ...PYEONGTAEK, population: 9 }]))
      expect(names(out!)).toEqual([
        'Yeosu (Jeollanam-do, South Korea)',
        'Yeosu (Gyegok-myeon, Haenam-gun, Jeollanam-do, South Korea)',
        'Yeosu (Oseong-myeon, Pyeongtaek-si, Gyeonggi-do, South Korea)'.replace('Oseong-myeon, ', ''), // 61자라 읍·면을 뺌
      ])
      expect(out!.map((c) => c.address)).toEqual([
        'South Korea > Jeollanam-do > Yeosu-si', 'South Korea > Jeollanam-do > Haenam-gun > Gyegok-myeon', 'South Korea > Gyeonggi-do > Pyeongtaek-si > Oseong-myeon',
      ])
      expect(out!.every((c) => c.name.length <= 60)).toBe(true)
    })

    it('되어야 함: 한글로 찾으면 이름은 영어(같은 방), 주소는 한글', async () => {
      const { result } = renderHook(() => useGeocoding())
      let out: City[] | null = null
      await act(async () => {
        const p = result.current.searchCity('여수')
        pending['여수'](found([{ ...HAENAM, country: '대한민국', admin1: '전라남도', admin2: '해남군', admin3: '계곡면' }]))
        await vi.waitFor(() => expect(pending['id:6395892']).toBeDefined())
        pending['id:6395892'](ok(HAENAM))
        out = await p
      })
      expect(out![0]).toMatchObject({ name: 'Yeosu (Gyegok-myeon, Haenam-gun, Jeollanam-do, South Korea)', address: '대한민국 > 전라남도 > 해남군 > 계곡면' })
    })

    it('막혀야 함: 도·나라 이름만으로 60자를 넘으면 도도 뺀다 (넘으면 서버가 핀 건의를 거절하는데 고칠 칸이 없음)', async () => {
      const { result } = renderHook(() => useGeocoding())
      const bosnia = place({ id: 5, name: 'Sarajevo', country_code: 'BA', timezone: 'Europe/Sarajevo', country: 'Bosnia and Herzegovina', admin1: 'Federation of Bosnia and Herzegovina' })
      const out = await search(result, 'Sarajevo', found([bosnia]))
      expect(names(out!)).toEqual(['Sarajevo (Bosnia and Herzegovina)'])
      expect(out![0].address).toBe('Bosnia and Herzegovina > Federation of Bosnia and Herzegovina')
    })

    it('엣지: 60자가 넘어 이름이 같아져도 주소가 다르면 둘 다 나온다', async () => {
      const { result } = renderHook(() => useGeocoding())
      const long = 'A'.repeat(40)
      const out = await search(result, 'Same', found([kr(1, 'Same', 1, [long, 'First-gun']), kr(2, 'Same', 2, [long, 'Second-gun'])]))
      expect(new Set(names(out!)).size).toBe(1)
      expect(out).toHaveLength(2)
    })
  })

  it('이름과 주소가 똑같은 결과는 첫 번째만', async () => {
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

describe('findPlace (지도에서 누른 지명 → 그 장소)', () => {
  const respond = (body: unknown) => fetchMock.mockImplementationOnce(() => Promise.resolve(ok(body)))

  it('같은 이름 중 누른 곳에서 가장 가까운 장소를 도시로 (텍사스의 Paris가 아니라)', async () => {
    respond({ results: [PARIS_TX, PARIS] })
    const city = await findPlace('Paris', 48.86, 2.34)
    expect(city).toMatchObject({ name: 'Paris (Île-de-France Region, France)', lat: 48.85, lng: 2.35, timezone: 'Europe/Paris', countryCode: 'FR', priority: 3 })
    const url = urlOf(0)
    expect([url.pathname, url.searchParams.get('name'), url.searchParams.get('language'), url.searchParams.get('count')]).toEqual(['/v1/search', 'Paris', 'en', '10'])
  })

  it('막혀야 함: 같은 이름이 약 20km 밖에만 있으면 그 장소가 아님 (엉뚱한 도시 방을 열지 않게)', async () => {
    respond({ results: [PARIS_TX] })
    expect(await findPlace('Paris', 48.86, 2.34)).toBeNull()
  })

  it('엣지: 경도 거리는 위도만큼 줄여 잰다 (북쪽에선 경도 0.36도가 약 20km)', async () => {
    const north = place({ name: 'Northtown', latitude: 60, longitude: 10.36 })
    respond({ results: [north] })
    expect((await findPlace('Northtown', 60, 10))?.name).toMatch(/^Northtown/)
    respond({ results: [{ ...north, latitude: 60.24, longitude: 10 }] })
    expect(await findPlace('Northtown', 60, 10)).toBeNull()
  })

  it('막혀야 함: 공항·산 같은 장소, 결과 없음, 모양이 다른 응답은 null', async () => {
    respond({ results: [place({ feature_code: 'AIRP' })] })
    expect(await findPlace('Paris', 48.85, 2.35)).toBeNull()
    respond({ generationtime_ms: 1 })
    expect(await findPlace('Paris', 48.85, 2.35)).toBeNull()
    respond({ results: 'oops' })
    expect(await findPlace('Paris', 48.85, 2.35)).toBeNull()
  })

  describe('검색에 없는 곳 (이름 적는 법이 다른 도시, 외국 소도시 일부)', () => {
    const dict = (id: number, name: string, countryCode: string, lat: number, lng: number): Place => ({ id, name, countryCode, admin1: '', lat, lng, names: [name], keys: [name] })
    const CHEONAN = place({ id: 1845759, name: 'Cheonan', latitude: 36.81, longitude: 127.15, country_code: 'KR', timezone: 'Asia/Seoul', country: 'South Korea', admin1: 'Chungcheongnam-do', admin2: 'Seobuk-gu' })

    it('지도의 이름·좌표 그대로 열고, 나라·시간대는 가장 가까운 도시 것, 이름엔 그 도시도 (같은 이름 마을과 방이 섞이지 않게)', async () => {
      vi.mocked(loadPlaces).mockResolvedValueOnce([dict(1, 'Seoul', 'KR', 37.6, 127), dict(1845759, 'Cheonan', 'KR', 36.8, 127.2)])
      respond({ generationtime_ms: 1 })
      respond(CHEONAN)
      expect(await findPlace('Baebang-eup', 36.77, 127.05)).toMatchObject({
        name: 'Baebang-eup (Cheonan, South Korea)', lat: 36.77, lng: 127.05, timezone: 'Asia/Seoul', countryCode: 'KR', priority: 3,
      })
      expect([urlOf(1).pathname, urlOf(1).searchParams.get('id')]).toEqual(['/v1/get', '1845759'])
    })

    it('이름이 같은 옆 마을(약 40km)이 검색돼도 그곳이 아니라 누른 곳을 연다', async () => {
      vi.mocked(loadPlaces).mockResolvedValueOnce([dict(1845759, 'Cheonan', 'KR', 36.8, 127.2)])
      respond({ results: [{ ...CHEONAN, name: 'Nam', latitude: 37.13, longitude: 127.05 }] })
      respond(CHEONAN)
      expect(await findPlace('Nam', 36.77, 127.05)).toMatchObject({ lat: 36.77, lng: 127.05 })
    })

    it('막혀야 함: 300km 안에 도시가 없으면 null, 사전이나 도시 정보를 못 받으면 던진다', async () => {
      vi.mocked(loadPlaces).mockResolvedValueOnce([dict(1845759, 'Cheonan', 'KR', 36.8, 127.2)])
      respond({ results: [] })
      expect(await findPlace('Nowhere', 0, 0)).toBeNull()
      vi.mocked(loadPlaces).mockRejectedValueOnce(new Error('places.json 503'))
      respond({ results: [] })
      await expect(findPlace('Baebang-eup', 36.77, 127.05)).rejects.toThrow('places.json 503')
      vi.mocked(loadPlaces).mockResolvedValueOnce([dict(1845759, 'Cheonan', 'KR', 36.8, 127.2)])
      respond({ results: [] })
      fetchMock.mockImplementationOnce(() => Promise.resolve({ ok: false, status: 503 } as Response))
      await expect(findPlace('Baebang-eup', 36.77, 127.05)).rejects.toThrow('geocoding get 503')
    })
  })

  it('이름은 주소에 맞게 바꿔 보낸다 (공백·한글·&)', async () => {
    respond({ results: [] })
    await findPlace('Ho Chi Minh & 호치민', 10.8, 106.6)
    expect(urlOf(0).searchParams.get('name')).toBe('Ho Chi Minh & 호치민')
  })

  it('서버 오류·연결 실패는 던진다 (못 찾음과 구분해 알림이 다름)', async () => {
    fetchMock.mockImplementationOnce(() => Promise.resolve({ ok: false, status: 503, json: async () => ({}) } as Response))
    await expect(findPlace('Paris', 48.85, 2.35)).rejects.toThrow('geocoding 503')
    fetchMock.mockImplementationOnce(() => Promise.reject(new TypeError('Failed to fetch')))
    await expect(findPlace('Paris', 48.85, 2.35)).rejects.toThrow('Failed to fetch')
  })
})

describe('placeById (도시 사전에서 고른 장소 → 도시)', () => {
  it('/get?id=…&language=en 한 번으로, Enter 검색 결과와 똑같은 도시 (이름·시간대·통화)', async () => {
    const { result } = renderHook(() => useGeocoding())
    const viaSearch = await search(result, 'Paris', found([PARIS]))
    fetchMock.mockClear()
    let city: City | null = null
    await act(async () => {
      const p = result.current.placeById(2988507)
      pending['id:2988507'](ok(PARIS))
      city = await p
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect([urlOf(0).pathname, urlOf(0).searchParams.get('id'), urlOf(0).searchParams.get('language')]).toEqual(['/v1/get', '2988507', 'en'])
    expect(city).toEqual(viaSearch![0])
    expect(result.current.loading).toBe(false)
  })

  it('막혀야 함: 받기 실패는 null과 실패 알림, 장소가 아닌 결과(공항)도 null', async () => {
    const { result } = renderHook(() => useGeocoding())
    let out: City | null = PARIS as unknown as City
    await act(async () => {
      const p = result.current.placeById(1)
      pending['id:1']({ ok: false, status: 404, json: async () => ({}) } as Response)
      out = await p
    })
    expect(out).toBeNull()
    expect(toast.error).toHaveBeenCalledTimes(1)
    await act(async () => {
      const p = result.current.placeById(2)
      pending['id:2'](ok(place({ id: 2, feature_code: 'AIRP' })))
      out = await p
    })
    expect(out).toBeNull()
    expect(toast.error).toHaveBeenCalledTimes(2)
    expect(result.current.loading).toBe(false)
  })

  it('고르는 중에 검색창을 닫으면(setResults) 늦게 온 결과는 버리고 알림도 없음', async () => {
    const { result } = renderHook(() => useGeocoding())
    let out: City | null = PARIS as unknown as City
    await act(async () => {
      const p = result.current.placeById(2988507)
      result.current.setResults([])
      pending['id:2988507'](ok(PARIS))
      out = await p
    })
    expect(out).toBeNull()
    expect(toast.error).not.toHaveBeenCalled()
    expect(result.current.loading).toBe(false)
  })
})
