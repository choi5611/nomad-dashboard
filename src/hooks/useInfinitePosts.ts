import { useCallback } from "react"
import { useInfiniteQuery, useQuery, type InfiniteData, type QueryClient } from "@tanstack/react-query"
import { supabase } from "@/lib/supabase"
import { useAuth } from "@/store/useAuth"
import { useBlocks } from "./useBlocks"
import { sanitizeSearchQuery, sanitizeHashtag, escapeLikePattern } from "@/utils/sanitize"
import type { SearchablePost } from "@/types/db"

interface UseInfinitePostsProps {
  category: string
  cityId?: string
  hashtag?: string | null
  searchQuery?: string
  authorId?: string
  likedByUserId?: string
  excludeTestAccounts?: boolean // QA 계정 글 빼기 (모든 도시 피드, todo2 D-42)
  recommended?: boolean // 최신순 대신 추천순(DB 함수 get_feed: 친구·내 반응·인기·시간, QA 글 뺌). 카테고리만 같이 씀
  viewCity?: string // 추천순에서 지금 보고 있는 도시 (그 도시·같은 나라 글에 가산점)
}

const POSTS_PER_PAGE = 10

// 카드에 그리는 컬럼만 받는다 (search_blob은 본문+모든 댓글을 합친 검색용 긴 글이라 내려받지 않음)
const POST_COLUMNS =
  "id, content, category, created_at, author_id, author_username, author_avatar_url, image_urls, likes_count, comments_count, city_id"
type PostRow = Omit<SearchablePost, "search_blob">
// 추천순 페이지 커서: 첫 페이지의 기준 시각(as_of)을 끝까지 넘겨 페이지마다 점수가 흔들리지 않게
type FeedCursor = { asOf: string; score: number; id: string }

