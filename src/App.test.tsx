import { render, act, screen } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AuthImplicitGrantRedirectError, type AuthChangeEvent, type AuthError, type Session } from '@supabase/supabase-js'
import { toast } from 'sonner'
import { useAuth } from '@/store/useAuth'
import { useStore } from '@/store/useStore'
import App from './App'

// onAuthStateChange 콜백을 잡아서 테스트에서 직접 인증 이벤트를 넣는다
const h = vi.hoisted(() => ({
  onAuth: null as null | ((e: AuthChangeEvent, s: Session | null) => void),
  // 첫 진입 때 주소(#error=...)를 읽은 결과
  initError: null as AuthError | null,
  // App이 다시 그려질 때마다 (자식이 memo가 아니라 헤더·피드·채팅이 같이 다시 그려짐)
  appRenders: 0,
  // 로그아웃 요청 결과 (테스트가 정함)
  signOut: null as null | (() => Promise<{ error: Error | null }>),
  // 지구본이 그릴 때 던짐 (WebGL이 없는 기기)
  sceneThrows: false,
  // 설정 창 청크를 아직 받는 중
  settingsWait: null as Promise<void> | null,
}))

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
        initialize: async () => ({ error: h.initError }),
        signOut: () => h.signOut!(),
        updateUser: async () => ({ data: {}, error: null }), // 로그인하면 메일 언어를 화면 언어에 맞춤 (useApplyProfileLocale)
      },
    },
  }
})
vi.mock('@/hooks/useRealtimeSync', () => ({ useRealtimeSync: () => {} }))
vi.mock('@/hooks/useInitialLocation', () => ({ useInitialLocation: () => {} }))
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => false }))
vi.mock('@/components/map/WorldMap', () => ({
  default: () => {
    if (h.sceneThrows) throw new Error('Error creating WebGL context.')
    return null
  },
}))
vi.mock('@/components/dashboard/DashboardOverlay', () => ({ default: () => (h.appRenders++, null) }))
vi.mock('@/components/community/CommunitySidebar', () => ({ default: () => null }))
vi.mock('@/components/community/ChatSidebar', () => ({ default: () => <p>채팅 창</p> }))
vi.mock('@/components/auth/LoginModal', () => ({ default: () => null }))
vi.mock('@/components/dashboard/SettingsSidebar', () => ({ default: () => { if (h.settingsWait) throw h.settingsWait; return <p>설정 창</p> } }))
vi.mock('sonner', () => ({ Toaster: () => null, toast: { error: vi.fn(), success: vi.fn() } }))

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
    unreadState: { dms: { 'friend-1': 2 }, rooms: { r1: 1 } },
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
  unreadState: { dms: {}, rooms: {} },
  joinedRooms: [],
  navigationTarget: null,
}

beforeEach(() => {
  vi.clearAllMocks()
  h.initError = null
  queryClient = new QueryClient()
  useAuth.setState({ session: null, user: null, profile: null })
  useStore.setState({ fetchCities: vi.fn(), cities: [], citiesError: false })
  render(
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>,
  )
})

