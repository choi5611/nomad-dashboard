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

// 그 글자로 검색할 때만 더 받는 사전 public/places-<이름>.json (같은 모양, 행정구역이 늘 있음)
const SCRIPTS: [string, RegExp][] = [
  ['ko', /\p{Script=Hangul}/u], ['han', /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u], ['thai', /\p{Script=Thai}/u], ['cyrillic', /\p{Script=Cyrillic}/u],
  ['arabic', /\p{Script=Arabic}/u], ['greek', /\p{Script=Greek}/u], ['hebrew', /\p{Script=Hebrew}/u], ['devanagari', /\p{Script=Devanagari}/u],
]
export const scriptOf = (query: string): string | undefined => SCRIPTS.find(([, re]) => re.test(query))?.[0]

const LIMIT = 50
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

const loading = new Map<string, Promise<Place[]>>()

/** 사전을 한 번만 받아 함께 쓴다 (script: 글자별 추가 사전). 실패하면 던지고 다음에 부르면 다시 받는다 (그동안 검색은 Enter → Open-Meteo) */
export function loadPlaces(script?: string): Promise<Place[]> {
  const file = script ? `places-${script}.json` : 'places.json'
  const started = loading.get(file)
  if (started) return started
  const list = fetch(`/${file}`)
    .then((res) => {
      if (!res.ok) throw new Error(`${file} ${res.status}`)
      return res.json()
    })
    .then(parsePlaces)
    .catch((error: unknown) => {
      loading.delete(file)
      throw error
    })
  loading.set(file, list)
  return list
}

/** 그 글자(scriptOf)로 찾을 사전: 기본 + 추가 사전(같은 곳은 추가 사전의 주소·이름으로). 추가 사전을 못 받으면 기본만 */
export async function loadPlacesFor(script?: string): Promise<Place[]> {
  if (!script) return loadPlaces()
  const [base, extra] = await Promise.all([
    loadPlaces(),
    loadPlaces(script).catch((error: unknown): Place[] => {
      console.error('City dictionary failed:', error)
      return []
    }),
  ])
  const byId = new Map(extra.map((p) => [p.id, p]))
  const merged = base.map((p) => {
    const same = byId.get(p.id)
    byId.delete(p.id)
    return same ?? p
  })
  return [...merged, ...byId.values()]
}

/** 이름에 검색어가 들어간 장소를 지도 앱처럼: 이름이 똑같은 곳, 검색어로 시작하는 곳, 중간에 든 곳 순이고 그 안에서는 사전 순서(인구 많은 순). 최대 50개
 *  대소문자·악센트·띄어쓰기 무시.  skip이 true인 장소는 건너뜀 */
export function suggestPlaces(places: Place[], query: string, skip?: (place: Place) => boolean): Suggestion[] {
  const q = norm(query)
  if (!q) return []
  const tiers: Suggestion[][] = [[], [], []]
  for (const place of places) {
    let tier = 3
    let at = 0
    place.keys.forEach((k, i) => {
      const t = k === q ? 0 : k.startsWith(q) ? 1 : k.includes(q) ? 2 : 3
      if (t < tier) [tier, at] = [t, i]
    })
    if (tier === 3 || skip?.(place)) continue
    tiers[tier].push({ place, label: place.names[at] })
  }
  return tiers.flat().slice(0, LIMIT)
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
