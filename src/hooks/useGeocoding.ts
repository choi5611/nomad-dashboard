import { useRef, useState } from "react"
import { toast } from "sonner"
import { useStore, type City } from "@/store/useStore"
import { getT } from "@/store/useLocale"
import { CURRENCY_BY_COUNTRY } from "@/constants/currencies"
import { norm } from "@/utils/cityNames"
import { loadPlaces, nearestPlaces, type Place } from "@/utils/places"

// Open-Meteo 도시 검색(GeoNames 기반) 결과에서 쓰는 부분만. 외부 데이터라 값마다 확인한다
// (Photon 공개 API가 2026-12-28부터 연결을 거부해 교체. 날씨도 같은 업체)
const API = "https://geocoding-api.open-meteo.com/v1"

interface GeoResult {
  id?: unknown
  name?: unknown
  latitude?: unknown
  longitude?: unknown
  feature_code?: unknown
  country_code?: unknown
  country?: unknown
  admin1?: unknown
  admin2?: unknown
  admin3?: unknown
  admin4?: unknown
  population?: unknown
  timezone?: unknown
}

const text = (v: unknown) => (typeof v === "string" && v ? v : undefined)
const HANGUL = /[\u3131-\u318E\uAC00-\uD7A3]/
// 마을·도시(PPL*), 섬(ISL*: 발리·코팡안), 행정구역(ADM*), 나라(PCL*)만. 공항(AIRP)·산(MT) 등은 뺀다
const isPlace = (r: GeoResult) => /^(PPL|ISL|ADM|PCL)/.test(text(r.feature_code) ?? "")

// 인구 자료가 없는 작은 마을
const isHamlet = (r: GeoResult) => /^PPL[LX]?$/.test(text(r.feature_code) ?? "") && !(Number(r.population) > 0)

const unique = (list: unknown[]) => [...new Set(list.map(text).filter((h): h is string => !!h))]
const address = (r: GeoResult) => unique([r.country, r.admin1, r.admin2, r.admin3, r.admin4]).join(" > ")

// 시계가 Intl에 그대로 넘기므로 브라우저가 모르는 시간대면 쓰지 않는다(RangeError로 화면이 깨짐)
function validTimezone(v: unknown) {
  const tz = text(v)
  if (!tz) return undefined
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz })
    return tz
  } catch {
    return undefined
  }
}

function toCity(r: GeoResult): City | null {
  const name = text(r.name)
  const code = text(r.country_code)
  const lat = r.latitude
  const lng = r.longitude
  // 국가 코드가 없는 결과는 뺀다. 국가명 앞 두 글자로 추정하면 Germany → GE(조지아)처럼 틀린 나라로 저장된다
  if (!name || !code || !/^[a-z]{2}$/i.test(code) || typeof lat !== "number" || typeof lng !== "number" || !isPlace(r)) return null
  const countryCode = code.toUpperCase()

  // 이름 구성: "장소명 (읍·면, 시·군, 도, 국가)" — 같은 도 안의 같은 이름도 구분되게. 글·채팅방이 이 이름으로 나뉨
  // 자기 이름이 든 시·군(Yeosu의 Yeosu-si)은 빼고, 저장 한도 60자를 넘으면 작은 단위부터 뺀다
  const small = unique([r.admin4, r.admin3, r.admin2]).filter((h) => !norm(h).includes(norm(name)))
  const large = unique([r.admin1, r.country]).filter((h) => h !== name)
  const full = (hints: string[]) => (hints.length ? `${name} (${unique(hints).join(", ")})` : name)
  while (small.length && full([...small, ...large]).length > 60) small.shift()
  const displayName = full([...small, ...large])

  // 시간대가 없으면 같은 나라의 기존 도시 값을 빌려 쓴다
  const sameCountry = useStore.getState().cities.find(c => c.countryCode === countryCode)

  return {
    name: displayName,
    lat,
    lng,
    timezone: validTimezone(r.timezone) ?? sameCountry?.timezone ?? "UTC",
    countryCode,
    currencyCode: CURRENCY_BY_COUNTRY[countryCode] ?? "USD",
    priority: 3,
    address: address(r),
  }
}

// 한글로 찾으면 이름이 한글로 온다. 도시 채팅방은 이름으로 나뉘므로(useCityChat) 영어 사용자와 같은 방이 되게 영어 이름으로 다시 받는다
async function inEnglish(r: GeoResult): Promise<GeoResult> {
  const res = await fetch(`${API}/get?id=${r.id}&language=en`)
  if (!res.ok) throw new Error(`geocoding get ${res.status}`)
  return res.json()
}

/** 지도에서 누른 지명(영어·로마자 이름과 좌표) → 같은 이름 중 가장 가까운 장소(약 20km 안 — 더 넓으면 이름이 같은 옆 마을이 열림).
 *  검색에 없는 곳(이름 적는 법이 다른 도시, 외국 소도시 일부)은 지도의 이름·좌표 그대로 열고, 나라·행정구역·시간대는 도시 사전에서 가장 가까운 도시 것을 쓴다.
 *  300km 안에 도시가 없으면 null, 연결 실패는 throw
 *  shortcut: 국경 바로 옆 마을은 이웃 나라로 열릴 수 있음, 문제가 되면 나라 경계 자료로 판정 */