describe('App 로그아웃 요청 (useAuth.signOut, 서버 호출 실패 포함)', () => {
  it('되어야 함: 로그아웃되면(supabase가 SIGNED_OUT을 보냄) 채팅 패널·대화·캐시를 비운다', async () => {
    signedInAs('A')
    h.signOut = async () => {
      h.onAuth!('SIGNED_OUT', null)
      return { error: null }
    }
    await act(() => useAuth.getState().signOut())

    expect(useAuth.getState().user).toBeNull()
    expect(userState()).toEqual(cleared)
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0)
  })

  it('막혀야 함: 서버 호출이 실패하면(망 끊김 — 세션이 남고 SIGNED_OUT도 안 옴) 로그인 상태를 그대로 두고 실패를 돌려준다', async () => {
    signedInAs('A')
    h.signOut = async () => ({ error: new Error('Failed to fetch') })
    await act(async () => {
      await expect(useAuth.getState().signOut()).rejects.toThrow('Failed to fetch')
    })

    // 화면만 로그아웃처럼 바뀌어 앞사람 대화·채팅 패널이 남는 일이 없게: 로그인 상태와 화면이 그대로 맞음
    expect(useAuth.getState().user?.id).toBe('A')
    expect(userState().isChatOpen).toBe(true)
    expect(userState().activeChat).toEqual({ type: 'dm', id: 'friend-1', name: 'F' })
  })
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

describe('App 비밀번호 재설정 링크 (UX-02)', () => {
  const newPasswordDialog = () => screen.queryByRole('dialog', { name: '새 비밀번호 설정' })

  it('PASSWORD_RECOVERY면 새 비밀번호 창을 띄운다', async () => {
    expect(newPasswordDialog()).toBeNull()
    act(() => h.onAuth!('PASSWORD_RECOVERY', session('A')))
    expect(await screen.findByRole('dialog', { name: '새 비밀번호 설정' })).toBeInTheDocument()
    expect(useAuth.getState().user?.id).toBe('A')
  })

  it('막혀야 함: 일반 로그인(SIGNED_IN)에는 띄우지 않는다', () => {
    act(() => h.onAuth!('SIGNED_IN', session('A')))
    expect(newPasswordDialog()).toBeNull()
  })

  it('막혀야 함: 창이 떠 있는 사이 로그아웃하거나 다른 계정으로 바뀌면 닫는다 (새 계정 비밀번호를 바꾸지 않게)', async () => {
    act(() => h.onAuth!('PASSWORD_RECOVERY', session('A')))
    await screen.findByRole('dialog', { name: '새 비밀번호 설정' })
    act(() => h.onAuth!('SIGNED_IN', session('B')))
    expect(newPasswordDialog()).toBeNull()

    act(() => h.onAuth!('PASSWORD_RECOVERY', session('B')))
    await screen.findByRole('dialog', { name: '새 비밀번호 설정' })
    act(() => h.onAuth!('SIGNED_OUT', null))
    expect(newPasswordDialog()).toBeNull()
  })

  it('같은 사용자의 토큰 갱신에는 창을 유지한다', async () => {
    act(() => h.onAuth!('PASSWORD_RECOVERY', session('A')))
    await screen.findByRole('dialog', { name: '새 비밀번호 설정' })
    act(() => h.onAuth!('TOKEN_REFRESHED', session('A')))
    expect(newPasswordDialog()).toBeInTheDocument()
  })
})

describe('App 만료·취소된 인증 링크 안내 (UX-02)', () => {
  // beforeEach가 이미 렌더했으므로 오류를 넣고 새로 그린다
  async function renderWithInitError(error: AuthError) {
    h.initError = error
    window.history.replaceState(null, '', '/?city=seoul#error=access_denied&error_code=otp_expired')
    render(
      <QueryClientProvider client={new QueryClient()}>
        <App />
      </QueryClientProvider>,
    )
    await act(async () => {})
  }

  it('만료·이미 쓴 링크(otp_expired)면 다시 요청하라고 알리고 주소의 #error를 지운다 (검색 파라미터는 유지)', async () => {
    await renderWithInitError(new AuthImplicitGrantRedirectError('Email link is invalid or has expired', { error: 'access_denied', code: 'otp_expired' }))
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('만료됐거나 이미 사용됐어요'))
    expect(window.location.hash).toBe('')
    expect(window.location.search).toBe('?city=seoul')
  })

  it('그 밖의 링크 오류(소셜 로그인 취소 등)는 일반 안내', async () => {
    await renderWithInitError(new AuthImplicitGrantRedirectError('access denied', { error: 'access_denied', code: 'access_denied' }))
    expect(toast.error).toHaveBeenCalledWith('로그인하지 못했어요. 다시 시도해 주세요.')
  })

  it('구글·깃허브 가입을 가입 트리거가 막으면(정지 중 탈퇴한 이메일) 그 이유를 알린다', async () => {
    await renderWithInitError(new AuthImplicitGrantRedirectError('Database error saving new user', { error: 'server_error', code: 'unexpected_failure' }))
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('이용 정지 중 탈퇴한 이메일'))
    expect(window.location.hash).toBe('')
  })

  it('막혀야 함: 링크와 무관한 초기화 결과(오류 없음)에는 아무것도 띄우지 않는다', async () => {
    await act(async () => {})
    expect(toast.error).not.toHaveBeenCalled()
  })
})

