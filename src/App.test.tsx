import { render, act } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { AuthChangeEvent, Session } from '@supabase/supabase-js'
import { useAuth } from '@/store/useAuth'
import { useStore } from '@/store/useStore'
import App from './App'

// onAuthStateChange 콜백을 잡아서 테스트에서 직접 인증 이벤트를 넣는다
const h = vi.hoisted(() => ({ onAuth: null as null | ((e: AuthChangeEvent, s: Session | null) => void) }))

vi.mock('@/lib/supabase', () => {
  const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: null, error: null }) }
  return {
    supabase: {
      from: () => query,
      auth: {
        onAuthStateChange: (cb: typeof h.onAuth) => {
          h.onAuth = cb
          return { data: { subscription: { unsubscribe: vi.fn() } } }
        },
      },
    },
  }
})
vi.mock('@/hooks/useRealtimeSync', () => ({ useRealtimeSync: () => {} }))
vi.mock('@/hooks/useInitialLocation', () => ({ useInitialLocation: () => {} }))
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => false }))
vi.mock('@/components/canvas/Scene', () => ({ default: () => null }))
vi.mock('@/components/dashboard/DashboardOverlay', () => ({ default: () => null }))
vi.mock('@/components/community/CommunitySidebar', () => ({ default: () => null }))
vi.mock('@/components/community/ChatSidebar', () => ({ default: () => null }))
vi.mock('@/components/auth/LoginModal', () => ({ default: () => null }))
vi.mock('@/components/dashboard/SettingsSidebar', () => ({ default: () => null }))

const seoul = { name: 'Seoul', lat: 0, lng: 0, timezone: 'Asia/Seoul', countryCode: 'KR', currencyCode: 'KRW' }
const session = (id: string) => ({ user: { id } }) as Session

let queryClient: QueryClient

function signedInAs(id: string) {
  act(() => h.onAuth!('SIGNED_IN', session(id)))
  // 앞사람(A)이 쓰던 상태: 캐시된 DM, 열린 대화, 안 읽음, 내 방 목록, 알림 이동 대상
  queryClient.setQueryData(['messages', 'dm', 'friend-1'], { pages: [['A의 DM']] })
  useStore.setState({
    isChatOpen: true,
    activeTab: 'friends',
    activeChat: { type: 'dm', id: 'friend-1', name: 'F' },
    unreadState: { city: 3, dms: { 'friend-1': 2 }, rooms: { r1: 1 } },
    joinedRooms: [{ id: 'r1', name: 'R', created_by: id }],
    navigationTarget: { postId: 'p1' },
    selectedCity: seoul,
    isSidebarOpen: true,
  })
}

const userState = () => {
  const { isChatOpen, activeTab, activeChat, unreadState, joinedRooms, navigationTarget } = useStore.getState()
  return { isChatOpen, activeTab, activeChat, unreadState, joinedRooms, navigationTarget }
}
const cleared = {
  isChatOpen: false,
  activeTab: 'city',
  activeChat: null,
  unreadState: { city: 0, dms: {}, rooms: {} },
  joinedRooms: [],
  navigationTarget: null,
}

beforeEach(() => {
  queryClient = new QueryClient()
  useAuth.setState({ session: null, user: null, profile: null })
  useStore.setState({ fetchCities: vi.fn() })
  render(
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>,
  )
})

describe('App 로그아웃·계정 전환 시 앞사람 데이터 비우기', () => {
  it('SIGNED_OUT이면 쿼리 캐시와 사용자별 스토어 상태를 비운다', () => {
    signedInAs('A')
    act(() => h.onAuth!('SIGNED_OUT', null))

    expect(queryClient.getQueryCache().getAll()).toHaveLength(0)
    expect(userState()).toEqual(cleared)
  })

  it('사용자와 무관한 상태(선택한 도시)는 유지한다', () => {
    signedInAs('A')
    act(() => h.onAuth!('SIGNED_OUT', null))

    expect(useStore.getState().selectedCity).toEqual(seoul)
    expect(useStore.getState().isSidebarOpen).toBe(true)
  })

  it('로그아웃 없이 다른 계정으로 바뀌면(다른 탭에서 로그인 등 SIGNED_IN B) 같은 초기화를 한다', () => {
    signedInAs('A')
    act(() => h.onAuth!('SIGNED_IN', session('B')))

    expect(queryClient.getQueryCache().getAll()).toHaveLength(0)
    expect(userState()).toEqual(cleared)
    expect(useAuth.getState().user?.id).toBe('B')
  })

  it('막혀야 함: 같은 사용자의 TOKEN_REFRESHED·SIGNED_IN은 아무것도 비우지 않는다', () => {
    signedInAs('A')
    const before = userState()
    act(() => h.onAuth!('TOKEN_REFRESHED', session('A')))
    act(() => h.onAuth!('SIGNED_IN', session('A')))

    expect(queryClient.getQueryData(['messages', 'dm', 'friend-1'])).toEqual({ pages: [['A의 DM']] })
    expect(userState()).toEqual(before)
  })

  it('막혀야 함: 처음 로그인(INITIAL_SESSION·로그아웃 상태에서 SIGNED_IN)은 미리 받아 둔 공개 데이터를 지우지 않는다', () => {
    queryClient.setQueryData(['posts'], { pages: [] })
    act(() => h.onAuth!('INITIAL_SESSION', null))
    act(() => h.onAuth!('SIGNED_IN', session('A')))

    expect(queryClient.getQueryData(['posts'])).toEqual({ pages: [] })
  })
})
