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

// 프로필 닉네임 규칙: 서버 CHECK profiles_username_format(20261228200000_unicode_usernames.sql)과 글자 하나까지 같은 식
//   (nicknameUtils.test가 마이그레이션의 글자 목록과 비교. 서버는 \p{Alpha} 대신 pg_c_utf8의 [:alpha:], \u{1D400} 대신 \U0001D400)
export const USERNAME_MAX = 15
// 유니코드 Alphabetic에 없는 인도계(0900-0DFF)·태국·라오·미얀마·크메르 결합 부호: 비라마·누크타·성조 ("น้ำ"의 ้, "कृष्ण"의 ्, 타밀 ்)
//   모음 부호 대부분은 Alphabetic에 이미 있음. 크메르 17B4-17B5는 안 보이는 글자라 뺌
const MARK = "\\u093C\\u094D\\u0951-\\u0954\\u09BC\\u09CD\\u09FE\\u0A3C\\u0A4D\\u0ABC\\u0ACD\\u0AFD-\\u0AFF\\u0B3C\\u0B4D\\u0B55\\u0BCD\\u0C3C\\u0C4D\\u0CBC\\u0CCD\\u0D3B\\u0D3C\\u0D4D\\u0DCA\\u0E47-\\u0E4E\\u0EBA\\u0EC8-\\u0ECE\\u1037-\\u103A\\u17C9-\\u17D3\\u17DD"
/** 닉네임 한 글자: 모든 문자의 글자(유니코드 Alphabetic: 한자·가나 ー 々·태국어·아랍어·키릴·é 등) + 0-9 + _ + 위 부호 */
export const NAME_CHAR = `[\\p{Alpha}0-9_${MARK}]`
/** 글자여도 닉네임에 안 쓰는 블록: 수식 글자·조합 악센트(ʼ ˈ, e+◌́ — é는 NFC로 붙은 한 글자만), 아랍어 늘임표 ـ,
 *  한글 자모(ㅋㅋ·안 보이는 채움 문자), 흉내 내기용 장식·호환 글자(ℂ Ⅻ ⓐ ﬁ ﻣ ａ ｶ 𝐚 🅰) */
export const NOT_NAME_CHAR = "[\\u02B0-\\u036F\\u0640\\u1100-\\u11FF\\u1AB0-\\u1AFF\\u1DC0-\\u1DFF\\u2100-\\u218F\\u2460-\\u24FF\\u3130-\\u318F\\uA960-\\uA97F\\uD7B0-\\uD7FF\\uFB00-\\uFFEF\\u{1D400}-\\u{1D7FF}\\u{1F100}-\\u{1F1FF}]"
// 라틴 글자와 키릴·그리스 글자를 섞은 이름은 막음 (키릴 а로 쓴 "аdmin" 같은 흉내)
export const LATIN = /[A-Za-z\u00C0-\u024F\u1E00-\u1EFF]/
export const CYRILLIC_GREEK = /[\u0370-\u052F\u1C80-\u1C8F\u1F00-\u1FFF]/
// eslint-disable-next-line no-misleading-character-class -- 결합 부호를 한 글자씩 넣은 목록 (앞 글자와 합친 한 글자가 아님)
const NAME = new RegExp(`^${NAME_CHAR}{2,15}$`, "u")
// eslint-disable-next-line no-misleading-character-class -- 위와 같음 (조합 악센트 블록 범위)
const NOT_NAME = new RegExp(NOT_NAME_CHAR, "u")

/** 닉네임 규칙 (2~15자, 정규화(normalizeUsername)한 뒤에 검사). 띄어쓰기·문장부호·기호·이모지·안 보이는 글자는 글자가 아니라 안 됨 */
export function isValidUsername(name: string) {
  return name === name.normalize("NFC") && NAME.test(name) && !NOT_NAME.test(name) && !(LATIN.test(name) && CYRILLIC_GREEK.test(name))
}

/** 저장할 닉네임: 앞뒤 공백을 빼고, 표시형·전각·반각 글자(ﬁ ﻣ ｔａｒｏ１ ｶﾀｶﾅ)는 보통 글자로, NFC로 (맥 파일 이름 등에서 붙여 넣은 자모 분리 한글 "가"도 규칙에 맞게)
 *  전체를 NFKC로 하지 않는 건 태국어 ำ가 ํ+า로 쪼개져 같은 이름으로 멘션이 안 되기 때문 */
export function normalizeUsername(name: string) {
  return name.trim().replace(/[\uFB00-\uFFEF]/g, (c) => c.normalize("NFKC")).normalize("NFC")
}
