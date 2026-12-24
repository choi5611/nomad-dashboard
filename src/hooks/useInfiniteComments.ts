import { useCallback } from "react"
import { useInfiniteQuery, type InfiniteData } from "@tanstack/react-query"
import { supabase } from "@/lib/supabase"
import { useBlocks } from "./useBlocks"
import type { Comment } from "@/types/comment"

const PAGE_SIZE = 10

type CommentPage = { comments: Comment[]; nextPage: number | undefined; totalCount: number }

export function useInfiniteComments(postId: string) {
  // 내가 차단한 사람의 댓글은 내 화면에서만 뺀다 (그 댓글에 달린 답글도 같이 안 보임, 댓글 수는 그대로)
  const { blockedIds } = useBlocks()
  const hideBlocked = useCallback(
    (data: InfiniteData<CommentPage>) =>
      blockedIds.size === 0
        ? data
        : { ...data, pages: data.pages.map((page) => ({ ...page, comments: page.comments.filter((c) => !blockedIds.has(c.author?.id)) })) },
    [blockedIds],
  )
  return useInfiniteQuery({
    queryKey: ["comments", postId],
    select: hideBlocked,
    queryFn: async ({ pageParam = 0 }): Promise<CommentPage> => {
      const from = pageParam * PAGE_SIZE
      const to = from + PAGE_SIZE - 1

      const { data, error, count } = await supabase
        .from("comments")
        .select(`
          id,
          content,
          created_at,
          parent_id,
          author:profiles!author_id (
            id,
            username,
            avatar_url
          )
        `, { count: pageParam === 0 ? "exact" : undefined }) // 전체 개수는 첫 페이지에서만 센다 (페이지마다 세면 매번 전체를 훑음)
        .eq("post_id", postId)
        .order("created_at", { ascending: true }) // 댓글은 보통 오래된 순서대로 보여줍니다.
        .range(from, to)

      if (error) throw error

      return {
        // created_at은 기본값(now())이라 비지 않는데 생성 타입은 nullable로 봄
        comments: data as Comment[],
        nextPage: data.length === PAGE_SIZE ? pageParam + 1 : undefined,
        totalCount: count || 0
      }
    },
    getNextPageParam: (lastPage) => lastPage.nextPage,
    initialPageParam: 0,
    enabled: !!postId,
  })
}
