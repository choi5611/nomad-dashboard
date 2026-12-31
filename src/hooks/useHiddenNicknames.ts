import { useCallback, useState } from "react"
import type { DMMessage } from "@/types/message"

const KEY = "nomad-hidden-lounge-nicknames"

/** 익명 라운지에서 숨길 때 쓰는 값: 서버가 (방, 사람)마다 정한 닉네임. 코드가 없는 옛 메시지는 저장된 글자 */
export const nicknameKey = (m: DMMessage) => (m.is_anonymous && (m.nickname_code || m.nickname)) || undefined

function readAll(): Record<string, string[]> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}")
    return saved && typeof saved === "object" && !Array.isArray(saved) ? (saved as Record<string, string[]>) : {}
  } catch {
    return {} // 저장소를 못 쓰거나 깨진 값
  }
}

// 익명 라운지에서 내 화면에만 숨긴 닉네임 (규칙 R3). 계정 차단과 잇지 않음 — 이으면 "차단하자 사라진 닉네임 = 그 사람"으로 누군지 드러남
// shortcut: 이 브라우저에만 저장(다른 기기에서는 다시 보임), 여러 기기에서 같이 숨기길 원하면 서버 표로
export function useHiddenNicknames(roomId: string) {
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => {
    const list = readAll()[roomId]
    return new Set(Array.isArray(list) ? list : [])
  })
  const toggle = useCallback((nickname: string) => {
    setHidden((old) => {
      const next = new Set(old)
      if (!next.delete(nickname)) next.add(nickname)
      try {
        localStorage.setItem(KEY, JSON.stringify({ ...readAll(), [roomId]: [...next] }))
      } catch {
        // 저장 못 해도 지금 화면에서는 숨김
      }
      return next
    })
  }, [roomId])
  return { hidden, toggle }
}
