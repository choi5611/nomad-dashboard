import { useQuery } from "@tanstack/react-query"
import { supabase } from "@/lib/supabase"
import { useBlocks } from "./useBlocks"
import { sanitizeSearchQuery, escapeLikePattern } from "@/utils/sanitize"

export function useUserSearch(query: string) {
  const { blockedIds } = useBlocks()
  return useQuery({
    queryKey: ["users", "search", query],
    queryFn: async () => {
      if (!query || query.length < 2) return []

      // listed_profiles: QA 테스트 계정을 서버가 뺀 프로필 목록 (D-82). 화면에 쓰는 공개 칸만 (D-27)
      const { data, error } = await supabase
        .from("listed_profiles")
        .select("id, username, avatar_url, country_code, xp")
        .ilike("username", `%${escapeLikePattern(sanitizeSearchQuery(query))}%`)
        .order("xp", { ascending: false })
        .limit(20)

      if (error) throw error
      // 닉네임이 검색어로 시작하는 사람 먼저, 그 안은 XP 순 그대로 (sort는 같은 값의 순서를 지킴)
      const q = query.toLowerCase()
      const later = (u: { username: string | null }) => (u.username?.toLowerCase().startsWith(q) ? 0 : 1)
      return (data || []).sort((a, b) => later(a) - later(b))
    },
    enabled: query.length >= 2,
    select: (users) => users.filter((u) => !u.id || !blockedIds.has(u.id)), // 내가 차단한 사람은 피드·댓글처럼 뺌
  })
}
