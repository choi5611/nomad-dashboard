import { useState, useEffect } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { supabase } from "@/lib/supabase"
import { useStore } from "@/store/useStore"
import { toast } from "sonner"
import { userErrorMessage } from "@/utils/errorMessage"
import type { Friend } from "@/types/friend"
import type { User } from "@supabase/supabase-js"
import type { Profile } from "@/types/profile"
import { getT } from "@/store/useLocale"

type Buddy = { id: string; username: string | null; avatar_url: string | null }

// 그룹 기본 이름 = 멤버 이름 목록 ("민혁, Bob, Carol"): 'OO님의 그룹'처럼 만든 사람 언어로 저장하면 다른 언어 멤버에게도 그 언어로 보여서.
// 방 이름은 50자까지(DB rooms_len)라 넘으면 들어가는 만큼만 쓰고 나머지는 +N (닉네임은 15자까지라 한 명 + N은 늘 들어감)
const ROOM_NAME_MAX = 50
function groupName(names: string[]) {
  const label = (n: number) => names.slice(0, n).join(', ') + (n < names.length ? ` +${names.length - n}` : '')
  let shown = names.length
  while (shown > 1 && label(shown).length > ROOM_NAME_MAX) shown--
  return label(shown)
}
type FriendshipRow = { id: string; status: Friend['status']; user_id: string; friend_id: string; requester: Buddy; recipient: Buddy }

export function useFriends(user: User | null, profile: Profile | null) {
  const queryClient = useQueryClient()
  const myId = user?.id
  const [processingId, setProcessingId] = useState<string | null>(null)
  const [isSelectionMode, setIsSelectionMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [isCreating, setIsCreating] = useState(false)

  // 친구 목록 화면과 DM 화면이 같은 캐시를 쓴다 (화면을 바꿔도 다시 받지 않음)
  const friendsQuery = useQuery({
    queryKey: ['friends', myId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('friendships')
        .select(`
          id,
          status,
          user_id,
          friend_id,
          requester:profiles!user_id(id, username, avatar_url),
          recipient:profiles!friend_id(id, username, avatar_url)
        `)
        .or(`user_id.eq.${myId},friend_id.eq.${myId}`)

      if (error) throw error

      return (data as unknown as FriendshipRow[]).map((f): Friend => {
        const isRequester = f.user_id === myId
        const buddy = isRequester ? f.recipient : f.requester
        return {
          id: buddy.id,
          friendship_id: f.id,
          username: buddy.username || getT().social.unknownUser,
          avatar_url: buddy.avatar_url,
          status: f.status,
          isRequester
        }
      })
    },
    enabled: !!myId,
  })
  const friends = friendsQuery.data ?? []
  const refreshFriends = () => queryClient.invalidateQueries({ queryKey: ['friends', myId] })

  const pendingRequests = friends.filter(f => f.status === 'pending' && !f.isRequester)
  const acceptedFriends = friends.filter(f => f.status === 'accepted')
  const sentRequests = friends.filter(f => f.status === 'pending' && f.isRequester)
  // 그룹 만들기로 고른 사람이 더 이상 수락된 친구가 아니면 선택에서 뺀다 (섞이면 그룹 만들기 전체가 RLS로 실패)
  const validSelectedIds = selectedIds.filter(id => acceptedFriends.some(f => f.id === id))

  const handleAction = async (friendshipId: string, action: 'accepted' | 'rejected') => {
    if (processingId) return
    setProcessingId(friendshipId)

    try {
      if (action === 'rejected') {
        const { error } = await supabase
          .from('friendships')
          .delete()
          .eq('id', friendshipId)
        if (error) throw error
        toast.success(getT().social.requestDeclined)
      } else {
        const { error } = await supabase
          .from('friendships')
          .update({ status: 'accepted' })
          .eq('id', friendshipId)
        if (error) throw error
        toast.success(getT().social.requestAccepted)
      }

      await refreshFriends()
    } catch (err) {
      toast.error(getT().social.actionFailed(userErrorMessage(err)))
    } finally {
      setProcessingId(null)
    }
  }

  const handleDeleteFriend = async (friendshipId: string, friendName: string) => {
    if (processingId) return

    setProcessingId(friendshipId)

    try {
      const { error } = await supabase
        .from('friendships')
        .delete()
        .eq('id', friendshipId)

      if (error) throw error

      toast.success(getT().social.friendRemoved(friendName))
      await refreshFriends()
    } catch (err) {
      toast.error(getT().social.removeFriendFailed(userErrorMessage(err)))
    } finally {
      setProcessingId(null)
    }
  }

  const toggleSelection = (friendId: string) => {
    setSelectedIds(prev => {
      const valid = prev.filter(id => acceptedFriends.some(f => f.id === id))
      return valid.includes(friendId) ? valid.filter(id => id !== friendId) : [...valid, friendId]
    })
  }

  const handleCreateGroup = async (fetchChatRooms: () => Promise<void>) => {
    if (validSelectedIds.length === 0 || !user || !profile) return
    setIsCreating(true)
    try {
      const roomName = groupName([profile.username, ...validSelectedIds.map((id) => acceptedFriends.find((f) => f.id === id)!.username)])
      // 방과 멤버(나 + 고른 친구)를 서버가 한 트랜잭션으로 만든다 (멤버 넣기가 실패하면 빈 방도 안 남음)
      const { data: roomId, error } = await supabase.rpc('create_group_room', { p_name: roomName, p_member_ids: validSelectedIds })

      if (error) throw error

      toast.success(getT().social.groupCreated)

      useStore.getState().setActiveChat({
        type: 'group',
        id: roomId as string,
        name: roomName
      })

      setIsSelectionMode(false)
      setSelectedIds([])
      await fetchChatRooms()
    } catch (err) {
      toast.error(getT().social.groupCreateFailed(userErrorMessage(err)))
    } finally {
      setIsCreating(false)
    }
  }

  // 실시간: 내가 낀 친구 관계만 받는다 (Realtime 필터는 or를 못 써서 두 줄씩).
  // DELETE는 payload.old에 PK만 있어 필터가 안 먹으므로 전부 받고, 내 목록에 있는 관계일 때만 다시 받는다
  useEffect(() => {
    if (!myId) return
    const refresh = () => queryClient.invalidateQueries({ queryKey: ['friends', myId] })
    const mine = (id: unknown) => queryClient.getQueryData<Friend[]>(['friends', myId])?.some(f => f.friendship_id === id)

    const friendsChannel = supabase
      // 고유 이름: 친구 목록 ↔ DM 화면이 교체될 때 닫히는 중인 같은 이름 채널을 돌려받아 구독이 죽는 것을 방지
      .channel(`friendships_changes:${crypto.randomUUID()}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'friendships', filter: `user_id=eq.${myId}` }, refresh)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'friendships', filter: `friend_id=eq.${myId}` }, refresh)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'friendships', filter: `user_id=eq.${myId}` }, refresh)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'friendships', filter: `friend_id=eq.${myId}` }, refresh)
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'friendships' }, ({ old }) => {
        if (mine(old.id)) refresh()
      })
      .subscribe()

    return () => {
      supabase.removeChannel(friendsChannel)
    }
  }, [myId, queryClient])

  return {
    friends,
    loading: friendsQuery.isLoading,
    isError: friendsQuery.isError,
    refetch: friendsQuery.refetch,
    processingId,
    isSelectionMode,
    setIsSelectionMode,
    selectedIds: validSelectedIds,
    isCreating,
    pendingRequests,
    acceptedFriends,
    sentRequests,
    handleAction,
    handleDeleteFriend,
    toggleSelection,
    handleCreateGroup
  }
}
