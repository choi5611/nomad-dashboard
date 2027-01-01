import { render, screen, fireEvent, act } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { toast } from 'sonner'
import { useStore, type City } from '@/store/useStore'
import { loadPlacesFor, parsePlaces } from '@/utils/places'
import CitySearch from './CitySearch'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))
// 사전 파일 받기만 가짜로 (검색은 실제 코드). 테스트마다 사전 내용을 정함
vi.mock('@/utils/places', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/utils/places')>()), loadPlaces: async () => [], loadPlacesFor: vi.fn() }))

const city = (name: string, countryCode: string, names?: Record<string, string>, aliases?: string[]): City =>
  ({ name, lat: 0, lng: 0, timezone: 'UTC', countryCode, currencyCode: 'USD', names, aliases })
const TOKYO = city('Tokyo', 'JP', { ko: '도쿄', ja: '東京' }, ['동경'])
const VIENNA = city('Vienna', 'AT', { ko: '빈', de: 'Wien' }, ['비엔나'])
const SEOUL = city('Seoul', 'KR', { ko: '서울' })

const fetchMock = vi.fn()
const geo = (results: unknown[]) => ({ ok: true, json: async () => ({ results }) }) as Response

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['ko-KR'])
  useStore.setState({ cities: [SEOUL, TOKYO, VIENNA], selectedCity: SEOUL, discoveredCity: null })
  vi.mocked(loadPlacesFor).mockImplementation(async () => [])
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const input = () => screen.getByPlaceholderText(/어디로 떠날까요/)
const type = (q: string) => {
  fireEvent.focus(input())
  fireEvent.change(input(), { target: { value: q } })
}

describe('CitySearch 여러 언어 (D-19)', () => {
  it('되어야 함: 다른 표기(동경)로 찾으면 브라우저 언어 이름(도쿄)과 영어 이름이 보이고, 누르면 그 도시', () => {
    render(<CitySearch />)
    type('동경')
    expect(screen.getByText('도쿄')).toBeInTheDocument()
    expect(screen.getByText(/Tokyo · 일본/)).toBeInTheDocument()
    expect(screen.queryByText('서울')).toBeNull()
    fireEvent.click(screen.getByText('도쿄'))
    expect(useStore.getState().selectedCity?.name).toBe('Tokyo') // 저장·비교는 영어 이름 그대로
  })

  it('되어야 함: 나라 이름(일본)·일본어(東京)로도', () => {
    render(<CitySearch />)
    type('일본')
    expect(screen.getByText('도쿄')).toBeInTheDocument()
    type('東京')
    expect(screen.getByText('도쿄')).toBeInTheDocument()
  })

  it('엣지: 한글 한 글자 이름(빈)은 1자부터, 영문 한 글자는 목록을 열지 않음', () => {
    render(<CitySearch />)
    type('v') // (닫히는 애니메이션이 jsdom에 남아 열린 뒤가 아니라 처음에 확인)
    expect(screen.queryByText('다른 곳 더 찾기')).toBeNull()
    type('빈')
    expect(screen.getByText('빈')).toBeInTheDocument()
  })

  it('막혀야 함: 한글 조합 중 Enter로는 전 세계 검색을 보내지 않음, 조합이 끝난 Enter는 보냄', async () => {
    fetchMock.mockResolvedValue(geo([]))
    render(<CitySearch />)
    type('오사카')
    fireEvent.keyDown(input(), { key: 'Enter', isComposing: true })
    expect(fetchMock).not.toHaveBeenCalled()
    await act(async () => {
      fireEvent.keyDown(input(), { key: 'Enter' })
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(new URL(fetchMock.mock.calls[0][0]).searchParams.get('name')).toBe('오사카')
  })

  it('되어야 함: 전 세계 검색이 아무것도 못 찾으면 영어·현지 이름 안내, 검색어를 고치면 사라짐', async () => {
    fetchMock.mockResolvedValue(geo([]))
    render(<CitySearch />)
    type('오사카')
    await act(async () => {
      fireEvent.click(screen.getByText('다른 곳 더 찾기'))
    })
    expect(screen.getByText(/영어나 현지 이름으로 찾아 보세요/)).toBeInTheDocument()
    type('Osaka')
    expect(screen.queryByText(/영어나 현지 이름으로 찾아 보세요/)).toBeNull()
  })

  it('막혀야 함: 한 글자(빈)로 전 세계 검색을 누르면 요청도, 못 찾음 안내도 없음 (위의 등록 도시 결과만)', async () => {
    render(<CitySearch />)
    type('빈')
    await act(async () => {
      fireEvent.click(screen.getByText('다른 곳 더 찾기'))
    })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(screen.getByText('빈')).toBeInTheDocument()
    expect(screen.queryByText(/영어나 현지 이름으로 찾아 보세요/)).toBeNull()
  })

  it('막혀야 함: 검색이 실패(오류)면 이름 안내 대신 실패 알림만', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 503, json: async () => ({}) } as Response)
    render(<CitySearch />)
    type('오사카')
    await act(async () => {
      fireEvent.click(screen.getByText('다른 곳 더 찾기'))
    })
    expect(toast.error).toHaveBeenCalledTimes(1)
    expect(screen.queryByText(/영어나 현지 이름으로 찾아 보세요/)).toBeNull()
  })
})

