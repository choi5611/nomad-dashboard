import type { City } from '@/store/useStore'
import { useLocale } from '@/store/useLocale'

// 도시 이름 여러 언어 (D-19): cities.names의 키는 언어 코드, 중국어만 간체·번체로 나눔
function nameKey(tag: string): string {
  const t = tag.toLowerCase()
  if (t.startsWith('zh')) return /hant|-tw|-hk|-mo/.test(t) ? 'zh-Hant' : 'zh-Hans'
  const base = t.split('-')[0]
  return base === 'in' ? 'id' : base // 옛 인도네시아어 코드
}

// 화면 언어를 직접 골랐으면 그 언어 이름을 먼저 (D-56), 아니면 브라우저 언어 순서
const userLangs = (): readonly string[] => {
  const browser = typeof navigator === 'undefined' ? [] : navigator.languages?.length ? navigator.languages : [navigator.language]
  const { locale, explicit } = useLocale.getState()
  return explicit ? [locale, ...browser] : browser
}

/** DB의 names(jsonb)에서 글자 값만 — 외부 데이터라 모양을 확인한다 */
export function textRecord(v: unknown): Record<string, string> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {}
  return Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === 'string' && e[1] !== ''))
}

/** 화면에 보일 도시 이름: 브라우저 언어 순서대로 찾고, 없으면 영어 이름(name). 저장·비교에는 쓰지 않는다 (도시 id는 name) */
export function cityLabel(city: Pick<City, 'name' | 'names'>, langs: readonly string[] = userLangs()): string {
  for (const l of langs) {
    const v = city.names?.[nameKey(l)]
    if (v) return v
  }
  return city.name
}

// 대소문자·악센트·띄어쓰기·하이픈 무시 (São Paulo = sao paulo, New York = newyork)
const norm = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[\s\-'’.·]/g, '')

const regionNames = new Map<string, Intl.DisplayNames | null>()
function countryName(code: string, lang: string, style: 'long' | 'short' = 'long'): string | undefined {
  const key = `${lang}|${style}`
  if (!regionNames.has(key)) {
    try {
      regionNames.set(key, new Intl.DisplayNames([lang], { type: 'region', style }))
    } catch {
      regionNames.set(key, null) // 잘못된 언어 태그
    }
  }
  try {
    return regionNames.get(key)?.of(code)
  } catch {
    return undefined // 두 글자가 아닌 옛 코드 등
  }
}

/** 지구본 이름표용 나라 이름: 브라우저 첫 언어의 짧은 이름(한국·미국·UK·홍콩). 코드가 두 글자가 아니면 undefined */
export function countryShortName(code: string, langs: readonly string[] = userLangs()): string | undefined {
  if (!/^[A-Za-z]{2}$/.test(code)) return undefined
  return countryName(code.toUpperCase(), langs[0] ?? 'en', 'short')
}

/** 검색어가 도시 이름(모든 언어·다른 표기) 또는 나라 이름(브라우저 언어·영어)에 들어 있으면 true */
export function cityMatches(city: Pick<City, 'name' | 'names' | 'aliases' | 'countryCode'>, query: string, langs: readonly string[] = userLangs()): boolean {
  const q = norm(query)
  if (!q) return false
  const countries = /^[A-Za-z]{2}$/.test(city.countryCode) ? [...langs, 'en'].map((l) => countryName(city.countryCode.toUpperCase(), l)) : []
  return [city.name, ...Object.values(city.names ?? {}), ...(city.aliases ?? []), ...countries].some((t) => !!t && norm(t).includes(q))
}
