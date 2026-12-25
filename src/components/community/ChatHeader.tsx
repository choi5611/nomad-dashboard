import { ChevronLeft, Sparkles, LogOut, Settings, UserPlus, Crown, Trash2 } from "lucide-react"
import type { ChatInfo } from "@/types/message"
import { avatarSrc } from "@/utils/media"
import { useT } from "@/store/useLocale"

interface ChatHeaderProps {
  chat: ChatInfo
  anonNickname: string
  onBack: () => void
  onLeave?: () => void
  onEdit?: () => void
  onInvite?: () => void
  onInfo?: () => void
  onTransfer?: () => void
  onDelete?: () => void
}

export default function ChatHeader({ chat, anonNickname, onBack, onLeave, onEdit, onInvite, onInfo, onTransfer, onDelete }: ChatHeaderProps) {
  const t = useT()
  const isThemeAmber = chat.type === 'open'
  const title = chat.type === 'open' ? `# ${chat.name}` : chat.name

  return (
    <div className="px-4 py-3 border-b border-white/10 bg-white/5 flex items-center justify-between">
      <div className="flex items-center gap-3">
        <button
          aria-label={t.common.back}
          onClick={onBack}
          className="p-1.5 hover:bg-white/10 rounded-lg text-white/50 hover:text-white transition-all"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>
        {/* 방 정보: 이름이 버튼이고, 버튼의 ::after가 사진까지 덮어 어디를 눌러도 열림 — 제목(h3)은 그대로 둔다 (A11Y-02) */}
        <div className={`relative flex gap-3 items-center ${onInfo ? 'hover:opacity-80 transition-opacity' : ''}`}>
          <div className="relative">
            {chat.type === 'open' ? (
              <div className="w-8 h-8 rounded-full bg-amber-500/20 border border-amber-500/50 flex items-center justify-center">
                <Sparkles className="w-4 h-4 text-amber-500" />
              </div>
            ) : (
              <>
                <img
                  alt=""
                  src={avatarSrc(chat.avatar_url, chat.id)}
                  className="w-8 h-8 rounded-full border border-white/20 bg-slate-800"
                />
                <div className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 bg-green-500 border-2 border-slate-900 rounded-full" />
              </>
            )}
          </div>
          <div>
            <h3 className={`text-xs font-bold text-white uppercase tracking-tighter ${isThemeAmber ? 'text-amber-400' : ''}`}>
              {onInfo ? (
                <button
                  type="button"
                  aria-haspopup="dialog"
                  onClick={onInfo}
                  className="uppercase after:absolute after:inset-0 after:rounded-lg focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-cyan-500/50"
                >
                  {title}
                </button>
              ) : title}
            </h3>
            <p className={`text-[11px] font-mono tracking-tighter uppercase flex items-center gap-1 ${isThemeAmber ? 'text-amber-500/70' : 'text-green-400'}`}>
              <Sparkles className="w-2 h-2" /> {chat.type === 'open' ? t.chat.anonSession : t.chat.privateChat}
              {chat.type === 'open' && <span className="ml-2 text-white/60">{t.chat.asNickname(anonNickname)}</span>}
            </p>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1">
        {/* Invite Button */}
        {onInvite && (
          <button
            onClick={onInvite}
            className="p-2 hover:bg-white/10 rounded-lg text-white/50 hover:text-indigo-400 transition-all group relative"
            title={t.chat.inviteFriends}
          >
            <UserPlus className="w-4 h-4" />
          </button>
        )}

        {/* Edit Button (For Owners) */}
        {onEdit && (
          <button
            onClick={onEdit}
            className="p-2 hover:bg-white/10 rounded-lg text-white/50 hover:text-amber-400 transition-all"
            title={t.chat.roomSettings}
          >
            <Settings className="w-4 h-4" />
          </button>
        )}

        {/* 방장 넘기기 (방장, 다른 멤버가 있을 때) */}
        {onTransfer && (
          <button
            onClick={onTransfer}
            className="p-2 hover:bg-white/10 rounded-lg text-white/50 hover:text-amber-400 transition-all"
            title={t.chat.transferOwner}
          >
            <Crown className="w-4 h-4" />
          </button>
        )}

        {/* Leave/Exit Button */}
        {(chat.type === 'group' || chat.type === 'open') && onLeave && (
          <button
            onClick={onLeave}
            className="p-2 hover:bg-red-500/10 rounded-lg text-white/50 hover:text-red-400 transition-all group relative"
            title={chat.type === 'open' ? t.chat.leaveLounge : t.chat.leaveGroup}
          >
            <LogOut className="w-4 h-4" />
          </button>
        )}

        {/* 방 삭제 (방장) */}
        {onDelete && (
          <button
            onClick={onDelete}
            className="p-2 hover:bg-red-500/10 rounded-lg text-red-400/70 hover:text-red-400 transition-all"
            title={chat.type === 'open' ? t.chat.deleteLounge : t.chat.deleteRoom}
          >
            <Trash2 className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  )
}
