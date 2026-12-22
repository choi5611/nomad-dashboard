import { useState, useEffect } from "react"
import { supabase } from "@/lib/supabase"
import { useStore } from "@/store/useStore"
import { toast } from "sonner"
import { userErrorMessage } from "@/utils/errorMessage"
import type { Friend } from "@/types/friend"
import type { User } from "@supabase/supabase-js"
import type { Profile } from "@/types/profile"

export function useFriends(user: User | null, profile: Profile | null) {
  const [friends, setFriends] = useState<Friend[]>([])
  const [loading, setLoading] = useState(true)
  const [processingId, setProcessingId] = useState<string | null>(null)
  const [isSelectionMode, setIsSelectionMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [isCreating, setIsCreating] = useState(false)

  const fetchFriends = async (isInitial = false) => {
    if (!user) return
    if (isInitial) setLoading(true)
    try {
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
        .or(`user_id.eq.${user.id},friend_id.eq.${user.id}`)

      if (error) throw error

      const formattedFriends: Friend[] = data.map((f: any) => {
        const isRequester = f.user_id === user.id
        const buddy = isRequester ? f.recipient : f.requester
        return {
          id: buddy.id,
          friendship_id: f.id,
          username: buddy.username || "Unknown",
          avatar_url: buddy.avatar_url,
          status: f.status,
          isRequester
        }
      })

      setFriends(formattedFriends)
      // 그룹 만들기로 고른 사람이 더 이상 수락된 친구가 아니면 선택에서 뺀다 (섞이면 멤버 insert 전체가 RLS로 실패)
      setSelectedIds(prev => prev.filter(id => formattedFriends.some(f => f.id === id && f.status === 'accepted')))
    } catch (err) {
      console.error(err)
    } finally {
      if (isInitial) setLoading(false)
    }
  }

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
        toast.success("요청을 거절했습니다.")
      } else {
        const { error } = await supabase
          .from('friendships')
          .update({ status: 'accepted' })
          .eq('id', friendshipId)
        if (error) throw error
        toast.success("친구 요청을 수락했습니다!")
      }

      await fetchFriends(false)
    } catch (err) {
      toast.error(`처리하지 못했어요. ${userErrorMessage(err)}`)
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

      toast.success(`${friendName}님과의 친구 관계가 해제되었습니다.`)
      await fetchFriends(false)
    } catch (err) {
      toast.error(`친구를 끊지 못했어요. ${userErrorMessage(err)}`)
    } finally {
      setProcessingId(null)
    }
  }

  const toggleSelection = (friendId: string) => {
    setSelectedIds(prev =>
      prev.includes(friendId)
        ? prev.filter(id => id !== friendId)
        : [...prev, friendId]
    )
  }

  const handleCreateGroup = async (fetchChatRooms: () => Promise<void>) => {
    if (selectedIds.length === 0 || !user || !profile) return
    setIsCreating(true)
    try {
      const roomName = `${profile.username}님의 그룹`
      // 방과 멤버(나 + 고른 친구)를 서버가 한 트랜잭션으로 만든다 (멤버 넣기가 실패하면 빈 방도 안 남음)
      const { data: roomId, error } = await supabase.rpc('create_group_room', { p_name: roomName, p_member_ids: selectedIds })

      if (error) throw error

      toast.success("그룹 채팅방이 생성되었습니다!")

      useStore.getState().setActiveChat({
        type: 'group',
        id: roomId as string,
        name: roomName
      })

      setIsSelectionMode(false)
      setSelectedIds([])
      await fetchChatRooms()
    } catch (err) {
      toast.error(`그룹을 만들지 못했어요. ${userErrorMessage(err)}`)
    } finally {
      setIsCreating(false)
    }
  }

  useEffect(() => {
    if (!user) {
      setLoading(false)
      return
    }

    fetchFriends(true)

    const friendsChannel = supabase
      // 고유 이름: 친구 목록 ↔ DM 화면이 교체될 때 닫히는 중인 같은 이름 채널을 돌려받아 구독이 죽는 것을 방지
      .channel(`friendships_changes:${crypto.randomUUID()}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'friendships'
      }, () => {
        fetchFriends(false)
      })
      .subscribe()

    return () => {
      supabase.removeChannel(friendsChannel)
    }
  }, [user])

  const pendingRequests = friends.filter(f => f.status === 'pending' && !f.isRequester)
  const acceptedFriends = friends.filter(f => f.status === 'accepted')
  const sentRequests = friends.filter(f => f.status === 'pending' && f.isRequester)

  return {
    friends,
    loading,
    processingId,
    isSelectionMode,
    setIsSelectionMode,
    selectedIds,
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
