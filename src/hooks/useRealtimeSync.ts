import { useEffect } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { supabase } from "@/lib/supabase"
import { useStore, previewOf } from "@/store/useStore"
import { useAuth } from "@/store/useAuth"
import { getT } from "@/store/useLocale"
import { toast } from "sonner"
import type { User } from "@supabase/supabase-js"
import type { DMMessage } from "@/types/message"
import { isOwnAnonymousMessage } from "./messageSenders"

// 같은 이름 채널을 정리 직후 다시 만들면 supabase-js가 나가는 중인 채널을 돌려줘 구독이 조용히 죽는다 (RT-04) → 이름 끝에 일련번호
let channelSeq = 0
const uniqueTopic = (name: string) => `${name}:${++channelSeq}`

// 로그아웃·계정 전환 뒤 구독을 정리하기 전에 온(또는 서버 답을 기다리던) 앞사람 메시지는 세지 않는다
// — 로그아웃 때 비운 안 읽음이 다시 차서 다음 계정에 보이지 않게 (BUG-28)
const isStale = (userId: string) => useAuth.getState().user?.id !== userId

// 방이 지워지면(방장 삭제·마지막 멤버 퇴장) 그 방을 열어 둔 화면을 닫는다
// DELETE는 필터·RLS 없이 모든 방 삭제가 오고 old에 id만 있어서, 이름은 갱신 전 내 방 목록에서 찾는다
// 반환: 내 방(목록에 있거나 열어 둔 방)이었는지
function closeDeletedRoom(roomId: string, userId: string) {
  const { activeChat, joinedRooms, setActiveChat, resetUnread } = useStore.getState()
  const room = joinedRooms.find((r) => r.id === roomId)
  const isOpen = activeChat?.type !== 'dm' && activeChat?.id === roomId
  if (!room && !isOpen) return false
  resetUnread('room', roomId)
  if (!isOpen) return true
  setActiveChat(null)
  // 내가 지운 방이면 지운 쪽(DirectMessageView)에서 이미 알렸다
  if (room?.created_by !== userId) toast.info(getT().chat.roomDeletedByOwner((room ? room.custom_name || room.name : activeChat?.name) ?? ''))
  return true
}

