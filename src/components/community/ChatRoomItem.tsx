import { useStore } from "@/store/useStore"
import { Users, Pencil, Check, Sparkles } from "lucide-react"
import type { ChatRoom } from "@/types/friend"
import { TEXT_LIMITS } from "@/constants/limits"
import { useT } from "@/store/useLocale"

// 개별 채팅방 아이템 컴포넌트
interface ChatRoomItemProps {
  room: ChatRoom
  isLounge?: boolean
  editingRoomId: string | null
  editingName: string
  setEditingName: (name: string) => void
  setEditingRoomId: (id: string | null) => void
  handleUpdateRoomName: (id: string) => void
  // 마지막 메시지와 시각 (D-03). 없으면 방 종류를 보여 줌
  preview?: string
  time?: string
}

export default function ChatRoomItem({
  room,
  isLounge,
  editingRoomId,
  editingName,
  setEditingName,
  setEditingRoomId,
  handleUpdateRoomName,
  preview,
  time
}: ChatRoomItemProps) {
  const t = useT()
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
      <div className="flex items-center gap-3 min-w-0 flex-1">
        <div className={`w-10 h-10 shrink-0 rounded-xl flex items-center justify-center border ${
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
                maxLength={TEXT_LIMITS.roomName}
                onChange={e => setEditingName(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') handleUpdateRoomName(room.id)
                  if (e.key === 'Escape') setEditingRoomId(null)
                }}
                placeholder={t.chat.privateNamePlaceholder}
                aria-label={t.chat.privateNameLabel}
                className="bg-white/10 border border-purple-500/50 rounded-lg px-2 py-1 text-sm text-white w-32 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500/40 focus:border-purple-400"
                autoFocus
              />
              <button
                aria-label={t.chat.savePrivateName}
                onClick={() => handleUpdateRoomName(room.id)}
                className="p-1 hover:bg-green-500/20 rounded text-green-400"
              >
                <Check className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <p className="text-sm font-bold text-white tracking-tighter truncate">
                <button
                  type="button"
                  onClick={openRoom}
                  aria-label={unreadCount > 0 ? t.chat.unreadLabel(room.custom_name || room.name, unreadCount) : undefined}
                  className="block max-w-full truncate text-left after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-cyan-500/50"
                >
                  {room.custom_name || room.name}
                </button>
              </p>
              {/* 카카오톡처럼 멤버 누구나 자기 목록에서만 보이는 이름을 붙인다 (모두에게 보이는 이름은 방 설정 톱니에서 방장이) */}
              <button
                aria-label={t.chat.editPrivateName}
                title={t.chat.editPrivateName}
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
          {preview !== undefined ? (
            <p className="text-xs text-white/60 truncate">{preview}</p>
          ) : (
            <p className="text-[11px] text-white/50 uppercase font-mono">
              <span>{isLounge ? t.chat.anonLounge : t.chat.privateGroup}</span>
            </p>
          )}
        </div>
      </div>
      <div className="flex flex-col items-end gap-1 shrink-0 ml-2">
        {time && <span className="text-[11px] text-white/50">{time}</span>}
        {unreadCount > 0 && (
          <span className="min-w-[20px] h-5 px-1 bg-red-500 text-white text-[11px] leading-none flex items-center justify-center rounded-full border border-slate-900 shadow-lg font-bold">
            {unreadCount}
          </span>
        )}
      </div>
    </div>
  )
}
