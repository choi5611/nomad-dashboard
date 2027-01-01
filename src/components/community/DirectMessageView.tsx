import { useState, useEffect, useCallback } from "react"
import { useShallow } from "zustand/react/shallow"
import { useAuth } from "@/store/useAuth"
import { useStore } from "@/store/useStore"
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
import { useRoomInfo } from "@/hooks/useRoomInfo"
import { useBlocks } from "@/hooks/useBlocks"
import { useHiddenNicknames } from "@/hooks/useHiddenNicknames"
import { supabase } from "@/lib/supabase"
import { useT } from "@/store/useLocale"
import type { ChatInfo, DMMessage } from "@/types/message"

interface DirectMessageViewProps {
  chat: ChatInfo
  onBack: () => void
}

export default function DirectMessageView({ chat, onBack }: DirectMessageViewProps) {
  const t = useT()
  const { user, profile } = useAuth(useShallow((s) => ({ user: s.user, profile: s.profile })))
  const [isLeaveModalOpen, setIsLeaveModalOpen] = useState(false)
  const [isEditModalOpen, setIsEditModalOpen] = useState(false)
  const [isInviteModalOpen, setIsInviteModalOpen] = useState(false)
  const [isPreviewOpen, setIsPreviewOpen] = useState(false) // 정보 모달용
  const [isTransferOpen, setIsTransferOpen] = useState(false)
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false)
  // 헤더 이름은 실시간 갱신되는 내 방 목록에서 읽는다 (목록과 같은 규칙: 나에게만 보이는 이름 우선). DM이거나 목록에 아직 없으면 열 때 받은 이름
  const joinedRoom = useStore((s) => chat.type === 'dm' ? undefined : s.joinedRooms.find((r) => r.id === chat.id))
  const displayName = joinedRoom ? joinedRoom.custom_name || joinedRoom.name : chat.name
  // 초대는 수락된 친구만 (요청 중인 사람이 섞이면 묶음 insert 전체가 RLS로 실패)
  const { acceptedFriends, loading: friendsLoading, isError: friendsError } = useFriends(user, profile)
  // 1:1은 친구에게만 보낼 수 있다 (서버도 막음). 친구를 끊었거나 차단한 사이면 지난 대화만 읽기 — 친구 목록을 받은 뒤에만 판단
  const isReadOnly = chat.type === 'dm' && !friendsLoading && !friendsError && !acceptedFriends.some((f) => f.id === chat.id)
  const { blockedIds } = useBlocks()
  const { hidden: hiddenNicknames, toggle: toggleNickname } = useHiddenNicknames(chat.id)
  const handleToggleNickname = useCallback((nickname: string) => {
    if (!hiddenNicknames.has(nickname)) toast.info(t.chat.nicknameHidden)
    toggleNickname(nickname)
  }, [hiddenNicknames, toggleNickname, t])

  // 방장 = 실시간 갱신되는 내 방 목록 기준 (넘겨받으면 바로 메뉴가 보이게). chat_rooms.created_by는 못 읽어 목록이 서버(my_room_owners)에서 받아 둠
  const isOwner = !!user && joinedRoom?.created_by === user.id
  const roomInfo = useRoomInfo(chat, user?.id, isOwner)
  const refetchRoomInfo = roomInfo.refetch
  const roomData = roomInfo.data?.room ?? null
  const memberIds = roomInfo.data?.memberIds ?? []

  // 익명 닉네임 관리
  const anonNickname = useAnonymousNickname(chat.id, chat.type, user?.id)

  const { messages, ownMessageIds, isReconnecting, loading, loadError, reload, fetchNextPage, hasNextPage, isFetchingNextPage, loadOlderFailed, handleSendMessage, handleDeleteMessage, handleLeaveChat } = useMessages(chat, user)
  const isOwnMessage = (m: DMMessage) => (!!user && (m.sender_id || m.user_id) === user.id) || ownMessageIds.has(m.id)

  // 스크롤·옛 메시지 불러오기 (대화가 바뀌면 ChatSidebar가 key로 새로 그린다)
  const scrollControl = useScrollBehavior({
    messages,
    isOwn: isOwnMessage,
    loading,
    hasNextPage,
    isFetchingNextPage,
    loadOlderFailed,
    fetchNextPage,
  })

  const isThemeAmber = chat.type === 'open'

  const otherMemberIds = memberIds.filter((id) => id !== user?.id)
  const memberCount = roomInfo.data?.memberCount
  // 혼자 남은 방장은 넘길 사람이 없으니 "나가기" 자리에 "방 삭제" (인원을 받기 전엔 혼자로 보지 않음)
  const isAloneOwner = isOwner && memberCount !== undefined && memberCount <= 1

  // 혼자인데 남의 메시지가 오면 누가 들어온 것 — 인원을 바로 다시 센다 (N9, 라운지는 입장이 실시간으로 안 옴)
  const lastFromOthers = [...messages].reverse().find((m) => !isOwnMessage(m))?.id
  useEffect(() => {
    if (isAloneOwner && lastFromOthers) refetchRoomInfo()
  }, [isAloneOwner, lastFromOthers, refetchRoomInfo])

  // 정보·수정·넘기기·삭제·초대 창은 최신 방 정보(멤버 수·넘길 멤버)로 연다. 못 받으면 열지 않고 알린다 (BUG-03)
  const withFreshRoomInfo = (open: () => void) => async () => {
    const { error } = await refetchRoomInfo()
    if (error) {
      toast.error(t.chat.roomInfoFailed(userErrorMessage(error)))
      return
    }
    open()
  }
  const handleEditClick = withFreshRoomInfo(() => setIsEditModalOpen(true))

  // 다른 멤버가 있는 방장은 서버가 나가기를 막는다 (방장을 넘긴 뒤 나감)
  const handleLeaveClick = () => {
    if (isOwner) toast.info(t.chat.transferBeforeLeave)
    else setIsLeaveModalOpen(true)
  }

  const handleTransferClick = withFreshRoomInfo(() => setIsTransferOpen(true))
  const handleDeleteClick = withFreshRoomInfo(() => setIsDeleteModalOpen(true))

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
      toast.error(t.chat.transferFailed(userErrorMessage(error)))
      return
    }
    toast.success(t.chat.loungeTransferred)
    closeRoom()
  }

  const handleDeleteRoom = async () => {
    const { error } = await supabase.rpc('delete_room', { p_room_id: chat.id })
    if (error) {
      toast.error(t.chat.deleteFailed(userErrorMessage(error)))
      return
    }
    toast.success(chat.type === 'open' ? t.chat.loungeDeleted(displayName) : t.chat.roomDeleted(displayName))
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
        onInvite={chat.type === 'group' ? withFreshRoomInfo(() => setIsInviteModalOpen(true)) : undefined}
        onInfo={chat.type !== 'dm' ? withFreshRoomInfo(() => setIsPreviewOpen(true)) : undefined}
        onTransfer={isOwner && !isAloneOwner ? handleTransferClick : undefined}
        onDelete={isOwner ? handleDeleteClick : undefined}
      />

      <MessageList
        messages={messages}
        isOwn={isOwnMessage}
        loading={loading}
        loadError={loadError}
        onReload={reload}
        isReconnecting={isReconnecting}
        isThemeAmber={isThemeAmber}
        scrollRef={scrollControl.scrollRef}
        showNewMessageAlert={scrollControl.showNewMessageAlert}
        onScroll={scrollControl.handleScroll}
        onScrollToBottom={scrollControl.scrollToBottom}
        sentinelRef={scrollControl.sentinelRef}
        isFetchingNextPage={isFetchingNextPage}
        loadOlderFailed={loadOlderFailed}
        onLoadOlder={scrollControl.loadOlder}
        onDeleteMessage={handleDeleteMessage}
        blockedIds={chat.type === 'group' ? blockedIds : undefined}
        hiddenNicknames={chat.type === 'open' ? hiddenNicknames : undefined}
        onToggleNickname={chat.type === 'open' ? handleToggleNickname : undefined}
      />

      {isReadOnly ? (
        <p role="status" className="p-4 border-t border-white/10 bg-black/40 text-center text-xs text-white/60">
          {t.chat.readOnlyNotFriend}
        </p>
      ) : (
        <MessageInput
          chat={chat}
          anonNickname={anonNickname}
          onSend={handleSendMessage}
        />
      )}

      <ConfirmModal
        isOpen={isLeaveModalOpen}
        title={chat.type === 'open' ? t.chat.leaveLounge : t.chat.leaveGroup}
        message={chat.type === 'open' ? t.chat.leaveLoungeConfirm : t.chat.leaveGroupConfirm}
        confirmText={t.chat.leave}
        cancelText={t.common.cancel}
        onConfirm={() => handleLeaveChat(onBack)}
        onClose={() => setIsLeaveModalOpen(false)}
      />

      <ConfirmModal
        isOpen={isDeleteModalOpen}
        title={chat.type === 'open' ? t.chat.deleteLounge : t.chat.deleteRoom}
        message={
          chat.type === 'open'
            ? t.chat.deleteLoungeConfirm(displayName, memberCount ?? 0)
            : t.chat.deleteRoomConfirm(displayName, memberCount ?? 0)
        }
        confirmText={t.common.delete}
        cancelText={t.common.cancel}
        onConfirm={handleDeleteRoom}
        onClose={() => setIsDeleteModalOpen(false)}
      />

      <ConfirmModal
        isOpen={isTransferOpen && chat.type === 'open'}
        title={t.chat.transferAndLeaveTitle}
        message={t.chat.loungeTransferConfirm}
        confirmText={t.chat.transferAndLeave}
        cancelText={t.common.cancel}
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
          refetchRoomInfo()
        }}
      />

      <CreateChatModal
        isOpen={isEditModalOpen}
        onClose={() => setIsEditModalOpen(false)}
        initialData={roomData}
        onSuccess={async () => {
          if (user) useStore.getState().fetchJoinedRooms(user.id)
          setIsEditModalOpen(false)
          await refetchRoomInfo()
        }}
      />

      <InviteFriendsModal
        isOpen={isInviteModalOpen}
        onClose={() => setIsInviteModalOpen(false)}
        roomId={chat.id}
        currentMemberIds={memberIds}
        friends={acceptedFriends}
        onSuccess={() => refetchRoomInfo()}
      />

      <RoomPreviewModal
        isOpen={isPreviewOpen}
        onClose={() => setIsPreviewOpen(false)}
        room={roomData}
      />
    </div>
  )
}
