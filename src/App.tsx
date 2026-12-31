import { lazy, Suspense, useEffect, useState, type ReactNode } from "react"
import { useQueryClient } from "@tanstack/react-query"
import DashboardOverlay from "@/components/dashboard/DashboardOverlay"
import CommunitySidebar from "@/components/community/CommunitySidebar"
import { supabase } from "@/lib/supabase"
import { isAuthImplicitGrantRedirectError } from "@supabase/supabase-js"
import { useAuth } from "@/store/useAuth"
import { useStore } from "@/store/useStore"
import { Toaster, toast } from "sonner"
import { useMediaQuery } from "@/hooks/useMediaQuery"
import MobileNav from "@/components/layout/MobileNav"
import { useInitialLocation } from "@/hooks/useInitialLocation"
import { useSharedPostLink } from "@/hooks/useSharedPostLink"
import { useRealtimeSync } from "@/hooks/useRealtimeSync"
import { useCityDocumentTitle } from "@/hooks/useCityDocumentTitle"
import { useCityLocalName } from "@/hooks/useCityLocalName"
import { useOnlineStatus } from "@/hooks/useOnlineStatus"
import { useApplyProfileLocale } from "@/hooks/useLocaleSetting"
import { getT, useT } from "@/store/useLocale"
import { ErrorBoundary } from "@/components/common/ErrorBoundary"
import ErrorState from "@/components/common/ErrorState"

// 지도(MapLibre)를 별도 청크로 분리: 헤더·피드·채팅이 지도 라이브러리 다운로드를 기다리지 않고 먼저 뜸
const WorldMap = lazy(() => import("@/components/map/WorldMap"))

// 처음엔 닫혀 있는 창들도 별도 청크로: 첫 화면이 받는 JS를 줄임. 첫 화면이 뜬 뒤 미리 받아 두어 누르면 바로 열림
const loadChat = () => import("@/components/community/ChatSidebar")
const loadLogin = () => import("@/components/auth/LoginModal")
const loadSettings = () => import("@/components/dashboard/SettingsSidebar")
const ChatSidebar = lazy(loadChat)
const LoginModal = lazy(loadLogin)
const SettingsSidebar = lazy(loadSettings)
const NewPasswordModal = lazy(() => import("@/components/auth/NewPasswordModal"))
const OnboardingDialog = lazy(() => import("@/components/auth/OnboardingDialog"))
const PRELOAD_DELAY_MS = 2000

/** 처음 열릴 때 그리기 시작하고, 닫혀도 그대로 둔다 (닫히는 애니메이션·쓰던 내용 유지). 창마다 따로 기다려 이미 열린 창을 가리지 않음 */
function OnceOpened({ open, children }: { open: boolean; children: ReactNode }) {
  const [opened, setOpened] = useState(open)
  if (open && !opened) setOpened(true)
  return opened ? <Suspense fallback={null}>{children}</Suspense> : null
}

