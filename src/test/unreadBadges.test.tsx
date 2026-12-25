import { render, screen, act, within } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useStore } from '@/store/useStore'
import DashboardOverlay from '@/components/dashboard/DashboardOverlay'
import MobileNav from '@/components/layout/MobileNav'
import ChatSidebar from '@/components/community/ChatSidebar'

// 헤더 채팅 버튼·모바일 하단바·채팅 탭 배지가 같은 안 읽음 상태에서 같은 숫자를 보이는지
vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/store/useAuth', () => {
  const state = { user: null, profile: null, fetchProfile: vi.fn() }
  return { useAuth: (select?: (s: typeof state) => unknown) => (select ? select(state) : state) }
})
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => false }))
vi.mock('@/hooks/useGlobalPresence', () => ({ useGlobalPresence: () => 0 }))
vi.mock('@/hooks/useCityChat', () => ({
  useCityChat: () => ({ messages: [], onlineCount: 0, handleSendMessage: vi.fn(), loading: false, hasNextPage: false, isFetchingNextPage: false, fetchNextPage: vi.fn() }),
}))
vi.mock('@/components/community/NotificationCenter', () => ({ default: () => null }))
vi.mock('@/components/dashboard/WeatherWidget', () => ({ default: () => null }))
vi.mock('@/components/dashboard/ExchangeRateWidget', () => ({ default: () => null }))
vi.mock('@/components/dashboard/ClockWidget', () => ({ default: () => null }))
vi.mock('@/components/community/DirectMessageView', () => ({ default: () => null }))
vi.mock('@/components/community/UserProfileModal', () => ({ default: () => null }))
// 채팅 탭: 받은 탭별 숫자를 그대로 보여 준다 (활성 탭 배지 숨김은 ChatTabSwitcher 몫)
vi.mock('@/components/community/ChatTabSwitcher', () => ({
  default: ({ unreadCounts }: { unreadCounts: { city: number; friends: number; open: number } }) => (
    <output aria-label="탭 배지">{`${unreadCounts.city}/${unreadCounts.friends}/${unreadCounts.open}`}</output>
  ),
}))

const room = (id: string, is_anonymous: boolean) => ({ id, name: id, is_open: is_anonymous, is_anonymous })

function badges() {
  const [city, friends, open] = screen.getByLabelText('탭 배지').textContent!.split('/').map(Number)
  // 하단바 탭도 이름이 '채팅'이라 (D-56) 하단바 안·밖으로 나눈다
  const nav = within(screen.getByRole('navigation')).getByRole('button', { name: /채팅/ })
  return {
    header: screen.getAllByRole('button', { name: '채팅' }).find((b) => !nav.contains(b))!.textContent,
    nav: nav.textContent!.replace('채팅', ''),
    tabs: { city, friends, open, sum: city + friends + open },
  }
}

beforeEach(() => {
  useStore.setState({
    selectedCity: { name: 'Seoul', lat: 0, lng: 0, timezone: 'UTC', countryCode: 'KR', currencyCode: 'KRW' },
    // 채팅은 열려 있고 안 읽음이 없는 DM(z)을 보는 중 → 보이는 대화 리셋이 아래 숫자를 바꾸지 않는다
    isChatOpen: true,
    isSidebarOpen: false,
    isSettingsOpen: false,
    activeTab: 'friends',
    activeChat: { type: 'dm', id: 'z', name: 'z' },
  })
})

// 헤더의 방문 인증 표시가 Query(['visits', 사용자])를 쓴다 (로그인 안 한 상태라 요청은 없음)
const renderAll = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <DashboardOverlay />
      <MobileNav />
      <ChatSidebar />
    </QueryClientProvider>,
  )

describe('안 읽음 배지 세 곳', () => {
  it('도시·DM·그룹·라운지·나간 방이 섞여도 헤더 = 하단바 = 탭 합계', () => {
    useStore.setState({
      unreadState: { city: 2, dms: { a: 3, b: 1 }, rooms: { g: 4, l: 5, left: 6 } },
      joinedRooms: [room('g', false), room('l', true)],
    })
    renderAll()

    const b = badges()
    expect(b.tabs).toEqual({ city: 2, friends: 8, open: 5, sum: 15 })
    expect(b.header).toBe('15')
    expect(b.nav).toBe('15')
  })

  it('나간 방만 남으면 세 곳 모두 배지가 없다', () => {
    useStore.setState({ unreadState: { city: 0, dms: {}, rooms: { left: 6 } }, joinedRooms: [] })
    renderAll()

    const b = badges()
    expect(b.tabs.sum).toBe(0)
    expect(b.header).toBe('')
    expect(b.nav).toBe('')
  })

  it('들어간 방 목록이 실시간으로 바뀌면 세 곳이 같이 바뀐다', () => {
    useStore.setState({ unreadState: { city: 0, dms: { a: 1 }, rooms: { g: 4 } }, joinedRooms: [room('g', false)] })
    renderAll()
    expect(badges().header).toBe('5')

    // 다른 기기에서 g를 나감 → 내 방 목록에서 빠짐
    act(() => useStore.setState({ joinedRooms: [] }))
    const b = badges()
    expect([b.header, b.nav, b.tabs.sum]).toEqual(['1', '1', 1])
  })

  it('99를 넘으면 헤더·하단바 모두 99+', () => {
    useStore.setState({ unreadState: { city: 99, dms: {}, rooms: { l: 1 } }, joinedRooms: [room('l', true)] })
    renderAll()

    const b = badges()
    expect([b.header, b.nav]).toEqual(['99+', '99+'])
    expect(b.tabs.sum).toBe(100)
  })
})
