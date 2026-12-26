import { useState, useEffect } from "react"
import { generateRandomNickname, stripCountryPrefix } from "@/utils/nicknameUtils"

// 계정마다 따로: 방 id만 키로 쓰면 같은 기기의 다른 계정이 같은 익명 닉네임으로 보여 신원이 이어짐 (BUG-27)
const key = (userId: string, chatId: string) => `anon_nick_${userId}_${chatId}`

export function useAnonymousNickname(chatId: string, chatType: string, userId: string | undefined) {
  const [anonNickname, setAnonNickname] = useState<string>("")

  useEffect(() => {
    if (chatType !== 'open' || !userId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- 로그아웃하면 앞 계정의 닉네임을 비움
      setAnonNickname("")
      return
    }

    // 예전 키(방 id만)는 업데이트 뒤 이 방을 처음 연 계정이 한 번 이어받고 지운다 — 대화 중 닉네임이 바뀌지 않게
    const legacy = localStorage.getItem(`anon_nick_${chatId}`)
    localStorage.removeItem(`anon_nick_${chatId}`)
    const saved = localStorage.getItem(key(userId, chatId)) ?? legacy
    // 예전에 나라를 넣어 저장한 닉네임은 나라만 떼고 이어 쓴다
    const nick = saved ? stripCountryPrefix(saved) : generateRandomNickname()
    localStorage.setItem(key(userId, chatId), nick)
    setAnonNickname(nick)
  }, [chatId, chatType, userId])

  return anonNickname
}
