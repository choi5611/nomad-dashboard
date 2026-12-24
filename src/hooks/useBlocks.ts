import { useMemo } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { supabase } from "@/lib/supabase"
import { useAuth } from "@/store/useAuth"

export type BlockedUser = {
  blocked_id: string
  created_at: string
  blocked: { username: string; avatar_url: string | null } | null
}

const NONE: ReadonlySet<string> = new Set()

// 내가 차단한 사람 (서버는 내 행만 돌려줌). 숨김은 화면에서만: 피드·댓글은 빼고, 그룹방·도시 채팅은 접는다
// 차단·해제하면 이 목록을 다시 받아 열려 있는 화면에 바로 반영된다 (다른 기기는 새로고침 때)
export function useBlocks() {
  const myId = useAuth((s) => s.user?.id)
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: ["blocks", myId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("user_blocks")
        .select("blocked_id, created_at, blocked:profiles!blocked_id(username, avatar_url)")
        .order("created_at", { ascending: false })
      if (error) throw error
      return data as BlockedUser[]
    },
    enabled: !!myId,
    staleTime: Infinity, // 바뀌는 건 내가 차단·해제할 때뿐 (그때 다시 받음)
  })
  const blockedIds = useMemo(() => (query.data ? new Set(query.data.map((b) => b.blocked_id)) : NONE), [query.data])

  // 차단하면 서버가 친구 관계를 지우므로 친구 목록·프로필의 친구 상태도 다시 받는다
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["blocks", myId] }),
      queryClient.invalidateQueries({ queryKey: ["friends", myId] }),
      queryClient.invalidateQueries({ queryKey: ["friendship", myId] }),
    ])

  const block = async (userId: string) => {
    const { error } = await supabase.from("user_blocks").insert({ blocked_id: userId })
    if (error && error.code !== "23505") throw error // 이미 차단돼 있으면 그대로
    await refresh()
  }

  const unblock = async (userId: string) => {
    const { error } = await supabase.from("user_blocks").delete().eq("blocker_id", myId!).eq("blocked_id", userId)
    if (error) throw error
    await refresh()
  }

  return { blocks: query.data ?? [], blockedIds, isLoading: query.isLoading, isError: query.isError, refetch: query.refetch, block, unblock }
}
