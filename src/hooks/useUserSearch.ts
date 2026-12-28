import { useQuery } from "@tanstack/react-query"
import { supabase } from "@/lib/supabase"
import { sanitizeSearchQuery, escapeLikePattern } from "@/utils/sanitize"

export function useUserSearch(query: string) {
  return useQuery({
    queryKey: ["users", "search", query],
    queryFn: async () => {
      if (!query || query.length < 2) return []

      // listed_profiles: QA 테스트 계정을 서버가 뺀 프로필 목록 (D-82). 화면에 쓰는 공개 칸만 (D-27)
      const { data, error } = await supabase
        .from("listed_profiles")
        .select("id, username, avatar_url, country_code, xp")
        .ilike("username", `%${escapeLikePattern(sanitizeSearchQuery(query))}%`)
        .limit(20)

      if (error) throw error
      return data || []
    },
    enabled: query.length >= 2,
  })
}
