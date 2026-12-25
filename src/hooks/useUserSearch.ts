import { useQuery } from "@tanstack/react-query"
import { supabase } from "@/lib/supabase"
import { sanitizeSearchQuery, escapeLikePattern } from "@/utils/sanitize"

export function useUserSearch(query: string) {
  return useQuery({
    queryKey: ["users", "search", query],
    queryFn: async () => {
      if (!query || query.length < 2) return []

      const { data, error } = await supabase
        .from("profiles")
        .select("id, username, avatar_url, country_code, xp") // 화면에 쓰는 공개 칸만 (D-27)
        .ilike("username", `%${escapeLikePattern(sanitizeSearchQuery(query))}%`)
        .limit(20)

      if (error) throw error
      return data || []
    },
    enabled: query.length >= 2,
  })
}
