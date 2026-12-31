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

const MIN = 60_000

/** 글·댓글의 때: 일주일 안은 "3시간 전", 그보다 오래면 formatDate. 화면 언어로 (1분 안·기기 시계가 늦어 미래인 것은 "지금") */
export function formatAgo(value: string | number | Date | null | undefined, now = Date.now()): string {
  const ago = value == null || value === '' ? NaN : now - new Date(value).getTime()
  if (!(ago < 7 * 24 * 60 * MIN)) return formatDate(value)
  const rtf = new Intl.RelativeTimeFormat(getLocale(), { numeric: 'auto' })
  if (ago < MIN) return rtf.format(0, 'second')
  if (ago < 60 * MIN) return rtf.format(-Math.floor(ago / MIN), 'minute')
  if (ago < 24 * 60 * MIN) return rtf.format(-Math.floor(ago / (60 * MIN)), 'hour')
  return new Intl.RelativeTimeFormat(getLocale(), { numeric: 'always' }).format(-Math.floor(ago / (24 * 60 * MIN)), 'day')
}
