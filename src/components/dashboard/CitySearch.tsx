import { motion, AnimatePresence } from "framer-motion"
import { Search, X, Globe as GlobeIcon, Loader2 } from "lucide-react"
import { useStore, type City } from "@/store/useStore"
import { useEffect, useId, useMemo, useState, type KeyboardEvent } from "react"
import { useGeocoding } from "@/hooks/useGeocoding"
import { useDebounce } from "@/hooks/useDebounce"
import { cityLabel, cityMatches, norm } from "@/utils/cityNames"
import { loadPlacesFor, scriptOf, suggestPlaces, type Place } from "@/utils/places"
import { countryName } from "@/types/city-chat"
import { cn } from "@/lib/utils"
import { useNameLocale, useT } from "@/store/useLocale"

// 등록된 도시는 어느 언어 이름·다른 표기·나라 이름으로도 찾는다 (D-19). 한글·한자는 한 글자 이름(빈 등)이 있어 1자부터
const longEnough = (q: string) => q.length >= (/^[\x20-\x7E]*$/.test(q) ? 2 : 1)
// 등록 도시와 같은 곳: selectFoundCity와 같은 약 15km, 이름·나라가 같으면 약 100km까지 (사전 발리는 섬 가운데, 등록 발리는 우붓 근처라 약 20km)
const sameSpot = (c: City, p: Pick<Place, 'lat' | 'lng' | 'countryCode' | 'name'>) => {
  const d = Math.max(Math.abs(c.lat - p.lat), Math.abs(c.lng - p.lng))
  return d < 0.15 || (d < 1 && c.countryCode === p.countryCode && norm(c.name) === norm(p.name))
}

