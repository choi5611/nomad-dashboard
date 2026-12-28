import { useQuery } from "@tanstack/react-query"
import { supabase } from "@/lib/supabase"
import type { Profile } from "@/types/profile"

export type LeaderboardEntry = Pick<Profile, "id" | "username" | "avatar_url" | "country_code" | "xp">

/** XP 상위 100명. 리더보드를 열었을 때만 받는다 (닫혀 있으면 앱 시작 때 받지 않게, PERF-12) */
export function useLeaderboard(enabled: boolean) {
  return useQuery({
    queryKey: ["leaderboard"],
    queryFn: async () => {
      // 화면에 쓰는 칸만 (설정 값 같은 다른 프로필 칸은 받지 않음). QA 테스트 계정은 서버가 뺀 목록 (D-82)
      const { data, error } = await supabase
        .from("listed_profiles")
        .select("id, username, avatar_url, country_code, xp")
        .order("xp", { ascending: false })
        .limit(100)

      if (error) throw error
      
      // 혹시라도 XP가 없는 레거시 데이터가 있다면 0으로 취급
      return (data || []).map(p => ({
        ...p,
        xp: p.xp || 0
      })) as LeaderboardEntry[]
    },
    enabled,
    staleTime: 1000 * 60 * 5, // 5분 캐시 (랭킹은 실시간일 필요 없음)
  })
}
