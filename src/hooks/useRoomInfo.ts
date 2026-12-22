import { useQuery } from "@tanstack/react-query"
import { supabase } from "@/lib/supabase"
import type { ChatRoom } from "@/types/friend"
import type { ChatInfo } from "@/types/message"

export interface RoomInfo {
  room: ChatRoom | null
  memberIds: string[] // 라운지는 RLS로 내 행만 보인다
  memberCount: number
}

// 열린 방의 정보·멤버 (CH-07: 직접 조회 + useState → Query, BUG-03: 실패를 오류로 돌려줌)
export function useRoomInfo(chat: ChatInfo, userId: string | undefined, isOwner: boolean) {
  return useQuery({
    queryKey: ["roomInfo", chat.id, userId],
    enabled: chat.type !== "dm" && !!userId,
    queryFn: async (): Promise<RoomInfo> => {
      const [room, members, count] = await Promise.all([
        supabase.from("chat_rooms").select("id, name, description, is_open, is_anonymous, tags").eq("id", chat.id).maybeSingle(),
        supabase.from("room_members").select("user_id").eq("room_id", chat.id),
        supabase.rpc("room_member_count", { rid: chat.id }),
      ])
      if (room.error) throw room.error
      if (members.error) throw members.error
      const memberIds = (members.data ?? []).map((m) => m.user_id as string)
      // 라운지는 다른 참여자의 행이 안 보여서(방장 추정 방지) 인원은 서버가 센다. 못 받으면 보이는 멤버 수
      const memberCount = typeof count.data === "number" ? count.data : memberIds.length
      return { room: room.data as ChatRoom | null, memberIds, memberCount }
    },
    refetchOnWindowFocus: true,
    // 라운지에선 남의 입장이 실시간으로 오지 않아(RLS로 남의 room_members 행이 안 보임) 혼자인 방장은 30초마다 인원을 다시 센다 (N9)
    // shortcut: 탭이 보일 때만 폴링, 입장을 서버가 알려 주게 되면(DB 변경) 없앤다
    refetchInterval: (query) => (isOwner && (query.state.data?.memberCount ?? 2) <= 1 ? 30_000 : false),
  })
}
