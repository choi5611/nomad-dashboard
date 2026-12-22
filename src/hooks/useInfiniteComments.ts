import { useInfiniteQuery } from "@tanstack/react-query"
import { supabase } from "@/lib/supabase"
import type { Comment } from "@/types/comment"

const PAGE_SIZE = 10

export function useInfiniteComments(postId: string) {
  return useInfiniteQuery({
    queryKey: ["comments", postId],
    queryFn: async ({ pageParam = 0 }) => {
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
        // author(profiles!author_id)는 한 명이라 객체로 오는데, DB 타입이 없어 supabase-js는 배열로 추론함
        comments: data as unknown as Comment[],
        nextPage: data.length === PAGE_SIZE ? pageParam + 1 : undefined,
        totalCount: count || 0
      }
    },
    getNextPageParam: (lastPage) => lastPage.nextPage,
    initialPageParam: 0,
    enabled: !!postId,
  })
}
