import { lazy, Suspense, useEffect } from "react"
import DashboardOverlay from "@/components/dashboard/DashboardOverlay"
import CommunitySidebar from "@/components/community/CommunitySidebar"
import ChatSidebar from "@/components/community/ChatSidebar"
import LoginModal from "@/components/auth/LoginModal"
import SettingsSidebar from "@/components/dashboard/SettingsSidebar"
import { supabase } from "@/lib/supabase"
import { useAuth } from "@/store/useAuth"
import { useStore } from "@/store/useStore"
import { Toaster } from "sonner"
import { useMediaQuery } from "@/hooks/useMediaQuery"
import MobileNav from "@/components/layout/MobileNav"
import { useInitialLocation } from "@/hooks/useInitialLocation"
import { useRealtimeSync } from "@/hooks/useRealtimeSync"
import { ErrorBoundary } from "@/components/common/ErrorBoundary"

// three.js(지구본)를 별도 청크로 분리: 헤더·피드·채팅이 three.js 다운로드를 기다리지 않고 먼저 뜸
const Scene = lazy(() => import("@/components/canvas/Scene"))

function App() {
  const setSession = useAuth((state) => state.setSession)
  const { user } = useAuth()
  const isMobile = useMediaQuery("(max-width: 767px)")
  const fetchCities = useStore((state) => state.fetchCities)

  // 1. 초기 도시 데이터 로드
  useEffect(() => {
    fetchCities()
  }, [fetchCities])

  // 2. 초기 위치 감지 및 설정 (Hook)
  useInitialLocation(user)

  // 3. 실시간 동기화 (알림, 채팅 참여 목록) (Hook)
  useRealtimeSync(user)

  // 4. 세션 관리
  useEffect(() => {
    // 초기 세션은 onAuthStateChange의 INITIAL_SESSION 이벤트로 받는다.
    // (getSession()을 따로 부르면 인증 락을 한 번 더 기다리고, 느린 기기에서 락 대기가 10초를 넘으면
    //  잡히지 않은 AbortError가 됐음)
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session)
      if (_event === 'SIGNED_OUT') {
        const { closeChat, setActiveChat, setActiveTab } = useStore.getState()
        closeChat()
        setActiveChat(null)
        setActiveTab('city')
      }
    })

    return () => subscription.unsubscribe()
  }, [setSession])

  const isLoginModalOpen = useStore((state) => state.isLoginModalOpen)
  const closeLoginModal = useStore((state) => state.closeLoginModal)

  return (
    <div className={`relative w-full h-screen overflow-hidden bg-black text-white ${isMobile ? 'pb-[72px]' : ''}`}>
      {/* 지구본(WebGL·텍스처) 오류가 피드·채팅까지 앱 전체를 내리지 않도록 따로 감쌈 */}
      <ErrorBoundary fallback={<div className="absolute inset-0 bg-black" />}>
        {/* 지구본 청크를 받는 동안 지구본 그리드 윤곽과 같은 자리·크기의 원 (카메라 거리 20·fov 45에서 지름 ≈ 화면 높이의 62.6%) */}
        <Suspense
          fallback={
            <div className="absolute inset-0 z-0 bg-black">
              <div className="absolute left-1/2 top-1/2 h-[62.6%] aspect-square -translate-x-1/2 -translate-y-1/2 rounded-full border border-sky-400/20" />
            </div>
          }
        >
          <Scene />
        </Suspense>
      </ErrorBoundary>
      <DashboardOverlay />
      <CommunitySidebar />
      <ChatSidebar />
      <LoginModal isOpen={isLoginModalOpen} onClose={closeLoginModal} />
      <SettingsSidebar />
      {isMobile && <MobileNav />}
      <Toaster position="top-center" richColors />
    </div>
  )
}

export default App
