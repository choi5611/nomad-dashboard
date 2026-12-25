import { useEffect, useEffectEvent } from "react"
import { toast } from "sonner"
import { useAuth } from "@/store/useAuth"
import { getT } from "@/store/useLocale"

/**
 * 로그인해야 쓰는 창: 열린 채 로그아웃되면(다른 탭·세션 만료 포함) 닫고 이유를 알린다. 지금 사용자를 돌려준다.
 * 로그인 상태는 스토어를 직접 구독 — 채팅 패널이 닫히는 애니메이션 중엔 부모 props가 로그아웃 전 값으로 멈춰 있음
 */
export function useCloseOnLogout(isOpen: boolean, onClose: () => void) {
  const user = useAuth((s) => s.user)
  // onClose가 상태를 비우며 매번 새 함수여도 다시 실행되지 않게 (열림·로그인이 바뀔 때만 한 번)
  const close = useEffectEvent(() => {
    toast.info(getT().system.closedOnLogout)
    onClose()
  })
  useEffect(() => {
    if (isOpen && !user) close()
  }, [isOpen, user])
  return user
}

// 요청을 기다리는 사이 로그아웃·계정 전환이 있었는지 (그러면 창은 이미 닫혔으니 늦게 온 결과를 버린다: 성공·실패 알림, 앞사람 기준 후속 처리 없음)
export const authChangedSince = (userId: string | undefined) => !userId || useAuth.getState().user?.id !== userId
