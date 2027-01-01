import type { ReactNode } from 'react'
import { render, screen, act, fireEvent, cleanup, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { User } from '@supabase/supabase-js'
import { useStore, type City } from '@/store/useStore'
import { useAuth } from '@/store/useAuth'
import type { Profile } from '@/types/profile'
import DashboardOverlay from './DashboardOverlay'
import { useLocale } from '@/store/useLocale'
import { defaultAvatar } from '@/utils/media'

type Pending<T> = { userId?: string; cityId?: string; resolve: (r: T) => void }
const h = vi.hoisted(() => ({
  lists: [] as Pending<{ data: unknown; error: unknown }>[],
  inserts: [] as Pending<{ error: unknown }>[],
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  mobile: true,
}))

// visits 목록 조회(useVisits)·인증 응답을 테스트가 정한 순서로 돌려준다
vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => {
      const filters: Record<string, string> = {}
      const q = {
        select: () => q,
        eq: (col: string, val: string) => {
          filters[col] = val
          return q
        },
        order: () => new Promise((resolve) => h.lists.push({ userId: filters.user_id, resolve })),
        insert: (row: { user_id: string; city_id: string }) =>
          new Promise((resolve) => h.inserts.push({ userId: row.user_id, cityId: row.city_id, resolve })),
      }
      return q
    },
  },
}))
vi.mock('sonner', () => ({ toast: h.toast }))
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => h.mobile }))
vi.mock('@/components/community/NotificationCenter', () => ({ default: () => null }))
vi.mock('./WeatherWidget', () => ({ default: () => <i data-testid="weather" /> }))
vi.mock('./ExchangeRateWidget', () => ({ default: () => <i data-testid="rate" /> }))
vi.mock('./ClockWidget', () => ({ default: () => <i data-testid="clock" /> }))
vi.mock('./OpenReportBadge', () => ({ default: () => <span data-testid="open-report-badge" /> }))

const registerCity = vi.fn(async (_city: City) => {})
const city = (name: string, countryCode: string): City => ({ name, lat: 0, lng: 0, timezone: 'UTC', countryCode, currencyCode: 'USD' })
const SEOUL = city('Seoul', 'KR')
const TOKYO = city('Tokyo', 'JP')

const signIn = (id: string) =>
  act(() => useAuth.setState({ user: { id } as User, profile: { id, country_code: 'KR' } as Profile, fetchProfile: vi.fn() }))
const select = (c: City) => act(() => useStore.setState({ selectedCity: c }))
// Query 알림(setTimeout 0)까지 끝나게 기다린다
const settle = () => new Promise((r) => setTimeout(r, 10))
// 그 사용자의 마지막 방문 목록 조회에 답한다 (방문한 도시 id들)
const answer = async (cities: string[], userId = 'u1') => {
  const list = h.lists.filter((l) => l.userId === userId).at(-1)!
  const data = cities.map((c, i) => ({ id: `v${i}`, user_id: userId, city_id: c, created_at: '2026-12-01T00:00:00Z' }))
  await act(async () => {
    list.resolve({ data, error: null })
    await settle()
  })
}
const insertDone = (i: number, error: unknown = null) =>
  act(async () => {
    h.inserts[i].resolve({ error })
    await settle()
  })
const verified = () => screen.queryByText('방문 완료')

let client: QueryClient
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
const renderOverlay = () => render(<DashboardOverlay />, { wrapper })

beforeEach(() => {
  h.lists = []
  h.inserts = []
  h.toast.success.mockClear()
  h.toast.error.mockClear()
  h.toast.info.mockClear()
  h.mobile = true
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  registerCity.mockReset().mockResolvedValue(undefined)
  useStore.setState({ selectedCity: SEOUL, cities: [], isChatOpen: false, isSidebarOpen: false, registerCity })
  useAuth.setState({ user: null, profile: null, loading: false })
  localStorage.clear()
})