// 뷰의 데이터를 PostCard가 기대하는 구조로 변환 (likes_count, comments_count는 뷰에서 이미 숫자로 제공됨)
// liked_by_me: 지금 로그인한 사람이 좋아요했는지, liked_at: '좋아요한 글' 목록의 커서
const toPost = (row: PostRow & { score?: number; as_of?: string }, likedIds: Set<string>, likedAt?: string) => ({
  ...row,
  liked_by_me: likedIds.has(row.id),
  liked_at: likedAt,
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
        .select(POST_COLUMNS)
        .eq("id", postId!)
        .maybeSingle<PostRow>()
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
  likedByUserId,
  excludeTestAccounts = false,
  recommended = false,
  viewCity,
}: UseInfinitePostsProps) {
  // 로그인한 사람이 바뀌면 좋아요 표시(liked_by_me)를 다시 받도록 키에 넣는다
  const viewerId = useAuth((state) => state.user?.id)
  // 내가 차단한 사람의 글은 내 화면에서만 뺀다 (받아 둔 페이지는 그대로라 다음 페이지 커서는 안 바뀜)
  const { blockedIds } = useBlocks()
  const hideBlocked = useCallback(
    (data: InfiniteData<FeedPost[]>) =>
      blockedIds.size === 0 ? data : { ...data, pages: data.pages.map((page) => page.filter((p) => !p.author_id || !blockedIds.has(p.author_id))) },
    [blockedIds],
  )
  return useInfiniteQuery({
    queryKey: ["posts", category, cityId, hashtag, searchQuery, authorId, likedByUserId, excludeTestAccounts, recommended, viewCity, viewerId],
    select: hideBlocked,
    queryFn: async ({ pageParam }) => {
      if (recommended) {
        const cursor = typeof pageParam === "object" ? pageParam : null
        const { data, error } = await supabase.rpc("get_feed", {
          p_city: viewCity,
          p_category: category === "all" ? undefined : category,
          p_as_of: cursor?.asOf,
          p_after_score: cursor?.score,
          p_after_id: cursor?.id,
          p_limit: POSTS_PER_PAGE,
        })
        if (error) throw error
        const rows = data ?? []
        const likedIds = await fetchLikedIds(viewerId, rows.map((r) => r.id))
        return rows.map((row) => toPost(row, likedIds))
      }
      // 일반 posts 테이블 대신, 댓글까지 합쳐진 searchable_posts 뷰를 조회합니다.
      let query = supabase
        .from("searchable_posts")
        .select(POST_COLUMNS)
        .order("created_at", { ascending: false })
        .limit(POSTS_PER_PAGE)

      // 좋아요한 글: likes를 좋아요한 시각 순으로 10개씩 넘기며 그 글만 가져온다
      // (좋아요한 모든 글 id를 URL에 넣으면 수백 개에서 URL이 너무 길어 실패함)
      let likedAt: Map<string, string> | null = null
      if (likedByUserId) {
        let likesQuery = supabase
          .from("likes")
          .select("post_id, created_at")
          .eq("user_id", likedByUserId)
          .order("created_at", { ascending: false })
          .limit(POSTS_PER_PAGE)
        if (typeof pageParam === "string") likesQuery = likesQuery.lt("created_at", pageParam)
        const { data: likes, error: likesError } = await likesQuery
        if (likesError) throw likesError
        if (!likes?.length) return []
        // 좋아요 시각은 서버 기본값(now())이라 비지 않음 (컬럼만 nullable)
        likedAt = new Map(likes.map((l) => [l.post_id, l.created_at as string]))
        query = query.in("id", [...likedAt.keys()])
      } else if (typeof pageParam === "string") {
        // 커서 방식: 마지막 글보다 오래된 글만 가져와서, 스크롤 중 새 글이 올라와도 같은 글이 두 번 나오지 않음
        // shortcut: created_at이 완전히 같은 두 글이 페이지 경계에 걸리면 하나가 빠짐, 문제되면 (created_at, id) 커서로 교체
        query = query.lt("created_at", pageParam)
      }

      if (cityId) {
        query = query.eq("city_id", cityId.toLowerCase())
      }

      if (excludeTestAccounts) {
        query = query.eq("author_is_test", false)
      }

      if (category !== "all") {
        query = query.eq("category", category)
      }

      if (hashtag) {
        const sanitizedHashtag = sanitizeHashtag(hashtag)
        query = query.ilike("search_blob", `%#${escapeLikePattern(sanitizedHashtag)}%`)
      }

      if (authorId) {
        query = query.eq("author_id", authorId)
      }

      if (searchQuery) {
        const sanitizedQuery = sanitizeSearchQuery(searchQuery)
        const terms = sanitizedQuery.trim().split(/\s+/)
        terms.forEach(term => {
          if (term) {
            // 게시글 본문 + 모든 댓글 + 작성자명이 합쳐진 'search_blob'에서 검색! (%, _ 는 글자 그대로 찾음)
            query = query.ilike("search_blob", `%${escapeLikePattern(term)}%`)
          }
        })
      }

      const { data, error } = await query.returns<PostRow[]>()

      if (error) throw error

      const rows = data || []
      if (likedAt) {
        const at = likedAt
        rows.sort((a, b) => Date.parse(at.get(b.id)!) - Date.parse(at.get(a.id)!))
        // 내가 좋아요한 글 목록이면 모두 좋아요 상태라 다시 묻지 않는다
        const likedIds = likedByUserId === viewerId ? new Set(at.keys()) : await fetchLikedIds(viewerId, rows.map((r) => r.id))
        return rows.map((row) => toPost(row, likedIds, at.get(row.id)))
      }
      const likedIds = await fetchLikedIds(viewerId, rows.map((r) => r.id))
      return rows.map((row) => toPost(row, likedIds))
    },
    initialPageParam: null as string | FeedCursor | null,
    getNextPageParam: (lastPage) => {
      // 마지막 페이지가 POSTS_PER_PAGE보다 적으면 더 이상 데이터가 없는 것
      // shortcut: 좋아요한 글에 도시·카테고리 필터를 같이 걸면 걸러진 만큼 페이지가 짧아져 일찍 끝남, 같이 쓰게 되면 likes 개수로 판단
      const last = lastPage[lastPage.length - 1]
      if (lastPage.length < POSTS_PER_PAGE) return undefined
      if (last.score !== undefined && last.as_of) return { asOf: last.as_of, score: last.score, id: last.id }
      return last.liked_at ?? last.created_at
    },
  })
}
