import { useId, useState, type FormEvent, type ReactNode } from "react"
import { Loader2 } from "lucide-react"
import { toast } from "sonner"
import CharCount from "@/components/ui/CharCount"
import Dialog, { DialogTitle } from "@/components/ui/Dialog"
import { useCloseOnLogout } from "@/hooks/useCloseOnLogout"
import { useOnlineStatus } from "@/hooks/useOnlineStatus"
import { useT } from "@/store/useLocale"
import { userErrorMessage } from "@/utils/errorMessage"

interface EditTextDialogProps {
  title: string
  initialText: string
  maxLength: number
  rows: number
  /** 내용 말고 바뀐 것이 있음 (글의 카테고리) */
  otherChanged?: boolean
  /** 저장. 지워졌거나 내 것이 아니면 false, 실패는 throw */
  onSave: (text: string) => Promise<boolean>
  savedMessage: string
  goneMessage: string
  onClose: () => void
  /** 내용 칸 위 (글의 카테고리) */
  children?: ReactNode
}

// 내가 쓴 글·댓글을 고치는 창
export default function EditTextDialog({
  title, initialText, maxLength, rows, otherChanged = false, onSave, savedMessage, goneMessage, onClose, children,
}: EditTextDialogProps) {
  const t = useT()
  const isOnline = useOnlineStatus()
  const [content, setContent] = useState(initialText)
  const [pending, setPending] = useState(false)
  const contentId = useId()
  useCloseOnLogout(true, onClose)

  const text = content.trim()
  const changed = text !== initialText || otherChanged

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!text || !changed || pending) return
    setPending(true)
    try {
      if (await onSave(text)) toast.success(savedMessage)
      else toast.error(goneMessage)
      onClose()
    } catch (error) {
      console.error("Edit failed:", error)
      toast.error(t.feed.editFailed(userErrorMessage(error)))
      setPending(false) // 고친 글은 창에 그대로
    }
  }

  return (
    // 저장 중이거나 고친 것이 있으면 Esc·배경으로는 닫지 않음 (쓴 글을 잃지 않게, 닫기는 취소로)
    <Dialog
      onClose={() => { if (!pending && !changed) onClose() }}
      overlayClassName="bg-black/60 backdrop-blur-sm"
      className="max-w-lg max-h-[90vh] overflow-y-auto bg-slate-900 border border-white/10 rounded-2xl p-6 shadow-2xl"
    >
      <form onSubmit={handleSubmit}>
        <DialogTitle className="mb-4 text-lg font-bold text-white">{title}</DialogTitle>
        {children}
        <div className="mb-2 flex items-baseline justify-between">
          <label htmlFor={contentId} className="text-sm font-medium text-white/80">{t.feed.contentLabel}</label>
          <CharCount value={content} max={maxLength} />
        </div>
        <textarea
          id={contentId}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          maxLength={maxLength}
          rows={rows}
          disabled={pending}
          className="w-full bg-white/5 border border-white/10 rounded-xl p-3 text-sm leading-relaxed text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/40 focus:border-cyan-500/50 resize-none"
        />
        <div className="mt-4 flex gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            className="flex-1 px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 disabled:opacity-50 text-white font-medium transition-colors"
          >
            {t.common.cancel}
          </button>
          <button
            type="submit"
            disabled={!text || !changed || pending || !isOnline}
            className="flex-1 px-4 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 disabled:hover:bg-cyan-600 text-white font-medium transition-colors flex items-center justify-center gap-2"
          >
            {pending && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
            {t.common.save}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