describe('DashboardOverlay 방문 인증', () => {
  it('방문한 도시는 Verified, 안 간 도시는 인증 버튼', async () => {
    signIn('u1')
    renderOverlay()
    await answer(['seoul'])
    expect(await screen.findByText('방문 완료')).toBeInTheDocument() // 전체 테스트로 바쁠 때 settle(10ms)보다 늦게 그려질 수 있음

    select(TOKYO)
    expect(verified()).not.toBeInTheDocument()
    expect(screen.getByText('인증 불가')).toBeInTheDocument()
  })

  it('다른 나라 도시의 "인증 불가"를 누르면 까닭을 알리고, 인증은 보내지 않는다', async () => {
    signIn('u1')
    renderOverlay()
    await answer([])
    select(TOKYO)
    fireEvent.click(screen.getByText('인증 불가'))
    expect(h.toast.info).toHaveBeenCalledWith('지금 접속한 나라의 도시만 방문 인증할 수 있어요')
    expect(h.inserts).toHaveLength(0)
  })

  it.each([['프로필을 못 받음', null], ['서버가 나라를 모름', { id: 'u1', country_code: null } as Profile]])(
    '막혀야 함: %s → 다른 나라라고 하지 않고, 확인하지 못했다고 알리며 프로필을 다시 받는다',
    async (_name, profile) => {
      signIn('u1')
      act(() => useAuth.setState({ profile }))
      h.toast.info.mockClear()
      renderOverlay()
      await answer([])
      fireEvent.click(screen.getByText('인증 불가'))
      expect(h.toast.info).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('확인하지 못했어요'))
      expect(useAuth.getState().fetchProfile).toHaveBeenCalledExactlyOnceWith('u1', true)
      expect(h.inserts).toHaveLength(0)
    },
  )

  it('도시를 바꿔도 방문 기록을 다시 요청하지 않는다 (사용자당 한 번, 메달·여행 기록과 같은 캐시)', async () => {
    signIn('u1')
    renderOverlay()
    await answer(['tokyo'])

    select(TOKYO)
    expect(verified()).toBeInTheDocument()
    select(SEOUL)
    expect(verified()).not.toBeInTheDocument()

    expect(h.lists).toHaveLength(1)
  })

  it('방문 기록 응답 전에는 Verified를 띄우지 않는다', () => {
    signIn('u1')
    renderOverlay()

    expect(verified()).not.toBeInTheDocument()
    expect(screen.getByText('방문 인증')).toBeInTheDocument()
  })

  it('다른 계정으로 바뀌면 응답 전에도 앞사람의 Verified가 보이지 않는다', async () => {
    signIn('u1')
    renderOverlay()
    await answer(['seoul'])

    signIn('u2')
    expect(verified()).not.toBeInTheDocument()

    await answer(['seoul'], 'u2')
    expect(verified()).toBeInTheDocument()
  })

  it('앞 계정 응답이 늦게 와도 지금 계정 화면에 Verified가 붙지 않는다', async () => {
    signIn('u1')
    renderOverlay()
    signIn('u2')

    await answer([], 'u2')
    await answer(['seoul'], 'u1')

    expect(verified()).not.toBeInTheDocument()
  })

  it('인증을 누르고 응답 전에 다른 도시로 옮기면 그 도시에는 Verified가 붙지 않는다', async () => {
    signIn('u1')
    renderOverlay()
    await answer([])
    fireEvent.click(screen.getByText('방문 인증'))
    await act(async () => {}) // 도시 등록 확인을 기다림

    select(TOKYO)
    await insertDone(0)

    expect(h.inserts[0]).toMatchObject({ userId: 'u1', cityId: 'seoul' })
    expect(h.toast.success).toHaveBeenCalledWith('Seoul 방문 인증 완료! (+50 XP)')
    expect(verified()).not.toBeInTheDocument()

    select(SEOUL)
    expect(verified()).toBeInTheDocument()
  })

  it('인증이 끝나면 메달·여행 기록이 쓰는 방문 목록에도 바로 들어간다', async () => {
    signIn('u1')
    renderOverlay()
    await answer(['tokyo'])
    fireEvent.click(screen.getByText('방문 인증'))
    await act(async () => {}) // 도시 등록 확인을 기다림
    await insertDone(0)

    const visits = client.getQueryData<{ city_id: string }[]>(['visits', 'u1'])
    expect(visits?.map((v) => v.city_id)).toEqual(['seoul', 'tokyo'])
    expect(verified()).toBeInTheDocument()
  })

  it('인증이 끝나면 발견 도시 핀 목록을 다시 받게 하고, 실패하면 그대로 둔다 (UX-21)', async () => {
    signIn('u1')
    renderOverlay()
    await answer([])
    client.setQueryData(['visitedSpots'], new Set<string>())
    fireEvent.click(screen.getByText('방문 인증'))
    await act(async () => {}) // 도시 등록 확인을 기다림
    await insertDone(0, { code: '23503', message: 'unknown city: seoul' })
    expect(client.getQueryState(['visitedSpots'])?.isInvalidated).toBe(false)

    fireEvent.click(screen.getByText('방문 인증'))
    await act(async () => {}) // 도시 등록 확인을 기다림
    await insertDone(1)
    expect(client.getQueryState(['visitedSpots'])?.isInvalidated).toBe(true)
  })

  it('이미 인증된 도시(중복)라는 응답이면 Verified로 바뀐다', async () => {
    signIn('u1')
    renderOverlay()
    await answer([])
    fireEvent.click(screen.getByText('방문 인증'))
    await act(async () => {}) // 도시 등록 확인을 기다림

    await insertDone(0, { code: '23505', message: 'duplicate' })

    expect(h.toast.error).toHaveBeenCalledWith('이미 방문 인증한 도시예요.')
    expect(verified()).toBeInTheDocument()
  })

  it('인증이 다른 이유로 실패하면 서버 원문 대신 한국어 이유, Verified 아님', async () => {
    signIn('u1')
    renderOverlay()
    await answer([])
    fireEvent.click(screen.getByText('방문 인증'))
    await act(async () => {}) // 도시 등록 확인을 기다림

    await insertDone(0, { code: '23503', message: 'unknown city: seoul' })

    expect(h.toast.error).toHaveBeenCalledWith('방문 인증 실패: 대상을 찾을 수 없어요. 그 사이 삭제됐을 수 있어요')
    expect(verified()).not.toBeInTheDocument()
    expect(screen.getByText('방문 인증')).toBeInTheDocument()
  })

  it('조회가 실패하면 Verified를 띄우지 않는다', async () => {
    signIn('u1')
    renderOverlay()
    const list = h.lists.at(-1)!
    await act(async () => {
      list.resolve({ data: [{ id: 'v1', city_id: 'seoul' }], error: { message: 'boom' } })
      await settle()
    })

    expect(verified()).not.toBeInTheDocument()
  })

  it('로그인 안 했으면 방문 조회를 보내지 않고 배지도 없다', () => {
    renderOverlay()

    expect(h.lists).toHaveLength(0)
    expect(verified()).not.toBeInTheDocument()
    expect(screen.queryByText('방문 인증')).not.toBeInTheDocument()
  })
})

