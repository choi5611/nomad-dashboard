import type { QueryClient } from "@tanstack/react-query"
import { supabase } from "@/lib/supabase"

export interface SenderProfile {
  username: string
  avatar_url: string | null
  country_code: string | null
  country_uncertain?: boolean
}

// 실시간 메시지의 보낸 사람 프로필: 메시지마다 조회하지 않고 사람마다 5분 캐시 (RT-03). 같은 사람 메시지가 동시에 와도 요청은 하나
export function fetchSenderProfile(queryClient: QueryClient, userId: string): Promise<SenderProfile | null> {
  return queryClient
    .fetchQuery({
      queryKey: ["senderProfile", userId],
      queryFn: async () => {
        const { data, error } = await supabase.from("profiles").select("username, avatar_url, country_code, country_uncertain").eq("id", userId).maybeSingle()
        if (error) throw error
        return data as SenderProfile | null
      },
      staleTime: 5 * 60 * 1000,
      retry: 1,
    })
    .catch(() => null) // 못 받아도 메시지는 보여 준다 (이름만 'Unknown')
}

// 익명 라운지 메시지는 sender_id가 비어 있어, 내 것인지는 본인 행만 읽히는 anonymous_message_senders에 묻는다 (C10)
// shortcut: 익명 메시지마다 요청 하나, 라운지가 커지면 서버가 내 메시지 여부를 실시간으로 알려 주게 (DB 변경)
export async function isOwnAnonymousMessage(messageId: string): Promise<boolean> {
  const { data, error } = await supabase.from("anonymous_message_senders").select("message_id").eq("message_id", messageId).maybeSingle()
  // 못 물으면 남의 메시지로 본다 (예전 동작: 왼쪽에 보이고 안 읽음으로 셈)
  if (error) return false
  return !!data
}
