import type { Dict } from "@/i18n/types"

// 라운지 익명 닉네임은 서버가 (방, 사람)마다 정해 낱말 번호로 준다: '형용사.명사' 또는 겹칠 때 '형용사.명사.번호' (todo2 D-01)
// 번호가 있으면 이름 뒤에 번호+1 (서버 private.lounge_nickname_text와 같은 규칙). 코드가 없는 옛 메시지는 저장된 글자 그대로
export function loungeNickname(code: string | null | undefined, fallback: string | null | undefined, t: Dict) {
  const m = code?.match(/^(\d+)\.(\d+)(?:\.(\d+))?$/)
  const adj = m && t.chat.anonAdjectives[Number(m[1])]
  const noun = m && t.chat.anonNouns[Number(m[2])]
  if (!adj || !noun) return fallback ?? ""
  return m[3] ? `${adj} ${noun} ${Number(m[3]) + 1}` : `${adj} ${noun}`
}

// 프로필 닉네임 규칙: 서버 CHECK profiles_username_format(20261222120000_db_hardening.sql)과 같은 식
export const USERNAME_MAX = 15
export const USERNAME_PATTERN = /^[a-zA-Z0-9가-힣_]{2,15}$/

/** 저장할 닉네임: 앞뒤 공백을 빼고 NFC로 (맥 파일 이름 등에서 붙여 넣은 자모 분리 한글 "가"도 규칙에 맞게) */
export function normalizeUsername(name: string) {
  return name.trim().normalize("NFC")
}
