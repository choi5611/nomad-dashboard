export interface CityMessage {
  id: string
  content: string
  author_id: string
  city_id: string
  created_at: string
  deleted_at?: string | null // 보낸 사람이 5분 안에 지운 메시지 (content는 표시 문구로 바뀜)
  // 낙관적 메시지의 임시 id — 실제 id로 바뀌어도 React key를 유지해 다시 마운트(애니메이션 반복)되지 않게
  clientKey?: string
  pending?: boolean // 저장 응답을 기다리는 내 메시지 (기기 시계와 상관없이 항상 맨 아래, 삭제 메뉴 없음)
  profiles?: {
    username: string
    avatar_url: string | null
    country_code: string | null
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

const regionNames = new Intl.DisplayNames(["ko"], { type: "region" })
/** 국기 설명 "접속 국가: 태국" — 국기는 서버가 요청 IP로 정한 나라 (두 글자가 아니면 코드 그대로) */
export const countryLabel = (countryCode: string) =>
  `접속 국가: ${/^[A-Za-z]{2}$/.test(countryCode) ? (regionNames.of(countryCode.toUpperCase()) ?? countryCode) : countryCode}`
