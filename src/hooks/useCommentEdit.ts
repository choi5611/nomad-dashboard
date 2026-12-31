import { useQueryClient, type InfiniteData } from "@tanstack/react-query"
import { supabase } from "@/lib/supabase"
import type { CommentPage } from "./useInfiniteComments"

/** 내 댓글의 내용 고치기. 지워졌거나 내 댓글이 아니면 false, 실패는 throw. 고친 시각은 서버가 적음 (20261231070000) */
export function useCommentEdit(postId: string) {
  const queryClient = useQueryClient()
  return async (commentId: string, content: string): Promise<boolean> => {
    const { data, error } = await supabase
      .from("comments")
      .update({ content })
      .eq("id", commentId)
      .select("content, edited_at")
      .maybeSingle()
    if (error) throw error
    if (!data) return false
    queryClient.setQueryData<InfiniteData<CommentPage>>(["comments", postId], (old) => old && ({
      ...old,
      pages: old.pages.map((page) => ({ ...page, comments: page.comments.map((c) => (c.id === commentId ? { ...c, ...data } : c)) })),
    }))
    return true
  }
}
