import { useShallow } from "zustand/react/shallow"
import { useAuth } from "@/store/useAuth"
import { useStore } from "@/store/useStore"
import { Loader2, Heart, Users, MessageSquare, Sparkles } from "lucide-react"
import { motion } from "framer-motion"
import { useFriends } from "@/hooks/useFriends"
import { useChatRooms } from "@/hooks/useChatRooms"
import FriendItem from "./FriendItem"
import ChatRoomItem from "./ChatRoomItem"
import ErrorState from "@/components/common/ErrorState"
import ConfirmModal from "@/components/ui/ConfirmModal"
import { useState } from "react"

export default function FriendsList() {
  const { user, profile } = useAuth(useShallow((s) => ({ user: s.user, profile: s.profile })))
  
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

  const chatRooms = useStore((state) => state.joinedRooms)
  const dmUnread = useStore((state) => state.unreadState.dms)
  const {
    editingRoomId,
    setEditingRoomId,
    editingName,
    setEditingName,
    handleUpdateRoomName
  } = useChatRooms(user)

  // 친구 삭제는 확인 창을 거친다 — 메시지 버튼 옆이라 잘못 누르기 쉬움 (BUG-04)
  const [pendingDelete, setPendingDelete] = useState<{ friendshipId: string; username: string } | null>(null)

  if (loading) return (
    <div className="flex-1 flex items-center justify-center">
      <Loader2 className="w-6 h-6 animate-spin text-cyan-500" />
    </div>
  )

  if (!user) return (
    <div className="flex-1 flex flex-col items-center justify-center gap-4 p-8 text-center">
      <Users className="w-12 h-12 text-white/20" />
      <h3 className="text-sm font-semibold text-white">로그인이 필요합니다</h3>
    </div>
  )

  return (
    <div className="flex-1 overflow-y-auto space-y-6 pr-2 no-scrollbar">
      {/* Header */}
      <div className="flex items-center justify-between px-1">
        <h3 className="text-[11px] font-bold text-white/60 uppercase tracking-widest flex items-center gap-2">
          <Heart className="w-3 h-3" /> <span>Nomads ({acceptedFriends.length})</span>
        </h3>
        {acceptedFriends.length > 0 && (
          <button
            onClick={() => setIsSelectionMode(!isSelectionMode)}
            className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all border ${
              isSelectionMode ? "bg-indigo-500 text-white border-indigo-400" : "bg-white/5 text-white/60 border-white/10"
            }`}
          >
            {isSelectionMode ? "취소" : "그룹 생성"}
          </button>
        )}
      </div>

      {isSelectionMode && (
        <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="p-3 bg-indigo-500/10 border border-indigo-500/20 rounded-2xl flex items-center justify-between">
          <p className="text-[11px] text-indigo-300 font-bold uppercase">{selectedIds.length}명 선택됨</p>
          <button
            onClick={() => handleCreateGroup(() => useStore.getState().fetchJoinedRooms(user.id))}
            disabled={selectedIds.length === 0 || isCreating}
            className="px-4 py-1.5 bg-indigo-500 text-white text-[11px] font-bold rounded-lg"
          >
            {isCreating ? <Loader2 className="w-3 h-3 animate-spin" /> : "채팅 시작"}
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
                <Users className="w-3.5 h-3.5" /> <span>My Crews</span>
              </h3>
              <div className="space-y-2">
                {chatRooms.filter(r => !r.is_anonymous).map(room => (
                  <ChatRoomItem
                    key={room.id}
                    room={room}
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
                <Sparkles className="w-3.5 h-3.5" /> <span>Joined Lounges</span>
              </h3>
              <div className="space-y-2">
                {chatRooms.filter(r => r.is_anonymous).map(room => (
                  <ChatRoomItem
                    key={room.id}
                    room={room}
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

      {isError && <ErrorState message="친구 목록을 불러오지 못했어요" onRetry={() => refetch()} />}

      {/* Pending Requests */}
      {pendingRequests.length > 0 && (
        <section>
          <h3 className="text-[11px] font-bold text-cyan-400 uppercase tracking-widest mb-3">New Requests</h3>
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
            <MessageSquare className="w-3 h-3" /> <span>Direct Messages</span>
          </h3>
        )}
        <div className="space-y-2">
          {acceptedFriends.map(friend => (
            <FriendItem
              key={friend.id}
              friend={friend}
              isSelected={selectedIds.includes(friend.id)}
              isSelectionMode={isSelectionMode}
              onSelect={() => toggleSelection(friend.id)}
              onDelete={() => setPendingDelete({ friendshipId: friend.friendship_id, username: friend.username })}
              isProcessing={processingId === friend.friendship_id}
              onChat={() => {
                useStore.getState().setActiveChat({
                  type: 'dm',
                  id: friend.id,
                  name: friend.username,
                  avatar_url: friend.avatar_url || undefined
                })
                useStore.getState().resetUnread('dm', friend.id)
              }}
              unreadCount={dmUnread[friend.id] || 0}
            />
          ))}
        </div>
      </section>

      {/* Sent Requests */}
      {sentRequests.length > 0 && (
        <section className="opacity-50">
          <h3 className="text-[11px] font-bold text-white/50 uppercase tracking-widest mb-3">Sent Requests</h3>
          <div className="space-y-2">
            {sentRequests.map(req => (
              <FriendItem key={req.id} friend={req} isSent />
            ))}
          </div>
        </section>
      )}

      <ConfirmModal
        isOpen={!!pendingDelete}
        title="친구 삭제"
        message={`${pendingDelete?.username}님을 친구에서 삭제할까요? 다시 친구가 되려면 요청을 새로 보내야 해요.`}
        confirmText="삭제"
        onConfirm={() => (pendingDelete ? handleDeleteFriend(pendingDelete.friendshipId, pendingDelete.username) : undefined)}
        onClose={() => setPendingDelete(null)}
      />
    </div>
  )
}
