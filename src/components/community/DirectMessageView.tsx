import { useState, useEffect, useLayoutEffect, useRef } from "react"
import { useAuth } from "@/store/useAuth"
import { useStore } from "@/store/useStore"
import { useInView } from "react-intersection-observer"
import ConfirmModal from "@/components/ui/ConfirmModal"
import { useAnonymousNickname } from "@/hooks/useAnonymousNickname"
import { useScrollBehavior } from "@/hooks/useScrollBehavior"
import { useMessages } from "@/hooks/useMessages"
import ChatHeader from "./ChatHeader"
import MessageList from "./MessageList"
import MessageInput from "./MessageInput"
import CreateChatModal from "./CreateChatModal"
import InviteFriendsModal from "./InviteFriendsModal"
import RoomPreviewModal from "./RoomPreviewModal"
import TransferOwnerModal from "./TransferOwnerModal"
import { toast } from "sonner"
import { userErrorMessage } from "@/utils/errorMessage"
import { useFriends } from "@/hooks/useFriends"
import { supabase } from "@/lib/supabase"
import type { ChatRoom } from "@/types/friend"
import type { ChatInfo } from "@/types/message"

interface DirectMessageViewProps {
  chat: ChatInfo
  onBack: () => void
}

export default function DirectMessageView({ chat, onBack }: DirectMessageViewProps) {
  const { user, profile } = useAuth()
  const [isLeaveModalOpen, setIsLeaveModalOpen] = useState(false)
  const [isEditModalOpen, setIsEditModalOpen] = useState(false)
  const [isInviteModalOpen, setIsInviteModalOpen] = useState(false)
  const [isPreviewOpen, setIsPreviewOpen] = useState(false) // 정보 모달용
  const [isTransferOpen, setIsTransferOpen] = useState(false)
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false)
  const [roomData, setRoomData] = useState<ChatRoom | null>(null)
  const [memberIds, setMemberIds] = useState<string[]>([])
  // 라운지는 다른 참여자의 멤버십 행이 안 보여서(방장 추정 방지) 인원은 서버가 센다. 못 받으면 보이는 멤버 수
  const [serverMemberCount, setServerMemberCount] = useState<number | null>(null)
  // 헤더 이름은 실시간 갱신되는 내 방 목록에서 읽는다 (목록과 같은 규칙: 나에게만 보이는 이름 우선). DM이거나 목록에 아직 없으면 열 때 받은 이름
  const joinedRoom = useStore((s) => chat.type === 'dm' ? undefined : s.joinedRooms.find((r) => r.id === chat.id))
  const displayName = joinedRoom ? joinedRoom.custom_name || joinedRoom.name : chat.name
  // 초대는 수락된 친구만 (요청 중인 사람이 섞이면 묶음 insert 전체가 RLS로 실패)
  const { acceptedFriends } = useFriends(user, profile)
  const previousScrollHeightRef = useRef<number>(0)
  const previousScrollTopRef = useRef<number>(0)

  // 방 정보 및 멤버 목록 가져오기
  const fetchRoomInfo = async () => {
    if (chat.type === 'dm') return

    const { data: room } = await supabase
      .from('chat_rooms')
      .select('id, name, description, is_open, is_anonymous, tags')
      .eq('id', chat.id)
      .single()

    if (room) setRoomData(room)

    const [{ data: members }, { data: count }] = await Promise.all([
      supabase.from('room_members').select('user_id').eq('room_id', chat.id),
      supabase.rpc('room_member_count', { rid: chat.id }),
    ])
    if (members) setMemberIds(members.map(m => m.user_id))
    setServerMemberCount(typeof count === 'number' ? count : null)
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 방 정보 비동기 fetch (채팅 변경 시 setState는 await 이후)
    fetchRoomInfo()
  }, [chat.id, chat.type])

  // 익명 닉네임 관리
  const anonNickname = useAnonymousNickname(chat.id, chat.type)

  const { messages, ownMessageIds, loading, fetchNextPage, hasNextPage, isFetchingNextPage, handleSendMessage, handleDeleteMessage, handleLeaveChat } = useMessages(chat, user)

  // 스크롤 동작 관리 (새 메시지 수신 시 스크롤/알림도 messages 변화 감지로 처리)
  const scrollControl = useScrollBehavior(messages, user?.id)

  const { ref: sentinelRef, inView } = useInView({ threshold: 0 })

  useEffect(() => {
    if (inView && hasNextPage && !isFetchingNextPage) {
      const scrollEl = scrollControl.scrollRef.current
      if (scrollEl) {
        previousScrollHeightRef.current = scrollEl.scrollHeight
        previousScrollTopRef.current = scrollEl.scrollTop
      }
      fetchNextPage()
    }
  }, [inView, hasNextPage, isFetchingNextPage, fetchNextPage, scrollControl.scrollRef])

  const isInitialLoadDoneRef = useRef(false)

  useEffect(() => {
    isInitialLoadDoneRef.current = false
  }, [chat.id])

  useLayoutEffect(() => {
    if (!isFetchingNextPage && previousScrollHeightRef.current > 0) {
      scrollControl.restoreScroll(previousScrollHeightRef.current, previousScrollTopRef.current)
      previousScrollHeightRef.current = 0
      previousScrollTopRef.current = 0
    }
  }, [isFetchingNextPage, messages.length, scrollControl])

  useEffect(() => {
    if (!loading && messages.length > 0 && !isInitialLoadDoneRef.current) {
      scrollControl.scrollToBottomInstant()
      isInitialLoadDoneRef.current = true
    }
  }, [loading, messages.length, scrollControl])

  const isThemeAmber = chat.type === 'open'

  // 방장 = 실시간 갱신되는 내 방 목록 기준 (넘겨받으면 바로 메뉴가 보이게). chat_rooms.created_by는 못 읽어 목록이 서버(my_room_owners)에서 받아 둠
  const isOwner = !!user && joinedRoom?.created_by === user.id
  const otherMemberIds = memberIds.filter((id) => id !== user?.id)
  const memberCount = serverMemberCount ?? memberIds.length
  // 혼자 남은 방장은 넘길 사람이 없으니 "나가기" 자리에 "방 삭제"
  const isAloneOwner = isOwner && memberCount <= 1

  // 수정 모달 열기 전에 최신 데이터 가져오기
  const handleEditClick = async () => {
    await fetchRoomInfo()
    setIsEditModalOpen(true)
  }

  // 다른 멤버가 있는 방장은 서버가 나가기를 막는다 (방장을 넘긴 뒤 나감)
  const handleLeaveClick = () => {
    if (isOwner) toast.info("방장을 넘긴 뒤 나갈 수 있어요")
    else setIsLeaveModalOpen(true)
  }

  // 확인창의 멤버 수·넘길 멤버가 최신이도록 열기 전에 다시 받음
  const handleTransferClick = async () => {
    await fetchRoomInfo()
    setIsTransferOpen(true)
  }
  const handleDeleteClick = async () => {
    await fetchRoomInfo()
    setIsDeleteModalOpen(true)
  }

  // 방에서 빠진 뒤: 안 읽음 지우고 내 방 목록 갱신, 화면 닫기
  const closeRoom = () => {
    if (!user) return
    useStore.getState().resetUnread('room', chat.id)
    useStore.getState().fetchJoinedRooms(user.id)
    onBack()
  }

  // 라운지: 가장 오래 있던 참여자에게 넘기고 나가기 (누구인지는 서버만 앎)
  const handleLoungeTransfer = async () => {
    const { error } = await supabase.rpc('transfer_room_owner', { p_room_id: chat.id })
    if (error) {
      toast.error(`방장을 넘기지 못했어요: ${userErrorMessage(error)}`)
      return
    }
    toast.success("방장을 넘기고 라운지에서 나왔어요")
    closeRoom()
  }

  const handleDeleteRoom = async () => {
    const { error } = await supabase.rpc('delete_room', { p_room_id: chat.id })
    if (error) {
      toast.error(`삭제하지 못했어요: ${userErrorMessage(error)}`)
      return
    }
    toast.success(`'${displayName}' ${chat.type === 'open' ? '라운지를' : '방을'} 삭제했어요`)
    closeRoom()
  }

  return (
    <div className={`flex-1 flex flex-col overflow-hidden ${isThemeAmber ? 'bg-amber-950/20' : 'bg-slate-900/50'}`}>
      <ChatHeader
        chat={{ ...chat, name: displayName }}
        anonNickname={anonNickname}
        onBack={onBack}
        onLeave={chat.type !== 'dm' && !isAloneOwner ? handleLeaveClick : undefined}
        onEdit={isOwner ? handleEditClick : undefined}
        onInvite={chat.type === 'group' ? () => setIsInviteModalOpen(true) : undefined}
        onInfo={chat.type !== 'dm' ? () => setIsPreviewOpen(true) : undefined}
        onTransfer={isOwner && !isAloneOwner ? handleTransferClick : undefined}
        onDelete={isOwner ? handleDeleteClick : undefined}
      />

      <MessageList
        messages={messages}
        ownMessageIds={ownMessageIds}
        loading={loading}
        userId={user?.id}
        isThemeAmber={isThemeAmber}
        scrollRef={scrollControl.scrollRef}
        showNewMessageAlert={scrollControl.showNewMessageAlert}
        onScroll={scrollControl.handleScroll}
        onScrollToBottom={scrollControl.scrollToBottom}
        onDismissAlert={() => scrollControl.setShowNewMessageAlert(false)}
        sentinelRef={sentinelRef}
        isFetchingNextPage={isFetchingNextPage}
        onDeleteMessage={handleDeleteMessage}
      />

      <MessageInput
        chat={chat}
        anonNickname={anonNickname}
        onSend={(content) => handleSendMessage(content, anonNickname)}
      />

      <ConfirmModal
        isOpen={isLeaveModalOpen}
        title={chat.type === 'open' ? "Exit Lounge" : "Leave Group Chat"}
        message={
          chat.type === 'open' 
            ? "이 오픈채팅방 목록에서 나가시겠습니까? 다시 입장하기 전까지 알림을 받을 수 없습니다."
            : "정말 이 채팅방을 나가시겠습니까? 대화 내용은 더 이상 볼 수 없습니다."
        }
        confirmText="나가기"
        cancelText="취소"
        onConfirm={() => handleLeaveChat(onBack)}
        onClose={() => setIsLeaveModalOpen(false)}
      />

      <ConfirmModal
        isOpen={isDeleteModalOpen}
        title={chat.type === 'open' ? "라운지 삭제" : "방 삭제"}
        message={
          chat.type === 'open'
            ? `'${displayName}' 라운지를 삭제할까요? 참여자 ${memberCount}명의 익명 대화가 모두 삭제되고 라운지 목록에서도 사라져요. 되돌릴 수 없어요.`
            : `'${displayName}' 방을 삭제할까요? 멤버 ${memberCount}명 모두에게서 방이 사라지고, 지금까지 주고받은 메시지가 모두 삭제돼요. 삭제하면 되돌릴 수 없어요.`
        }
        confirmText="삭제하기"
        cancelText="취소"
        onConfirm={handleDeleteRoom}
        onClose={() => setIsDeleteModalOpen(false)}
      />

      <ConfirmModal
        isOpen={isTransferOpen && chat.type === 'open'}
        title="방장 넘기고 나가기"
        message="가장 오래 있던 참여자에게 방장을 넘기고 라운지에서 나갈까요? 익명 라운지라 누구에게 넘어가는지는 보이지 않아요."
        confirmText="넘기고 나가기"
        cancelText="취소"
        variant="info"
        onConfirm={handleLoungeTransfer}
        onClose={() => setIsTransferOpen(false)}
      />

      <TransferOwnerModal
        isOpen={isTransferOpen && chat.type === 'group'}
        onClose={() => setIsTransferOpen(false)}
        roomId={chat.id}
        memberIds={otherMemberIds}
        onTransferred={() => {
          if (user) useStore.getState().fetchJoinedRooms(user.id)
          fetchRoomInfo()
        }}
      />

      <CreateChatModal
        isOpen={isEditModalOpen}
        onClose={() => setIsEditModalOpen(false)}
        user={user}
        initialData={roomData}
        onSuccess={async () => {
          if (user) useStore.getState().fetchJoinedRooms(user.id)
          setIsEditModalOpen(false)
          await fetchRoomInfo()
        }}
      />

      <InviteFriendsModal
        isOpen={isInviteModalOpen}
        onClose={() => setIsInviteModalOpen(false)}
        roomId={chat.id}
        currentMemberIds={memberIds}
        friends={acceptedFriends}
        onSuccess={fetchRoomInfo}
      />

      <RoomPreviewModal
        isOpen={isPreviewOpen}
        onClose={() => setIsPreviewOpen(false)}
        room={roomData}
        onJoin={() => setIsPreviewOpen(false)} // 이미 들어와 있으므로 그냥 닫기
      />
    </div>
  )
}
