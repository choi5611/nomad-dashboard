import { memo } from "react"
import { Eye, EyeOff, Flag, LogOut } from "lucide-react"
import type { DMMessage } from "@/types/message"
import DeletableBubble from "./DeletableBubble"
import MessageText from "./MessageText"
import { isAllowedAvatarUrl } from "@/utils/media"
import { countryLabel } from "@/types/city-chat"
import { ReportButton } from "./ReportDialog"
import { getLocale, useT } from "@/store/useLocale"
import { loungeNickname } from "@/utils/nicknameUtils"
import { nicknameKey } from "@/hooks/useHiddenNicknames"

interface MessageItemProps {
  message: DMMessage
  isOwn: boolean
  isThemeAmber: boolean
  onDelete: (id: string) => void
  animate?: boolean // 목록을 연 뒤에 온 메시지만 등장 애니메이션 (PERF-10)
  hidden?: boolean // 익명 라운지에서 내가 숨긴 닉네임 (펼쳐 본 상태)
  onToggleNickname?: (nickname: string) => void // 익명 라운지에서만
}

// 목록이 다시 그려져도 바뀐 메시지만 다시 그린다 (PERF-10)
export default memo(function MessageItem({ message, isOwn, isThemeAmber, onDelete, animate = false, hidden = false, onToggleNickname }: MessageItemProps) {
  const t = useT()
  // [SYSTEM] 메시지 처리 (DB가 저장한 문구라 번역하지 않음)
  if (message.content.startsWith('[SYSTEM]')) {
    return (
      <div className={`flex justify-center my-4 ${animate ? 'motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2' : ''}`}>
        <span className="px-3 py-1 bg-white/5 rounded-full text-[11px] text-white/50 font-mono tracking-tighter border border-white/5 flex items-center gap-2">
          <LogOut className="w-3 h-3" />
          {message.content.replace('[SYSTEM]', '').trim()}
        </span>
      </div>
    )
  }

  // 익명(라운지) 메시지는 실명 프로필을 절대 사용하지 않는다
  // (히스토리 쿼리가 sender를 join해 오므로, 여기서 걸러야 실명 아바타/국가가 노출되지 않음)
  const senderProfile = message.is_anonymous ? null : (message.sender || message.profiles)
  // 실명 방에서 보낸 사람이 비어 있으면 탈퇴한 사람 (D-57)
  const username = senderProfile?.username || message.nickname || (message.sender_id ? t.chat.unknownUser : t.chat.deletedUser)
  const avatarUrl = senderProfile?.avatar_url
  const countryCode = senderProfile?.country_code
  // 보내는 중(저장 전)인 메시지는 지울 수 없다 — 아직 서버 id가 없음
  const nickname = nicknameKey(message)
  const canDelete = isOwn && !message.deleted_at && !message.pending

  return (
    <div
      className={`group/msg flex flex-col ${isOwn ? 'items-end' : 'items-start'} ${
        animate ? 'motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:zoom-in-95' : ''
      }`}
    >
      {!isOwn && (
        <div className="flex items-center gap-2 mb-1 px-1">
          {isAllowedAvatarUrl(avatarUrl) && (
            <img alt="" src={avatarUrl} className="w-4 h-4 rounded-full bg-slate-800 object-cover" />
          )}
          <span className="text-[11px] font-bold text-white/50 uppercase tracking-widest flex items-center gap-1">
            {countryCode && (
              <span role="img" title={countryLabel(countryCode)} aria-label={countryLabel(countryCode)}>
                {countryCode}
              </span>
            )}
            {message.is_anonymous ? loungeNickname(message.nickname_code, message.nickname, t) : username}
          </span>
          {/* 남의 메시지 신고 (익명 라운지 포함 — 보낸 사람은 서버만 앎). 마우스가 있는 기기에서만 올렸을 때 보임 (UX-04) */}
          {!message.deleted_at && (
            <ReportButton
              targetType="direct_message"
              targetId={message.id}
              aria-label={t.chat.reportMessage}
              className="p-1 text-white/50 hover:text-red-400 transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/msg:opacity-100 focus-visible:opacity-100"
            >
              <Flag className="w-3.5 h-3.5" />
            </ReportButton>
          )}
          {onToggleNickname && nickname && (
            <button
              type="button"
              aria-label={hidden ? t.chat.showNickname : t.chat.hideNickname}
              title={hidden ? t.chat.showNickname : t.chat.hideNickname}
              onClick={() => onToggleNickname(nickname)}
              className="p-1 text-white/50 hover:text-white transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/msg:opacity-100 focus-visible:opacity-100"
            >
              {hidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            </button>
          )}
        </div>
      )}
      <div className={`max-w-[85%] flex flex-col ${isOwn ? 'items-end' : 'items-start'}`}>
        <DeletableBubble createdAt={message.created_at} onDelete={canDelete ? () => onDelete(message.id) : undefined}>
          {/* 긴 단어·URL도 말풍선 안에서 줄바꿈 (BUG-31) */}
          <div className={`px-4 py-2.5 rounded-2xl text-xs font-mono shadow-lg border [overflow-wrap:anywhere] ${message.pending ? 'opacity-60' : ''} ${
            isOwn
              ? isThemeAmber
                ? 'bg-gradient-to-br from-amber-600/30 to-orange-700/30 text-amber-50 border-amber-500/40 rounded-tr-none'
                : 'bg-gradient-to-br from-indigo-500/20 to-blue-600/20 text-indigo-50 border-indigo-500/30 rounded-tr-none'
              : 'bg-white/5 text-white/90 border-white/10 rounded-tl-none'
          }`}>
            {message.deleted_at ? <span className="italic text-white/60">{t.chat.deleted}</span> : <MessageText text={message.content} />}
          </div>
        </DeletableBubble>
        <span className="text-[11px] text-white/50 font-mono mt-1 px-1">
          {message.pending ? t.chat.sending : new Date(message.created_at).toLocaleTimeString(getLocale(), { hour: '2-digit', minute: '2-digit' })}
        </span>
      </div>
    </div>
  )
})
