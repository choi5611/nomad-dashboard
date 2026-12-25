import { getLocale } from '@/store/useLocale'

/**
 * 화면의 날짜 표기 하나 (BUG-39): 화면 언어(D-56, 부르는 때의 getLocale)의 중간 길이 — 한국어 "2026. 12. 22.", 영어 "Dec 22, 2026".
 * 월을 이름으로 써서 언어마다 12/1과 1/12가 뒤바뀌어 읽히지 않는다.
 * 채팅 날짜 구분선('오늘'·'어제')은 utils/chatDate.ts
 */
export function formatDate(value: string | number | Date | null | undefined, locale: string = getLocale()): string {
  if (value == null || value === '') return '' // new Date(null)은 1970-01-01이 되어 버림
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(locale, { dateStyle: 'medium' })
}