function App() {
  const t = useT()
  const setSession = useAuth((state) => state.setSession)
  const user = useAuth((state) => state.user)
  const isMobile = useMediaQuery("(max-width: 767px)")
  const fetchCities = useStore((state) => state.fetchCities)
  // 핀을 하나도 못 받았을 때만 (이미 받은 목록이 있으면 다시 받다 실패해도 그대로 둠)
  const citiesFailed = useStore((state) => state.citiesError && state.cities.length === 0)
  const queryClient = useQueryClient()
  // 비밀번호 재설정 메일의 링크로 들어옴 → 새 비밀번호 창
  const [isRecovering, setRecovering] = useState(false)

  const isOnline = useOnlineStatus()

  useEffect(() => {
    const timer = setTimeout(() => {
      // 오프라인이면 받지 않음: 실패하면 appUpdate가 새로고침함. 여기서 실패해도 창을 열 때 다시 받음
      if (navigator.onLine) for (const load of [loadChat, loadLogin, loadSettings]) load().catch(() => {})
    }, PRELOAD_DELAY_MS)
    return () => clearTimeout(timer)
  }, [])

  // 1. 초기 도시 데이터 로드
  useEffect(() => {
    fetchCities()
  }, [fetchCities])

  // 다시 연결되면 Query 밖(스토어)에서 받는 도시·내 방 목록도 다시 (Query 데이터는 refetchOnReconnect)
  useEffect(() => {
    const refetch = () => {
      fetchCities()
      const userId = useAuth.getState().user?.id
      if (userId) {
        useStore.getState().fetchJoinedRooms(userId)
        useStore.getState().fetchUnread(userId)
        useStore.getState().fetchChatPreviews(userId)
      }
    }
    window.addEventListener('online', refetch)
    return () => window.removeEventListener('online', refetch)
  }, [fetchCities])

  // 홈 화면 앱 바로가기(public/manifest.json shortcuts: /?tab=chat, /?tab=feed)로 열면 그 화면을 연다.
  // 새로고침해도 다시 열리지 않게 주소에서 지움 (예전엔 주소만 바뀌고 아무것도 안 열렸음, SEO-02)
  useEffect(() => {
    const url = new URL(window.location.href)
    const tab = url.searchParams.get('tab')
    if (tab === null) return
    url.searchParams.delete('tab')
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash)
    if (tab === 'chat') useStore.getState().setActiveView('chat')
    else if (tab === 'feed') useStore.getState().setActiveView('community')
  }, [])

  // 2. 초기 위치 감지 및 설정 (Hook) — 공유 링크(?post=)로 들어왔으면 그 글의 도시가 우선
  const holdInitialLocation = useSharedPostLink()
  useInitialLocation(user, holdInitialLocation)
  useApplyProfileLocale()

  // 3. 실시간 동기화 (알림, 채팅 참여 목록) (Hook)
  useRealtimeSync(user)

  // 고른 도시를 탭 제목에
  useCityDocumentTitle()
  useCityLocalName()

  // 4. 세션 관리
  useEffect(() => {
    // 초기 세션은 onAuthStateChange의 INITIAL_SESSION 이벤트로 받는다.
    // (getSession()을 따로 부르면 인증 락을 한 번 더 기다리고, 느린 기기에서 락 대기가 10초를 넘으면
    //  잡히지 않은 AbortError가 됐음)
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      const prevUserId = useAuth.getState().user?.id
      setSession(session)
      // 로그아웃, 또는 로그아웃 없이 다른 계정으로 바뀜(다른 탭에서 로그인하면 SIGNED_IN만 옴)
      // → 공용 기기에서 다음 사람에게 앞사람의 DM·방 목록·안 읽음이 보이지 않게 비움 (도시 선택 등 사용자 무관 상태는 유지)
      if (_event === 'SIGNED_OUT' || (prevUserId && prevUserId !== session?.user?.id)) {
        queryClient.clear()
        useStore.setState({
          isChatOpen: false,
          activeChat: null,
          activeTab: 'city',
          unreadState: { dms: {}, rooms: {} },
          chatPreviews: { dms: {}, rooms: {} },
          joinedRooms: [],
          navigationTarget: null,
        })
        // 그사이 다른 계정으로 바뀌었으면 앞사람 재설정 창으로 새 계정 비밀번호를 바꾸지 않게
        setRecovering(false)
      }
      if (_event === 'PASSWORD_RECOVERY') setRecovering(true)
    })

    // 메일·소셜 로그인 링크가 만료·이미 사용·취소되면 Supabase가 주소 뒤에 #error=...를 붙여 돌려보냄 → 이유를 알리고 주소를 정리
    let active = true
    supabase.auth.initialize().then(({ error }) => {
      if (!active || !isAuthImplicitGrantRedirectError(error)) return
      toast.error(
        error.details?.code === 'otp_expired'
          ? getT().auth.linkExpired
          : error.message.includes('Database error saving new user') // 구글·깃허브 가입을 가입 트리거가 막음 (정지 중 탈퇴한 이메일)
            ? getT().auth.errors.signupFailed
            : getT().auth.loginFailed,
      )
      window.history.replaceState(null, '', window.location.pathname + window.location.search)
    })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [setSession, queryClient])

  const isLoginModalOpen = useStore((state) => state.isLoginModalOpen)
  const closeLoginModal = useStore((state) => state.closeLoginModal)
  const isChatOpen = useStore((state) => state.isChatOpen)
  const isSettingsOpen = useStore((state) => state.isSettingsOpen)
  const needsOnboarding = useAuth((state) => !!state.user && state.profile?.onboarded_at === null)

  return (
    // h-dvh: 100vh(h-screen)는 iOS 사파리 주소창까지 포함한 높이라 아래가 잘림. dvh를 모르는 옛 브라우저는 h-screen 그대로. 하단 탭 자리는 아이폰 홈 표시줄(안전 영역)만큼 더
    <div className={`relative w-full h-screen supports-[height:100dvh]:h-dvh overflow-hidden bg-black text-white ${isMobile ? 'pb-[calc(72px+env(safe-area-inset-bottom))]' : ''}`}>
      {/* 지도(WebGL) 오류가 피드·채팅까지 앱 전체를 내리지 않도록 따로 감쌈. 검은 화면 대신 안내 (WebGL이 없는 기기 포함) */}
      <ErrorBoundary
        fallback={
          <div className="absolute inset-0 flex items-center justify-center bg-black px-6 text-center">
            <div>
              <p className="text-sm text-white/80">{t.dashboard.globeUnavailable}</p>
              <p className="mt-1 text-xs text-white/60">{t.dashboard.globeUnavailableHint}</p>
            </div>
          </div>
        }
      >
        {/* 지도 청크를 받는 동안 처음 지구본과 같은 자리·크기의 원 (화면 짧은 쪽의 75%, mapStyle.fitZoom) */}
        <Suspense
          fallback={
            <div className="absolute inset-0 z-0 bg-black">
              <div className="absolute left-1/2 top-1/2 w-[75vmin] aspect-square -translate-x-1/2 -translate-y-1/2 rounded-full border border-sky-400/20" />
            </div>
          }
        >
          <WorldMap />
        </Suspense>
      </ErrorBoundary>
      {citiesFailed && (
        <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 z-20 flex justify-center px-6 pointer-events-none">
          <div className="pointer-events-auto w-full max-w-xs rounded-2xl border border-white/10 bg-slate-900/90 shadow-2xl">
            <ErrorState message={t.dashboard.citiesLoadFailed} onRetry={fetchCities} />
          </div>
        </div>
      )}
      <DashboardOverlay />
      <CommunitySidebar />
      <OnceOpened open={isChatOpen}><ChatSidebar /></OnceOpened>
      <OnceOpened open={isLoginModalOpen}><LoginModal isOpen={isLoginModalOpen} onClose={closeLoginModal} /></OnceOpened>
      {isRecovering && <Suspense fallback={null}><NewPasswordModal onClose={() => setRecovering(false)} /></Suspense>}
      {/* 로그인했는데 온보딩(닉네임·약관 동의·만 14세 확인) 전이면 닫을 수 없는 창 (스스로 판단) */}
      <OnceOpened open={needsOnboarding}><OnboardingDialog /></OnceOpened>
      <OnceOpened open={isSettingsOpen}><SettingsSidebar /></OnceOpened>
      {isMobile && <MobileNav />}
      {/* 알림 영역은 늘 두고 글만 바꿔야 스크린리더가 읽음 */}
      <div role="status" className="fixed inset-x-0 top-0 z-[110] flex justify-center pointer-events-none pt-[env(safe-area-inset-top)]">
        {!isOnline && (
          <p className="mt-2 px-4 py-2 rounded-full bg-amber-400 text-slate-900 text-sm font-medium shadow-lg">
            {t.dashboard.offline}
          </p>
        )}
      </div>
      {/* 홈 화면 앱(상태 표시줄 black-translucent)에선 화면이 노치 밑까지 올라가므로 안전 영역만큼 내림 (sonner 기본 24px·휴대폰 16px) */}
      <Toaster
        position="top-center"
        richColors
        offset={{ top: 'calc(24px + env(safe-area-inset-top))' }}
        mobileOffset={{ top: 'calc(16px + env(safe-area-inset-top))' }}
      />
    </div>
  )
}

export default App