describe('DashboardOverlay 내 아바타 (N22·BUG-34, 데스크톱 헤더)', () => {
  const myAvatar = (avatar_url: string | null) => {
    h.mobile = false
    act(() => useAuth.setState({ user: { id: 'u1' } as User, profile: { id: 'u1', username: 'me', avatar_url } as Profile }))
    renderOverlay()
    return screen.getByAltText('내 프로필').getAttribute('src')
  }

  it('되어야 함: 허용된 주소(Google 프로필 사진)는 그대로', () => {
    expect(myAvatar('https://lh3.googleusercontent.com/a/abc=s96-c')).toBe('https://lh3.googleusercontent.com/a/abc=s96-c')
  })

  it('막혀야 함: 허용 목록 밖 주소는 띄우지 않고 내 id로 만든 기본 그림', () => {
    expect(myAvatar('https://tracker.example/pixel.png')).toBe(defaultAvatar('u1'))
  })

  it('엣지: 사진이 없으면 내 id로 만든 기본 그림', () => {
    expect(myAvatar(null)).toBe(defaultAvatar('u1'))
  })

  it('되어야 함: 운영자면 내 프로필 단추에 열린 신고 배지, 일반 사용자는 없음', () => {
    myAvatar(null)
    expect(screen.queryByTestId('open-report-badge')).toBeNull()
    cleanup()
    h.mobile = false
    act(() => useAuth.setState({ user: { id: 'op', app_metadata: { admin: true } } as unknown as User, profile: { id: 'op', username: 'op' } as Profile }))
    renderOverlay()
    expect(screen.getByAltText('내 프로필').closest('button')).toContainElement(screen.getByTestId('open-report-badge'))
  })
})

