import { useInfiniteQuery, useQuery, type InfiniteData, type QueryClient } from "@tanstack/react-query"
import { supabase } from "@/lib/supabase"
import { useAuth } from "@/store/useAuth"
import { sanitizeSearchQuery, sanitizeHashtag } from "@/utils/sanitize"
import type { SearchablePost } from "@/types/db"

interface UseInfinitePostsProps {
  category: string
  cityId?: string
  hashtag?: string | null
  searchQuery?: string
  authorId?: string
  likedByUserId?: string
}

const POSTS_PER_PAGE = 10

// 뷰의 데이터를 PostCard가 기대하는 구조로 변환 (likes_count, comments_count는 뷰에서 이미 숫자로 제공됨)
// liked_by_me: 지금 로그인한 사람이 좋아요했는지
const toPost = (row: SearchablePost, likedIds: Set<string>) => ({
  ...row,
  liked_by_me: likedIds.has(row.id),
  profiles: {
    username: row.author_username,
    avatar_url: row.author_avatar_url
  }
})
export type FeedPost = ReturnType<typeof toPost>

// 이 글들 중 내가 좋아요한 글을 한 번에 조회 (글마다 따로 물으면 한 페이지에 요청 11개). 로그아웃이면 조회 안 함
async function fetchLikedIds(viewerId: string | undefined, postIds: string[]): Promise<Set<string>> {
  if (!viewerId || postIds.length === 0) return new Set()
  const { data, error } = await supabase
    .from("likes")
    .select("post_id")
    .eq("user_id", viewerId)
    .in("post_id", postIds)
  if (error) throw error
  return new Set((data ?? []).map((l: { post_id: string }) => l.post_id))
}

// 캐시에 있는 그 글(피드 페이지들·id로 가져온 글)을 모두 고친다. update가 null을 돌려주면 목록에서 뺀다
export function updateCachedPost(queryClient: QueryClient, postId: string, update: (post: FeedPost) => FeedPost | null) {
  queryClient.setQueriesData<unknown>({ queryKey: ["posts"] }, (old: unknown) => {
    if (!old || typeof old !== "object") return old
    if ("pages" in old) {
      const data = old as InfiniteData<FeedPost[]>
      return { ...data, pages: data.pages.map((page) => page.flatMap((p) => (p.id === postId ? (update(p) ?? []) : [p]))) }
    }
    return "id" in old && old.id === postId ? update(old as FeedPost) : old
  })
}

// 알림으로 간 글이 불러온 목록에 없을 때 id로 한 번 가져온다 (지워졌으면 null)
export function usePostById(postId: string | undefined, enabled: boolean) {
  const viewerId = useAuth((state) => state.user?.id)
  return useQuery({
    queryKey: ["posts", "byId", postId, viewerId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("searchable_posts")
        .select("*")
        .eq("id", postId!)
        .maybeSingle<SearchablePost>()
      if (error) throw error
      return data && toPost(data, await fetchLikedIds(viewerId, [data.id]))
    },
    enabled: !!postId && enabled,
  })
}

export function useInfinitePosts({ 
  category, 
  cityId, 
  hashtag, 
  searchQuery, 
  authorId, 
  likedByUserId 
}: UseInfinitePostsProps) {
  // 로그인한 사람이 바뀌면 좋아요 표시(liked_by_me)를 다시 받도록 키에 넣는다
  const viewerId = useAuth((state) => state.user?.id)
  return useInfiniteQuery({
    queryKey: ["posts", category, cityId, hashtag, searchQuery, authorId, likedByUserId, viewerId],
    queryFn: async ({ pageParam }) => {
      // 일반 posts 테이블 대신, 댓글까지 합쳐진 searchable_posts 뷰를 조회합니다.
      // 커서 방식: 마지막 글보다 오래된 글만 가져와서, 스크롤 중 새 글이 올라와도 같은 글이 두 번 나오지 않음
      // shortcut: created_at이 완전히 같은 두 글이 페이지 경계에 걸리면 하나가 빠짐, 문제되면 (created_at, id) 커서로 교체
      let query = supabase
        .from("searchable_posts")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(POSTS_PER_PAGE)

      if (pageParam) {
        query = query.lt("created_at", pageParam)
      }

      if (cityId) {
        query = query.eq("city_id", cityId.toLowerCase())
      }

      if (category !== "all") {
        query = query.eq("category", category)
      }

      if (hashtag) {
        const sanitizedHashtag = sanitizeHashtag(hashtag)
        query = query.ilike("search_blob", `%#${sanitizedHashtag}%`)
      }

      if (authorId) {
        query = query.eq("author_id", authorId)
      }

      if (likedByUserId) {
        // 특정 유저가 좋아요한 글을 가져오기 위한 서브쿼리 필터
        const { data: likedPostIds } = await supabase
          .from("likes")
          .select("post_id")
          .eq("user_id", likedByUserId)
        
        const ids = likedPostIds?.map(l => l.post_id) || []
        query = query.in("id", ids)
      }

      if (searchQuery) {
        const sanitizedQuery = sanitizeSearchQuery(searchQuery)
        const terms = sanitizedQuery.trim().split(/\s+/)
        terms.forEach(term => {
          if (term) {
            // 게시글 본문 + 모든 댓글 + 작성자명이 합쳐진 'search_blob'에서 검색!
            query = query.ilike("search_blob", `%${term}%`)
          }
        })
      }

      // 제네릭을 사용하여 반환 타입을 명시하거나, returns() 메서드를 사용할 수 있습니다.
      // 여기서는 data를 SearchablePost[]로 캐스팅하여 안정성을 확보합니다.
      const { data, error } = await query.returns<SearchablePost[]>()

      if (error) throw error

      const rows = data || []
      const likedIds = await fetchLikedIds(viewerId, rows.map((r) => r.id))
      return rows.map((row) => toPost(row, likedIds))
    },
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => {
      // 마지막 페이지가 POSTS_PER_PAGE보다 적으면 더 이상 데이터가 없는 것
      return lastPage.length === POSTS_PER_PAGE ? lastPage[lastPage.length - 1].created_at : undefined
    },
  })
}