describe('App 지구본을 못 그리는 기기 (UX-20)', () => {
  it('지구본이 실패하면(WebGL 없음 등) 검은 화면 대신 안내를 보이고, 나머지 화면은 그대로', () => {
    expect(screen.queryByText('지도를 표시할 수 없어요')).toBeNull()
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    h.sceneThrows = true
    try {
      const before = h.appRenders
      render(
        <QueryClientProvider client={queryClient}>
          <App />
        </QueryClientProvider>,
      )
      expect(screen.getByText('지도를 표시할 수 없어요')).toBeInTheDocument()
      expect(screen.getByText(/위 검색창에서 도시를 찾으면/)).toBeInTheDocument()
      expect(h.appRenders).toBeGreaterThan(before) // 검색창이 있는 대시보드는 그대로 그려짐
    } finally {
      h.sceneThrows = false
      consoleError.mockRestore()
    }
  })
})

describe('App 홈 화면 바로가기 (SEO-02, manifest.json shortcuts)', () => {
  const openWith = (path: string) => {
    useStore.setState({ isChatOpen: false, isSidebarOpen: false, isSettingsOpen: false })
    window.history.replaceState(null, '', path)
    render(
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>,
    )
  }
  const opened = () => {
    const { isChatOpen, isSidebarOpen } = useStore.getState()
    return { isChatOpen, isSidebarOpen }
  }

  it('/?tab=chat이면 채팅, /?tab=feed면 피드를 열고, 주소에서 tab만 지운다 (다른 쿼리·해시는 그대로)', () => {
    openWith('/?tab=chat&x=1#h')
    expect(opened()).toEqual({ isChatOpen: true, isSidebarOpen: false })
    expect(window.location.search).toBe('?x=1')
    expect(window.location.hash).toBe('#h')

    openWith('/?tab=feed')
    expect(opened()).toEqual({ isChatOpen: false, isSidebarOpen: true })
    expect(window.location.search).toBe('')
  })

  it('막혀야 함: 모르는 값은 아무것도 열지 않고(주소에선 지움), tab이 없으면 아무것도 안 함', () => {
    openWith('/?tab=settings')
    expect(opened()).toEqual({ isChatOpen: false, isSidebarOpen: false })
    expect(useStore.getState().isSettingsOpen).toBe(false)
    expect(window.location.search).toBe('')

    openWith('/?x=1')
    expect(opened()).toEqual({ isChatOpen: false, isSidebarOpen: false })
    expect(window.location.search).toBe('?x=1')
    window.history.replaceState(null, '', '/')
  })
})

describe('App 화면 높이 (UX-05)', () => {
  it('iOS 주소창에 잘리지 않게 dvh를 쓰고, dvh를 모르는 브라우저는 100vh로 남긴다', () => {
    const root = document.body.querySelector('div > div.relative')
    expect(root).toHaveClass('h-screen', 'supports-[height:100dvh]:h-dvh')
  })
})

describe('App 오프라인 안내·다시 연결 (UX-06)', () => {
  let online = true
  const goOnline = (v: boolean) => act(() => {
    online = v
    window.dispatchEvent(new Event(v ? 'online' : 'offline'))
  })
  beforeEach(() => {
    online = true
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => online })
  })

  it('연결이 끊기면 상단에 오프라인 안내, 돌아오면 사라진다 (알림 영역은 늘 있어 스크린리더가 읽음)', () => {
    const status = screen.getByRole('status')
    expect(status).toBeEmptyDOMElement()
    goOnline(false)
    expect(status).toHaveTextContent('오프라인이에요')
    goOnline(true)
    expect(status).toBeEmptyDOMElement()
  })

  it('다시 연결되면 도시 목록과 (로그인했으면) 내 방 목록을 다시 받는다', () => {
    const fetchJoinedRooms = vi.fn()
    useStore.setState({ fetchJoinedRooms })
    act(() => h.onAuth!('SIGNED_IN', session('A')))
    const { fetchCities } = useStore.getState()
    vi.mocked(fetchCities).mockClear()

    goOnline(false)
    expect(fetchCities).not.toHaveBeenCalled()
    goOnline(true)
    expect(fetchCities).toHaveBeenCalledTimes(1)
    expect(fetchJoinedRooms).toHaveBeenCalledWith('A')
  })

  it('막혀야 함: 로그아웃 상태면 내 방 목록은 받지 않는다', () => {
    const fetchJoinedRooms = vi.fn()
    useStore.setState({ fetchJoinedRooms })
    goOnline(false)
    goOnline(true)
    expect(useStore.getState().fetchCities).toHaveBeenCalled()
    expect(fetchJoinedRooms).not.toHaveBeenCalled()
  })
})

