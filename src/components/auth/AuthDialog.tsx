import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from "react"
import { X } from "lucide-react"

interface AuthDialogProps {
  title: string
  description: string
  onClose: () => void
  children: ReactNode
}

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]):not([type="hidden"]), a[href]'

// 로그인·새 비밀번호 창의 틀: Esc·바깥 클릭으로 닫고, Tab을 창 안에 가두고, 닫으면 열기 전 자리로 포커스를 돌려준다
// shortcut: 모달 8개를 묶을 공통 Dialog(A11Y-01)가 아직 없어 인증 창만 씀, 공통 Dialog가 생기면 그걸로 바꾸기
export default function AuthDialog({ title, description, onClose, children }: AuthDialogProps) {
  const titleId = useId()
  const descId = useId()
  const panelRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    // 입력칸이 아니라 창에 포커스: 휴대폰에서 열자마자 키보드가 올라와 구글·깃허브 버튼을 가리지 않게
    panelRef.current?.focus()
    return () => opener?.focus()
  }, [])

  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation()
      onClose()
      return
    }
    if (e.key !== "Tab" || !panelRef.current) return
    const items = panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)
    if (items.length === 0) return
    const first = items[0]
    const last = items[items.length - 1]
    const active = document.activeElement
    if (e.shiftKey && (active === first || active === panelRef.current)) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && active === last) {
      e.preventDefault()
      first.focus()
    }
  }

  return (
    // 누르기 시작한 곳이 배경일 때만 닫음 (입력칸에서 글자를 끌어 고르다 바깥에서 놓아도 안 닫히게)
    <div
      data-testid="auth-dialog-backdrop"
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        tabIndex={-1}
        onKeyDown={handleKeyDown}
        className="relative w-full max-w-md max-h-full overflow-y-auto bg-slate-900 border border-white/10 rounded-2xl p-8 shadow-2xl outline-none"
      >
        <button
          type="button"
          aria-label="닫기"
          onClick={onClose}
          className="absolute top-4 right-4 text-white/50 hover:text-white transition-colors"
        >
          <X className="w-6 h-6" />
        </button>

        <div className="text-center mb-8">
          <h2 id={titleId} className="text-2xl font-bold text-white mb-2">{title}</h2>
          <p id={descId} className="text-white/50">{description}</p>
        </div>

        {children}
      </div>
    </div>
  )
}
