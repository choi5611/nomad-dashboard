import { flushSync } from "react-dom"
import { useShallow } from "zustand/react/shallow"
import { useAuth } from "@/store/useAuth"
import { useStore, type ChatPreview } from "@/store/useStore"
import { Loader2, Heart, Users, MessageSquare, Sparkles } from "lucide-react"
import { motion } from "framer-motion"
import { useFriends } from "@/hooks/useFriends"
import { useChatRooms } from "@/hooks/useChatRooms"
import FriendItem from "./FriendItem"
import ChatRoomItem from "./ChatRoomItem"
import ErrorState from "@/components/common/ErrorState"
import ConfirmModal from "@/components/ui/ConfirmModal"
import { useEffect, useState } from "react"
import { useT } from "@/store/useLocale"
import { useBlocks } from "@/hooks/useBlocks"
import { chatListTime } from "@/utils/chatDate"
import { toast } from "sonner"

export default function FriendsList() {
  const { user, profile } = useAuth(useShallow((s) => ({ user: s.user, profile: s.profile })))
  const t = useT()
  
  const {
    loading,
    isError,
    refetch,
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
  } = useFriends(user, profile)

  const joinedRooms = useStore((state) => state.joinedRooms)
  const dmUnread = useStore((state) => state.unreadState.dms)
  const previews = useStore((state) => state.chatPreviews)
  const { blockedIds } = useBlocks()
  const {
    editingRoomId,
    setEditingRoomId,
    editingName,
    setEditingName,
    handleUpdateRoomName
  } = useChatRooms(user)

  // 친구 삭제는 확인 창을 거친다 — 메시지 버튼 옆이라 잘못 누르기 쉬움 (BUG-04)
  const [pendingDelete, setPendingDelete] = useState<{ friendshipId: string; username: string } | null>(null)

  // 실시간·내가 보낸 것으로만 만든 1:1 미리보기에는 상대 이름이 없다 → 그 상대가 친구가 아니게 되면(목록에서 이름을 못 얻음) 서버에서 다시 받음
  const nameMissing = !loading && !isError && Object.entries(previews.dms).some(([id, p]) => !p.username && !acceptedFriends.some((f) => f.id === id))
  useEffect(() => {
    if (nameMissing && user) useStore.getState().fetchChatPreviews(user.id)
  }, [nameMissing, user])

  // 카카오톡식 목록 (D-03): 탭(그룹·라운지·1:1)은 그대로, 각 안에서 마지막 메시지가 최근인 순 (메시지 없는 방은 뒤, 원래 순서)
  const latest = (p?: ChatPreview) => (p ? Date.parse(p.at) : 0)
  const chatRooms = [...joinedRooms].sort((a, b) => latest(previews.rooms[b.id]) - latest(previews.rooms[a.id]))
  // 차단한 사람의 그룹 메시지는 대화 화면처럼 내용을 보이지 않음
  const previewText = (p: ChatPreview) =>
    p.deleted ? t.chat.deleted : p.senderId && blockedIds.has(p.senderId) ? t.feed.blockedMessage : p.content ?? ""
  const roomPreview = (id: string) => {
    const p = previews.rooms[id]
    return p ? { preview: previewText(p), time: chatListTime(p.at) } : {}
  }
  // 1:1: 대화가 있는 상대(친구를 끊은 상대 포함, 차단한 사람 빼고)를 최근 순, 그 뒤 아직 대화 없는 친구
  const friendById = new Map(acceptedFriends.map((f) => [f.id, f]))
  const conversations = Object.entries(previews.dms)
    .filter(([id]) => !blockedIds.has(id))
    .sort(([, a], [, b]) => latest(b) - latest(a))
  const quietFriends = acceptedFriends.filter((f) => !previews.dms[f.id])
  const openDm = (id: string, name: string, avatarUrl: string | null | undefined) => {
    useStore.getState().setActiveChat({ type: 'dm', id, name, avatar_url: avatarUrl || undefined })
    useStore.getState().resetUnread('dm', id)
  }
  // 사람 찾기는 피드 검색창이 함. 닫힌 피드는 inert라 먼저 연 화면을 그린 뒤 포커스
  const findFriends = () => {
    const { setActiveView, openSidebar } = useStore.getState()
    const isPhone = window.matchMedia("(max-width: 767px)").matches // 휴대폰은 채팅이 피드를 덮으므로 바꿔 열고, 컴퓨터는 옆에 나란히
    flushSync(() => (isPhone ? setActiveView('community') : openSidebar()))
    document.getElementById('feed-search')?.focus({ preventScroll: true })
  }
  const hideChat = async (id: string) => {
    if (!(await useStore.getState().hideChat(id))) toast.error(t.social.hideChatFailed)
  }

  if (loading) return (
    <div className="flex-1 flex items-center justify-center">
      <Loader2 className="w-6 h-6 animate-spin text-cyan-500" />
    </div>
  )

  if (!user) return (
    <div className="flex-1 flex flex-col items-center justify-center gap-4 p-8 text-center">
      <Users className="w-12 h-12 text-white/20" />
      <h3 className="text-sm font-semibold text-white">{t.social.loginRequired}</h3>
    </div>
  )

  return (
    <div className="flex-1 overflow-y-auto space-y-6 pr-2 no-scrollbar">
      {/* Header */}
      <div className="flex items-center justify-between px-1">
        <h3 className="text-[11px] font-bold text-white/60 uppercase tracking-widest flex items-center gap-2">
          <Heart className="w-3 h-3" /> <span>{t.social.friendsCount(acceptedFriends.length)}</span>
        </h3>
        {acceptedFriends.length > 0 && (
          <button
            onClick={() => setIsSelectionMode(!isSelectionMode)}
            className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all border ${
              isSelectionMode ? "bg-indigo-500 text-white border-indigo-400" : "bg-white/5 text-white/60 border-white/10"
            }`}
          >
            {isSelectionMode ? t.common.cancel : t.social.createGroup}
          </button>
        )}
      </div>

      {isSelectionMode && (
        <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="p-3 bg-indigo-500/10 border border-indigo-500/20 rounded-2xl flex items-center justify-between">
          <p className="text-[11px] text-indigo-300 font-bold uppercase">{t.social.selectedCount(selectedIds.length)}</p>
          <button
            onClick={() => handleCreateGroup(() => useStore.getState().fetchJoinedRooms(user.id))}
            disabled={selectedIds.length === 0 || isCreating}
            className="px-4 py-1.5 bg-indigo-500 text-white text-[11px] font-bold rounded-lg"
          >
            {isCreating ? <Loader2 className="w-3 h-3 animate-spin" /> : t.social.startChat}
          </button>
        </motion.div>
      )}

      {/* Room Categories */}
      {chatRooms.length > 0 && !isSelectionMode && (
        <div className="space-y-6">
          {/* Private Crews */}
          {chatRooms.filter(r => !r.is_anonymous).length > 0 && (
            <section>
              <h3 className="text-[11px] font-bold text-white/60 uppercase tracking-widest mb-3 flex items-center gap-2">
                <Users className="w-3.5 h-3.5" /> <span>{t.social.myGroups}</span>
              </h3>
              <div className="space-y-2">
                {chatRooms.filter(r => !r.is_anonymous).map(room => (
                  <ChatRoomItem
                    key={room.id}
                    room={room}
                    {...roomPreview(room.id)}
                    editingRoomId={editingRoomId}
                    editingName={editingName}
                    setEditingName={setEditingName}
                    setEditingRoomId={setEditingRoomId}
                    handleUpdateRoomName={handleUpdateRoomName}
                  />
                ))}
              </div>
            </section>
          )}

          {/* Joined Lounges */}
          {chatRooms.filter(r => r.is_anonymous).length > 0 && (
            <section>
              <h3 className="text-[11px] font-bold text-amber-500/80 uppercase tracking-widest mb-3 flex items-center gap-2">
                <Sparkles className="w-3.5 h-3.5" /> <span>{t.social.joinedLounges}</span>
              </h3>
              <div className="space-y-2">
                {chatRooms.filter(r => r.is_anonymous).map(room => (
                  <ChatRoomItem
                    key={room.id}
                    room={room}
                    {...roomPreview(room.id)}
                    isLounge
                    editingRoomId={editingRoomId}
                    editingName={editingName}
                    setEditingName={setEditingName}
                    setEditingRoomId={setEditingRoomId}
                    handleUpdateRoomName={handleUpdateRoomName}
                  />
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {isError && <ErrorState message={t.social.friendsLoadFailed} onRetry={() => refetch()} />}

      {/* Pending Requests */}
      {pendingRequests.length > 0 && (
        <section>
          <h3 className="text-[11px] font-bold text-cyan-400 uppercase tracking-widest mb-3">{t.social.receivedRequests}</h3>
          <div className="space-y-2">
            {pendingRequests.map(req => (
              <FriendItem
                key={req.id}
                friend={req}
                isProcessing={processingId === req.friendship_id}
                onAccept={() => handleAction(req.friendship_id, 'accepted')}
                onReject={() => handleAction(req.friendship_id, 'rejected')}
              />
            ))}
          </div>
        </section>
      )}

      {/* DMs / Nomads */}
      <section>
        {!isSelectionMode && (
          <h3 className="text-[11px] font-bold text-white/60 uppercase tracking-widest mb-3 flex items-center gap-2">
            <MessageSquare className="w-3 h-3" /> <span>{t.social.directMessages}</span>
          </h3>
        )}
        <div className="space-y-2">
          {/* 그룹 만들기(고르기)는 친구만 */}
          {isSelectionMode
            ? acceptedFriends.map(friend => (
                <FriendItem
                  key={friend.id}
                  friend={friend}
                  isSelected={selectedIds.includes(friend.id)}
                  isSelectionMode
                  onSelect={() => toggleSelection(friend.id)}
                  onChat={() => openDm(friend.id, friend.username, friend.avatar_url)}
                  unreadCount={dmUnread[friend.id] || 0}
                />
              ))
            : <>
                {conversations.map(([id, p]) => {
                  const friend = friendById.get(id)
                  return (
                    <FriendItem
                      key={id}
                      friend={friend ?? { id, username: p.username ?? "", avatar_url: p.avatarUrl ?? null }}
                      preview={previewText(p)}
                      time={chatListTime(p.at)}
                      onChat={() => openDm(id, friend?.username ?? p.username ?? "", friend?.avatar_url ?? p.avatarUrl)}
                      // 친구면 친구 삭제, 친구가 아니게 된 상대면 대화 숨기기 (지난 대화는 읽기만 됨)
                      onDelete={friend ? () => setPendingDelete({ friendshipId: friend.friendship_id, username: friend.username }) : undefined}
                      onHide={friend ? undefined : () => hideChat(id)}
                      isProcessing={!!friend && processingId === friend.friendship_id}
                      unreadCount={dmUnread[id] || 0}
                    />
                  )
                })}
                {quietFriends.map(friend => (
                  <FriendItem
                    key={friend.id}
                    friend={friend}
                    onDelete={() => setPendingDelete({ friendshipId: friend.friendship_id, username: friend.username })}
                    isProcessing={processingId === friend.friendship_id}
                    onChat={() => openDm(friend.id, friend.username, friend.avatar_url)}
                    unreadCount={dmUnread[friend.id] || 0}
                  />
                ))}
              </>}
          {!isSelectionMode && !isError && conversations.length === 0 && acceptedFriends.length === 0 && (
            <div className="py-6 text-center space-y-4">
              <p className="text-sm text-white/60 break-keep">{t.social.noFriends}</p>
              <button
                type="button"
                onClick={findFriends}
                className="px-4 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-sm font-bold transition-colors"
              >
                {t.social.findFriends}
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Sent Requests */}
      {sentRequests.length > 0 && (
        <section className="opacity-50">
          <h3 className="text-[11px] font-bold text-white/50 uppercase tracking-widest mb-3">{t.social.sentRequests}</h3>
          <div className="space-y-2">
            {sentRequests.map(req => (
              <FriendItem key={req.id} friend={req} isSent />
            ))}
          </div>
        </section>
      )}

      <ConfirmModal
        isOpen={!!pendingDelete}
        title={t.social.removeFriend}
        message={t.social.removeFriendConfirm(pendingDelete?.username ?? "")}
        confirmText={t.common.delete}
        onConfirm={() => (pendingDelete ? handleDeleteFriend(pendingDelete.friendshipId, pendingDelete.username) : undefined)}
        onClose={() => setPendingDelete(null)}
      />
    </div>
  )
}