// 사전(public/places.json 모양): 인구 많은 순. 발리 창구는 cities15000에 없어 별명으로 넣은 행과 같은 값
const DICT = parsePlaces({
  regions: [['FR', ''], ['ID', ''], ['US', 'Texas'], ['JP', '']],
  id: [2988507, 1622846, 7302529, 4717560, 1850147],
  name: ['Paris', 'Ubud', 'Canggu', 'Paris', 'Tokyo'],
  region: [0, 1, 1, 2, 3],
  lat: [489, -85, -86, 337, 0],
  lng: [23, 1153, 1151, -956, 0],
  terms: [['파리'], ['우붓'], ['창구', '짱구'], [], ['도쿄']],
})
// Open-Meteo 실제 응답 모양 (2026-12-28 /v1/get?id=7302529·2988507&language=en)
const CANGGU_OM = { id: 7302529, name: 'Canggu', latitude: -8.64009, longitude: 115.14011, feature_code: 'PPL', country_code: 'ID', timezone: 'Asia/Makassar', country: 'Indonesia', admin1: 'Bali' }
const PARIS_OM = { id: 2988507, name: 'Paris', latitude: 48.85341, longitude: 2.3488, feature_code: 'PPLC', country_code: 'FR', timezone: 'Europe/Paris', country: 'France', admin1: 'Île-de-France Region' }
const ok = (body: unknown) => ({ ok: true, json: async () => body }) as Response
const options = () => screen.queryAllByRole('option')
const optionNames = () => options().map((o) => o.textContent)

