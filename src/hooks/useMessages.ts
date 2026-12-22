import { useState, useEffect, useMemo } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { supabase } from "@/lib/supabase"
import { toast } from "sonner"
import { userErrorMessage } from "@/utils/errorMessage"
import { useStore } from "@/store/useStore"
import { useInfiniteMessages } from "./useInfiniteMessages"
import { useMessageDeletion } from "./useMessageDeletion"
import type { ChatInfo, DMMessage } from "@/types/message"
import type { User } from "@supabase/supabase-js"

export function useMessages(chat: ChatInfo, user: User | null) {
  const queryClient = useQueryClient()
  // 실시간으로 들어오는 메시지를 담는 버퍼 (캐시와 별개로 관리)
  const [realtimeBuffer, setRealtimeBuffer] = useState<DMMessage[]>([])
  const { markDeleted, withDeleted, deleteMessage } = useMessageDeletion()
  // 실시간 연결이 끊김 (supabase-js가 알아서 다시 붙는다). 대화를 바꾸면 화면(DirectMessageView)이 새로 그려져 초기화
  const [isReconnecting, setIsReconnecting] = useState(false)

  // 1. 기존 메시지 데이터 로드
  const {
    data,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isLoading,
    membershipData
  } = useInfiniteMessages(chat, user?.id) as any

  // 2. [핵심] 히스토리와 실시간 메시지를 하나로 합치고 정렬
  const messages = useMemo(() => {
    // React Query에서 가져온 과거 데이터
    const history = data?.pages.flatMap((page: any) => page.messages) || []
    
    // 과거 데이터 + 실시간 버퍼 합치기
    const combined = [...history, ...realtimeBuffer]
    
    // 중복 제거 (DB에서 새로 불러온 데이터와 버퍼의 데이터가 겹칠 수 있음)
    const uniqueMap = new Map()
    combined.forEach(m => uniqueMap.set(m.id, m))
    
    // 전체를 시간순으로 정렬 (오래된 것 -> 최신 것)
    return Array.from(uniqueMap.values()).map(withDeleted).sort(
      (a: any, b: any) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
    )
  }, [data, realtimeBuffer, withDeleted])

  // 3. 실시간 구독
  const joinedAt = membershipData?.joinedAt
  useEffect(() => {
    if (!user || !joinedAt) return
    let closed = false

    const tableName = 'direct_messages' // 모든 채팅(DM, Group, Open)을 direct_messages 테이블로 통합
    // 필터 제거: RLS 정책과 충돌 방지를 위해 모든 이벤트를 수신하고 내부에서 거름
    const filterConfig = undefined 


    const channel = supabase
      .channel(`chat:${chat.id}:${Date.now()}`) // 매번 새로운 고유 채널 생성
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: tableName,
        filter: filterConfig
      }, async (payload) => {
        const newMessage = payload.new as DMMessage
        const senderId = newMessage.sender_id || newMessage.user_id

        // 1. 방 ID 체크: DM 화면은 room_id 없는 행만, 방 화면은 이 방 행만 (DM이 방에 섞이지 않게)
        if ((newMessage.room_id ?? null) !== (chat.type === 'dm' ? null : chat.id)) return

        // 2. DM 보안 필터링
        if (chat.type === 'dm') {
          const isMyDM = (newMessage.sender_id === user.id && newMessage.receiver_id === chat.id) ||
                         (newMessage.sender_id === chat.id && newMessage.receiver_id === user.id);
          if (!isMyDM) return;
        }


        // 익명(라운지) 메시지는 실명 프로필을 붙이지 않는다 — 아바타/국가코드로 익명성이 깨짐
        if (!newMessage.sender && !newMessage.is_anonymous) {
          const { data: p } = await supabase.from('profiles').select('username, avatar_url, country_code').eq('id', senderId!).single()
          if (p) newMessage.sender = p
        }

        // 실시간 버퍼 업데이트
        setRealtimeBuffer(prev => {
            if (prev.some(msg => msg.id === newMessage.id)) return prev
            return [...prev, newMessage]
        })
        
        if (senderId !== user.id) {
          useStore.getState().resetUnread(chat.type === 'dm' ? 'dm' : 'room', chat.id)
        }
        
      })
      // 메시지 UPDATE는 삭제(delete_own_message)뿐. 다른 방 메시지 id는 이 목록에 없어 표시에 영향 없음
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: tableName }, (payload) => {
        if (payload.new.deleted_at) markDeleted(payload.new.id, payload.new.deleted_at)
      })
      .subscribe((status) => {
        if (closed) return
        if (status !== 'SUBSCRIBED') {
          setIsReconnecting(true) // CHANNEL_ERROR · TIMED_OUT · CLOSED
          return
        }
        setIsReconnecting(false)
        // 처음 붙을 때(닫혀 있던 동안)와 다시 붙을 때(끊긴 동안) 놓친 메시지를 다시 받는다 (RT-01)
        queryClient.invalidateQueries({ queryKey: ["messages", chat.type, chat.id] })
        if (chat.type === 'open') queryClient.invalidateQueries({ queryKey: ["ownAnonMessages", chat.id] })
      })

    return () => {
      closed = true
      supabase.removeChannel(channel)
    }
  }, [user, chat.id, chat.type, joinedAt, markDeleted, queryClient]) // 가입 정보가 바뀌면(방장 권한 획득 등) 재구독 하는 것이 안전함

  // 익명 라운지 메시지는 sender_id가 비어 있으므로, 내가 쓴 메시지 id는 본인만 읽을 수 있는 테이블에서 가져온다
  const { data: ownMessageIds } = useQuery({
    queryKey: ["ownAnonMessages", chat.id, user?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('anonymous_message_senders')
        .select('message_id')
        .eq('room_id', chat.id)
      if (error) throw error
      return new Set((data || []).map(r => r.message_id as string))
    },
    enabled: chat.type === 'open' && !!user,
  })

  // 방을 바꿀 때마다 실시간 버퍼 초기화
  useEffect(() => {
    setRealtimeBuffer([])
  }, [chat.id])

  // 메시지 전송 로직
  const handleSendMessage = async (content: string, anonNickname: string) => {
    if (!user || !content.trim()) return

    // MessageItem이 '[SYSTEM]' 접두 메시지를 시스템 공지로 렌더링하므로 위장 입력 차단
    if (content.trimStart().startsWith('[SYSTEM]')) {
      toast.error("사용할 수 없는 메시지 형식입니다.")
      return
    }

    try {
      const insertData: any = {
        sender_id: user.id,
        content,
        is_anonymous: chat.type === 'open',
        nickname: chat.type === 'open' ? anonNickname : null
      }
      
      if (chat.type === 'dm') {
        insertData.receiver_id = chat.id
      } else {
        insertData.room_id = chat.id
      }
      
      const { error } = await supabase.from('direct_messages').insert(insertData)
      if (error) throw error
      
      
      // [핵심] 전송 직후 캐시 강제 무효화 -> 내가 보낸 메시지 즉시 로드
      await queryClient.invalidateQueries({ queryKey: ["messages", chat.type, chat.id] })
      if (chat.type === 'open') queryClient.invalidateQueries({ queryKey: ["ownAnonMessages", chat.id] })
      
    } catch (err: any) {
      console.error(`[Chat-Flow] Send Failed:`, err);
      toast.error(`전송 실패: ${userErrorMessage(err)}`)
    }
  }

  const handleLeaveChat = async (onBack: () => void) => {
    if (!chat.id || !user) return

    try {
      const { error: deleteError, count } = await supabase
        .from('room_members')
        .delete({ count: 'exact' })
        .eq('room_id', chat.id)
        .eq('user_id', user.id)

      if (deleteError) throw deleteError
      // RLS에 막히면 오류 없이 0행 (다른 멤버가 있는 방장)
      if (count === 0) {
        toast.error("방장을 넘긴 뒤 나갈 수 있어요")
        return
      }

      toast.success(chat.type === 'open' ? "라운지에서 퇴장했습니다." : "그룹에서 퇴장했습니다.")
      // 나간 방의 안 읽음이 하단·헤더 합계에 남지 않게 (다시 열 수 없으니 여기서 지움)
      useStore.getState().resetUnread('room', chat.id)
      useStore.getState().fetchJoinedRooms(user.id)
      onBack()
    } catch (err: any) {
      toast.error("나가지 못했어요: " + userErrorMessage(err))
    }
  }

  return {
    messages,
    ownMessageIds,
    isReconnecting,
    loading: isLoading,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    handleSendMessage,
    handleDeleteMessage: deleteMessage,
    handleLeaveChat
  }
}