export function useRealtimeSync(user: User | null) {
  const queryClient = useQueryClient()
  // 내가 들어간 방 id (바뀔 때만 방 채널을 다시 만든다)
  const roomIdsKey = useStore((s) => s.joinedRooms.map((r) => r.id).sort().join(','))

  // 1. Joined Rooms Sync (Member of which rooms?)
  useEffect(() => {
    if (!user) {
      useStore.setState({ joinedRooms: [] })
      return
    }
    
    const { fetchJoinedRooms, fetchUnread, fetchChatPreviews } = useStore.getState()
    fetchJoinedRooms(user.id)
    fetchUnread(user.id) // 새로고침·앱을 안 연 동안 온 1:1·방 메시지 (RT-06)
    fetchChatPreviews(user.id) // 대화 목록의 마지막 메시지 (D-03)
    let subscribedOnce = false

    // 멤버십 또는 방 정보 변경 시 동기화
    const channel = supabase.channel(uniqueTopic('joined-rooms-sync'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'room_members', filter: `user_id=eq.${user.id}` }, () => fetchJoinedRooms(user.id))
      // DELETE엔 필터가 안 먹어(old에 PK id만) 위 구독으론 다른 기기에서 나간 게 안 온다 → 모든 사람의 나가기를 받아 내 멤버십 id일 때만 다시 받음
      // (매번 받으면 한 사람이 라운지를 들락날락할 때마다 접속자 전원이 서버에 요청을 보낸다)
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'room_members' }, (payload) => {
        if (useStore.getState().joinedRooms.some((r) => r.member_id === payload.old.id)) fetchJoinedRooms(user.id)
      })
      // 방 삭제도 필터가 안 먹어 모든 방 삭제가 온다 → 내 방일 때만 목록을 다시 받음 (방 정보 변경은 아래 방 채널, RT-02)
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'chat_rooms' }, (payload) => {
        if (closeDeletedRoom(payload.old.id as string, user.id)) fetchJoinedRooms(user.id)
      })
      .subscribe((status) => {
        if (status !== 'SUBSCRIBED') return
        // 끊겼다 다시 붙으면 그 사이 바뀐 내 방 목록·안 읽음을 다시 받는다 (RT-01). 처음 붙을 땐 위에서 이미 받음
        if (subscribedOnce) {
          fetchJoinedRooms(user.id)
          fetchUnread(user.id)
          fetchChatPreviews(user.id)
        }
        subscribedOnce = true
      })

    return () => {
      supabase.removeChannel(channel)
    }
  }, [user])

  // 2. 안 읽음 배지: DM (도시 채팅은 볼 때만 받아 세지 않음 — 채팅을 닫아 둔 사람에게 전 세계 도시 메시지가 가지 않게, C29 1단계)
  useEffect(() => {
    if (!user) return
    const { incrementUnread } = useStore.getState()
    const currentUserId = user.id

    // DM: 나에게 온 것만 서버가 보낸다 (RT-02)
    const dmChannel = supabase.channel(uniqueTopic('global-dm-tracker'))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'direct_messages', filter: `receiver_id=eq.${currentUserId}` }, (payload) => {
        if (isStale(currentUserId) || payload.new.sender_id === currentUserId || payload.new.room_id) return
        const { isChatOpen, activeChat, setChatPreview } = useStore.getState()
        setChatPreview('dm', payload.new.sender_id, previewOf(payload.new as DMMessage))
        // 보이는 중 = 채팅이 열려 있고 그 대화가 activeChat (프로필 DM은 어느 탭에서도 열림)
        const isVisible = isChatOpen && activeChat?.type === 'dm' && activeChat?.id === payload.new.sender_id
        if (!isVisible) incrementUnread('dm', payload.new.sender_id)
      })
      // 메시지 UPDATE는 삭제(delete_own_message)뿐 — 열어 두지 않은 대화도 목록 미리보기를 '삭제된 메시지'로 (D-03)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'direct_messages', filter: `receiver_id=eq.${currentUserId}` }, (payload) => {
        if (!isStale(currentUserId) && payload.new.deleted_at) useStore.getState().markPreviewDeleted(payload.new.id)
      })
      .subscribe()

    return () => {
      supabase.removeChannel(dmChannel)
    }
  }, [user])

  // 3. 내 방: 새 메시지(안 읽음)와 방 정보 변경(이름·방장 넘기기)을 내 방 것만 받는다 (RT-02)
  // shortcut: in 필터는 100개까지, 한 사람이 방 100개를 넘게 들어가면 나눠서 구독
  useEffect(() => {
    if (!user || !roomIdsKey) return
    const { incrementUnread, fetchJoinedRooms } = useStore.getState()
    const inMyRooms = `in.(${roomIdsKey})`

    const channel = supabase.channel(uniqueTopic('my-rooms'))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'direct_messages', filter: `room_id=${inMyRooms}` }, async (payload) => {
        if (isStale(user.id)) return
        // 목록 미리보기는 내 메시지(다른 기기)도 (D-03)
        useStore.getState().setChatPreview('room', payload.new.room_id, previewOf(payload.new as DMMessage))
        if (payload.new.sender_id === user.id) return
        // 세지 않을 메시지인지 (가입한 방이 아니거나 지금 보고 있음)
        const skip = () => {
          if (isStale(user.id)) return true
          const { isChatOpen, activeChat, joinedRooms } = useStore.getState()
          // 라운지는 친구 탭에서도 열린다 → 탭이 아니라 열린 대화로 판정
          return !joinedRooms.some((r) => r.id === payload.new.room_id) || (isChatOpen && activeChat?.id === payload.new.room_id)
        }
        if (skip()) return
        // 익명 라운지는 보낸 사람 칸이 비어 있어, 다른 기기에서 보낸 내 메시지인지 닉네임 번호로 가린다 (C10)
        if (payload.new.is_anonymous && (await isOwnAnonymousMessage(queryClient, user.id, payload.new))) return
        if (!skip()) incrementUnread('room', payload.new.room_id)
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'direct_messages', filter: `room_id=${inMyRooms}` }, (payload) => {
        if (!isStale(user.id) && payload.new.deleted_at) useStore.getState().markPreviewDeleted(payload.new.id)
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'chat_rooms', filter: `id=${inMyRooms}` }, () => fetchJoinedRooms(user.id))
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [user, roomIdsKey, queryClient])
}
