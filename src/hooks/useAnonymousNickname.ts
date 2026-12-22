import { useState, useEffect } from "react"
import { generateRandomNickname, stripCountryPrefix } from "@/utils/nicknameUtils"

export function useAnonymousNickname(chatId: string, chatType: string) {
  const [anonNickname, setAnonNickname] = useState<string>("")

  useEffect(() => {
    if (chatType !== 'open') return

    const saved = localStorage.getItem(`anon_nick_${chatId}`)
    // 예전에 나라를 넣어 저장한 닉네임은 나라만 떼고 이어 쓴다
    const nick = saved ? stripCountryPrefix(saved) : generateRandomNickname()
    if (nick !== saved) localStorage.setItem(`anon_nick_${chatId}`, nick)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage(외부 저장소)와 동기화하는 정당한 effect
    setAnonNickname(nick)
  }, [chatId, chatType])

  return anonNickname
}
