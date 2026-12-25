import { create } from 'zustand'
import ko from '@/i18n/ko'
import type { Dict } from '@/i18n/types'

// 화면 글자 언어 (D-56). 글·채팅은 쓴 언어 그대로이고, 이 값은 메뉴·버튼·안내만 바꾼다
export const LOCALES = ['ko', 'en'] as const
export type Locale = (typeof LOCALES)[number]
/** 언어 고르기에 보일 이름 — 그 언어로 적는다 (어느 언어 화면에서도 자기 언어를 찾을 수 있게) */
export const LOCALE_NAMES: Record<Locale, string> = { ko: '한국어', en: 'English' }
export const LOCALE_STORAGE_KEY = 'nomad_locale'

export const isLocale = (v: unknown): v is Locale => typeof v === 'string' && (LOCALES as readonly string[]).includes(v)

const loaders: Record<Locale, () => Promise<Dict>> = {
  ko: async () => ko,
  en: () => import('@/i18n/en').then((m) => m.default),
}

/** 이 기기에서 사용자가 고른 화면 언어 (없거나 깨졌으면 null) */
export function savedLocale(): Locale | null {
  try {
    const saved = localStorage.getItem(LOCALE_STORAGE_KEY)
    return isLocale(saved) ? saved : null
  } catch {
    return null // 저장소를 못 쓰는 브라우저(사생활 보호 모드 등)는 브라우저 언어로
  }
}

/** 처음 화면 언어: 이 기기에서 고른 값 → 브라우저 언어 순서 → 영어 (지원하지 않는 언어면 영어) */
export function detectLocale(): Locale {
  const saved = savedLocale()
  if (saved) return saved
  const langs = navigator.languages?.length ? navigator.languages : [navigator.language]
  for (const tag of langs) {
    const base = (tag ?? '').toLowerCase().split('-')[0]
    if (isLocale(base)) return base
  }
  return 'en'
}

interface LocaleState {
  locale: Locale
  dict: Dict
  /** 사용자가 직접 고른 언어인지. 고르지 않았으면 도시·나라 이름은 브라우저 언어를 따른다 (지원 안 하는 일본어 브라우저도 東京) */
  explicit: boolean
  /** 사전을 받은 뒤 바꾼다. 받기에 실패하면 지금 언어 그대로 두고 오류를 던진다 */
  setLocale: (locale: Locale, explicit?: boolean) => Promise<void>
}

let latest = 0 // 빨리 두 번 바꾸면 마지막 것만 (먼저 고른 사전이 늦게 와도 덮지 않게)

export const useLocale = create<LocaleState>((set) => ({
  locale: 'ko',
  dict: ko,
  explicit: false,
  setLocale: async (locale, explicit = false) => {
    const request = ++latest
    const dict = await loaders[locale]()
    if (request !== latest) return
    set({ locale, dict, explicit })
    document.documentElement.lang = locale
  },
}))

/** 도시·나라 이름(cityLabel)을 그리는 컴포넌트용 구독: 고른 언어가 바뀌면 다시 그림 (고르지 않았으면 브라우저 언어라 null) */
export const useNameLocale = () => useLocale((s) => (s.explicit ? s.locale : null))
/** 컴포넌트에서: const t = useT(); t.common.close */
export const useT = () => useLocale((s) => s.dict)
/** 훅 밖(토스트·유틸)에서: 부르는 때의 언어 */
export const getT = () => useLocale.getState().dict
export const getLocale = () => useLocale.getState().locale
