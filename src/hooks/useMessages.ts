import { useState, useEffect, useMemo, useRef, useCallback } from "react"
import { useQuery, useQueryClient, type InfiniteData } from "@tanstack/react-query"
import { supabase } from "@/lib/supabase"
import { toast } from "sonner"
import { userErrorMessage } from "@/utils/errorMessage"
import { useStore, previewOf } from "@/store/useStore"
import { getT } from "@/store/useLocale"
import { useInfiniteMessages } from "./useInfiniteMessages"
import { useMessageDeletion } from "./useMessageDeletion"
import { fetchSenderProfile, isOwnAnonymousMessage } from "./messageSenders"
import { capRealtime, keptAfterCut, firstPageOnly, type RealtimeList } from "./chatBuffer"
import type { ChatInfo, DMMessage } from "@/types/message"
import type { User } from "@supabase/supabase-js"

// 정리 직후 같은 대화를 다시 열어도(StrictMode 포함) 채널 이름이 겹치지 않게 (RT-04)
let channelSeq = 0
let pendingSeq = 0

// 보내는 중인 내 메시지는 기기 시계와 상관없이 맨 아래, 나머지는 서버 시각순
const chatOrder = (a: DMMessage, b: DMMessage) =>
  Number(!!a.pending) - Number(!!b.pending) || new Date(a.created_at).getTime() - new Date(b.created_at).getTime()

