import { motion, AnimatePresence } from "framer-motion"
import ClockWidget from "./ClockWidget"
import ExchangeRateWidget from "./ExchangeRateWidget"
import WeatherWidget from "./WeatherWidget"
import { MessageSquare, MapPin, CheckCircle2, Search, X, Globe as GlobeIcon, Loader2 } from "lucide-react"
import { useStore, selectUnreadCounts, type City } from "@/store/useStore"
import { useShallow } from "zustand/react/shallow"
import { useAuth } from "@/store/useAuth"
import NotificationCenter from "../community/NotificationCenter"
import { useState, useCallback } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { supabase } from "@/lib/supabase"
import { toast } from "sonner"
import { useMediaQuery } from "@/hooks/useMediaQuery"
import { useGeocoding } from "@/hooks/useGeocoding"
import { useGlobalPresence } from "@/hooks/useGlobalPresence"
import AnimatedNumber from "@/components/ui/AnimatedNumber"
import { useVisits, type Visit } from "@/hooks/useVisits"
import { userErrorMessage } from "@/utils/errorMessage"
import { avatarSrc } from "@/utils/media"

export default function DashboardOverlay() {
  // Store selectors
  const selectedCity = useStore((state) => state.selectedCity)
  const setSelectedCity = useStore((state) => state.setSelectedCity)
  const dbCities = useStore((state) => state.cities)
  const setDiscoveredCity = useStore((state) => state.setDiscoveredCity)
  
  const openLoginModal = useStore((state) => state.openLoginModal)
  const openSettings = useStore((state) => state.openSettings)
  const isChatOpen = useStore((state) => state.isChatOpen)
  const toggleChat = useStore((state) => state.toggleChat)
  const isSidebarOpen = useStore((state) => state.isSidebarOpen)
  const unreadTotal = useStore((state) => selectUnreadCounts(state).total)

  const { user, profile, fetchProfile } = useAuth(useShallow((s) => ({ user: s.user, profile: s.profile, fetchProfile: s.fetchProfile })))
  const queryClient = useQueryClient()
  // 방문 기록은 메달·여행 기록과 같은 캐시(['visits', 사용자])를 한 번 받아 도시마다 찾는다.
  // 사용자별 키라 계정을 바꾼 직후 앞사람 값이 보이지 않고, 도시를 바꿔도 다시 요청하지 않는다
  const cityId = selectedCity?.name.toLowerCase()
  const { data: visits } = useVisits(user?.id ?? "")
  const hasVisited = !!visits?.some((v) => v.city_id === cityId)
  const [checkingIn, setCheckingIn] = useState(false)
  const isMobile = useMediaQuery("(max-width: 767px)")

  // Discovery Search State
  const [isSearchOpen, setIsSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState("")
  const { searchCity, loading: geoLoading, results: geoResults, setResults: setGeoResults } = useGeocoding()

  // 사이드바 너비 계산 (오버랩 방지용)
  const sidebarWidth = !isMobile && isSidebarOpen ? 384 : 0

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
            toast.error("이미 방문 인증된 도시입니다.")
        } else {
            throw error
        }
      } else {
        markVisited()
        toast.success(`${selectedCity.name} 방문 인증 완료! (+50 XP)`)
        fetchProfile(userId) // XP 갱신
      }
    } catch (e) {
      toast.error("방문 인증 실패: " + userErrorMessage(e))
    } finally {
      setCheckingIn(false)
    }
  }, [user, selectedCity, checkingIn, fetchProfile, queryClient])

  const handleSelectCity = (city: City, isNew: boolean = false) => {
    // 💡 지능형 중복 체크: 이미 DB에 비슷한 좌표의 도시가 있는지 확인 (약 15km 반경)
    if (isNew) {
      const THRESHOLD = 0.15 
      const existingMatch = dbCities?.find(db => 
        Math.abs(db.lat - city.lat) < THRESHOLD && 
        Math.abs(db.lng - city.lng) < THRESHOLD
      )

      if (existingMatch) {
        city = existingMatch
        isNew = false // 기존 핀으로 전환
      }
    }

    
    if (isNew) {
      setDiscoveredCity(city)
    } else {
      setDiscoveredCity(null) // 기존 도시 선택 시 탐사 핀 제거
    }
    
    setSelectedCity(city)
    setSearchQuery("")
    setGeoResults([])
    setIsSearchOpen(false)
  }

  const globalOnlineCount = useGlobalPresence()

  // 지금 있는 나라(프로필 국가, 서버가 요청 IP로 정함)의 도시만 인증할 수 있다 (서버도 같은 조건으로 막음)
  const canVerifyLocation = profile?.country_code === selectedCity?.countryCode

  return (
    <div className={`absolute inset-0 z-10 pointer-events-none p-4 md:p-6 flex flex-col justify-between ${isMobile ? 'pt-[calc(3rem+env(safe-area-inset-top))] pb-[calc(80px+env(safe-area-inset-bottom))]' : ''}`}>
      {/* Top Header Section - Style margin/padding to dodge sidebars */}
      <header 
        className="flex flex-col md:flex-row items-center justify-between gap-4 w-full transition-all duration-300 ease-out"
        style={{ paddingRight: !isMobile ? `${sidebarWidth}px` : '0px' }}
      >
        {/* Left: City Info */}
        <div className="pointer-events-auto flex-1 basis-0 min-w-0 w-full md:w-auto">
          <div className="flex flex-wrap items-center gap-2 md:gap-3">
            <h1 className="text-2xl md:text-3xl lg:text-4xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-cyan-400 to-blue-600 drop-shadow-sm truncate">
                <span>{selectedCity ? selectedCity.name : "Nomad OS"}</span>
            </h1>
            {user && selectedCity && (
                hasVisited ? (
                    <div className="flex items-center gap-1.5 px-2 py-0.5 md:px-2.5 md:py-1 bg-green-500/10 border border-green-500/30 rounded-full shrink-0">
                        <CheckCircle2 className="w-3 md:w-3.5 h-3 md:h-3.5 text-green-400" />
                        <span className="text-[11px] font-bold text-green-400 uppercase tracking-tighter">Verified</span>
                    </div>
                ) : (
                    <button 
                        onClick={handleCheckIn}
                        disabled={checkingIn || !canVerifyLocation}
                        className={`flex items-center gap-1 px-2 py-0.5 md:px-2.5 md:py-1 border rounded-full transition-all group shrink-0 ${
                            canVerifyLocation 
                            ? "bg-cyan-500/20 hover:bg-cyan-500/40 border-cyan-500/30" 
                            : "bg-white/5 border-white/5 opacity-40 cursor-not-allowed"
                        }`}
                    >
                        <MapPin className={`w-3 md:w-3.5 h-3 md:h-3.5 ${canVerifyLocation ? "text-cyan-400 group-hover:animate-bounce" : "text-white/20"}`} />
                        <span className={`text-[11px] font-bold uppercase tracking-tighter ${canVerifyLocation ? "text-cyan-400" : "text-white/50"}`}>
                            {checkingIn ? "Wait" : canVerifyLocation ? "Verify" : "Locked"}
                        </span>
                    </button>
                )
            )}
          </div>
          <div className="flex items-center gap-3 mt-0.5">
            <p className="text-blue-200/80 text-xs md:text-sm truncate uppercase tracking-wide md:tracking-widest font-mono">
              <span>{selectedCity ? `Global Command Center • ${selectedCity.countryCode}` : "Select a city to begin"}</span>
            </p>
            <div className="flex items-center gap-1.5 px-2 py-0.5 bg-white/5 rounded-md border border-white/5">
              <div className="w-1 h-1 rounded-full bg-green-400 animate-pulse" />
              <span className="text-xs md:text-[11px] font-bold text-white/60 uppercase tracking-tighter whitespace-nowrap">
                <AnimatedNumber value={globalOnlineCount} suffix=" nomads online" />
              </span>
            </div>
          </div>
        </div>

        {/* Central Search */}
        <div className="relative pointer-events-auto flex flex-col items-center w-full max-w-[280px] md:max-w-xs lg:max-w-md px-0 md:px-4 z-50">
          <div className={`relative w-full flex items-center transition-all duration-300 ${isSearchOpen ? 'bg-slate-950 shadow-[0_0_20px_rgba(0,0,0,0.5)] ring-1 ring-cyan-500/30' : 'bg-white/5 hover:bg-white/10'} focus-within:ring-2 focus-within:ring-cyan-500/50 rounded-2xl overflow-hidden`}>
            <div className="flex-1 flex items-center px-4 py-2.5">
              <Search className={`w-4 h-4 transition-colors ${isSearchOpen ? 'text-cyan-400' : 'text-white/30'}`} />
              <input
                type="text"
                placeholder="어디로 떠날까요? (도시명 영어로 검색)"
                className="bg-transparent border-none focus:ring-0 text-sm text-white placeholder:text-white/50 w-full ml-2 outline-none"
                value={searchQuery}
                onFocus={() => setIsSearchOpen(true)}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && searchCity(searchQuery)}
              />
            </div>
            {isSearchOpen && (
              <button
                aria-label="검색 닫기"
                onClick={() => {
                   setIsSearchOpen(false)
                   setSearchQuery("")
                   setGeoResults([])
                }}
                className="px-4 py-2 text-white/50 hover:text-white transition-colors border-l border-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <AnimatePresence>
            {isSearchOpen && (searchQuery.length >= 2 || geoResults.length > 0) && (
              <motion.div
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                className="absolute top-full left-0 right-0 mt-2 mx-0 md:mx-4 bg-slate-900 border border-white/10 rounded-2xl overflow-hidden shadow-2xl flex flex-col max-h-[300px] z-[60]"
              >
                {dbCities && dbCities.filter(c => c.name.toLowerCase().includes(searchQuery.toLowerCase())).length > 0 && (
                  <div className="flex flex-col">
                    {dbCities.filter(c => c.name.toLowerCase().includes(searchQuery.toLowerCase())).map(city => (
                      <button
                        key={`db-${city.name}`}
                        onClick={() => handleSelectCity(city)}
                        className="w-full px-4 py-3 text-left hover:bg-white/5 flex items-center justify-between group border-b border-white/5"
                      >
                        <div className="flex flex-col">
                          <span className="text-sm font-bold text-white group-hover:text-cyan-400 transition-colors">{city.name}</span>
                          <span className="text-[11px] text-white/60 uppercase">{city.countryCode} • Activated</span>
                        </div>
                        <GlobeIcon className="w-4 h-4 text-cyan-500/50 group-hover:text-cyan-400" />
                      </button>
                    ))}
                  </div>
                )}
                <button
                  onClick={() => searchCity(searchQuery)}
                  disabled={geoLoading}
                  className="w-full px-4 py-4 bg-cyan-600/10 hover:bg-cyan-600/20 text-cyan-400 text-[11px] md:text-xs font-bold flex items-center justify-center gap-2 transition-all border-b border-white/5"
                >
                  {geoLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                  전 세계 데이터베이스 검색하기
                </button>
                <div className="overflow-y-auto no-scrollbar">
                  {geoResults.map((res, i) => (
                    <button
                      key={`geo-${i}`}
                      onClick={() => handleSelectCity(res, true)}
                      className="w-full px-4 py-3 text-left hover:bg-white/5 border-b border-white/5 last:border-0 group flex items-center justify-between"
                    >
                      <div className="flex flex-col">
                        <span className="text-sm font-medium text-white/80 group-hover:text-cyan-300">{res.name}</span>
                        <span className="text-[11px] text-white/50 uppercase">{res.countryCode} • Discovery Candidate</span>
                      </div>
                      <div className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse shadow-[0_0_8px_rgba(34,211,238,0.8)]" />
                    </button>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Right Section: Widgets */}
        {!isMobile && (
          <div className="flex-1 basis-0 flex justify-end gap-3 lg:gap-4 pointer-events-auto items-center">
            {selectedCity && <div className="hidden lg:block"><ClockWidget timezone={selectedCity.timezone} /></div>}
            {user ? (
              <button onClick={() => openSettings()} className="flex items-center gap-2 p-1.5 pr-3 lg:pr-4 bg-white/5 hover:bg-white/10 border border-white/10 rounded-full transition-all group shrink-0">
                <img src={avatarSrc(profile?.avatar_url, user.id)} alt="Profile" className="w-7 h-7 lg:w-8 lg:h-8 rounded-full border border-cyan-500/30" />
                {!profile ? <div className="h-4 w-16 lg:w-20 bg-white/10 rounded animate-pulse" /> : <span className="text-xs lg:text-sm font-medium text-white/70 group-hover:text-white truncate max-w-[80px] lg:max-w-[120px]">{profile.username}</span>}
              </button>
            ) : (
              <button onClick={openLoginModal} className="px-3 lg:px-4 py-1.5 lg:py-2 bg-cyan-600/20 hover:bg-cyan-600/40 border border-cyan-500/30 rounded-xl text-cyan-400 text-xs lg:text-sm font-bold transition-all shrink-0">Login</button>
            )}
            <div className="shrink-0"><NotificationCenter /></div>
            <button
              onClick={toggleChat}
              aria-label="채팅"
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
        {isMobile && <div className="absolute top-[calc(0.5rem+env(safe-area-inset-top))] right-4 pointer-events-auto"><NotificationCenter /></div>}
      </header>

      {/* Footer: 모바일은 두 카드를 반씩 (w-64 두 개가 375px 화면을 넘쳐 잘리던 것, UX-05) */}
      <footer
        className="grid grid-cols-2 gap-3 md:flex md:gap-4 items-end pointer-events-auto transition-all duration-300 ease-out"
        style={{ paddingRight: !isMobile ? `${sidebarWidth}px` : '0px' }}
      >
        {selectedCity && <WeatherWidget lat={selectedCity.lat} lng={selectedCity.lng} />}
        {selectedCity && <ExchangeRateWidget targetCurrency={selectedCity.currencyCode} />}
      </footer>
    </div>
  )
}
