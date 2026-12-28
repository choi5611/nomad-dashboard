import { NAME_CHAR, NOT_NAME_CHAR } from "@/utils/nicknameUtils"

/** 멘션 이름: 닉네임 글자가 이어진 곳까지, 닉네임에 못 쓰는 글자에서 끊음 ("@민호ㅋㅋ" → 민호). 서버 notify_on_comment와 같은 식 */
export const MENTION_NAME = `(?:(?!${NOT_NAME_CHAR})${NAME_CHAR})+`
const NAME_CHAR_RE = new RegExp(NAME_CHAR, "u")
/** @ 바로 앞 글자가 닉네임 글자(모든 나라 글자·0-9·_)면 멘션 아님: me@example.com, x@名前 (서버의 lookbehind와 같음) */
export const isMentionStart = (before: string) => !NAME_CHAR_RE.test(before)

// 멘션 뒤에 붙은 한글 호칭·조사 (DB private.mention_target과 같은 목록, todo2 D-81)
export const MENTION_SUFFIX = /^(님|씨)?(은|는|이|가|을|를|의|도|에|에게|한테|께|께서|아|야|이랑|랑|하고|과|와)?$/

/** 화면 강조용: "@minho님"의 "minho님" → ["minho", "님"]. 호칭(님·씨)으로 시작하는 꼬리만 뗀다 (뒤에 조사가 더 붙어도)
 *  조사만 붙은 "@민호야"는 통째로 강조 — 화면은 어떤 닉네임이 있는지 몰라, 조사 글자로 끝나는 흔한 닉네임("고양이"·"김지아"·"서하은")을
 *  자르지 않으려고. 알림은 서버가 실제 닉네임으로 정확히 가린다
 *  shortcut: 닉네임이 님·씨로 끝나면 화면에서 그 앞까지만 강조됨, 강조를 누를 수 있게 만들 때 서버에서 실제 대상을 받아 맞춘다 */
export function splitMention(name: string): [string, string] {
  for (let k = 2; k < name.length; k++) {
    const rest = name.slice(k)
    if ((rest.startsWith("님") || rest.startsWith("씨")) && MENTION_SUFFIX.test(rest)) return [name.slice(0, k), rest]
  }
  return [name, ""]
}
