import { useQuery } from "@tanstack/react-query"
import { supabase } from "@/lib/supabase"

export interface Visit {
  id: string
  user_id: string
  city_id: string // 도시 표시 이름의 소문자 (예: "chiang mai")
  created_at: string | null
}

// 방문 기록(메달·여행 기록이 같이 씀): 한 화면에 둘이 함께 떠도 요청은 하나
export function useVisits(userId: string) {
  return useQuery({
    queryKey: ["visits", userId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("visits")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
      if (error) throw error
      return data as Visit[]
    },
    enabled: !!userId,
    // 방문 인증 뒤 다시 열면 새 메달이 보이게 화면을 열 때마다 새로 받는다 (예전처럼). 동시에 뜬 둘은 요청 하나를 나눠 씀
    staleTime: 0,
  })
}