export async function findPlace(name: string, lat: number, lng: number): Promise<City | null> {
  const res = await fetch(`${API}/search?name=${encodeURIComponent(name)}&count=10&language=en&format=json`)
  if (!res.ok) throw new Error(`geocoding ${res.status}`)
  const data = await res.json()
  const found: GeoResult[] = Array.isArray(data?.results) ? data.results : []
  const dist = (c: City) => Math.hypot((c.lng - lng) * Math.cos((lat * Math.PI) / 180), c.lat - lat)
  const near = found.map(toCity).filter((c): c is City => c !== null && dist(c) < 0.2).sort((a, b) => dist(a) - dist(b))
  if (near[0]) return near[0]
  const [closest] = nearestPlaces(await loadPlaces(), lat, lng, 1, 300)
  if (!closest) return null
  const city = await inEnglish({ id: closest.place.id })
  // 괄호에 행정구역 대신 가까운 도시: 같은 지역에 이름이 같은 곳이 있을 수 있는데 채팅방은 이름으로 나뉨 (둘 다 넣으면 등록 한도 60자를 넘음)
  return toCity({ ...city, name, admin1: city.name, admin2: undefined, admin3: undefined, admin4: undefined, latitude: lat, longitude: lng })
}

/** 도시의 그 언어 이름 (지도 이름표가 아니라 검색 등으로 연 도시). 없으면 undefined, 연결 실패는 throw */
export async function localName(city: City, lang: string): Promise<string | undefined> {
  const name = city.name.replace(/ \(.*$/, "") // "이름 (행정구역, 국가)"에서 이름만
  const res = await fetch(`${API}/search?name=${encodeURIComponent(name)}&count=10&language=${lang.split("-")[0]}&format=json`)
  if (!res.ok) throw new Error(`geocoding ${res.status}`)
  const data = await res.json()
  const found: GeoResult[] = Array.isArray(data?.results) ? data.results : []
  const same = found.find((r) => isPlace(r) && Math.abs(Number(r.latitude) - city.lat) < 0.15 && Math.abs(Number(r.longitude) - city.lng) < 0.15)
  const local = text(same?.name)
  // 그 언어 이름이 없으면 로마자가 옴(파주 → P’aju): 로마자를 안 쓰는 언어면 버림
  const latin = (s: string) => /^\p{Script=Latin}/u.test(s)
  const usesLatin = latin(new Intl.DisplayNames([lang], { type: "language" }).of(lang) ?? "")
  return local && (usesLatin || !latin(local)) ? local : undefined
}

export function useGeocoding() {
  const [loading, setLoading] = useState(false)
  const [results, setResults] = useState<City[]>([])
  // 검색을 빨리 두 번 하면 늦게 온 앞 검색 결과가 뒤 검색 결과를 덮지 않게 마지막 검색 번호만 반영한다
  const latest = useRef(0)

  // 같은 검색어 반복은 응답의 Cache-Control(max-age=86400)로 브라우저가 하루 캐시한다
  // 검색을 안 했거나(두 글자 미만) 실패하면 null — 못 찾음([])과 구분해, 정말 못 찾았을 때만 다른 이름으로 찾아 보라고 안내
  const searchCity = async (query: string): Promise<City[] | null> => {
    if (!query || query.length < 2) return null

    const id = ++latest.current
    setLoading(true)
    try {
      const korean = HANGUL.test(query)
      const [res, dictionary] = await Promise.all([
        fetch(`${API}/search?name=${encodeURIComponent(query)}&count=10&language=${korean ? "ko" : "en"}&format=json`),
        loadPlaces().catch((): Place[] => []), // 사전을 못 받아도 검색은 그대로
      ])
      if (!res.ok) throw new Error(`geocoding ${res.status}`)
      const data = await res.json()
      // 못 찾으면 results 칸 자체가 없다
      const all: GeoResult[] = Array.isArray(data?.results) ? data.results.filter(isPlace) : []
      // 그 이름의 도시가 있으면 이름만 같은 작은 마을은 뺀다 (여수 → 평택의 마을 Yeosu, 전주 → 북한 마을). Open-Meteo는 "여수"로 여수시를 못 찾음
      const q = norm(query)
      const isKnown = dictionary.some((p) => p.keys.includes(q))
        || useStore.getState().cities.some((c) => [c.name, ...Object.values(c.names ?? {}), ...(c.aliases ?? [])].some((n) => norm(n) === q))
        || all.some((r) => !isHamlet(r) && norm(text(r.name) ?? "") === q)
      const found = all.filter((r) => !(isKnown && isHamlet(r)) && (!korean || typeof r.id === "number"))
      const cities = (await Promise.all(found.map(async (r) => {
        const city = toCity(korean ? await inEnglish(r) : r)
        return city && { ...city, address: address(r) } // 한글로 찾았으면 한글 주소
      }))).filter((c) => c !== null)
      // 주소까지 같으면 구분이 안 되므로 첫 번째만
      const mappedResults = cities.filter((c, i) => cities.findIndex((d) => d.name === c.name && d.address === c.address) === i)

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

  // 도시 사전(utils/places)에서 고른 장소: 한글 검색처럼 /get(영어)과 toCity로 만들어 Enter 검색과 이름이 같게(= 같은 채팅방).
  // GeoNames 원래 이름은 Open-Meteo 영어 이름과 다를 수 있어(Köln → Cologne) 사전 값으로 이름을 만들지 않는다. 실패·닫힘은 null
  const placeById = async (geonameId: number): Promise<City | null> => {
    const id = ++latest.current
    setLoading(true)
    try {
      const city = toCity(await inEnglish({ id: geonameId }))
      if (!city) throw new Error(`geocoding get ${geonameId}: not a place`)
      return id === latest.current ? city : null
    } catch (error) {
      console.error("Place lookup failed:", error)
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

  return { searchCity, placeById, loading, results, setResults: clearResults }
}
