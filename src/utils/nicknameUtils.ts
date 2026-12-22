const ADJECTIVES = ["용감한", "우아한", "즐거운", "고독한", "창의적인", "열정적인", "평화로운", "빛나는"]
const ANIMALS = ["노마드", "여행자", "방랑자", "탐험가", "가이드", "항해사", "서퍼", "아티스트"]

// 라운지 익명 닉네임: 나라를 넣지 않는다 (프로필 국가로 작성자가 좁혀지지 않게)
export function generateRandomNickname() {
  const adj = ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)]
  const animal = ANIMALS[Math.floor(Math.random() * ANIMALS.length)]
  return `${adj} ${animal}`
}

// 예전 형식 "US의 용감한 노마드" → "용감한 노마드" (서버 hide_anonymous_sender와 같은 규칙)
export function stripCountryPrefix(nickname: string) {
  return nickname.replace(/^[A-Za-z]{2}의 (\S+ \S+)$/, "$1")
}

// 프로필 닉네임 규칙: 서버 CHECK profiles_username_format(20261222120000_db_hardening.sql)과 같은 식
export const USERNAME_MAX = 15
export const USERNAME_PATTERN = /^[a-zA-Z0-9가-힣_]{2,15}$/

/** 저장할 닉네임: 앞뒤 공백을 빼고 NFC로 (맥 파일 이름 등에서 붙여 넣은 자모 분리 한글 "가"도 규칙에 맞게) */
export function normalizeUsername(name: string) {
  return name.trim().normalize("NFC")
}