describe('DashboardOverlay 머리 배치 (피드를 연 채로 제목이 0px로 줄던 것)', () => {
  const header = () => document.querySelector('header')!
  it('피드를 열면 xl 아래에서는 쌓고(가로는 xl부터) 제목 칸은 최소 폭을 가짐', () => {
    h.mobile = false
    useStore.setState({ isSidebarOpen: true })
    renderOverlay()
    expect(header().className).toContain('xl:flex-row')
    expect(header().className).not.toContain('md:flex-row')
    expect(screen.getByRole('heading', { level: 1 }).closest('div.pointer-events-auto')!.className).toContain('min-w-[8rem]')
  })
  it('피드가 닫혀 있으면 지금처럼 md부터 가로', () => {
    h.mobile = false
    useStore.setState({ isSidebarOpen: false })
    renderOverlay()
    expect(header().className).toContain('md:flex-row')
    expect(header().className).not.toContain('xl:flex-row')
  })
  it('채팅 창을 열면 머리가 그 너비(400px)만큼 비켜 로그인·알림·채팅 버튼이 창 밑에 깔리지 않음 (전엔 0px)', () => {
    h.mobile = false
    useStore.setState({ isChatOpen: true })
    renderOverlay()
    expect(header().style.paddingRight).toBe('400px')
    expect(header().className).toContain('xl:flex-row')
  })
  it('피드와 채팅을 둘 다 열면 784px 비키고, 남은 폭이 좁아 1680px부터 가로', () => {
    h.mobile = false
    useStore.setState({ isChatOpen: true, isSidebarOpen: true })
    renderOverlay()
    expect(header().style.paddingRight).toBe('784px')
    expect(header().className).toContain('min-[1680px]:flex-row')
    expect(header().className).not.toMatch(/(^| )(md|xl):flex-row/)
  })
  it('휴대폰은 창이 화면 전체를 덮어서 비키지 않음', () => {
    h.mobile = true
    useStore.setState({ isChatOpen: true, isSidebarOpen: true })
    renderOverlay()
    expect(header().style.paddingRight).toBe('0px')
  })
  it('도시 이름 아래 한 줄에 나라 이름과 날씨·시각·환율(이 순서), 관제 센터·전체 접속자 수는 없음', () => {
    useLocale.setState({ locale: 'ko', explicit: true })
    useStore.setState({ selectedCity: { name: 'Seoul', lat: 37.5, lng: 127, timezone: 'Asia/Seoul', countryCode: 'KR', currencyCode: 'KRW' } })
    renderOverlay()
    const info = screen.getByText('대한민국').parentElement!
    expect(Array.from(info.children)).toEqual([screen.getByText('대한민국'), ...['weather', 'clock', 'rate'].map((id) => screen.getByTestId(id))])
    expect(document.body.textContent).not.toMatch(/관제|접속 중/)
    act(() => useStore.setState({ selectedCity: { name: 'Singapore', names: { ko: '싱가포르' }, lat: 1.3, lng: 103.8, timezone: 'Asia/Singapore', countryCode: 'SG', currencyCode: 'SGD' } }))
    expect(screen.getAllByText('싱가포르')).toHaveLength(1) // 도시와 나라 이름이 같으면 한 번만
    useLocale.setState({ explicit: false })
  })
  it('고른 도시가 없으면 날씨·시각·환율 대신 안내', () => {
    useStore.setState({ selectedCity: null })
    renderOverlay()
    expect(screen.getByText('도시를 골라 시작하세요')).toBeInTheDocument()
    expect(screen.queryByTestId('weather')).not.toBeInTheDocument()
  })
})

describe('DashboardOverlay 도시 제목 언어 (D-56)', () => {
  it('회귀: 설정에서 언어를 고르면 머리 제목이 바로 그 언어 이름으로 (다른 이유로 다시 그려질 때까지 옛 이름이 남지 않게)', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['ko-KR'])
    useStore.setState({ selectedCity: { ...SEOUL, names: { ko: '서울', en: 'Seoul' } } })
    renderOverlay()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('서울')
    await act(() => useLocale.getState().setLocale('en', true))
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Seoul')
    await act(() => useLocale.getState().setLocale('ko'))
    vi.restoreAllMocks()
  })
})

