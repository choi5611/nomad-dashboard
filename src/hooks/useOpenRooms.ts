import { useEffect } from "react"
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query"
import { supabase } from "@/lib/supabase"
import { sanitizeSearchQuery } from "@/utils/sanitize"
import type { ChatRoom } from "@/types/friend"

const LIMIT = 50
const ALL = ['open-rooms'] as const

// 라운지 목록: 서버가 검색어(이름·설명·태그)로 거른 최신 50개 (search_open_rooms, 20261222140000)
// 실시간 변경은 목록을 다시 받지 않고 바뀐 행만 고친다
// shortcut: 50개 넘는 오래된 라운지는 검색해야 보임, 많아지면 더 보기(커서)
export function useOpenRooms(search: string) {
  const term = sanitizeSearchQuery(search)
  const queryClient = useQueryClient()

  const query = useQuery({
    queryKey: [...ALL, term],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('search_open_rooms', { p_term: term, p_limit: LIMIT })
      if (error) throw error
      return (data ?? []) as ChatRoom[]
    },
    placeholderData: keepPreviousData, // 검색어를 바꾸는 동안 앞 결과를 그대로 보여 줌
    // 숨긴 라운지는 방장·멤버가 아니면 실시간으로 못 받으므로(RLS) 목록을 다시 열 때·탭으로 돌아올 때 다시 받는다
    staleTime: 0,
    refetchOnWindowFocus: true,
  })

  useEffect(() => {
    const patch = (fn: (rooms: ChatRoom[]) => ChatRoom[]) =>
      queryClient.setQueriesData<ChatRoom[]>({ queryKey: ALL }, (rooms) => rooms && fn(rooms))

    const channel = supabase
      // 고유 이름: 탭을 오가며 다시 마운트될 때 닫히는 중인 같은 이름 채널을 돌려받아 구독이 죽는 것을 방지
      .channel(`open_rooms_changes:${crypto.randomUUID()}`)
      // 새 라운지: 검색 안 한 목록 맨 위에. 검색 결과는 다음에 볼 때 다시 받음
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_rooms', filter: 'is_open=eq.true' }, ({ new: room }) => {
        queryClient.setQueryData<ChatRoom[]>([...ALL, ''], (rooms) =>
          rooms && !rooms.some((r) => r.id === room.id) ? [room as ChatRoom, ...rooms].slice(0, LIMIT) : rooms,
        )
        queryClient.invalidateQueries({ queryKey: ALL, predicate: (q) => q.queryKey[1] !== '', refetchType: 'none' })
      })
      // 수정: 목록에서 내리면(is_open=false) 빼고, 이름·설명·태그는 그 행만. 다시 올린 라운지처럼 목록에 없던 행이면 순서를 맞추려 다시 받음
      // 필터 없이 받는다: is_open=eq.true 필터는 새 행 기준이라 내린 UPDATE가 안 옴 (단 RLS라 내린 방은 방장·멤버만 받음)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'chat_rooms' }, ({ new: room }) => {
        if (!room.is_open) return patch((rooms) => rooms.filter((r) => r.id !== room.id))
        const listed = queryClient.getQueryData<ChatRoom[]>([...ALL, ''])?.some((r) => r.id === room.id)
        if (listed) patch((rooms) => rooms.map((r) => (r.id === room.id ? { ...r, ...(room as ChatRoom) } : r)))
        else queryClient.invalidateQueries({ queryKey: ALL })
      })
      // 삭제는 payload에 id만 있어 필터가 안 먹으므로 전부 받고, 목록에 있으면 뺀다
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'chat_rooms' }, ({ old }) => {
        patch((rooms) => rooms.filter((r) => r.id !== old.id))
      })
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [queryClient])

  return query
}
