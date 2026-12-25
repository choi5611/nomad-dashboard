import { render, screen, fireEvent, act } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { toast } from 'sonner'
import { useStore, type City } from '@/store/useStore'
import CitySearch from './CitySearch'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))

const city = (name: string, countryCode: string, names?: Record<string, string>, aliases?: string[]): City =>
  ({ name, lat: 0, lng: 0, timezone: 'UTC', countryCode, currencyCode: 'USD', names, aliases })
const TOKYO = city('Tokyo', 'JP', { ko: '도쿄', ja: '東京' }, ['동경'])
const VIENNA = city('Vienna', 'AT', { ko: '빈', de: 'Wien' }, ['비엔나'])
const SEOUL = city('Seoul', 'KR', { ko: '서울' })

const fetchMock = vi.fn()
const photon = (features: unknown[]) => ({ ok: true, json: async () => ({ features }) }) as Response

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['ko-KR'])
  useStore.setState({ cities: [SEOUL, TOKYO, VIENNA], selectedCity: SEOUL, discoveredCity: null })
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
    expect(screen.getByText(/Tokyo · JP/)).toBeInTheDocument()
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
    expect(screen.queryByText('전 세계 데이터베이스 검색하기')).toBeNull()
    type('빈')
    expect(screen.getByText('빈')).toBeInTheDocument()
  })

  it('막혀야 함: 한글 조합 중 Enter로는 전 세계 검색을 보내지 않음, 조합이 끝난 Enter는 보냄', async () => {
    fetchMock.mockResolvedValue(photon([]))
    render(<CitySearch />)
    type('오사카')
    fireEvent.keyDown(input(), { key: 'Enter', isComposing: true })
    expect(fetchMock).not.toHaveBeenCalled()
    await act(async () => {
      fireEvent.keyDown(input(), { key: 'Enter' })
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(new URL(fetchMock.mock.calls[0][0]).searchParams.get('q')).toBe('오사카')
  })

  it('되어야 함: 전 세계 검색이 아무것도 못 찾으면 영어·현지 이름 안내, 검색어를 고치면 사라짐', async () => {
    fetchMock.mockResolvedValue(photon([]))
    render(<CitySearch />)
    type('오사카')
    await act(async () => {
      fireEvent.click(screen.getByText('전 세계 데이터베이스 검색하기'))
    })
    expect(screen.getByText(/영어나 현지 이름으로 찾아 보세요/)).toBeInTheDocument()
    type('Osaka')
    expect(screen.queryByText(/영어나 현지 이름으로 찾아 보세요/)).toBeNull()
  })

  it('막혀야 함: 한 글자(빈)로 전 세계 검색을 누르면 요청도, 못 찾음 안내도 없음 (위의 등록 도시 결과만)', async () => {
    render(<CitySearch />)
    type('빈')
    await act(async () => {
      fireEvent.click(screen.getByText('전 세계 데이터베이스 검색하기'))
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
      fireEvent.click(screen.getByText('전 세계 데이터베이스 검색하기'))
    })
    expect(toast.error).toHaveBeenCalledTimes(1)
    expect(screen.queryByText(/영어나 현지 이름으로 찾아 보세요/)).toBeNull()
  })
})
