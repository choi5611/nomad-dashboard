import type { QueryClient } from "@tanstack/react-query"
import { supabase } from "@/lib/supabase"

export interface SenderProfile {
  username: string
  avatar_url: string | null
  country_code: string | null
}

// 실시간 메시지의 보낸 사람 프로필: 메시지마다 조회하지 않고 사람마다 5분 캐시 (RT-03). 같은 사람 메시지가 동시에 와도 요청은 하나
export function fetchSenderProfile(queryClient: QueryClient, userId: string): Promise<SenderProfile | null> {
  return queryClient
    .fetchQuery({
      queryKey: ["senderProfile", userId],
      queryFn: async () => {
        const { data, error } = await supabase.from("profiles").select("username, avatar_url, country_code").eq("id", userId).maybeSingle()
        if (error) throw error
        return data as SenderProfile | null
      },
      staleTime: 5 * 60 * 1000,
      retry: 1,
    })
    .catch(() => null) // 못 받아도 메시지는 보여 준다 (이름만 'Unknown')
}
