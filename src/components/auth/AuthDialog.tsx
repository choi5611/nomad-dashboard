import { useId, type ReactNode } from "react"
import { X } from "lucide-react"
import Dialog, { DialogTitle } from "@/components/ui/Dialog"
import { useT } from "@/store/useLocale"

interface AuthDialogProps {
  title: string
  description: string
  onClose: () => void
  children: ReactNode
}

// 로그인·새 비밀번호 창의 틀 (닫기·포커스·Tab 가두기는 공통 Dialog). 화면이 바뀌어 누른 버튼이 사라져도 포커스는 창에 남음
export default function AuthDialog({ title, description, onClose, children }: AuthDialogProps) {
  const descId = useId()
  const t = useT()

  return (
    <Dialog
      onClose={onClose}
      aria-describedby={descId}
      overlayClassName="bg-black/60 backdrop-blur-sm"
      className="max-w-md max-h-full overflow-y-auto bg-slate-900 border border-white/10 rounded-2xl p-8 shadow-2xl"
    >
      <button
        type="button"
        aria-label={t.common.close}
        onClick={onClose}
        className="absolute top-4 right-4 text-white/50 hover:text-white transition-colors"
      >
        <X className="w-6 h-6" />
      </button>

      <div className="text-center mb-8">
        <DialogTitle className="text-2xl font-bold text-white mb-2">{title}</DialogTitle>
        <p id={descId} className="text-white/50">{description}</p>
      </div>

      {children}
    </Dialog>
  )
}
