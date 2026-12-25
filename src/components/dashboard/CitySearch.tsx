import { motion, AnimatePresence } from "framer-motion"
import { Search, X, Globe as GlobeIcon, Loader2 } from "lucide-react"
import { useStore, type City } from "@/store/useStore"
import { useState } from "react"
import { useGeocoding } from "@/hooks/useGeocoding"
import { cityLabel, cityMatches } from "@/utils/cityNames"
import { useNameLocale, useT } from "@/store/useLocale"

// 위쪽 가운데 도시 검색: 이미 있는 도시는 바로, 없으면 전 세계 지명 검색(Geocoding)으로 탐사 핀을 꽂는다
export default function CitySearch() {
  useNameLocale() // 화면 언어를 바꾸면 도시 이름을 다시 그림
  const t = useT()
  const setSelectedCity = useStore((state) => state.setSelectedCity)
  const dbCities = useStore((state) => state.cities)
  const setDiscoveredCity = useStore((state) => state.setDiscoveredCity)

  // Discovery Search State
  const [isSearchOpen, setIsSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState("")
  const { searchCity, loading: geoLoading, results: geoResults, setResults: setGeoResults } = useGeocoding()
  // 전 세계 검색이 성공했는데 아무것도 없던 검색어 (실패는 따로 안내됨)
  const [noMatchFor, setNoMatchFor] = useState<string | null>(null)

  // 등록된 도시는 어느 언어 이름·다른 표기·나라 이름으로도 찾는다 (D-19). 한글·한자는 한 글자 이름(빈 등)이 있어 1자부터
  const query = searchQuery.trim()
  const minLength = /^[\x20-\x7E]*$/.test(query) ? 2 : 1
  const dbMatches = query.length >= minLength ? (dbCities ?? []).filter((c) => cityMatches(c, query)) : []

  const runGeoSearch = async () => {
    const found = await searchCity(query)
    setNoMatchFor(found && found.length === 0 ? query : null)
  }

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
    setNoMatchFor(null)
    setIsSearchOpen(false)
  }

  return (
    <div className="relative pointer-events-auto flex flex-col items-center w-full max-w-[280px] md:max-w-xs lg:max-w-md px-0 md:px-4 z-50">
      <div className={`relative w-full flex items-center transition-all duration-300 ${isSearchOpen ? 'bg-slate-950 shadow-[0_0_20px_rgba(0,0,0,0.5)] ring-1 ring-cyan-500/30' : 'bg-white/5 hover:bg-white/10'} focus-within:ring-2 focus-within:ring-cyan-500/50 rounded-2xl overflow-hidden`}>
        <div className="flex-1 flex items-center px-4 py-2.5">
          <Search className={`w-4 h-4 transition-colors ${isSearchOpen ? 'text-cyan-400' : 'text-white/30'}`} />
          <input
            type="text"
            placeholder={t.dashboard.searchPlaceholder}
            className="bg-transparent border-none focus:ring-0 text-sm text-white placeholder:text-white/50 w-full ml-2 outline-none"
            value={searchQuery}
            onFocus={() => setIsSearchOpen(true)}
            onChange={(e) => {
              setSearchQuery(e.target.value)
              setNoMatchFor(null)
            }}
            // 한글 조합 중 Enter(글자 확정)로 덜 쓴 검색어가 나가지 않게
            onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && runGeoSearch()}
          />
        </div>
        {isSearchOpen && (
          <button
            aria-label={t.dashboard.closeSearch}
            onClick={() => {
               setIsSearchOpen(false)
               setSearchQuery("")
               setGeoResults([])
               setNoMatchFor(null)
            }}
            className="px-4 py-2 text-white/50 hover:text-white transition-colors border-l border-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <AnimatePresence>
        {isSearchOpen && (query.length >= minLength || geoResults.length > 0) && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="absolute top-full left-0 right-0 mt-2 mx-0 md:mx-4 bg-slate-900 border border-white/10 rounded-2xl overflow-hidden shadow-2xl flex flex-col max-h-[300px] z-[60]"
          >
            {dbMatches.length > 0 && (
              <div className="flex flex-col">
                {dbMatches.map(city => (
                  <button
                    key={`db-${city.name}`}
                    onClick={() => handleSelectCity(city)}
                    className="w-full px-4 py-3 text-left hover:bg-white/5 flex items-center justify-between group border-b border-white/5"
                  >
                    <div className="flex flex-col">
                      <span className="text-sm font-bold text-white group-hover:text-cyan-400 transition-colors">{cityLabel(city)}</span>
                      <span className="text-[11px] text-white/60 uppercase">
                        {cityLabel(city) !== city.name && `${city.name} · `}{city.countryCode} • {t.dashboard.activated}
                      </span>
                    </div>
                    <GlobeIcon className="w-4 h-4 text-cyan-500/50 group-hover:text-cyan-400" />
                  </button>
                ))}
              </div>
            )}
            <button
              onClick={runGeoSearch}
              disabled={geoLoading}
              className="w-full px-4 py-4 bg-cyan-600/10 hover:bg-cyan-600/20 text-cyan-400 text-[11px] md:text-xs font-bold flex items-center justify-center gap-2 transition-all border-b border-white/5"
            >
              {geoLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
              {t.dashboard.searchWorld}
            </button>
            {noMatchFor === query && (
              <p className="px-4 py-3 text-xs text-white/60 border-b border-white/5">
                {t.dashboard.noMatch}
              </p>
            )}
            <div className="overflow-y-auto no-scrollbar">
              {geoResults.map((res, i) => (
                <button
                  key={`geo-${i}`}
                  onClick={() => handleSelectCity(res, true)}
                  className="w-full px-4 py-3 text-left hover:bg-white/5 border-b border-white/5 last:border-0 group flex items-center justify-between"
                >
                  <div className="flex flex-col">
                    <span className="text-sm font-medium text-white/80 group-hover:text-cyan-300">{res.name}</span>
                    <span className="text-[11px] text-white/50 uppercase">{res.countryCode} • {t.dashboard.discoveryCandidate}</span>
                  </div>
                  <div className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse shadow-[0_0_8px_rgba(34,211,238,0.8)]" />
                </button>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
