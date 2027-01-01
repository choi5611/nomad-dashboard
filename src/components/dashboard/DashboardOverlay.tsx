import ClockWidget from "./ClockWidget"
import ExchangeRateWidget from "./ExchangeRateWidget"
import WeatherWidget from "./WeatherWidget"
import { MessageSquare, MapPin, Settings, MapPinPlus, CheckCircle2, X } from "lucide-react"
import { useStore, selectUnreadCounts } from "@/store/useStore"
import { useShallow } from "zustand/react/shallow"
import { useAuth } from "@/store/useAuth"
import NotificationCenter from "../community/NotificationCenter"
import CitySearch from "./CitySearch"
import { useState, useCallback, useEffect } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { supabase } from "@/lib/supabase"
import { toast } from "sonner"
import { useMediaQuery } from "@/hooks/useMediaQuery"
import { useVisits, type Visit } from "@/hooks/useVisits"
import { userErrorMessage } from "@/utils/errorMessage"
import { avatarSrc } from "@/utils/media"
import { isAdmin } from "@/hooks/useModeration"
import SuggestCityDialog from "./SuggestCityDialog"
import { useUnpinnedCity } from "@/hooks/useCitySuggestions"
import OpenReportBadge from "./OpenReportBadge"
import { cityLabel, countryLabel } from "@/utils/cityNames"
import { getT, useNameLocale, useT } from "@/store/useLocale"

const HINT_KEY = "nomad-first-visit-hint"

// 처음 온 사람에게 무엇을 하는 곳인지 한 번만 (이 기기에서 닫거나 다시 오면 안 보임)
function FirstVisitHint() {
  const t = useT()
  const isSidebarOpen = useStore((s) => s.isSidebarOpen)
  const [open, setOpen] = useState(() => {
    try {
      return !localStorage.getItem(HINT_KEY)
    } catch {
      return false // 저장이 막힌 브라우저: 올 때마다 나오지 않게
    }
  })
  useEffect(() => {
    try {
      localStorage.setItem(HINT_KEY, "1")
    } catch {
      // 위와 같음
    }
  }, [])
  if (!open) return null
  return (
    // 컴퓨터는 피드(24rem)가 처음부터 열려 있어 숨기지 않고 남은 지도 쪽 가운데에 둠
    <div className={`${isSidebarOpen ? "md:left-[calc(50vw-12rem)] md:max-w-[calc(100vw-26rem)]" : ""} pointer-events-auto absolute left-1/2 -translate-x-1/2 bottom-[calc(156px+env(safe-area-inset-bottom))] md:bottom-20 w-max max-w-[calc(100vw-2rem)] flex items-center gap-1 pl-4 pr-1 rounded-2xl bg-slate-900/95 border border-cyan-500/30 text-sm text-white shadow-xl`}>
      <p className="py-2.5">{t.dashboard.firstVisitHint}</p>
      <button type="button" aria-label={t.dashboard.closeHint} onClick={() => setOpen(false)} className="p-3 text-white/60 hover:text-white">
        <X className="w-4 h-4" aria-hidden="true" />
      </button>
    </div>
  )
}

