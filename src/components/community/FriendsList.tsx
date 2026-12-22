import { useShallow } from "zustand/react/shallow"
import { useAuth } from "@/store/useAuth"
import { useStore } from "@/store/useStore"
import { Loader2, Heart, Users, MessageSquare, Pencil, Check, Sparkles } from "lucide-react"
import { motion } from "framer-motion"
import { useFriends } from "@/hooks/useFriends"
import { useChatRooms } from "@/hooks/useChatRooms"
import FriendItem from "./FriendItem"
import ErrorState from "@/components/common/ErrorState"
import ConfirmModal from "@/components/ui/ConfirmModal"
import { useState } from "react"
import type { ChatRoom } from "@/types/friend"

// 개별 채팅방 아이템 컴포넌트
interface ChatRoomItemProps {
  room: ChatRoom
  isLounge?: boolean
  editingRoomId: string | null
  editingName: string
  setEditingName: (name: string) => void
  setEditingRoomId: (id: string | null) => void
  handleUpdateRoomName: (id: string) => void
}

function ChatRoomItem({
  room,
  isLounge,
  editingRoomId,
  editingName,
  setEditingName,
  setEditingRoomId,
  handleUpdateRoomName
}: ChatRoomItemProps) {
  const isEditing = editingRoomId === room.id
  // 셀렉터로 구독해야 부모가 다시 그리지 않아도 배지가 바뀐다
  const unreadCount = useStore((s) => s.unreadState.rooms[room.id] || 0)

  const openRoom = () => {
    useStore.getState().setActiveChat({
      type: room.is_anonymous ? 'open' : 'group',
      id: room.id,
      name: room.custom_name || room.name
    })
    useStore.getState().resetUnread('room', room.id)
  }

  return (
    // 방 이름이 버튼이고 ::after가 줄 전체를 덮어 어디를 눌러도 들어감. 연필 버튼은 z-10으로 그 위 (A11Y-02)
    <div className="relative flex items-center justify-between p-3 bg-white/5 border border-white/5 rounded-2xl hover:bg-white/10 transition-all group">
      <div className="flex items-center gap-3">
        <div className={`w-10 h-10 rounded-xl flex items-center justify-center border ${
          isLounge 
            ? "bg-amber-500/20 border-amber-500/30 text-amber-500" 
            : "bg-purple-500/20 border-purple-500/30 text-purple-400"
        }`}>
          {isLounge ? <Sparkles className="w-5 h-5" /> : <Users className="w-5 h-5" />}
        </div>
        <div className="flex-1 min-w-0">
          {isEditing ? (
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={editingName}
                onChange={e => setEditingName(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') handleUpdateRoomName(room.id)
                  if (e.key === 'Escape') setEditingRoomId(null)
                }}
                placeholder="나에게만 보이는 이름"
                aria-label="나에게만 보이는 방 이름"
                className="bg-white/10 border border-purple-500/50 rounded-lg px-2 py-1 text-sm text-white w-32 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500/40 focus:border-purple-400"
                autoFocus
              />
              <button
                aria-label="방 이름 저장"
                onClick={() => handleUpdateRoomName(room.id)}
                className="p-1 hover:bg-green-500/20 rounded text-green-400"
              >
                <Check className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <p className="text-sm font-bold text-white uppercase tracking-tighter truncate">
                <button
                  type="button"
                  onClick={openRoom}
                  aria-label={unreadCount > 0 ? `${room.custom_name || room.name} (안 읽음 ${unreadCount})` : undefined}
                  className="block max-w-full truncate text-left uppercase after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-cyan-500/50"
                >
                  {room.custom_name || room.name}
                </button>
              </p>
              {/* 카카오톡처럼 멤버 누구나 자기 목록에서만 보이는 이름을 붙인다 (모두에게 보이는 이름은 방 설정 톱니에서 방장이) */}
              <button
                aria-label="나에게만 보이는 방 이름 수정"
                title="나에게만 보이는 방 이름 수정"
                onClick={() => {
                  setEditingRoomId(room.id)
                  setEditingName(room.custom_name || room.name)
                }}
                // 마우스가 있는 기기에서만 올렸을 때 보임 (휴대폰·태블릿은 항상, 키보드 포커스 때도)
                className="relative z-10 p-1 [@media(hover:hover)]:opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-white/10 rounded text-white/60 hover:text-white transition-all"
              >
                <Pencil className="w-3 h-3" />
              </button>
            </div>
          )}
          <p className="text-[11px] text-white/50 uppercase font-mono">
            <span>{isLounge ? 'Public Lounge' : 'Private Group'}</span>
          </p>
        </div>
      </div>
      {unreadCount > 0 && (
        <span className="min-w-[20px] h-5 px-1 bg-red-500 text-white text-[11px] leading-none flex items-center justify-center rounded-full border border-slate-900 shadow-lg font-bold">
          {unreadCount}
        </span>
      )}
    </div>
  )
}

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
