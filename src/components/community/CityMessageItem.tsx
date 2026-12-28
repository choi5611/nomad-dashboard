import { memo } from "react"
import { Flag } from "lucide-react"
import type { CityMessage } from "@/types/city-chat"
import { getFlagEmoji, countryLabel } from "@/types/city-chat"
import DeletableBubble from "./DeletableBubble"
import MessageText from "./MessageText"
import CountryFlag from "@/components/common/CountryFlag"
import { avatarSrc } from "@/utils/media"
import { ReportButton } from "./ReportDialog"
import { getLocale, useT } from "@/store/useLocale"

interface CityMessageItemProps {
  message: CityMessage
  isOwn: boolean
  onProfileClick: (userId: string) => void
  onDelete: (id: string) => void
  animate?: boolean // 목록을 연 뒤에 온 메시지만 등장 애니메이션 (PERF-10)
}

// 목록이 다시 그려져도 바뀐 메시지만 다시 그린다 (PERF-10)
export default memo(function CityMessageItem({ message, isOwn, onProfileClick, onDelete, animate = false }: CityMessageItemProps) {
  const t = useT()
  // 국가를 모르면 국기를 그리지 않는다 (예전엔 한국 국기, BUG-33)
  const countryCode = message.profiles?.country_code ?? ""
  const hasFlag = !!getFlagEmoji(countryCode)
  const flagLabel = countryLabel(countryCode, message.profiles?.country_uncertain)
  const authorId = message.author_id
  // 탈퇴한 사람은 열 프로필이 없음
  const openProfile = () => { if (authorId) onProfileClick(authorId) }
  // 보내는 중(저장 전)인 메시지는 지울 수 없다 — 아직 서버 id가 없음
  const canDelete = isOwn && !message.deleted_at && !message.pending

  return (
    <div
      className={`group/msg flex items-start gap-3 ${isOwn ? 'flex-row-reverse' : ''} ${
        animate ? `motion-safe:animate-in motion-safe:fade-in ${isOwn ? 'motion-safe:slide-in-from-right-5' : 'motion-safe:slide-in-from-left-5'}` : ''
      }`}
    >
      <img
        src={avatarSrc(message.profiles?.avatar_url, message.author_id)}
        className="w-8 h-8 rounded-lg border border-white/10 bg-slate-800 cursor-pointer hover:ring-2 hover:ring-cyan-500/50 transition-all"
        alt={t.chat.avatar}
        onClick={openProfile}
      />
      <div className={`max-w-[75%] flex flex-col ${isOwn ? 'items-end' : ''}`}>
        <div className="flex items-center gap-1.5 mb-1">
          <div className="flex items-center gap-1 px-1.5 py-0.5 bg-cyan-500/10 border border-cyan-500/20 rounded text-[11px] group relative">
            {hasFlag && (
              <span className="drop-shadow-sm" role="img" title={flagLabel} aria-label={flagLabel}>
                <CountryFlag code={countryCode} />
              </span>
            )}
            <span className="text-cyan-400/80 font-mono font-bold tracking-tighter uppercase">
              {t.chat.signalTag}
            </span>
            {/* Tooltip */}
            <div className="absolute bottom-full left-0 mb-2 hidden group-hover:block bg-slate-800 text-[11px] text-cyan-300 px-2 py-1 rounded border border-cyan-500/30 whitespace-nowrap z-50">
              {t.chat.countryTooltip}
            </div>
          </div>
          {/* 이름은 버튼: 키보드로도 프로필을 열게 (A11Y-02, 사진은 같은 동작이라 마우스용으로만) */}
          <button
            type="button"
            onClick={openProfile}
            className="text-[11px] font-bold text-white/50 hover:text-white uppercase tracking-widest pl-1 transition-colors"
          >
            {message.profiles?.username || (authorId ? t.chat.unknownUser : t.chat.deletedUser)}
          </button>
          <span className="text-[11px] text-white/50 font-mono">
            {message.pending ? t.chat.sending : new Date(message.created_at).toLocaleTimeString(getLocale(), { hour: '2-digit', minute: '2-digit' })}
          </span>
          {/* 남의 메시지 신고: 마우스가 있는 기기에서만 올렸을 때 보임 (터치 기기·키보드 포커스 때는 늘 보임, UX-04) */}
          {!isOwn && !message.deleted_at && (
            <ReportButton
              targetType="city_message"
              targetId={message.id}
              aria-label={t.chat.reportMessage}
              className="p-1 text-white/50 hover:text-red-400 transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/msg:opacity-100 focus-visible:opacity-100"
            >
              <Flag className="w-3.5 h-3.5" />
            </ReportButton>
          )}
        </div>
        <DeletableBubble createdAt={message.created_at} onDelete={canDelete ? () => onDelete(message.id) : undefined}>
          {/* 긴 단어·URL도 말풍선 안에서 줄바꿈 (BUG-31) */}
          <div className={`p-3 rounded-2xl text-xs font-mono leading-relaxed [overflow-wrap:anywhere] ${message.pending ? 'opacity-60' : ''} ${
            isOwn
              ? 'bg-cyan-500/20 text-cyan-50 border border-cyan-500/30 rounded-tr-none'
              : 'bg-white/5 text-white/90 border border-white/10 rounded-tl-none'
          }`}>
            {message.deleted_at ? <span className="italic text-white/60">{t.chat.deleted}</span> : <MessageText text={message.content} />}
          </div>
        </DeletableBubble>
      </div>
    </div>
  )
})