describe('DashboardOverlay 핀이 없는 도시', () => {
  const GANGNEUNG: City = { ...city('Gangneung (Gangwon-do, South Korea)', 'KR'), names: { ko: '강릉시' } }
  beforeEach(() => useLocale.setState({ locale: 'ko', explicit: true }))
  afterEach(() => useLocale.setState({ explicit: false }))

  it('되어야 함: 건의 대신 방문 인증이 보이고, 누르면 등록한 뒤 인증한다', async () => {
    signIn('u1')
    useStore.setState({ selectedCity: GANGNEUNG })
    renderOverlay()
    await answer([])
    expect(screen.queryByRole('button', { name: '핀 건의하기' })).toBeNull()
    fireEvent.click(screen.getByText('방문 인증'))
    await waitFor(() => expect(h.inserts).toHaveLength(1))
    expect(registerCity).toHaveBeenCalledExactlyOnceWith(GANGNEUNG)
  })

  it('막혀야 함: 등록이 실패하면 인증을 보내지 않고 이유를 알린다', async () => {
    signIn('u1')
    useStore.setState({ selectedCity: GANGNEUNG })
    registerCity.mockRejectedValueOnce({ code: 'P0001', message: 'city_limit' })
    renderOverlay()
    await answer([])
    fireEvent.click(screen.getByText('방문 인증'))
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith(expect.stringContaining('새 도시는 하루에 3곳까지')))
    expect(h.inserts).toHaveLength(0)
  })

  it('이름 신고: 남이 등록한 도시만 (내가 등록한 도시·운영자가 만든 작은 도시에는 없음)', () => {
    signIn('u1')
    const report = () => screen.queryByRole('button', { name: /도시 이름 신고/ })
    useStore.setState({ selectedCity: { ...GANGNEUNG, id: 'c1', priority: 3, discovererId: 'u2' } })
    renderOverlay()
    expect(report()).not.toBeNull()
    select({ ...GANGNEUNG, id: 'c1', priority: 3, discovererId: 'u1' })
    expect(report()).toBeNull()
    select({ ...GANGNEUNG, id: 'c1', priority: 3, discovererId: null })
    expect(report()).toBeNull()
  })
})

describe('처음 온 사람 (U1·U3)', () => {
  const hint = () => screen.queryByText(/도시를 누르면/)
  const login = () => screen.queryByRole('button', { name: '로그인' })
  it('되어야 함: 휴대폰 첫 화면에도 로그인 버튼, 누르면 로그인 창', () => {
    renderOverlay()
    fireEvent.click(login()!)
    expect(useStore.getState().isLoginModalOpen).toBe(true)
    useStore.setState({ isLoginModalOpen: false })
  })

  it('막혀야 함: 로그인했거나 확인 중이면 로그인 버튼도 안내도 없음', () => {
    useAuth.setState({ loading: true })
    renderOverlay()
    expect([login(), hint()]).toEqual([null, null])
    act(() => useAuth.setState({ loading: false }))
    expect(hint()).not.toBeNull()
    signIn('u1')
    expect([login(), hint()]).toEqual([null, null])
  })

  it('안내는 닫을 수 있고, 다시 오면 안 보인다. 저장이 막힌 브라우저에서도 화면은 그대로', () => {
    renderOverlay()
    fireEvent.click(screen.getByRole('button', { name: '안내 닫기' }))
    expect(hint()).toBeNull()
    cleanup()
    renderOverlay()
    expect(hint()).toBeNull()
    cleanup()
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('막힘') })
    renderOverlay()
    expect(hint()).toBeNull()
    expect(login()).not.toBeNull()
    get.mockRestore()
  })
})

describe('컴퓨터 위 막대의 설정 (U6)', () => {
  afterEach(() => {
    h.mobile = true
    useStore.setState({ isSettingsOpen: false, isSidebarOpen: false })
  })
  it('로그인 전에도 설정(언어·약관·처리방침)을 연다. 로그인하면 이름 버튼이 대신해서 없음', () => {
    h.mobile = false
    useAuth.setState({ user: null, profile: null })
    renderOverlay()
    fireEvent.click(screen.getByRole('button', { name: '설정' }))
    expect(useStore.getState().isSettingsOpen).toBe(true)
    signIn('u1')
    expect(screen.queryByRole('button', { name: '설정' })).toBeNull()
  })
  it('첫 방문 안내는 피드가 처음부터 열려 있어도(컴퓨터) 보이고, 피드 옆으로 비킨다', () => {
    h.mobile = false
    localStorage.clear()
    useAuth.setState({ user: null, profile: null, loading: false })
    useStore.setState({ isSidebarOpen: true })
    renderOverlay()
    const box = screen.getByText(/도시를 누르면/).closest('.absolute')
    expect(box).toHaveClass('md:left-[calc(50vw-12rem)]')
    act(() => useStore.setState({ isSidebarOpen: false }))
    expect(box).not.toHaveClass('md:left-[calc(50vw-12rem)]')
  })
})
