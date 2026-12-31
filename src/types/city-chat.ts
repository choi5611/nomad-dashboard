import { getLocale, getT, type Locale } from "@/store/useLocale"

export interface CityMessage {
  id: string
  content: string
  author_id: string | null // 탈퇴한 사람의 메시지는 비어 있음 (D-57)
  city_id: string
  channel?: number // 없으면 1 (채널을 모르는 앱·옛 메시지와 같게, DB 기본값)
  created_at: string
  deleted_at?: string | null // 보낸 사람이 5분 안에 지운 메시지 (content는 표시 문구로 바뀜)
  // 낙관적 메시지의 임시 id — 실제 id로 바뀌어도 React key를 유지해 다시 마운트(애니메이션 반복)되지 않게
  clientKey?: string
  pending?: boolean // 저장 응답을 기다리는 내 메시지 (기기 시계와 상관없이 항상 맨 아래, 삭제 메뉴 없음)
  profiles?: {
    username: string
    avatar_url: string | null
    country_code: string | null
    country_uncertain?: boolean
  } | null
}

export const getFlagEmoji = (countryCode: string) => {
  // 두 글자 국가 코드가 아니면(빈 값, 예전에 저장된 HANS·419 등) 깨진 글자 대신 아무것도 안 그린다
  if (!/^[A-Za-z]{2}$/.test(countryCode ?? "")) return ""
  const codePoints = countryCode
    .toUpperCase()
    .split("")
    .map((char) => 127397 + char.charCodeAt(0))
  return String.fromCodePoint(...codePoints)
}

// 나라 이름은 화면 언어로 (언어마다 한 번 만듦)
const regionNames: Partial<Record<Locale, Intl.DisplayNames>> = {}
export const countryName = (countryCode: string) => {
  if (!/^[A-Za-z]{2}$/.test(countryCode)) return countryCode
  const locale = getLocale()
  return (regionNames[locale] ??= new Intl.DisplayNames([locale], { type: "region" })).of(countryCode.toUpperCase()) ?? countryCode
}
/** 국기 설명 "접속 국가: 태국" — 국기는 서버가 요청 IP로 정한 나라 (두 글자가 아니면 코드 그대로). 화면 언어로
 *  uncertain(profiles.country_uncertain)이면 "접속 국가: 태국 · 정확하지 않을 수 있어요" */
export const countryLabel = (countryCode: string, uncertain = false) => {
  const t = getT().chat
  const label = t.countryLabel(countryName(countryCode))
  return uncertain ? `${label} · ${t.countryUncertain}` : label
}

// 가입 국가를 기록하기 시작한 날 (마이그레이션 20261224100000): 그 전 가입자는 이날 뒤 처음 판정된 나라
const SIGNUP_COUNTRY_RECORDED_FROM = '2026-12-24'

/** 프로필 창의 나라 이력 "가입 국가: 중국 · 나라 바뀐 횟수 2회" — 가입 국가는 지금 접속 국가와 다를 때만, 횟수는 1회 이상일 때만 */
export function countryHistory(p: {
  country_code: string | null
  signup_country?: string | null
  country_changes?: number | null
  created_at?: string | null
}): string {
  const t = getT().chat
  const parts: string[] = []
  if (p.signup_country && p.signup_country !== p.country_code) {
    const recordedLater = !!p.created_at && p.created_at < SIGNUP_COUNTRY_RECORDED_FROM
    parts.push(`${t.signupCountry(countryName(p.signup_country))}${recordedLater ? t.recordedFrom(SIGNUP_COUNTRY_RECORDED_FROM) : ''}`)
  }
  if (p.country_changes) parts.push(t.countryChanges(p.country_changes))
  return parts.join(' · ')
}