// 위쪽 가운데 도시 검색: 이미 있는 도시는 바로, 입력하는 동안 도시 사전(GeoNames) 후보, 없으면 전 세계 지명 검색(Geocoding)으로 탐사 핀을 꽂는다
export default function CitySearch() {
  useNameLocale() // 화면 언어를 바꾸면 도시 이름을 다시 그림
  const t = useT()
  const setSelectedCity = useStore((state) => state.setSelectedCity)
  const dbCities = useStore((state) => state.cities)
  const setDiscoveredCity = useStore((state) => state.setDiscoveredCity)
  const selectFoundCity = useStore((state) => state.selectFoundCity)

  // Discovery Search State
  const [isSearchOpen, setIsSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState("")
  const { searchCity, placeById, loading: geoLoading, results: geoResults, setResults: setGeoResults } = useGeocoding()
  // 전 세계 검색이 성공한 검색어: 더 나온 곳이 없으면 그렇다고 알림 (실패는 따로 안내됨)
  const [searchedFor, setSearchedFor] = useState<string | null>(null)
  // 도시 사전: 검색창에 처음 들어갈 때 받고, 한글·한자 등으로 찾으면 그 글자의 사전을 더 받음. 못 받으면 null 그대로 — 자동완성만 없고 Enter 검색은 그대로
  const [places, setPlaces] = useState<Place[] | null>(null)
  // ↑↓로 고른 후보 (검색어를 고치거나, 사전이 늦게 와 후보 목록이 바뀌면 풀림: 같은 번호가 다른 곳이 됨)
  const [activeAt, setActiveAt] = useState<{ query: string; list: unknown; index: number } | null>(null)
  const listId = useId()

  const query = searchQuery.trim()
  const dbMatches = longEnough(query) ? (dbCities ?? []).filter((c) => cityMatches(c, query)) : []
  // 입력을 0.15초 쉬면 사전 후보 (이름에 검색어가 든 곳 모두, 최대 50개, 수만 곳을 훑으므로 글자마다가 아니라 쉴 때만). 위에 보이는 등록 도시와 같은 자리면 빼서 한 번만.
  // 전 세계 검색 결과는 그 아래에 붙고 첫 결과까지 스크롤
  const typed = useDebounce(query, 150)
  const geoShown = geoResults.length > 0
  const typedSuggestions = useMemo(() => {
    if (!places || !longEnough(typed)) return []
    const shown = (dbCities ?? []).filter((c) => cityMatches(c, typed))
    return suggestPlaces(places, typed, (p) => shown.some((c) => sameSpot(c, p)))
  }, [places, typed, dbCities])
  const suggestions = longEnough(query) ? typedSuggestions : []
  // 위에 이미 보이는 도시와 같은 곳은 한 번만
  const worldResults = geoResults.filter((r) => ![...dbMatches, ...suggestions.map((s) => s.place)].some((c) => sameSpot(r, c)))
  const showList = isSearchOpen && (longEnough(query) || geoShown)
  // 목록 순서: 등록 도시, 사전 후보, 전 세계 검색 버튼, 전 세계 검색 결과
  const worldIndex = dbMatches.length + suggestions.length
  const optionCount = worldIndex + 1 + worldResults.length
  // 목록이 줄어 없는 번호가 되면 풀림 (Enter가 아무것도 안 하지 않게)
  const active = activeAt?.query === query && activeAt.list === typedSuggestions && activeAt.index < optionCount ? activeAt.index : -1
  const optionId = (i: number) => `${listId}-${i}`
  const option = (i: number) => ({ id: optionId(i), role: "option", "aria-selected": active === i, tabIndex: -1 })

  const script = scriptOf(query)
  useEffect(() => {
    if (!isSearchOpen) return
    let current = true // 늦게 온 앞 글자의 사전이 덮지 않게
    const show = (list: Place[]) => { if (current) setPlaces(list) }
    const failed = (error: unknown) => console.error("City dictionary failed:", error)
    loadPlacesFor().then(show, failed) // 느린 망에서도 기본 사전 후보부터
    if (script) loadPlacesFor(script).then(show, failed)
    return () => { current = false }
  }, [isSearchOpen, script])

  const firstResultId = worldResults.length > 0 ? optionId(worldIndex + 1) : null
  useEffect(() => {
    if (firstResultId) document.getElementById(firstResultId)?.scrollIntoView?.({ block: "nearest" })
  }, [firstResultId])

  const runGeoSearch = async () => {
    setActiveAt(null) // 결과가 오면 목록이 바뀜
    const found = await searchCity(query)
    setSearchedFor(found ? query : null)
  }

  const pickPlace = async (place: Place, label: string) => {
    const city = await placeById(place.id)
    // 한글로 찾았으면 그 이름으로 보여 줌 (Open-Meteo에 한글 이름이 없는 김제·영천 등)
    if (city) handleSelectCity(/[가-힣]/.test(label) ? { ...city, names: { ko: label } } : city, true)
  }

  const closeSearch = () => {
    setIsSearchOpen(false)
    setSearchQuery("")
    setGeoResults([])
    setSearchedFor(null)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return // 한글 조합 중 Enter(글자 확정)로 덜 쓴 검색어가 나가지 않게
    if (e.key === "Escape") return closeSearch()
    if (e.key === "Enter") {
      if (active >= 0) document.getElementById(optionId(active))?.click()
      else runGeoSearch()
      return
    }
    if (!showList || (e.key !== "ArrowDown" && e.key !== "ArrowUp")) return
    e.preventDefault() // 커서가 글 처음·끝으로 가지 않게
    const step = e.key === "ArrowDown" ? 1 : -1
    const next = active < 0 ? (step > 0 ? 0 : optionCount - 1) : (active + step + optionCount) % optionCount
    setActiveAt({ query, list: typedSuggestions, index: next })
    document.getElementById(optionId(next))?.scrollIntoView?.({ block: "nearest" })
  }

  const handleSelectCity = (city: City, isNew: boolean = false) => {
    if (isNew) selectFoundCity(city) // 💡 약 15km 안에 등록된 도시가 있으면 그 도시로
    else {
      setDiscoveredCity(null) // 기존 도시 선택 시 탐사 핀 제거
      setSelectedCity(city)
    }
    setSearchQuery("")
    setGeoResults([])
    setSearchedFor(null)
    setIsSearchOpen(false)
  }

  return (
    <div className="relative pointer-events-auto flex flex-col items-center w-full max-w-[280px] md:max-w-xs lg:max-w-md px-0 md:px-4 z-50">
      <div className={`relative w-full flex items-center transition-all duration-300 ${isSearchOpen ? 'bg-slate-950 shadow-[0_0_20px_rgba(0,0,0,0.5)] ring-1 ring-cyan-500/30' : 'bg-white/5 hover:bg-white/10'} focus-within:ring-2 focus-within:ring-cyan-500/50 rounded-2xl overflow-hidden`}>
        <div className="flex-1 flex items-center px-4 py-2.5">
          <Search className={`w-4 h-4 transition-colors ${isSearchOpen ? 'text-cyan-400' : 'text-white/30'}`} />
          <input
            type="text"
            role="combobox"
            aria-expanded={showList}
            aria-controls={showList ? listId : undefined}
            aria-autocomplete="list"
            aria-activedescendant={active >= 0 ? optionId(active) : undefined}
            placeholder={t.dashboard.searchPlaceholder}
            className="bg-transparent border-none focus:ring-0 text-sm text-white placeholder:text-white/50 w-full ml-2 outline-none"
            value={searchQuery}
            onFocus={() => setIsSearchOpen(true)}
            onChange={(e) => {
              setSearchQuery(e.target.value)
              setSearchedFor(null)
              setGeoResults([]) // 앞 검색어의 전 세계 검색 결과 (진행 중이면 취소)
              setIsSearchOpen(true) // Esc로 닫은 뒤 다시 입력하면
            }}
            onKeyDown={onKeyDown}
          />
        </div>
        {isSearchOpen && (
          <button
            aria-label={t.dashboard.closeSearch}
            onClick={closeSearch}
            className="px-4 py-2 text-white/50 hover:text-white transition-colors border-l border-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <AnimatePresence>
        {showList && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="absolute top-full left-0 right-0 mt-2 mx-0 md:mx-4 bg-slate-900 border border-white/10 rounded-2xl overflow-hidden shadow-2xl flex flex-col max-h-[300px] z-[60]"
          >
            <div id={listId} role="listbox" className="flex flex-col min-h-0 overflow-y-auto no-scrollbar scroll-pb-14">
              {dbMatches.map((city, i) => (
                <button
                  key={`db-${city.name}`}
                  {...option(i)}
                  onClick={() => handleSelectCity(city)}
                  className={cn("w-full px-4 py-3 text-left hover:bg-white/5 flex items-center justify-between group border-b border-white/5", active === i && "bg-white/10")}
                >
                  <div className="flex flex-col">
                    <span className="text-sm font-bold text-white group-hover:text-cyan-400 transition-colors">{cityLabel(city)}</span>
                    <span className="text-[11px] text-white/60">
                      {cityLabel(city) !== city.name && `${city.name} · `}{countryName(city.countryCode)} • {t.dashboard.activated}
                    </span>
                  </div>
                  <GlobeIcon className="w-4 h-4 text-cyan-500/50 group-hover:text-cyan-400" />
                </button>
              ))}
              {suggestions.map(({ place, label }, j) => (
                <button
                  key={`place-${place.id}`}
                  {...option(dbMatches.length + j)}
                  onClick={() => pickPlace(place, label)}
                  className={cn("w-full px-4 py-3 text-left hover:bg-white/5 border-b border-white/5 group flex items-center justify-between", active === dbMatches.length + j && "bg-white/10")}
                >
                  <div className="flex flex-col">
                    <span className="text-sm font-medium text-white/80 group-hover:text-cyan-300">{label}</span>
                    <span className="text-[11px] text-white/50">
                      {label !== place.name && `${place.name} · `}{countryName(place.countryCode)}{place.admin1 && ` > ${place.admin1}`} • {t.dashboard.discoveryCandidate}
                    </span>
                  </div>
                  <div className="w-1.5 h-1.5 rounded-full bg-cyan-400/60" />
                </button>
              ))}
              {/* 후보가 많아 목록이 넘쳐도 전 세계 검색 버튼은 아래에 붙어 보이게 (불투명 바탕은 감싼 칸이) */}
              <div role="none" className="sticky bottom-0 bg-slate-900">
                <button
                  {...option(worldIndex)}
                  onClick={runGeoSearch}
                  disabled={geoLoading}
                  className={cn("w-full px-4 py-4 bg-cyan-600/10 hover:bg-cyan-600/20 text-cyan-400 text-[11px] md:text-xs font-bold flex items-center justify-center gap-2 transition-all border-b border-white/5", active === worldIndex && "bg-cyan-600/30")}
                >
                  {geoLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                  {t.dashboard.searchWorld}
                </button>
              </div>
              {worldResults.map((res, j) => (
                <button
                  key={`geo-${j}`}
                  {...option(worldIndex + 1 + j)}
                  onClick={() => handleSelectCity(res, true)}
                  className={cn("w-full px-4 py-3 text-left hover:bg-white/5 border-b border-white/5 last:border-0 group flex items-center justify-between", active === worldIndex + 1 + j && "bg-white/10")}
                >
                  <div className="flex flex-col">
                    <span className="text-sm font-medium text-white/80 group-hover:text-cyan-300">{res.name.replace(/ \(.*$/, "")}</span>
                    <span className="text-[11px] text-white/50">{res.address || res.countryCode} • {t.dashboard.discoveryCandidate}</span>
                  </div>
                  <div className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse shadow-[0_0_8px_rgba(34,211,238,0.8)]" />
                </button>
              ))}
            </div>
            {searchedFor === query && worldResults.length === 0 && (
              <p className="px-4 py-3 text-xs text-white/60 border-b border-white/5">
                {geoShown ? t.dashboard.noMoreMatch : t.dashboard.noMatch}
              </p>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