describe('App 도시 목록 조회 실패 (BUG-03)', () => {
  it('핀을 하나도 못 받았으면 지구본 위에 안내와 다시 시도', async () => {
    act(() => useStore.setState({ citiesError: true }))
    expect(screen.getByRole('alert')).toHaveTextContent('도시 목록을 불러오지 못했어요')
    const { fetchCities } = useStore.getState()
    vi.mocked(fetchCities).mockClear()
    await act(async () => screen.getByRole('button', { name: /다시 시도/ }).click())
    expect(fetchCities).toHaveBeenCalledTimes(1)
  })

  it('막혀야 함: 이미 받은 도시가 있으면(다시 받다 실패) 안내를 띄우지 않는다', () => {
    act(() => useStore.setState({ citiesError: true, cities: [seoul] }))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('실패가 아니면 안내 없음', () => {
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('App 다시 그리기 (PERF-11)', () => {
  it('막혀야 함: 같은 사용자의 토큰 갱신·프로필 변경·지구본 회전에는 앱 전체를 다시 그리지 않는다', () => {
    act(() => h.onAuth!('SIGNED_IN', session('A')))
    const before = h.appRenders
    act(() => h.onAuth!('TOKEN_REFRESHED', session('A')))
    act(() => useAuth.setState({ profile: { id: 'A' } as never, loading: false }))
    act(() => useStore.setState({ isAutoRotating: false, lastInteraction: 1 }))
    expect(h.appRenders - before).toBe(0)
  })

  it('되어야 함: 다른 사용자로 바뀌면 다시 그린다', () => {
    act(() => h.onAuth!('SIGNED_IN', session('A')))
    const before = h.appRenders
    act(() => h.onAuth!('SIGNED_IN', session('B')))
    expect(h.appRenders - before).toBeGreaterThan(0)
  })
})

describe('App 가입 뒤 온보딩 (D-47·D-59)', () => {
  it('로그인했고 온보딩 전이면 닫을 수 없는 온보딩 창, 마친 프로필을 다시 읽으면 사라진다', async () => {
    act(() => h.onAuth!('SIGNED_IN', session('A')))
    act(() => useAuth.setState({ profile: { id: 'A', username: 'a_user', avatar_url: null, onboarded_at: null } as never, loading: false }))
    expect(await screen.findByRole('dialog', { name: '환영해요, 여행자님!' })).toBeInTheDocument()
    act(() => useAuth.setState({ profile: { id: 'A', username: 'a_user', avatar_url: null, onboarded_at: '2026-12-28T00:00:00Z' } as never }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('막혀야 함: 로그아웃 상태에선 띄우지 않는다', () => {
    act(() => useAuth.setState({ profile: { id: 'A', username: 'a_user', onboarded_at: null } as never }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('App 창 나눠 받기 (첫 화면 JS)', () => {
  beforeEach(() => act(() => useStore.setState({ isChatOpen: false, isSettingsOpen: false })))

  it('처음 열 때까지 그리지 않고, 닫은 뒤에는 그대로 둔다 (닫히는 애니메이션·쓰던 내용)', async () => {
    await act(async () => {})
    expect(screen.queryByText('채팅 창')).toBeNull()
    act(() => useStore.setState({ isChatOpen: true }))
    expect(await screen.findByText('채팅 창')).toBeInTheDocument()
    act(() => useStore.setState({ isChatOpen: false }))
    expect(screen.getByText('채팅 창')).toBeInTheDocument()
  })

  it('막혀야 함: 다른 창을 받는 동안 이미 열린 창이 숨거나 화면이 멈추지 않는다', async () => {
    act(() => useStore.setState({ isChatOpen: true }))
    await screen.findByText('채팅 창')
    let done = () => {}
    h.settingsWait = new Promise((resolve) => { done = resolve })
    await act(async () => useStore.setState({ isSettingsOpen: true }))
    expect(screen.queryByText('설정 창')).toBeNull()
    expect(screen.getByText('채팅 창')).toBeVisible()
    act(() => useStore.setState({ citiesError: true })) // 받는 동안에도 나머지 화면은 계속 바뀜
    expect(screen.getByRole('alert')).toBeInTheDocument()
    h.settingsWait = null
    await act(async () => done())
    expect(await screen.findByText('설정 창')).toBeInTheDocument()
  })
})
