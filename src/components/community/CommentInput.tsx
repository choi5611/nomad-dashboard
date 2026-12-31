import { Send, Loader2, LogIn, X } from "lucide-react"
import { useOnlineStatus } from "@/hooks/useOnlineStatus"
import type { User } from "@supabase/supabase-js"
import type { Comment } from "@/types/comment"
import { useT } from "@/store/useLocale"
import { useStore } from "@/store/useStore"
import CharCount from "@/components/ui/CharCount"
import { TEXT_LIMITS } from "@/constants/limits"

interface CommentInputProps {
  content: string
  setContent: (content: string) => void
  submitting: boolean
  replyTo: Comment | null
  onSubmit: (e: React.FormEvent) => void
  onCancelReply: () => void
  inputRef: React.RefObject<HTMLInputElement | null>
  user: User | null
}

export default function CommentInput({
  content,
  setContent,
  submitting,
  replyTo,
  onSubmit,
  onCancelReply,
  inputRef,
  user
}: CommentInputProps) {
  const t = useT()
  const isOnline = useOnlineStatus()
  const openLoginModal = useStore((s) => s.openLoginModal)
  if (!user) {
    return (
      <button
        type="button"
        onClick={openLoginModal}
        className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 hover:bg-cyan-500/25 text-sm font-bold transition-colors"
      >
        <LogIn className="w-4 h-4" aria-hidden="true" />
        {t.feed.loginToComment}
      </button>
    )
  }
  return (
    <form onSubmit={onSubmit} className="relative">
      {replyTo && (
        <div className="flex items-center justify-between text-xs text-cyan-400 mb-2 bg-cyan-950/30 p-2 rounded-lg">
          <span>{t.feed.replyingTo(replyTo.author.username || t.feed.unknownUser)}</span>
          <button aria-label={t.feed.cancelReply} type="button" onClick={onCancelReply}>
            <X className="w-3 h-3" />
          </button>
        </div>
      )}
      <div className="flex gap-2">
        <input
          ref={inputRef}
          type="text"
          value={content}
          maxLength={TEXT_LIMITS.comment}
          onChange={(e) => setContent(e.target.value)}
          placeholder={t.feed.commentPlaceholder}
          disabled={submitting}
          className="flex-1 bg-white/5 border border-white/10 rounded-xl px-4 py-2 text-sm text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/40 focus:border-cyan-500/50 disabled:opacity-50"
        />
        <button
          aria-label={t.feed.postComment}
          type="submit"
          disabled={!content.trim() || submitting || !isOnline}
          title={isOnline ? undefined : t.feed.offlineComment}
          className="bg-cyan-600 hover:bg-cyan-500 text-white p-2 rounded-xl disabled:opacity-50 transition-colors"
        >
          {submitting ? <Loader2 className="w-5 h-5 animate-spin" /> : <Send className="w-5 h-5" />}
        </button>
      </div>
      <CharCount value={content} max={TEXT_LIMITS.comment} className="block text-right mt-1" />
    </form>
  )
}