export default function DashboardOverlay() {
  useNameLocale() // 화면 언어를 바꾸면 도시 이름을 다시 그림
  const t = useT()
  // Store selectors
  const selectedCity = useStore((state) => state.selectedCity)
  
  const openLoginModal = useStore((state) => state.openLoginModal)
  const openSettings = useStore((state) => state.openSettings)
  const isChatOpen = useStore((state) => state.isChatOpen)
  const toggleChat = useStore((state) => state.toggleChat)
  const isSidebarOpen = useStore((state) => state.isSidebarOpen)
  const unreadTotal = useStore((state) => selectUnreadCounts(state).total)

  const { user, profile, loading: authLoading, fetchProfile } = useAuth(useShallow((s) => ({ user: s.user, profile: s.profile, loading: s.loading, fetchProfile: s.fetchProfile })))
  const queryClient = useQueryClient()
  // 방문 기록은 메달·여행 기록과 같은 캐시(['visits', 사용자])를 한 번 받아 도시마다 찾는다.
  // 사용자별 키라 계정을 바꾼 직후 앞사람 값이 보이지 않고, 도시를 바꿔도 다시 요청하지 않는다
  const cityId = selectedCity?.name.toLowerCase()
  const { data: visits } = useVisits(user?.id ?? "")
  const hasVisited = !!visits?.some((v) => v.city_id === cityId)
  const [checkingIn, setCheckingIn] = useState(false)
  const unpinned = useUnpinnedCity()
  const [suggesting, setSuggesting] = useState(false)
  const isMobile = useMediaQuery("(max-width: 767px)")

  // 오른쪽에 열린 창 너비(피드 384px + 채팅 400px)만큼 머리가 비킨다 — 채팅 창을 빼먹어 로그인·알림·채팅 버튼이 그 밑에 깔렸음
  const panelsWidth = isMobile ? 0 : (isSidebarOpen ? 384 : 0) + (isChatOpen ? 400 : 0)
  // 머리가 한 줄에 들어가려면 남은 폭이 900px쯤 필요: 창이 없으면 md, 하나면 xl(1280), 둘이면 1680px부터 (Tailwind가 찾게 클래스는 통째로)
  const tier = panelsWidth === 0 ? 0 : panelsWidth <= 400 ? 1 : 2

  const handleCheckIn = useCallback(async () => {
    if (!user || !selectedCity || checkingIn) return
    // 누른 때의 사용자·도시로 기록해서, 응답 전에 다른 도시로 옮겼으면 그 도시에는 붙지 않는다
    const userId = user.id
    const visitedCity = selectedCity.name.toLowerCase()
    // 메달·여행 기록에도 바로 보이게 같은 캐시에 넣는다 (화면을 열면 staleTime 0이라 서버 값으로 다시 받음)
    const markVisited = () =>
      queryClient.setQueryData<Visit[]>(["visits", userId], (old = []) =>
        old.some((v) => v.city_id === visitedCity)
          ? old
          : [{ id: `local:${visitedCity}`, user_id: userId, city_id: visitedCity, created_at: new Date().toISOString() }, ...old],
      )

    setCheckingIn(true)
    try {
      const { error } = await supabase.from('visits').insert({ user_id: userId, city_id: visitedCity })

      if (error) {
        if (error.code === '23505') {
            markVisited()
            toast.error(getT().dashboard.alreadyVisited)
        } else {
            throw error
        }
      } else {
        markVisited()
        // 작은 도시(priority 3)는 첫 방문 기록으로 지구본에 작은 핀이 생김 (useVisitedSpots)
        queryClient.invalidateQueries({ queryKey: ['visitedSpots'] })
        toast.success(getT().dashboard.checkInDone(cityLabel(selectedCity)))
        fetchProfile(userId) // XP 갱신
      }
    } catch (e) {
      toast.error(getT().dashboard.checkInFailed(userErrorMessage(e)))
    } finally {
      setCheckingIn(false)
    }
  }, [user, selectedCity, checkingIn, fetchProfile, queryClient])

  // 지금 있는 나라(프로필 국가, 서버가 요청 IP로 정함)의 도시만 인증할 수 있다 (서버도 같은 조건으로 막음)
  const canVerifyLocation = profile?.country_code === selectedCity?.countryCode
  const explainLocked = () => {
    if (profile?.country_code) return toast.info(t.system.errors.visitCountryMismatch)
    // 프로필을 못 받았거나 서버가 나라를 모름: 다른 나라라고 하지 않고 다시 받아 봄
    toast.info(t.system.errors.visitCountryUnknown)
    if (user) fetchProfile(user.id, true)
  }

  const country = selectedCity && countryLabel(selectedCity.countryCode) // 홍콩·싱가포르처럼 도시 이름과 같으면 두 번 쓰지 않음

  return (
    <div className={`absolute inset-0 z-10 pointer-events-none p-4 md:p-6 ${isMobile ? 'pt-[calc(3rem+env(safe-area-inset-top))] pb-[calc(80px+env(safe-area-inset-bottom))]' : ''}`}>
      {/* Top Header Section - Style margin/padding to dodge sidebars */}
      {/* 오른쪽 창을 연 채로 좁으면 한 줄에 다 안 들어가 위아래로 쌓음(tier) — 제목이 0px로 줄던 것 */}
      <header 
        className={`flex flex-col ${['md:flex-row md:items-start', 'xl:flex-row xl:items-start', 'min-[1680px]:flex-row min-[1680px]:items-start'][tier]} items-center justify-between gap-4 w-full transition-all duration-300 ease-out`}
        style={{ paddingRight: `${panelsWidth}px` }}
      >
        {/* Left: City Info */}
        <div className={`pointer-events-auto flex-1 basis-0 min-w-[8rem] w-full ${['md:w-auto', 'xl:w-auto', 'min-[1680px]:w-auto'][tier]}`}>
          <div className="flex flex-wrap items-center gap-2 md:gap-3">
            <h1 className="text-2xl md:text-3xl lg:text-4xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-cyan-400 to-blue-600 drop-shadow-sm truncate">
                <span>{selectedCity ? cityLabel(selectedCity) : t.dashboard.noCityTitle}</span>
            </h1>
            {unpinned && (
                <button
                  type="button"
                  onClick={() => setSuggesting(true)}
                  className="flex items-center gap-1 px-2 py-0.5 md:px-2.5 md:py-1 rounded-full border border-cyan-500/30 bg-cyan-500/20 hover:bg-cyan-500/40 text-[11px] font-bold text-cyan-300 transition-colors shrink-0"
                >
                  <MapPinPlus className="w-3 md:w-3.5 h-3 md:h-3.5" aria-hidden="true" />
                  {t.dashboard.suggestTitle}
                </button>
            )}
            {unpinned && suggesting && <SuggestCityDialog city={unpinned} onClose={() => setSuggesting(false)} />}
            {user && selectedCity && !unpinned && (
                hasVisited ? (
                    <div className="flex items-center gap-1.5 px-2 py-0.5 md:px-2.5 md:py-1 bg-green-500/10 border border-green-500/30 rounded-full shrink-0">
                        <CheckCircle2 className="w-3 md:w-3.5 h-3 md:h-3.5 text-green-400" />
                        <span className="text-[11px] font-bold text-green-400 uppercase tracking-tighter">{t.dashboard.visited}</span>
                    </div>
                ) : (
                    <button 
                        // 막힌 까닭은 눌러야 앎 (disabled면 눌러도 아무 말이 없음)
                        onClick={canVerifyLocation ? handleCheckIn : explainLocked}
                        disabled={checkingIn}
                        className={`flex items-center gap-1 px-2 py-0.5 md:px-2.5 md:py-1 border rounded-full transition-all group shrink-0 ${
                            canVerifyLocation 
                            ? "bg-cyan-500/20 hover:bg-cyan-500/40 border-cyan-500/30" 
                            : "bg-white/5 hover:bg-white/10 border-white/10"
                        }`}
                    >
                        <MapPin className={`w-3 md:w-3.5 h-3 md:h-3.5 ${canVerifyLocation ? "text-cyan-400 group-hover:animate-bounce" : "text-white/40"}`} />
                        <span className={`text-[11px] font-bold uppercase tracking-tighter ${canVerifyLocation ? "text-cyan-400" : "text-white/60"}`}>
                            {checkingIn ? t.dashboard.checkingIn : canVerifyLocation ? t.dashboard.checkIn : t.dashboard.checkInLocked}
                        </span>
                    </button>
                )
            )}
          </div>
          {/* 지도 위에 큰 상자를 두지 않으려고 도시 정보는 이름 아래 작은 글씨로만. 가로 배치에서는 칸보다 넓어도 검색창 아래로 펴짐(w-max) */}
          {selectedCity ? (
            // 한 줄로, 좁으면 맨 끝의 환율부터 아랫줄로
            <div className="mt-2 w-max max-w-[calc(100vw-2rem)] px-3 py-1.5 rounded-xl bg-black/60 text-white text-xs md:text-sm flex flex-wrap items-center gap-x-3 gap-y-0.5">
              {country !== cityLabel(selectedCity) && <span className="text-white/70">{country}</span>}
              <WeatherWidget lat={selectedCity.lat} lng={selectedCity.lng} />
              <ClockWidget timezone={selectedCity.timezone} />
              <ExchangeRateWidget targetCurrency={selectedCity.currencyCode} />
            </div>
          ) : (
            <p className="mt-0.5 text-blue-200/80 text-xs md:text-sm">{t.dashboard.pickCity}</p>
          )}
        </div>

        {/* Central Search */}
        <CitySearch />

        {/* Right Section: Widgets */}
        {!isMobile && (
          <div className="flex-1 basis-0 flex justify-end gap-3 lg:gap-4 pointer-events-auto items-center">
            {user ? (
              <button onClick={() => openSettings()} className="relative flex items-center gap-2 p-1.5 pr-3 lg:pr-4 bg-white/5 hover:bg-white/10 border border-white/10 rounded-full transition-all group shrink-0">
                <img src={avatarSrc(profile?.avatar_url, user.id)} alt={t.dashboard.myProfile} className="w-7 h-7 lg:w-8 lg:h-8 rounded-full border border-cyan-500/30" />
                {!profile ? <div className="h-4 w-16 lg:w-20 bg-white/10 rounded animate-pulse" /> : <span className="text-xs lg:text-sm font-medium text-white/70 group-hover:text-white truncate max-w-[80px] lg:max-w-[120px]">{profile.username}</span>}
                {isAdmin(user) && <OpenReportBadge className="absolute -top-1.5 -right-1.5" />}
              </button>
            ) : (
              <>
              {/* 로그인 전에도 언어·약관·처리방침을 볼 수 있게 (휴대폰은 아래 '내 정보' 탭) */}
              <button type="button" onClick={() => openSettings()} aria-label={t.dashboard.settings} title={t.dashboard.settings} className="p-2.5 rounded-xl text-white/60 hover:text-white hover:bg-white/10 transition-colors shrink-0">
                <Settings className="w-5 h-5" />
              </button>
              <button onClick={openLoginModal} className="px-3 lg:px-4 py-1.5 lg:py-2 bg-cyan-600/20 hover:bg-cyan-600/40 border border-cyan-500/30 rounded-xl text-cyan-400 text-xs lg:text-sm font-bold transition-all shrink-0">{t.common.login}</button>
              </>
            )}
            <div className="shrink-0"><NotificationCenter /></div>
            <button
              onClick={toggleChat}
              aria-label={t.dashboard.chat}
              title={t.dashboard.chat}
              className={`p-2.5 lg:p-3 rounded-xl border transition-all shadow-lg relative shrink-0 ${isChatOpen ? "bg-cyan-500 border-cyan-400 text-white" : "bg-white/5 border-white/10 text-white/50 hover:text-white"}`}
            >
              <MessageSquare className="w-4 h-4 lg:w-5 lg:h-5" />
              {unreadTotal > 0 && (
                <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 lg:min-w-[20px] lg:h-5 bg-red-500 text-white text-[11px] leading-none font-bold flex items-center justify-center rounded-full border-2 border-slate-900 animate-in zoom-in duration-300">
                  {unreadTotal > 99 ? '99+' : unreadTotal}
                </span>
              )}
            </button>
          </div>
        )}
        {isMobile && (
          <div className="absolute top-[calc(0.5rem+env(safe-area-inset-top))] right-4 pointer-events-auto flex items-center gap-1">
            {!user && !authLoading && (
              <button type="button" onClick={openLoginModal} className="min-h-9 px-3.5 bg-cyan-600/20 border border-cyan-500/30 rounded-xl text-cyan-300 text-xs font-bold">{t.common.login}</button>
            )}
            <NotificationCenter />
          </div>
        )}
      </header>
      {!user && !authLoading && <FirstVisitHint />}
    </div>
  )
}
