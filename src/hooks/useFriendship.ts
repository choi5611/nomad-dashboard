import { useState, useEffect } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { supabase } from "@/lib/supabase"
import { useAuth } from "@/store/useAuth"
import { toast } from "sonner"
import { userErrorMessage } from "@/utils/errorMessage"
import { getT } from "@/store/useLocale"

type FriendshipRow = { id: string; status: string; user_id: string }
const FRIENDSHIP_COLUMNS = 'id, status, user_id'

// 프로필 창의 나와 이 사람 사이 친구 관계: 조회·실시간 갱신·요청 보내기/수락/거절
// 창이 닫혀 있어도 부르고(isOpen=false면 조회·구독 안 함) 상태는 창을 다시 열어도 이어진다
export function useFriendship(userId: string, isOpen: boolean) {
  const currentUser = useAuth((state) => state.user)
  const queryClient = useQueryClient()
  const myId = currentUser?.id
  const isOther = !!myId && myId !== userId
  const [actionLoading, setActionLoading] = useState(false)

  // 나와 이 사람 사이의 친구 관계 한 줄 (없으면 null)
  const friendshipKey = ['friendship', myId, userId]
  const friendshipQuery = useQuery({
    queryKey: friendshipKey,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('friendships')
        .select(FRIENDSHIP_COLUMNS)
        .or(`and(user_id.eq.${myId},friend_id.eq.${userId}),and(user_id.eq.${userId},friend_id.eq.${myId})`)
        .maybeSingle<FriendshipRow>()
      if (error) throw error
      return data
    },
    enabled: isOpen && isOther,
    staleTime: 0,
  })
  const friendship = friendshipQuery.data
  const friendStatus = !friendship
    ? 'none'
    : friendship.status === 'accepted'
      ? 'accepted'
      : friendship.user_id === myId
        ? 'pending_sent'
        : 'pending_received'

  // 실시간 친구 상태: 바뀌면 친구 상태만 조용히 다시 받는다 (프로필·탭은 그대로, 스피너 없음)
  // INSERT·UPDATE는 내가 낀 행만 받는다 (Realtime 필터는 or를 못 써서 두 줄).
  // DELETE는 payload.old에 PK만 있어 필터가 안 먹으므로 전부 받는다 (모달이 열려 있는 동안만)
  useEffect(() => {
    if (!isOpen || !isOther) return
    const refresh = () => queryClient.invalidateQueries({ queryKey: ['friendship', myId, userId] })
    const friendshipChannel = supabase
      // 고유 이름: 닫았다 바로 다시 열 때 닫히는 중인 같은 이름 채널을 돌려받아 구독이 죽지 않게
      .channel(`profile-friendship:${crypto.randomUUID()}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'friendships', filter: `user_id=eq.${myId}` }, refresh)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'friendships', filter: `friend_id=eq.${myId}` }, refresh)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'friendships', filter: `user_id=eq.${myId}` }, refresh)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'friendships', filter: `friend_id=eq.${myId}` }, refresh)
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'friendships' }, refresh)
      .subscribe()

    return () => {
      supabase.removeChannel(friendshipChannel)
    }
  }, [isOpen, isOther, myId, userId, queryClient])

  // 친구 요청 보내기·수락·거절: 성공하면 서버가 돌려준 행으로 상태를 바꾸고, 실패하면 서버 상태를 다시 받는다
  const changeFriendship = async (request: () => PromiseLike<{ data: FriendshipRow | null; error: unknown }>, done: string) => {
    if (!currentUser) return toast.error(getT().social.loginRequired)
    setActionLoading(true)
    try {
      const { data, error } = await request()
      if (error) throw error
      queryClient.setQueryData(friendshipKey, data)
      toast.success(done)
    } catch (error) {
      toast.error(getT().social.actionFailed(userErrorMessage(error)))
      await queryClient.invalidateQueries({ queryKey: friendshipKey })
    } finally {
      setActionLoading(false)
    }
  }

  // 상대에게 가는 친구 요청 알림은 friendships INSERT 트리거(notify_on_friend_request)가 생성
  const sendFriendRequest = () =>
    changeFriendship(
      () => supabase.from('friendships').insert({ user_id: myId!, friend_id: userId }).select(FRIENDSHIP_COLUMNS).single<FriendshipRow>(),
      getT().social.requestSent,
    )

  // 받은 요청 수락: 서버는 받는 사람이 status만 바꾸게 한다. 그사이 상대가 요청을 취소했으면 바뀐 행이 없다
  const acceptFriendRequest = (id: string) =>
    changeFriendship(async () => {
      const res = await supabase.from('friendships').update({ status: 'accepted' }).eq('id', id).select(FRIENDSHIP_COLUMNS).maybeSingle<FriendshipRow>()
      // 바뀐 행이 없으면 23503(대상 없음)과 같은 안내 ("그 사이 삭제됐을 수 있어요")
      return res.error || res.data ? res : { data: null, error: { code: '23503' } }
    }, getT().social.requestAccepted)

  const rejectFriendRequest = (id: string) =>
    changeFriendship(async () => {
      const { error } = await supabase.from('friendships').delete().eq('id', id)
      return { data: null, error }
    }, getT().social.requestDeclined)

  return { isOther, friendshipQuery, friendship, friendStatus, actionLoading, sendFriendRequest, acceptFriendRequest, rejectFriendRequest }
}

export type FriendshipState = ReturnType<typeof useFriendship>
