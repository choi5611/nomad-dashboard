import { useId, useState, type ReactNode } from "react"
import { AlertCircle, Loader2 } from "lucide-react"
import Dialog, { DialogTitle } from "./Dialog"
import { useT } from "@/store/useLocale"

interface ConfirmModalProps {
  isOpen: boolean
  title: string
  message: string
  confirmText?: string
  cancelText?: string
  // Promise를 돌려주면 끝날 때까지 버튼에 로딩을 띄우고 기다렸다가 닫는다 (실패 안내는 각 onConfirm이 토스트로 함)
  onConfirm: () => void | Promise<unknown>
  onClose: () => void
  variant?: "danger" | "info"
  // 되돌릴 수 없는 일(탈퇴): 이 글자를 그대로 입력해야 확인 버튼이 눌림
  confirmPhrase?: string
  confirmPhraseLabel?: string
  // 문구와 버튼 사이에 넣을 것(고르기 칸 등), 그것 때문에 아직 확인하면 안 되면 confirmDisabled
  children?: ReactNode
  confirmDisabled?: boolean
}

export default function ConfirmModal({
  isOpen,
  title,
  message,
  confirmText,
  cancelText,
  onConfirm,
  onClose,
  variant = "danger",
  confirmPhrase,
  confirmPhraseLabel,
  children,
  confirmDisabled = false,
}: ConfirmModalProps) {
  const t = useT()
  const messageId = useId()
  const phraseId = useId()
  const [pending, setPending] = useState(false)
  const [typed, setTyped] = useState("")
  if (!isOpen) return null
  // 맞출 글자가 비어 있으면(프로필을 아직 못 읽음) 눌리지 않게
  const phraseMismatch = confirmPhrase !== undefined && (typed === "" || typed !== confirmPhrase)
  // 닫혀도 컴포넌트는 남아 있어, 다음에 열 때 지난번 입력이 남지 않게
  const close = () => {
    setTyped("")
    onClose()
  }

  const handleConfirm = () => {
    // 타입이 void여도 실제로는 async 함수를 넘기는 곳이 있어 값으로 판단
    if (phraseMismatch || confirmDisabled) return
    const result = onConfirm()
    if (!(result instanceof Promise)) return close()
    setPending(true)
    result.then(
      () => {
        setPending(false) // 닫혀도 컴포넌트는 남아 있어 다음에 열 때 버튼이 잠겨 있지 않게
        close()
      },
      (error: unknown) => {
        // 실패 안내는 각 onConfirm이 함. 예상 못 한 예외면 닫지 않고 다시 누를 수 있게 두고 콘솔에 남김
        console.error(error)
        setPending(false)
      },
    )
  }

  return (
    // 진행 중에는 Esc·배경으로도 닫지 않음 (끝났는지 모른 채 사라지지 않게)
    <Dialog
      onClose={() => { if (!pending) close() }}
      aria-describedby={messageId}
      overlayClassName="bg-black/60 backdrop-blur-sm"
      className="max-w-sm bg-slate-900 border border-white/10 rounded-2xl p-6 shadow-2xl"
    >
      <div className="flex items-center gap-4 mb-4">
        <div className={`p-3 rounded-full ${variant === "danger" ? "bg-red-500/20 text-red-400" : "bg-cyan-500/20 text-cyan-400"}`}>
          <AlertCircle className="w-6 h-6" />
        </div>
        <DialogTitle className="text-lg font-bold text-white">{title}</DialogTitle>
      </div>

      <p id={messageId} className="text-white/60 text-sm mb-6 leading-relaxed">
        {message}
      </p>

      {children}

      {confirmPhrase !== undefined && (
        <div className="mb-6 space-y-2">
          <label htmlFor={phraseId} className="block text-xs text-white/70">{confirmPhraseLabel}</label>
          <input
            id={phraseId}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            disabled={pending}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white text-sm focus:outline-none focus:border-red-400/60 focus-visible:ring-2 focus-visible:ring-red-400/40"
          />
        </div>
      )}

      <div className="flex gap-3">
        <button
          type="button"
          onClick={close}
          disabled={pending}
          className="flex-1 px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 disabled:opacity-50 text-white font-medium transition-colors"
        >
          {cancelText ?? t.common.cancel}
        </button>
        <button
          type="button"
          onClick={handleConfirm}
          disabled={pending || phraseMismatch || confirmDisabled}
          className={`flex-1 px-4 py-2.5 rounded-xl font-medium transition-colors flex items-center justify-center gap-2 disabled:opacity-70 ${
            variant === "danger"
            ? "bg-red-500 hover:bg-red-600 text-white"
            : "bg-cyan-500 hover:bg-cyan-600 text-white"
          }`}
        >
          {pending && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
          {confirmText ?? t.common.confirm}
        </button>
      </div>
    </Dialog>
  )
}
