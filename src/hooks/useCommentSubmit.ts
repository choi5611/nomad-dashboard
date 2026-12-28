import { useState } from "react"
import { supabase } from "@/lib/supabase"
import { toast } from "sonner"
import { userErrorMessage } from "@/utils/errorMessage"
import { getT } from "@/store/useLocale"
import { useAuth } from "@/store/useAuth"
import { useQueryClient } from "@tanstack/react-query"
import type { Comment } from "@/types/comment"

export function useCommentSubmit(postId: string) {
  const user = useAuth((state) => state.user)
  const queryClient = useQueryClient()
  const [content, setContent] = useState("")
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = async (replyTo: Comment | null, onSuccess?: () => void) => {
    if (!user) {
      toast.error(getT().feed.loginRequired)
      return
    }
    if (!content.trim()) return

    setSubmitting(true)
    try {
      const finalParentId = replyTo ? (replyTo.parent_id || replyTo.id) : null

      const { error } = await supabase.from("comments").insert({
        post_id: postId,
        author_id: user.id,
        content: content.trim(),
        parent_id: finalParentId
      })

      if (error) throw error

      // XP 보상(남의 글 댓글 +5, 24시간 100까지)과 답글·멘션·댓글 알림은 comments INSERT 트리거(award_xp_on_comment, notify_on_comment)가 서버에서 처리
      useAuth.getState().fetchProfile(user.id)

      setContent("")
      queryClient.invalidateQueries({ queryKey: ["comments", postId] })
      toast.success(getT().feed.commentPosted)

      if (onSuccess) onSuccess()
    } catch (e) {
      console.error("Error submitting comment:", e)
      toast.error(getT().feed.commentFailed(userErrorMessage(e)))
    } finally {
      setSubmitting(false)
    }
  }

  return {
    content,
    setContent,
    submitting,
    handleSubmit
  }
}
