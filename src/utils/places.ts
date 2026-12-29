import { angularDistance } from '@/components/map/visibility'
import { norm } from '@/utils/cityNames'

// 도시 검색 자동완성 사전 (public/places.json, scripts/build-places.mjs가 GeoNames cities15000으로 만듦)
export interface Place {
  id: number // GeoNames id = Open-Meteo id. 고르면 이 id로 도시를 받는다 (useGeocoding placeById)
  name: string
  countryCode: string
  admin1: string // 같은 나라에 같은 이름이 있을 때만, 아니면 ''
  lat: number // 소수 한 자리 (등록 도시와 겹침 판정용)
  lng: number
  names: string[] // 찾을 이름: 첫 번째가 name, 다음은 ASCII 이름·한글 이름(짧은 것부터)·별명
  keys: string[] // names를 비교 모양으로
}

export interface Suggestion {
  place: Place
  label: string // 맞은 이름 (서울로 찾으면 서울, saigon이면 Saigon)
}

const LIMIT = 8
const isText = (v: unknown): v is string => typeof v === 'string' && v !== ''
const isRegion = (v: unknown): v is [string, string] => Array.isArray(v) && isText(v[0]) && typeof v[1] === 'string'

/** 파일 내용 → 장소 목록 (인구 많은 순 그대로). 칸이 없거나 길이가 다르면 던지고, 값이 이상한 행만 뺀다 */
export function parsePlaces(data: unknown): Place[] {
  const d = (data ?? {}) as Record<string, unknown>
  const columns = [d.name, d.region, d.lat, d.lng, d.terms]
  if (!Array.isArray(d.id) || !Array.isArray(d.regions) || !columns.every((c) => Array.isArray(c) && c.length === (d.id as unknown[]).length)) {
    throw new Error('places.json: unexpected shape')
  }
  const { id, regions } = d as { id: unknown[]; regions: unknown[] }
  const [name, region, lat, lng, terms] = columns as unknown[][]
  return id.flatMap((pid, i): Place[] => {
    const [n, y, x, t, reg] = [name[i], lat[i], lng[i], terms[i], regions[region[i] as number]]
    if (!Number.isInteger(pid) || !isText(n) || typeof y !== 'number' || typeof x !== 'number' || !Array.isArray(t) || !isRegion(reg)) return []
    const names = [n, ...t.filter(isText)]
    return [{ id: pid as number, name: n, countryCode: reg[0], admin1: reg[1], lat: y / 10, lng: x / 10, names, keys: names.map(norm) }]
  })
}

let loading: Promise<Place[]> | null = null

/** 사전을 한 번만 받아 함께 쓴다. 실패하면 던지고 다음에 부르면 다시 받는다 (그동안 검색은 Enter → Open-Meteo) */
export function loadPlaces(): Promise<Place[]> {
  loading ??= fetch('/places.json')
    .then((res) => {
      if (!res.ok) throw new Error(`places.json ${res.status}`)
      return res.json()
    })
    .then(parsePlaces)
    .catch((error: unknown) => {
      loading = null
      throw error
    })
  return loading
}

/** 이름 앞부분이 검색어로 시작하는 장소, 인구 많은 순 최대 8개 (대소문자·악센트·띄어쓰기 무시). skip이 true인 장소는 건너뜀 */
export function suggestPlaces(places: Place[], query: string, skip?: (place: Place) => boolean): Suggestion[] {
  const q = norm(query)
  const out: Suggestion[] = []
  if (!q) return out
  for (const place of places) {
    const i = place.keys.findIndex((k) => k.startsWith(q))
    if (i < 0 || skip?.(place)) continue
    out.push({ place, label: place.names[i] })
    if (out.length === LIMIT) break
  }
  return out
}

const KM_PER_DEG = 111.195 // 지구 둘레 / 360

/** 누른 곳에서 가까운 순으로 maxKm 안의 장소 최대 limit개 (지구본 길게 누르기). 사전 좌표가 소수 한 자리라 거리는 약 ±10km */
export function nearestPlaces(places: Place[], lat: number, lng: number, limit: number, maxKm: number): { place: Place; km: number }[] {
  const out: { place: Place; km: number }[] = []
  for (const place of places) {
    const km = angularDistance({ lat, lng }, place) * KM_PER_DEG
    if (km <= maxKm) out.push({ place, km })
  }
  return out.sort((a, b) => a.km - b.km).slice(0, limit)
}
