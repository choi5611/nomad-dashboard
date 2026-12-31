import { useQueryClient } from "@tanstack/react-query"
import { supabase } from "@/lib/supabase"
import { updateCachedPost } from "./useInfinitePosts"

/** 내 글의 내용·카테고리 고치기. 지워졌거나 내 글이 아니면 false, 실패는 throw. 고친 시각은 서버가 적음 (20261231060000_post_edit.sql) */
export function usePostEdit(postId: string) {
  const queryClient = useQueryClient()
  return async (content: string, category: string): Promise<boolean> => {
    const { data, error } = await supabase
      .from("posts")
      .update({ content, category })
      .eq("id", postId)
      .select("content, category, edited_at")
      .maybeSingle()
    if (error) throw error
    if (!data) return false
    updateCachedPost(queryClient, postId, (post) => ({ ...post, ...data })) // 목록을 다시 받지 않고 그 글만 (스크롤 유지)
    return true
  }
}