export function useMessages(chat: ChatInfo, user: User | null) {
  const queryClient = useQueryClient()
  // 실시간으로 들어오는 메시지를 담는 버퍼 (캐시와 별개로 관리)
  // 최근 MAX_REALTIME개만 (넘치면 잘린 지점 전 기록은 숨김)
  const [realtime, setRealtime] = useState<RealtimeList<DMMessage>>({ list: [], cutMs: null })
  const setRealtimeBuffer = useCallback(
    (update: (list: DMMessage[]) => DMMessage[]) => setRealtime(s => capRealtime(s, update(s.list))),
    []
  )
  const { markDeleted, withDeleted, deleteMessage } = useMessageDeletion()
  // 실시간 연결이 끊김 (supabase-js가 알아서 다시 붙는다). 대화를 바꾸면 화면(DirectMessageView)이 새로 그려져 초기화
  const [isReconnecting, setIsReconnecting] = useState(false)
  // 이 화면에서 내 것으로 확인된 익명 메시지 id (보낸 것·다른 기기에서 보낸 것) — 저장된 행은 보낸 사람 칸이 비어 있다 (C10, 기록 쪽은 ownAnonMessages)
  const [ownAnonIds, setOwnAnonIds] = useState<ReadonlySet<string>>(() => new Set())
  const addOwnAnon = useCallback((id: string) => setOwnAnonIds(prev => (prev.has(id) ? prev : new Set(prev).add(id))), [])
  // 저장 응답을 기다리는 내 메시지 수, 그동안 실시간으로 먼저 온 내 메시지 (응답 뒤 id로 걸러 낸다)
  const pendingSendsRef = useRef(0)
  const heldRef = useRef<DMMessage[]>([])

  const addToBuffer = useCallback((list: DMMessage[]) => {
    setRealtimeBuffer(prev => {
      const ids = new Set(prev.map(m => m.id))
      const fresh = list.filter(m => !ids.has(m.id))
      return fresh.length ? [...prev, ...fresh] : prev
    })
  }, [setRealtimeBuffer])

  // 1. 기존 메시지 데이터 로드
  const {
    data,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
    isLoading,
    loadError,
    reload,
    membershipData
  } = useInfiniteMessages(chat, user?.id)

  // 2. 기록(내림차순 페이지) + 실시간 버퍼 병합, 중복 제거 후 정렬
  const messages = useMemo(() => {
    const byId = new Map<string, DMMessage>()
    for (const page of data?.pages ?? []) for (const m of page.messages) if (keptAfterCut(realtime.cutMs, m)) byId.set(m.id, m)
    for (const m of realtime.list) {
      const fromHistory = byId.get(m.id)
      // 기록에 이미 있으면 기록 것을 쓰되, 내가 보낸 메시지의 key(임시 id)는 유지 (다시 마운트 방지)
      byId.set(m.id, fromHistory ? (m.clientKey ? { ...fromHistory, clientKey: m.clientKey } : fromHistory) : m)
    }
    return Array.from(byId.values()).map(withDeleted).sort(chatOrder)
  }, [data, realtime, withDeleted])

  // 3. 실시간 구독 — 서버 필터로 이 대화 것만 받는다 (RT-02, 예전엔 전 세계 direct_messages를 받아 앱에서 거름)
  //    DM: 상대가 보낸 것 + 내가(어느 기기에서든) 상대에게 보낸 것 / 방: 이 방 것. RLS는 그대로 적용됨
  const joinedAt = membershipData?.joinedAt
  useEffect(() => {
    if (!user || !joinedAt) return
    let closed = false
    const isDm = chat.type === 'dm'
    const filters = isDm ? [`sender_id=eq.${chat.id}`, `receiver_id=eq.${chat.id}`] : [`room_id=eq.${chat.id}`]

    const onInsert = async (row: Record<string, unknown>) => {
      const newMessage = row as unknown as DMMessage
      const senderId = newMessage.sender_id || newMessage.user_id

      // 1. 방 ID 체크: DM 화면은 room_id 없는 행만, 방 화면은 이 방 행만 (DM이 방에 섞이지 않게)
      if ((newMessage.room_id ?? null) !== (isDm ? null : chat.id)) return

      // 2. DM 보안 필터링
      if (isDm) {
        const isMyDM = (newMessage.sender_id === user.id && newMessage.receiver_id === chat.id) ||
                       (newMessage.sender_id === chat.id && newMessage.receiver_id === user.id)
        if (!isMyDM) return
      }
      // 목록 미리보기: 다른 기기에서 보낸 내 1:1은 전역 구독(나에게 온 것만)에 안 와서 여기서 (D-03)
      useStore.getState().setChatPreview(isDm ? 'dm' : 'room', chat.id, previewOf(newMessage))

      // 익명(라운지) 메시지는 실명 프로필을 붙이지 않는다 — 아바타/국가코드로 익명성이 깨짐
      let mine = senderId === user.id
      if (newMessage.is_anonymous) {
        // 익명은 보낸 사람 칸이 비어 있어 닉네임 번호로 가린다 — 다른 기기에서 보낸 내 메시지도 내 것으로 (C10)
        mine = await isOwnAnonymousMessage(queryClient, user.id, newMessage)
      } else if (!newMessage.sender && senderId) {
        // 보낸 사람 프로필은 사람마다 캐시 (메시지마다 조회하지 않음, RT-03)
        const p = await fetchSenderProfile(queryClient, senderId)
        if (p) newMessage.sender = p
      }
      if (closed) return
      if (mine && newMessage.is_anonymous) addOwnAnon(newMessage.id)

      // 보내는 중이면 내 메시지는 저장 응답(실제 id)이 올 때까지 잡아 둔다 — 임시 메시지와 두 번 보이지 않게
      if (pendingSendsRef.current > 0 && mine) {
        heldRef.current.push(newMessage)
        return
      }
      addToBuffer([newMessage])

      if (!mine) {
        useStore.getState().resetUnread(isDm ? 'dm' : 'room', chat.id)
      }
    }

    const channel = supabase.channel(`chat:${chat.type}:${chat.id}:${++channelSeq}`)
    for (const filter of filters) {
      channel
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'direct_messages', filter }, (payload) => onInsert(payload.new))
        // 메시지 UPDATE는 삭제(delete_own_message)뿐
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'direct_messages', filter }, (payload) => {
          if (payload.new.deleted_at) markDeleted(payload.new.id, payload.new.deleted_at)
        })
    }
    channel
      .subscribe((status) => {
        if (closed) return
        if (status !== 'SUBSCRIBED') {
          setIsReconnecting(true) // CHANNEL_ERROR · TIMED_OUT · CLOSED
          return
        }
        setIsReconnecting(false)
        // 처음 붙을 때(닫혀 있던 동안)와 다시 붙을 때(끊긴 동안) 놓친 메시지를 다시 받는다 (RT-01)
        queryClient.invalidateQueries({ queryKey: ["messages", chat.type, chat.id, user.id] })
        if (chat.type === 'open') queryClient.invalidateQueries({ queryKey: ["ownAnonMessages", chat.id, user.id] })
      })

    return () => {
      closed = true
      supabase.removeChannel(channel)
      queryClient.setQueriesData<InfiniteData<{ messages: DMMessage[] }>>({ queryKey: ["messages", chat.type, chat.id, user.id] }, firstPageOnly)
    }
  }, [user, chat.id, chat.type, joinedAt, markDeleted, queryClient, addToBuffer, addOwnAnon]) // 가입 정보가 바뀌면(방장 권한 획득 등) 재구독 하는 것이 안전함

  // 익명 라운지 메시지는 sender_id가 비어 있으므로, 내가 쓴 메시지 id는 본인만 읽을 수 있는 테이블에서 가져온다
  const { data: ownAnonHistory } = useQuery({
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
  const ownMessageIds = useMemo(() => new Set([...(ownAnonHistory ?? []), ...ownAnonIds]), [ownAnonHistory, ownAnonIds])

  // 방을 바꿀 때마다 실시간 버퍼 초기화
  useEffect(() => {
    setRealtime({ list: [], cutMs: null })
  }, [chat.id])

  // 메시지 전송 로직. 저장됐는지 돌려줌 (실패하면 입력칸이 쓰던 글을 되돌림, BUG-01)
  const handleSendMessage = async (content: string): Promise<boolean> => {
    if (!user || !content.trim()) return false

    // MessageItem이 '[SYSTEM]' 접두 메시지를 시스템 공지로 렌더링하므로 위장 입력 차단
    if (content.trimStart().startsWith('[SYSTEM]')) {
      toast.error(getT().chat.invalidFormat)
      return false
    }

    const isLounge = chat.type === 'open'
    const row = {
      sender_id: user.id,
      content,
      is_anonymous: isLounge,
      ...(chat.type === 'dm' ? { receiver_id: chat.id } : { room_id: chat.id }),
    }
    // 저장을 기다리지 않고 바로 보이고, 저장 결과(실제 id·서버 시각)로 바뀐다 — 보낼 때마다 대화 전체를 다시 받지 않음 (PERF-09)
    const tempId = `pending-${++pendingSeq}`
    // 익명 닉네임은 서버가 붙인다 (내 메시지는 이름을 그리지 않아 저장 전 임시 행에는 없음)
    setRealtimeBuffer(prev => [...prev, { ...row, id: tempId, clientKey: tempId, pending: true, created_at: new Date().toISOString() }])
    pendingSendsRef.current++

    try {
      const { data: inserted, error } = await supabase.from('direct_messages').insert(row).select().single()
      if (error) throw error
      const saved = inserted as DMMessage
      if (saved.is_anonymous) addOwnAnon(saved.id)
      useStore.getState().setChatPreview(chat.type === 'dm' ? 'dm' : 'room', chat.id, previewOf(saved))
      // 실시간으로 먼저 와 있던 같은 메시지는 빼고 임시 메시지 자리에 넣는다 (key는 임시 id 그대로)
      setRealtimeBuffer(prev => prev.filter(m => m.id !== saved.id).map(m => m.id === tempId ? { ...saved, clientKey: tempId } : m))
      return true
    } catch (err) {
      setRealtimeBuffer(prev => prev.filter(m => m.id !== tempId))
      console.error(`[Chat-Flow] Send Failed:`, err)
      // 1:1 권한 오류는 친구가 아닌 사이 (끊었거나 차단, 어느 쪽인지는 알 수 없음)
      const notFriend = chat.type === 'dm' && (err as { code?: unknown } | null)?.code === '42501'
      toast.error(notFriend ? getT().chat.friendsOnly : getT().chat.sendFailed(userErrorMessage(err)))
      return false
    } finally {
      pendingSendsRef.current--
      // 잡아 둔 내 메시지 풀기 (이 기기에서 보낸 것은 id가 같아 걸러지고, 다른 기기에서 보낸 것만 남음)
      if (pendingSendsRef.current === 0 && heldRef.current.length > 0) {
        const held = heldRef.current
        heldRef.current = []
        addToBuffer(held)
      }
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
        toast.error(getT().chat.transferBeforeLeave)
        return
      }

      toast.success(chat.type === 'open' ? getT().chat.leftLounge : getT().chat.leftGroup)
      // 나간 방의 안 읽음이 하단·헤더 합계에 남지 않게 (다시 열 수 없으니 여기서 지움)
      useStore.getState().resetUnread('room', chat.id)
      useStore.getState().fetchJoinedRooms(user.id)
      onBack()
    } catch (err) {
      toast.error(getT().chat.leaveFailed(userErrorMessage(err)))
    }
  }

  return {
    messages,
    ownMessageIds,
    isReconnecting,
    loading: isLoading,
    loadError,
    reload,
    fetchNextPage,
    // 실시간이 넘쳐 옛 기록을 숨겼으면 위로 더 불러오지 않는다 (다시 열면 처음부터)
    hasNextPage: hasNextPage && realtime.cutMs === null,
    isFetchingNextPage,
    loadOlderFailed: isFetchNextPageError,
    handleSendMessage,
    handleDeleteMessage: deleteMessage,
    handleLeaveChat
  }
}
