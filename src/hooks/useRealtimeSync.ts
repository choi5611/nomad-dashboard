import { useEffect } from "react"
import { supabase } from "@/lib/supabase"
import { useStore } from "@/store/useStore"

export function useRealtimeSync(user: any) {
  // 1. Joined Rooms Sync (Member of which rooms?)
  useEffect(() => {
    if (!user) {
      useStore.setState({ joinedRooms: [] })
      return
    }
    
    const { fetchJoinedRooms } = useStore.getState()
    fetchJoinedRooms(user.id)

    // 멤버십 또는 방 정보 변경 시 동기화
    const channel = supabase.channel('joined-rooms-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'room_members', filter: `user_id=eq.${user.id}` }, () => fetchJoinedRooms(user.id))
      // DELETE엔 필터가 안 먹어(old에 PK id만) 위 구독으론 다른 기기에서 나간 게 안 온다
      // shortcut: room_members DELETE마다 내 방 목록을 다시 받음, 사용자·방이 많아지면 멤버십 id로 거르기
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'room_members' }, () => fetchJoinedRooms(user.id))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_rooms' }, () => fetchJoinedRooms(user.id))
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [user])

  // 2. Notifications (Unread Badges)
  useEffect(() => {
    if (!user) return
    const { incrementUnread } = useStore.getState()
    const currentUserId = user.id

    // City Chat Notifications
    const cityChannel = supabase.channel('global-chat-tracker')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (payload) => {
        const { isChatOpen, selectedCity, activeTab } = useStore.getState()
        // 내가 보고 있는 도시의 남의 메시지만 센다 (다른 도시 메시지는 City Hub에 보이지 않음)
        if (payload.new.author_id === currentUserId || payload.new.city_id !== selectedCity?.name.toLowerCase()) return
        if (!(isChatOpen && activeTab === 'city')) incrementUnread('city')
      })
      .subscribe()

    // DM Notifications
    const dmChannel = supabase.channel('global-dm-tracker')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'direct_messages' }, async (payload) => {
        const { isChatOpen, activeChat, activeTab, joinedRooms } = useStore.getState()
        if (payload.new.sender_id !== currentUserId) {
          if (payload.new.receiver_id === currentUserId) {
            const isVisible = isChatOpen && activeTab === 'friends' && activeChat?.type === 'dm' && activeChat?.id === payload.new.sender_id
            if (!isVisible) incrementUnread('dm', payload.new.sender_id)
          } else if (payload.new.room_id) {
            // 내가 실제로 가입한 방인지 엄격하게 체크
            const room = joinedRooms.find(r => r.id === payload.new.room_id)
            if (!room) return

            const targetTab = room.is_anonymous ? 'open' : 'friends'
            const isVisible = isChatOpen && activeTab === targetTab && activeChat?.id === payload.new.room_id
            if (!isVisible) incrementUnread('room', payload.new.room_id)
          }
        }
      })
      .subscribe()

    return () => {
      supabase.removeChannel(cityChannel)
      supabase.removeChannel(dmChannel)
    }
  }, [user])
}
