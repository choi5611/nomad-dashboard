import { motion } from "framer-motion"
import { UserCheck, UserX, MessageSquare, Loader2, UserMinus, EyeOff } from "lucide-react"
import type { Friend } from "@/types/friend"
import { avatarSrc } from "@/utils/media"
import { useT } from "@/store/useLocale"

interface FriendItemProps {
  // 친구가 아니게 된 1:1 상대는 친구 관계 칸 없이 (D-03)
  friend: Pick<Friend, 'id' | 'username' | 'avatar_url'> & Partial<Pick<Friend, 'status'>>
  onAccept?: () => void
  onReject?: () => void
  onChat?: () => void
  onDelete?: () => void
  isSent?: boolean
  isSelected?: boolean
  isSelectionMode?: boolean
  onSelect?: () => void
  isProcessing?: boolean
  unreadCount?: number
  // 대화 목록: 마지막 메시지(상태 글 자리)와 시각 (D-03)
  preview?: string
  time?: string
  // 친구가 아닌 상대와의 대화를 목록에서 숨김
  onHide?: () => void
}

export default function FriendItem({
  friend,
  onAccept,
  onReject,
  onChat,
  onDelete,
  isSent,
  isSelected,
  isSelectionMode,
  onSelect,
  isProcessing,
  unreadCount = 0,
  preview,
  time,
  onHide
}: FriendItemProps) {
  const t = useT()
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className={`relative flex items-center justify-between p-3 border rounded-2xl transition-all group ${
        isSelectionMode
          ? isSelected
            ? 'bg-indigo-500/20 border-indigo-500/50 shadow-lg shadow-indigo-500/10'
            : 'bg-white/5 border-white/5 opacity-60'
          : 'bg-white/5 border-white/5 hover:bg-white/10'
      }`}
    >
      <div className="flex items-center gap-3 min-w-0 flex-1">
        {/* 고르기: 체크 상자가 버튼이고 ::after가 줄 전체를 덮어 어디를 눌러도 선택. 메시지 버튼은 z-10으로 그 위 (A11Y-02) */}
        {isSelectionMode && (
          <button
            type="button"
            role="checkbox"
            aria-checked={!!isSelected}
            aria-label={friend.username}
            onClick={onSelect}
            className={`w-4 h-4 rounded border transition-all flex items-center justify-center after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-indigo-400/60 ${
              isSelected ? 'bg-indigo-500 border-indigo-400' : 'bg-black/20 border-white/20'
            }`}
          >
            {isSelected && <span className="w-1.5 h-1.5 bg-white rounded-full" />}
          </button>
        )}
        <img
          alt=""
          src={avatarSrc(friend.avatar_url, friend.id)}
          className="w-10 h-10 rounded-xl bg-slate-800 border border-white/10 shadow-lg shadow-black/20"
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <p className="text-sm font-bold text-white group-hover:text-cyan-400 transition-colors tracking-tighter truncate">
              {/* 이름 버튼의 ::after가 줄 전체를 덮어 어디를 눌러도 대화가 열림 (ChatRoomItem과 같은 방식, 오른쪽 버튼들은 z-10으로 그 위) */}
              {onChat && !isSelectionMode ? (
                <button
                  type="button"
                  onClick={onChat}
                  className="block max-w-full truncate text-left after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-cyan-500/50"
                >
                  {friend.username}
                </button>
              ) : friend.username}
            </p>
            {time && <span className="shrink-0 text-[11px] text-white/50">{time}</span>}
          </div>
          {preview !== undefined ? (
            <p className="text-xs text-white/60 truncate">{preview}</p>
          ) : (
            <p className="text-[11px] text-white/50 uppercase font-mono">
              {friend.status === 'accepted' ? t.social.friend : isSent ? t.social.waitingForReply : t.social.wantsToBeFriends}
            </p>
          )}
        </div>
      </div>

      <div className="relative z-10 flex gap-2 shrink-0 ml-2">
        {onAccept && (
          <button
            onClick={(e) => { e.stopPropagation(); onAccept(); }}
            disabled={isProcessing}
            className="p-2 bg-indigo-500/20 text-indigo-400 hover:bg-indigo-500 hover:text-white rounded-lg transition-all disabled:opacity-50"
            title={t.social.accept}
          >
            {isProcessing ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserCheck className="w-4 h-4" />}
          </button>
        )}
        {onReject && (
          <button
            onClick={(e) => { e.stopPropagation(); onReject(); }}
            disabled={isProcessing}
            className="p-2 bg-red-500/20 text-red-400 hover:bg-red-500 hover:text-white rounded-lg transition-all disabled:opacity-50"
            title={t.social.decline}
          >
            {isProcessing ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserX className="w-4 h-4" />}
          </button>
        )}
        {onChat && (
          <button
            aria-label={unreadCount > 0 ? t.social.sendMessageUnread(unreadCount) : t.social.sendMessage}
            onClick={(e) => { e.stopPropagation(); onChat(); }}
            className="p-2 bg-cyan-500/20 text-cyan-400 hover:bg-cyan-500 hover:text-white rounded-lg transition-all relative"
          >
            <MessageSquare className="w-4 h-4" />
            {unreadCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 bg-red-500 text-white text-[11px] leading-none flex items-center justify-center rounded-full border border-slate-900">
                {unreadCount}
              </span>
            )}
          </button>
        )}
        {onHide && !isSelectionMode && (
          <button
            onClick={(e) => { e.stopPropagation(); onHide(); }}
            aria-label={t.social.hideChat}
            title={t.social.hideChat}
            className="p-2 bg-white/5 text-white/50 hover:bg-white/10 hover:text-white rounded-lg transition-all"
          >
            <EyeOff className="w-4 h-4" />
          </button>
        )}
        {onDelete && !isSelectionMode && (
          <button
            onClick={(e) => { e.stopPropagation(); onDelete(); }}
            disabled={isProcessing}
            className="p-2 bg-white/5 text-white/50 hover:bg-red-500/20 hover:text-red-400 rounded-lg transition-all disabled:opacity-50"
            title={t.social.removeFriend}
          >
            {isProcessing ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserMinus className="w-4 h-4" />}
          </button>
        )}
      </div>
    </motion.div>
  )
}
