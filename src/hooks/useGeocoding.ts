import { useRef, useState } from "react"
import { toast } from "sonner"
import { useStore, type City } from "@/store/useStore"
import { getT } from "@/store/useLocale"

// Photon 응답(GeoJSON)에서 쓰는 부분만. 외부 데이터라 값마다 확인한다
interface PhotonFeature {
  geometry?: { coordinates?: unknown[] }
  properties?: Record<string, unknown>
}

const text = (v: unknown) => (typeof v === "string" && v ? v : undefined)

function toCity(f: PhotonFeature): City | null {
  const p = f.properties ?? {}
  const [lng, lat] = f.geometry?.coordinates ?? []
  const name = text(p.name)
  const code = text(p.countrycode)
  // 국가 코드가 없는 결과(바다·대륙 등)는 뺀다. 국가명 앞 두 글자로 추정하면 Germany → GE(조지아)처럼 틀린 나라로 저장된다
  if (!name || !code || !/^[a-z]{2}$/i.test(code) || typeof lat !== "number" || typeof lng !== "number") return null
  const countryCode = code.toUpperCase()

  // 이름 구성: "장소명 (국가, 행정구역, 도시 등 가능한 모든 힌트)"
  const hints = [p.city, p.district, p.state, p.country].map(text).filter((h): h is string => !!h && h !== name)
  const uniqueHints = Array.from(new Set(hints)).slice(0, 2).join(', ')
  const displayName = uniqueHints ? `${name} (${uniqueHints})` : name

  // 검색 API는 시간대·통화를 주지 않으므로 같은 나라의 기존 도시 값을 빌려 쓴다
  // shortcut: 시간대가 여러 개인 나라(미국 등)는 그 나라 첫 도시의 시간대를 씀, 정확도가 필요하면 좌표→시간대 API로 교체
  const sameCountry = useStore.getState().cities.find(c => c.countryCode === countryCode)

  return {
    name: displayName,
    lat,
    lng,
    timezone: sameCountry?.timezone ?? "UTC",
    countryCode,
    currencyCode: sameCountry?.currencyCode ?? "USD",
    priority: 3
  }
}

export function useGeocoding() {
  const [loading, setLoading] = useState(false)
  const [results, setResults] = useState<City[]>([])
  // 검색을 빨리 두 번 하면 늦게 온 앞 검색 결과가 뒤 검색 결과를 덮지 않게 마지막 검색 번호만 반영한다
  const latest = useRef(0)

  // 같은 검색어 반복은 Photon 응답의 Cache-Control(max-age=3600)로 브라우저가 1시간 캐시한다
  // 검색을 안 했거나(두 글자 미만) 실패하면 null — 못 찾음([])과 구분해, 정말 못 찾았을 때만 다른 이름으로 찾아 보라고 안내
  const searchCity = async (query: string): Promise<City[] | null> => {
    if (!query || query.length < 2) return null

    const id = ++latest.current
    setLoading(true)
    try {
      // 영어 검색 결과가 가장 정확하므로 en으로 고정, 가게·역 대신 지명(place=*)만
      const res = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=10&lang=en&osm_tag=place`)
      if (!res.ok) throw new Error(`photon ${res.status}`)
      const data = await res.json()
      const features: PhotonFeature[] = Array.isArray(data?.features) ? data.features : []
      const mappedResults = features.map(toCity).filter((c): c is City => c !== null)

      if (id === latest.current) setResults(mappedResults)
      return mappedResults
    } catch (error) {
      console.error("Discovery Search failed:", error)
      if (id === latest.current) toast.error(getT().dashboard.searchFailed)
      return null
    } finally {
      if (id === latest.current) setLoading(false)
    }
  }

  // 검색창을 닫거나 도시를 고른 뒤 늦게 온 검색 결과가 다시 채워지지 않게 진행 중 검색을 무효로 한다
  const clearResults = (next: City[]) => {
    latest.current++
    setLoading(false)
    setResults(next)
  }

  return { searchCity, loading, results, setResults: clearResults }
}
