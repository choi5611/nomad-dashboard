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
      // 라운지는 다른 참여자의 행이 안 보여서(방장 추정 방지) 인원은 서버만 센다 — 못 받으면 '나 혼자'로 잘못 보고
      // 삭제를 권하게 되니 오류로. 그룹은 멤버가 다 보여 보이는 수로 대신
      if (count.error && chat.type === "open") throw count.error
      const memberIds = (members.data ?? []).map((m) => m.user_id as string)
      const memberCount = typeof count.data === "number" ? count.data : memberIds.length
      return { room: room.data as ChatRoom | null, memberIds, memberCount }
    },
    refetchOnWindowFocus: true,
    // 버튼을 누를 때 다시 받는다 — 기본(3번, 최대 7초)이면 실패 안내가 너무 늦다
    retry: 1,
    // 라운지에선 남의 입장이 실시간으로 오지 않아(RLS로 남의 room_members 행이 안 보임) 혼자인 방장은 30초마다 인원을 다시 센다 (N9)
    // shortcut: 탭이 보일 때만 폴링, 입장을 서버가 알려 주게 되면(DB 변경) 없앤다
    refetchInterval: (query) => (isOwner && (query.state.data?.memberCount ?? 2) <= 1 ? 30_000 : false),
  })
}
