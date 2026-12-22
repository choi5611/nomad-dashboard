import { useRef, useCallback } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { supabase } from "@/lib/supabase"
import { toast } from "sonner"
import type { User } from "@supabase/supabase-js"
import { updateCachedPost } from "./useInfinitePosts"
import { userErrorMessage } from "@/utils/errorMessage"

interface LikeablePost {
  id: string
  likes_count?: number
  liked_by_me?: boolean
}

// 좋아요 여부·개수는 피드 캐시의 글(페이지마다 한 번에 받은 liked_by_me, likes_count)을 그대로 쓰고,
// 누르면 캐시를 먼저 고친 뒤 서버에 보낸다 (같은 글이 다른 목록에 있어도 같이 바뀜)
export function usePostLike(post: LikeablePost, user: User | null) {
  const queryClient = useQueryClient()
  const pending = useRef(false)
  const isLiked = !!post.liked_by_me
  const likeCount = post.likes_count ?? 0
  const postId = post.id

  const toggleLike = useCallback(async () => {
    if (!user) {
      toast.error("로그인이 필요합니다.")
      return
    }
    // 요청 중 연타는 무시: 앞 요청이 끝나기 전에 반대 요청을 보내면 도착 순서에 따라 화면과 DB가 어긋남
    if (pending.current) return
    pending.current = true

    const like = !isLiked
    const apply = (liked: boolean) =>
      updateCachedPost(queryClient, postId, (p) => ({
        ...p,
        liked_by_me: liked,
        likes_count: Math.max(0, (p.likes_count ?? 0) + (liked ? 1 : -1)),
      }))
    apply(like)

    try {
      const { error } = like
        ? await supabase.from("likes").insert({ post_id: postId, user_id: user.id })
        : await supabase.from("likes").delete().eq("post_id", postId).eq("user_id", user.id)
      // 23505: 다른 탭·기기에서 이미 눌러 둔 좋아요 → 바라는 상태와 같으므로 성공으로 둔다 (개수는 다음 조회 때 맞춰짐)
      if (error && error.code !== "23505") throw error
      // 좋아요 XP 보상(+2)과 작성자 알림은 likes INSERT 트리거(award_xp_on_like, notify_on_like)가 서버에서 처리
    } catch (err) {
      apply(!like)
      toast.error(`좋아요를 처리하지 못했어요. ${userErrorMessage(err)}`)
    } finally {
      pending.current = false
    }
  }, [user, isLiked, postId, queryClient])

  return {
    isLiked,
    likeCount,
    toggleLike
  }
}
