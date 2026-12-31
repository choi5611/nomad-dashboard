import { useId, useState, type FormEvent } from "react"
import { Loader2 } from "lucide-react"
import { toast } from "sonner"
import CharCount from "@/components/ui/CharCount"
import Dialog, { DialogTitle } from "@/components/ui/Dialog"
import { POST_CATEGORY_IDS } from "@/constants/categories"
import { TEXT_LIMITS } from "@/constants/limits"
import { useCloseOnLogout } from "@/hooks/useCloseOnLogout"
import { useOnlineStatus } from "@/hooks/useOnlineStatus"
import { usePostEdit } from "@/hooks/usePostEdit"
import { useT } from "@/store/useLocale"
import { userErrorMessage } from "@/utils/errorMessage"
import CategoryPicker from "./CategoryPicker"

interface EditPostDialogProps {
  post: { id: string; content: string; category: string }
  onClose: () => void
}

// 내 글 고치기: 내용과 카테고리만 (도시·사진은 그대로)
export default function EditPostDialog({ post, onClose }: EditPostDialogProps) {
  const t = useT()
  const editPost = usePostEdit(post.id)
  const isOnline = useOnlineStatus()
  const [content, setContent] = useState(post.content)
  // 지금은 없는 옛 카테고리의 글은 DB가 받지 않으므로 첫 번째로
  const [category, setCategory] = useState(POST_CATEGORY_IDS.includes(post.category) ? post.category : POST_CATEGORY_IDS[0])
  const [pending, setPending] = useState(false)
  const contentId = useId()
  useCloseOnLogout(true, onClose)

  const text = content.trim()
  const changed = text !== post.content || category !== post.category

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!text || !changed || pending) return
    setPending(true)
    try {
      if (await editPost(text, category)) toast.success(t.feed.postEdited)
      else toast.error(t.feed.postNotEditable)
      onClose()
    } catch (error) {
      console.error("Post edit failed:", error)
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
        <DialogTitle className="mb-4 text-lg font-bold text-white">{t.feed.editPost}</DialogTitle>
        <CategoryPicker value={category} onChange={setCategory} />
        <div className="mt-4 mb-2 flex items-baseline justify-between">
          <label htmlFor={contentId} className="text-sm font-medium text-white/80">{t.feed.contentLabel}</label>
          <CharCount value={content} max={TEXT_LIMITS.post} />
        </div>
        <textarea
          id={contentId}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          maxLength={TEXT_LIMITS.post}
          rows={8}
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