describe('CitySearch 도시 사전 자동완성', () => {
  beforeEach(() => {
    vi.mocked(loadPlacesFor).mockImplementation(async () => DICT)
  })

  it('되어야 함: 입력하는 동안 Enter 없이 후보가 뜨고(한글 별명), 고르면 Open-Meteo 영어 이름으로 탐사 핀', async () => {
    fetchMock.mockResolvedValue(ok(CANGGU_OM))
    render(<CitySearch />)
    type('창구')
    expect(await screen.findByText('창구')).toBeInTheDocument()
    expect(screen.getByText(/Canggu · 인도네시아/)).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled() // 고르기 전에는 네트워크 없음
    await act(async () => {
      fireEvent.click(screen.getByText('창구'))
    })
    const url = new URL(fetchMock.mock.calls[0][0])
    expect([url.pathname, url.searchParams.get('id'), url.searchParams.get('language')]).toEqual(['/v1/get', '7302529', 'en'])
    expect(useStore.getState().selectedCity).toMatchObject({ name: 'Canggu (Bali, Indonesia)', countryCode: 'ID', timezone: 'Asia/Makassar', priority: 3 })
    expect(useStore.getState().discoveredCity?.name).toBe('Canggu (Bali, Indonesia)')
    expect(input()).toHaveValue('')
  })

  it('되어야 함: 사전에서 고른 도시 = Enter(전 세계 검색)로 고른 같은 장소 (이름이 같아야 도시 채팅방이 하나)', async () => {
    fetchMock.mockImplementation(async (u: string) => (new URL(u).pathname === '/v1/search' ? geo([PARIS_OM]) : ok(PARIS_OM)))
    render(<CitySearch />)
    type('Paris')
    await act(async () => {
      fireEvent.keyDown(input(), { key: 'Enter' })
    })
    const enterResult = (await screen.findAllByText('Paris'))[0]
    expect(screen.queryByText('Paris (Île-de-France Region, France)')).toBeNull() // 사전 후보와 같은 곳은 결과에 한 번 더 나오지 않음
    await act(async () => {
      fireEvent.click(enterResult)
    })
    const viaEnter = useStore.getState().selectedCity

    type('파리')
    const dictResult = await screen.findByText('파리')
    await act(async () => {
      fireEvent.click(dictResult)
    })
    expect(viaEnter?.name).toBe('Paris (Île-de-France Region, France)')
    expect(useStore.getState().selectedCity).toEqual({ ...viaEnter, names: { ko: '파리' } }) // 한글로 찾았으면 그 이름으로 보임
  })

  it('되어야 함: 이미 등록된 도시(이름 Paris)면 등록 도시로 — Enter 검색과 같은 규칙(약 15km)이라 방이 갈리지 않음', async () => {
    const PARIS_DB = { ...city('Paris', 'FR'), lat: 48.8566, lng: 2.3522, id: 'db-paris' }
    useStore.setState({ cities: [SEOUL, TOKYO, VIENNA, PARIS_DB] })
    fetchMock.mockResolvedValue(ok(PARIS_OM))
    render(<CitySearch />)
    type('파리') // 등록 도시엔 한글 이름이 없어 사전 후보로만 뜸
    const dictResult = await screen.findByText('파리')
    await act(async () => {
      fireEvent.click(dictResult)
    })
    expect(useStore.getState().selectedCity).toBe(PARIS_DB)
    expect(useStore.getState().discoveredCity).toBeNull()
  })

  it('되어야 함: 등록 도시와 같은 자리의 사전 후보는 숨겨 목록에 한 번만', async () => {
    render(<CitySearch />)
    type('도쿄') // 등록 도시 Tokyo(0, 0)와 사전 Tokyo(0, 0)
    await screen.findByRole('option', { name: /Tokyo · 일본/ })
    await new Promise((r) => setTimeout(r, 300)) // 자동완성(0.15초 뒤)이 돈 다음에 확인
    expect(screen.getAllByText('도쿄')).toHaveLength(1)
  })

  it('되어야 함: 이름·나라가 같은 등록 도시가 약 20km 떨어져 있어도(운영 발리) 사전 후보는 숨김 — 같은 이름이라도 먼 곳은 보임', async () => {
    // 운영 등록 발리(-8.4095, 115.1889)와 사전 발리(-8.3, 115.0, 섬 가운데): 15km 규칙만으론 두 번 보였음
    const BALI_DB = { ...city('Bali', 'ID', { ko: '발리' }), lat: -8.4095, lng: 115.1889, id: 'db-bali' }
    useStore.setState({ cities: [SEOUL, BALI_DB] })
    vi.mocked(loadPlacesFor).mockImplementation(async () =>
      parsePlaces({
        regions: [['ID', ''], ['ID', 'Aceh']],
        id: [1650534, 9999001],
        name: ['Bali', 'Bali'],
        region: [0, 1],
        lat: [-83, 50],
        lng: [1150, 955],
        terms: [['발리'], ['발리']],
      }),
    )
    render(<CitySearch />)
    type('발리')
    await screen.findByRole('option', { name: /Bali · 인도네시아/ })
    await new Promise((r) => setTimeout(r, 300)) // 자동완성(0.15초 뒤)이 돈 다음에 확인
    expect(optionNames().filter((n) => /발리/.test(n ?? ''))).toHaveLength(2) // 등록 발리 + 먼 곳(아체) 발리
    expect(optionNames().some((n) => /Aceh/.test(n ?? ''))).toBe(true)
  })

  it('되어야 함: 같은 이름은 인구 많은 순, 같은 나라 같은 이름이 아니면 행정구역 없이', async () => {
    render(<CitySearch />)
    type('pa')
    await screen.findByText(/Texas/)
    const names = optionNames()
    expect(names.findIndex((n) => /^Paris.*프랑스/.test(n ?? ''))).toBeLessThan(names.findIndex((n) => /^Paris.*Texas/i.test(n ?? '')))
  })

  it('되어야 함: ↓↑로 후보를 옮기고(끝에서 처음으로) Enter로 고름, 화면 읽기 프로그램에 지금 후보를 알림', async () => {
    fetchMock.mockResolvedValue(ok(CANGGU_OM))
    render(<CitySearch />)
    type('ub')
    await screen.findByText('Ubud')
    expect(input()).toHaveAttribute('role', 'combobox')
    expect(input()).toHaveAttribute('aria-expanded', 'true')
    fireEvent.keyDown(input(), { key: 'ArrowDown' })
    const first = options()[0]
    expect(first).toHaveAttribute('aria-selected', 'true')
    expect(input()).toHaveAttribute('aria-activedescendant', first.id)
    fireEvent.keyDown(input(), { key: 'ArrowUp' }) // 처음에서 위 → 마지막(전 세계 검색)
    expect(options().at(-1)).toHaveAttribute('aria-selected', 'true')
    expect(options().at(-1)).toHaveTextContent('다른 곳 더 찾기')
    fireEvent.keyDown(input(), { key: 'ArrowDown' }) // 마지막에서 아래 → 처음
    expect(options()[0]).toHaveAttribute('aria-selected', 'true')
    fetchMock.mockResolvedValue(ok({ ...CANGGU_OM, id: 1622846, name: 'Ubud', latitude: -8.5098, longitude: 115.2654 }))
    await act(async () => {
      fireEvent.keyDown(input(), { key: 'Enter' })
    })
    expect(new URL(fetchMock.mock.calls[0][0]).searchParams.get('id')).toBe('1622846') // 전 세계 검색이 아니라 고른 후보
    expect(useStore.getState().selectedCity?.name).toBe('Ubud (Bali, Indonesia)')
  })

  it('되어야 함: 후보를 고르지 않은 Enter는 지금처럼 전 세계 검색, Esc는 검색창을 닫음', async () => {
    fetchMock.mockResolvedValue(geo([]))
    render(<CitySearch />)
    type('ub')
    await screen.findByText('Ubud')
    await act(async () => {
      fireEvent.keyDown(input(), { key: 'Enter' })
    })
    expect(new URL(fetchMock.mock.calls[0][0]).pathname).toBe('/v1/search')
    fireEvent.keyDown(input(), { key: 'Escape' })
    expect(input()).toHaveValue('')
    expect(input()).toHaveAttribute('aria-expanded', 'false')
    fireEvent.change(input(), { target: { value: 'ub' } }) // 닫은 뒤 (포커스 그대로) 다시 입력하면 다시 열림
    expect(input()).toHaveAttribute('aria-expanded', 'true')
  })

  it('되어야 함: 전 세계 검색 결과가 오면 사전 후보는 위에 남고(같은 곳은 한 번만) 결과가 뒤에, 검색어를 고치면 결과는 지움', async () => {
    fetchMock.mockResolvedValue(geo([CANGGU_OM, { ...CANGGU_OM, id: 1, name: 'Cancún', latitude: 21.17, longitude: -86.85, country_code: 'MX', country: 'Mexico', admin1: 'Quintana Roo', population: 542043 }]))
    render(<CitySearch />)
    type('can')
    await screen.findByText('Canggu')
    await act(async () => {
      fireEvent.keyDown(input(), { key: 'Enter' })
    })
    expect(await screen.findByText(/^Mexico > Quintana Roo/)).toBeInTheDocument()
    expect(screen.getByText('Canggu')).toBeInTheDocument()
    expect(screen.queryByText('Canggu (Bali, Indonesia)')).toBeNull()
    type('cang')
    expect(screen.queryByText(/^Mexico > Quintana Roo/)).toBeNull()
    expect(await screen.findByText('Canggu')).toBeInTheDocument()
  })

  it('되어야 함: 전 세계 검색이 위에 이미 있는 곳만 찾으면 더 없다고 알림 (눌러도 아무 일이 없어 보이던 것), 검색어를 고치면 사라짐', async () => {
    fetchMock.mockResolvedValue(geo([CANGGU_OM]))
    render(<CitySearch />)
    type('canggu')
    await screen.findByText('Canggu')
    await act(async () => {
      fireEvent.keyDown(input(), { key: 'Enter' })
    })
    expect(await screen.findByText(/위에 나온 곳 말고는 더 없어요/)).toBeInTheDocument()
    type('cang')
    expect(screen.queryByText(/위에 나온 곳 말고는/)).toBeNull()
  })

  it('막혀야 함: 후보를 바꿔 입력하면 고른 후보가 풀려 Enter가 엉뚱한 도시를 고르지 않음', async () => {
    fetchMock.mockResolvedValue(geo([]))
    render(<CitySearch />)
    type('ub')
    await screen.findByText('Ubud')
    fireEvent.keyDown(input(), { key: 'ArrowDown' })
    type('can')
    await screen.findByText('Canggu')
    expect(input()).not.toHaveAttribute('aria-activedescendant')
    await act(async () => {
      fireEvent.keyDown(input(), { key: 'Enter' })
    })
    expect(new URL(fetchMock.mock.calls[0][0]).pathname).toBe('/v1/search')
  })

  it('막혀야 함: 고른 후보의 Open-Meteo 받기가 실패하면 도시를 바꾸지 않고 실패 알림 (사전 이름으로 저장하지 않음)', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 503, json: async () => ({}) } as Response)
    render(<CitySearch />)
    type('창구')
    const canggu = await screen.findByText('창구')
    await act(async () => {
      fireEvent.click(canggu)
    })
    expect(toast.error).toHaveBeenCalledTimes(1)
    expect(useStore.getState().selectedCity).toBe(SEOUL)
    expect(useStore.getState().discoveredCity).toBeNull()
  })

  it('막혀야 함: 사전 파일을 못 받아도 검색은 그대로 — 알림 없이 기록만, Enter는 지금처럼 Open-Meteo 검색', async () => {
    vi.mocked(loadPlacesFor).mockImplementation(async () => {
      throw new Error('places 404')
    })
    fetchMock.mockResolvedValue(geo([{ ...PARIS_OM, id: 1853909, name: 'Osaka', latitude: 34.69, longitude: 135.5, country_code: 'JP', country: 'Japan', admin1: 'Osaka' }]))
    render(<CitySearch />)
    type('Osaka')
    await act(async () => {
      fireEvent.keyDown(input(), { key: 'Enter' })
    })
    expect(await screen.findByText(/^Japan > Osaka/)).toBeInTheDocument()
    expect(new URL(fetchMock.mock.calls[0][0]).searchParams.get('name')).toBe('Osaka')
    expect(toast.error).not.toHaveBeenCalled()
    expect(console.error).toHaveBeenCalled()
  })

  it('되어야 함: 이름에 검색어가 든 곳이 모두 주소와 함께 (여수 → 여수, 여수동), 한글을 치면 한글 사전을 더 받음', async () => {
    vi.mocked(loadPlacesFor).mockImplementation(async (script) =>
      script !== 'ko' ? DICT : parsePlaces({ regions: [['KR', '경기도 > 성남시'], ['KR', '전라남도'], ['KR', '서울특별시']], id: [3, 1, 2], name: ['Yeosu-dong', 'Yeosu', 'Yeoksam-dong'], region: [0, 1, 2], lat: [374, 347, 375], lng: [1272, 1277, 1270], terms: [['여수동'], ['여수'], ['역삼동']] }),
    )
    render(<CitySearch />)
    type('여수')
    expect(await screen.findByText(/대한민국 > 경기도 > 성남시/)).toBeInTheDocument()
    expect(optionNames().slice(0, 2)).toEqual([expect.stringMatching(/^여수Yeosu · 대한민국 > 전라남도/), expect.stringMatching(/^여수동/)])
    expect(options()).toHaveLength(3) // 둘 + 전 세계 검색 버튼
    expect(vi.mocked(loadPlacesFor).mock.calls).toEqual([[], [], ['ko']]) // 기본은 받아 둔 것을 다시 씀
  })

  it('되어야 함: 글자 사전을 받는 동안(느린 망)에도 기본 사전 후보가 보임', async () => {
    vi.mocked(loadPlacesFor).mockImplementation((script) => (script ? new Promise(() => {}) : Promise.resolve(DICT)))
    render(<CitySearch />)
    type('창구')
    expect(await screen.findByText('창구')).toBeInTheDocument()
  })

  it('막혀야 함: 후보를 고른 뒤 글자 사전이 늦게 와 목록이 늘면 고른 것이 풀림 (Enter가 엉뚱한 곳을 고르지 않게)', async () => {
    let late: (v: typeof DICT) => void = () => {}
    vi.mocked(loadPlacesFor).mockImplementation((script) => (script ? new Promise((r) => { late = r }) : Promise.resolve([])))
    render(<CitySearch />)
    type('창구')
    fireEvent.keyDown(input(), { key: 'ArrowDown' })
    expect(options()[0]).toHaveTextContent('다른 곳 더 찾기')
    expect(options()[0]).toHaveAttribute('aria-selected', 'true')
    await act(async () => late(DICT))
    await screen.findByText('창구')
    expect(options()[0]).toHaveTextContent('창구')
    expect(input()).not.toHaveAttribute('aria-activedescendant')
  })

  it('막혀야 함: 늦게 온 앞 글자의 사전이 지금 글자의 사전을 덮지 않음', async () => {
    let late: (v: typeof DICT) => void = () => {}
    vi.mocked(loadPlacesFor).mockImplementation((script) => (script === 'han' ? new Promise((r) => { late = r }) : Promise.resolve(DICT)))
    render(<CitySearch />)
    type('東')
    type('창구')
    await screen.findByText('창구')
    await act(async () => late([]))
    expect(screen.getByText('창구')).toBeInTheDocument()
  })

  it('사전은 검색창에 처음 들어갈 때 받는다 (화면을 열기만 해서는 받지 않음)', async () => {
    render(<CitySearch />)
    expect(loadPlacesFor).not.toHaveBeenCalled()
    fireEvent.focus(input())
    expect(loadPlacesFor).toHaveBeenCalledTimes(1)
  })
})
