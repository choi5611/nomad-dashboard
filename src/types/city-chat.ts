export interface CityMessage {
  id: string
  content: string
  author_id: string
  city_id: string
  created_at: string
  deleted_at?: string | null // 보낸 사람이 5분 안에 지운 메시지 (content는 표시 문구로 바뀜)
  // 낙관적 메시지의 임시 id — 실제 id로 바뀌어도 React key를 유지해 다시 마운트(애니메이션 반복)되지 않게
  clientKey?: string
  profiles?: {
    username: string
    avatar_url: string
    country_code: string
  }
}

export const getFlagEmoji = (countryCode: string) => {
  if (!countryCode) return ""
  const codePoints = countryCode
    .toUpperCase()
    .split("")
    .map((char) => 127397 + char.charCodeAt(0))
  return String.fromCodePoint(...codePoints)
}
