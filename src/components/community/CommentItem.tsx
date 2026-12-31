import AuthorFlag from "@/components/common/AuthorFlag"
import { useEffect, useRef } from "react"
import { Flag, Pencil, Reply, Trash2 } from "lucide-react"
import type { Comment } from "@/types/comment"
import { avatarSrc } from "@/utils/media"
import { formatDate } from "@/utils/formatDate"
import { ReportButton } from "./ReportDialog"
import { useT } from "@/store/useLocale"
import { isMentionStart, MENTION_NAME, splitMention } from "@/utils/mention"
import HashtagText from "@/components/ui/HashtagText"
import { useTranslation } from "@/hooks/useTranslation"
import TranslateToggle from "./TranslateToggle"

// @멘션과 #해시태그를 모두 캡처하는 정규식 (split의 캡처 조각)
const MENTION_OR_TAG = new RegExp(`(@${MENTION_NAME}|#[^\\s#@]+)`, "u")

interface CommentItemProps {
  comment: Comment
  currentUserId?: string
  onReply: () => void
  onEdit: () => void
  onDelete: () => void
  onAvatarClick: () => void
  isHighlighted?: boolean
  onTagClick?: (tag: string) => void
}

export default function CommentItem({
  comment,
  currentUserId,
  onReply,
  onEdit,
  onDelete,
  onAvatarClick,
  isHighlighted,
  onTagClick
}: CommentItemProps) {
  const t = useT()
  const translation = useTranslation(comment.content)
  const itemRef = useRef<HTMLDivElement>(null)
  
  useEffect(() => {
    if (isHighlighted) {
      // 약간의 지연 후 스크롤 (부모 컴포넌트 확장 완료 대기)
      const timer = setTimeout(() => {
        itemRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }, 300)
      return () => clearTimeout(timer)
    }
  }, [isHighlighted])

  const isAuthor = currentUserId === comment.author.id
  const displayName = comment.author.username || t.feed.unknownUser

  // @username 및 #hashtag 패턴을 모두 찾아 하이라이트 적용
  const formatContent = (content: string) => {
    // 멘션은 알림 트리거(notify_on_comment)와 같게 닉네임 글자(모든 나라 글자·숫자·_)까지
    // 해시태그는 @ 앞에서 끝난다: "#태그@minho"는 태그 끝 글자가 @ 앞에 붙어 있어 트리거도 멘션으로 안 본다
    const parts = content.split(MENTION_OR_TAG)
    let offset = 0
    return parts.map((part, i) => {
      // @ 앞 한 글자 (한자 확장처럼 UTF-16 두 칸인 글자도 한 글자로)
      const before = Array.from(content.slice(Math.max(0, offset - 2), offset)).pop() ?? ""
      offset += part.length
      // split의 캡처(정규식에 맞은 조각)는 홀수 번째뿐 — 짝수 번째는 "# 제목"·"@ 안녕"처럼 #·@로 시작해도 일반 글자
      const matched = i % 2 === 1
      // 앞이 글자·숫자·_ 면 이메일(a@b.com)·x@名前라 멘션 아님 (트리거의 lookbehind와 같음, JS lookbehind는 구형 Safari에서 문법 오류라 직접 검사)
      if (matched && part.startsWith("@") && isMentionStart(before)) {
        // "@minho님"은 "@minho"만 강조 (알림도 minho에게, D-81)
        const [name, rest] = splitMention(part.slice(1))
        return <span key={i}><span className="text-cyan-400 font-medium">@{name}</span>{rest}</span>
      }
      if (matched && part.startsWith("#")) {
        // 본문 태그와 같은 버튼: 누르면 그 태그로 피드를 거름 (D-11), 누를 곳이 없으면 강조만
        return <HashtagText key={i} text={part} onTagClick={onTagClick} />
      }
      return <span key={i}>{part}</span>
    })
  }

  return (
    <div 
      ref={itemRef}
      className={`flex gap-3 group/comment p-2 rounded-lg transition-all duration-500 ${
        isHighlighted ? 'bg-cyan-500/10 ring-1 ring-cyan-500/50 shadow-[0_0_15px_rgba(34,211,238,0.1)]' : ''
      }`}
    >
      <img
        alt=""
        src={avatarSrc(comment.author.avatar_url, comment.author.id)}
        className="w-8 h-8 rounded-full bg-slate-700 mt-1 cursor-pointer hover:ring-2 hover:ring-cyan-500/50 transition-all"
        onClick={onAvatarClick}
      />
      {/* min-w-0: 줄 안의 칸(flex-1)은 기본으로 가장 긴 단어보다 좁아지지 않아, 긴 URL이면 아래 break-words가 듣지 않고 말풍선 밖으로 넘침 (BUG-31) */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-1">
          {/* 이름은 버튼: 키보드로도 프로필을 열게 (A11Y-02, 사진은 같은 동작이라 마우스용으로만) */}
          <button type="button" onClick={onAvatarClick} className="text-sm font-medium text-white hover:text-cyan-400 transition-colors">
            {displayName}
          </button>
          <AuthorFlag code={comment.author.country_code} uncertain={comment.author.country_uncertain} />
          <span className="text-xs text-white/60">{formatDate(comment.created_at)}{comment.edited_at && ` · ${t.feed.edited}`}</span>
        </div>
        <div className="text-sm text-white/80 leading-relaxed break-words">
          {translation.translated ?? formatContent(comment.content)}
        </div>
        <TranslateToggle {...translation} />

        {/* 답글·삭제: 마우스가 있는 기기에서만 이 댓글에 올렸을 때 보임 (터치 기기·키보드 포커스 때는 늘 보임, UX-04)
            group/comment: 글 카드도 group이라, 이름 없이 쓰면 글 아무 데나 올려도 모든 댓글의 버튼이 보였음 */}
        <div className="flex items-center gap-3 mt-1.5 transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/comment:opacity-100 focus-within:opacity-100">
          <button type="button" onClick={onReply} className="flex items-center gap-1 text-xs text-white/60 hover:text-cyan-400">
            <Reply className="w-3 h-3" /> <span>{t.feed.reply}</span>
          </button>
          {isAuthor && (
            <>
              <button type="button" onClick={onEdit} className="flex items-center gap-1 text-xs text-white/60 hover:text-cyan-400">
                <Pencil className="w-3 h-3" /> <span>{t.common.edit}</span>
              </button>
              <button type="button" onClick={onDelete} className="flex items-center gap-1 text-xs text-white/60 hover:text-red-400">
                <Trash2 className="w-3 h-3" /> <span>{t.common.delete}</span>
              </button>
            </>
          )}
          {!isAuthor && (
            <ReportButton targetType="comment" targetId={comment.id} className="flex items-center gap-1 text-xs text-white/60 hover:text-red-400">
              <Flag className="w-3 h-3" /> <span>{t.common.report}</span>
            </ReportButton>
          )}
        </div>
      </div>
    </div>
  )
}
