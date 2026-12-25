import { useEffect, useRef, useState, type ReactNode } from "react"
import { Trash2 } from "lucide-react"
import ConfirmModal from "@/components/ui/ConfirmModal"
import { useT } from "@/store/useLocale"

interface DeletableBubbleProps {
  createdAt: string
  onDelete?: () => void // 내 메시지이고 아직 지우지 않았을 때만
  children: ReactNode
}

const DELETE_WINDOW_MS = 5 * 60 * 1000 // DB 함수(delete_own_message)와 같은 기준, 최종 판단은 서버
const LONG_PRESS_MS = 500

// 보낸 지 5분 안의 내 메시지: 데스크톱은 호버 버튼, 모바일은 길게 누르기(우클릭)로 삭제 확인창. 5분이 지나면 메뉴가 사라짐
export default function DeletableBubble({ createdAt, onDelete, children }: DeletableBubbleProps) {
  const t = useT()
  const [expired, setExpired] = useState(() => Date.now() - new Date(createdAt).getTime() >= DELETE_WINDOW_MS)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const pressTimer = useRef<number | undefined>(undefined)
  const disarmRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    if (expired) return
    const timer = window.setTimeout(() => setExpired(true), new Date(createdAt).getTime() + DELETE_WINDOW_MS - Date.now())
    return () => window.clearTimeout(timer)
  }, [createdAt, expired])

  useEffect(() => () => disarmRef.current?.(), [])

  if (!onDelete || expired) return children

  const cancelPress = () => window.clearTimeout(pressTimer.current)

  // 길게 눌러 열면 손을 뗄 때 click이 방금 뜬 확인창(배경·삭제 버튼)에 떨어진다(안드로이드) — 그 한 번은 삼킨다.
  // click이 안 오면(iOS) 다음에 새로 누를 때 해제되어 정상 동작
  const openFromPress = () => {
    setConfirmOpen(true)
    disarmRef.current?.()
    const swallow = (e: MouseEvent) => {
      e.stopPropagation()
      e.preventDefault()
      disarm()
    }
    const disarm = () => {
      window.removeEventListener("click", swallow, true)
      window.removeEventListener("pointerdown", disarm, true)
      disarmRef.current = null
    }
    window.addEventListener("click", swallow, true)
    window.addEventListener("pointerdown", disarm, true)
    disarmRef.current = disarm
  }

  return (
    <>
      <div
        className="group relative"
        onPointerDown={() => { pressTimer.current = window.setTimeout(openFromPress, LONG_PRESS_MS) }}
        onPointerUp={cancelPress}
        onPointerLeave={cancelPress}
        onPointerCancel={cancelPress}
        onContextMenu={(e) => {
          e.preventDefault()
          cancelPress()
          openFromPress()
        }}
      >
        {children}
        <button
          type="button"
          aria-label={t.chat.deleteMessage}
          title={t.common.delete}
          onClick={() => setConfirmOpen(true)}
          className="absolute right-full top-1/2 -translate-y-1/2 mr-1 p-1 text-white/60 hover:text-red-400 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
      {/* 말풍선의 누르기 핸들러 밖에 둠 (확인창 자체는 body로 뜸) */}
      <ConfirmModal
        isOpen={confirmOpen}
        title={t.chat.deleteMessage}
        message={t.chat.deleteMessageConfirm}
        confirmText={t.common.delete}
        cancelText={t.common.cancel}
        onConfirm={onDelete}
        onClose={() => setConfirmOpen(false)}
      />
    </>
  )
}
