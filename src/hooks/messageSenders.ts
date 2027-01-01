import { queryOptions, type QueryClient } from "@tanstack/react-query"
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

// 라운지에서 내 익명 닉네임 번호 (서버가 방·사람마다 하나씩 정하고 바뀌지 않음). 머리 이름표(useAnonymousNickname)와 캐시를 같이 쓴다
export const loungeNicknameQuery = (roomId: string, userId: string | undefined) =>
  queryOptions({
    queryKey: ["loungeNickname", roomId, userId],
    // 멤버가 되기 전에 받은 빈 값은 다음에 다시 받는다
    staleTime: (q) => (q.state.data ? Infinity : 0),
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_lounge_nickname", { p_room_id: roomId })
      if (error) throw error
      return data
    },
  })

// 익명 라운지 메시지는 sender_id가 비어 있어, 내 것인지는 메시지에 실려 온 닉네임 번호를 내 번호와 비교한다 (C10)
// 번호는 방 안에서 사람마다 달라 겹치지 않고, 방마다 한 번만 받아 메시지마다 묻지 않는다
export async function isOwnAnonymousMessage(queryClient: QueryClient, userId: string, m: { room_id?: string | null; nickname_code?: string | null }): Promise<boolean> {
  if (!m.room_id || !m.nickname_code) return false
  // 못 받으면 남의 메시지로 본다 (왼쪽에 보이고 안 읽음으로 셈), 다음 메시지 때 다시 받음
  const mine = await queryClient.fetchQuery(loungeNicknameQuery(m.room_id, userId)).catch(() => null)
  return mine === m.nickname_code
}
