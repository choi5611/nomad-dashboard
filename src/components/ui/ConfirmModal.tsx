import { useId } from "react"
import { AlertCircle } from "lucide-react"
import Dialog, { DialogTitle } from "./Dialog"

interface ConfirmModalProps {
  isOpen: boolean
  title: string
  message: string
  confirmText?: string
  cancelText?: string
  onConfirm: () => void
  onClose: () => void
  variant?: "danger" | "info"
}

export default function ConfirmModal({
  isOpen,
  title,
  message,
  confirmText = "확인",
  cancelText = "취소",
  onConfirm,
  onClose,
  variant = "danger"
}: ConfirmModalProps) {
  const messageId = useId()
  if (!isOpen) return null

  return (
    <Dialog
      onClose={onClose}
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

      <div className="flex gap-3">
        <button
          type="button"
          onClick={onClose}
          className="flex-1 px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-white font-medium transition-colors"
        >
          {cancelText}
        </button>
        <button
          type="button"
          onClick={() => {
            onConfirm()
            onClose()
          }}
          className={`flex-1 px-4 py-2.5 rounded-xl font-medium transition-colors ${
            variant === "danger"
            ? "bg-red-500 hover:bg-red-600 text-white"
            : "bg-cyan-500 hover:bg-cyan-600 text-white"
          }`}
        >
          {confirmText}
        </button>
      </div>
    </Dialog>
  )
}
