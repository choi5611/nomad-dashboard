import { Flag, MapPin, Pencil, Trash2, type LucideIcon } from "lucide-react"
import AuthorFlag from "@/components/common/AuthorFlag"
import { ReportButton } from "./ReportDialog"
import { useT } from "@/store/useLocale"

interface PostHeaderProps {
  postId: string
  authorName: string
  avatarUrl: string
  countryCode?: string | null
  countryUncertain?: boolean | null
  formattedDate: string
  cityName?: string
  isAuthor: boolean
  typeIcon: LucideIcon
  typeLabel: string
  onProfileClick?: () => void
  onEdit: () => void
  onDelete: () => void
  edited?: boolean
}

export default function PostHeader({
  postId,
  authorName,
  avatarUrl,
  countryCode,
  countryUncertain,
  formattedDate,
  cityName,
  isAuthor,
  typeIcon: TypeIcon,
  typeLabel,
  onProfileClick,
  onEdit,
  onDelete,
  edited = false,
}: PostHeaderProps) {
  const t = useT()
  return (
    <div className="flex items-center gap-3 mb-3">
      <img
        src={avatarUrl}
        alt={authorName}
        className={`w-10 h-10 rounded-full bg-slate-700 transition-all ${onProfileClick ? 'cursor-pointer hover:ring-2 hover:ring-cyan-500/50' : 'cursor-default'}`}
        onClick={() => onProfileClick?.()}
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            {/* 이름은 버튼: 키보드로도 프로필을 열게 (A11Y-02, 사진은 같은 동작이라 마우스용으로만) */}
            {onProfileClick ? (
              <button type="button" onClick={onProfileClick} className="font-medium text-white transition-colors hover:text-cyan-400">
                {authorName}
              </button>
            ) : (
              <span className="font-medium text-white">{authorName}</span>
            )}
            <AuthorFlag code={countryCode} uncertain={countryUncertain} />
            <span className="flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-400">
              <TypeIcon className="w-3 h-3" />
              <span>{typeLabel}</span>
            </span>
          </div>
          {/* 마우스를 올려야 보이는 것은 마우스가 있는 기기에서만 (터치 기기·키보드 포커스 때는 늘 보임, UX-04) */}
          {isAuthor && (
            <div className="flex shrink-0">
              <button
                aria-label={t.feed.editPost}
                onClick={onEdit}
                className="p-1.5 text-white/50 hover:text-cyan-400 hover:bg-white/5 rounded-lg transition-all [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 focus-visible:opacity-100"
              >
                <Pencil className="w-4 h-4" />
              </button>
              <button
                aria-label={t.feed.deletePost}
                onClick={onDelete}
                className="p-1.5 text-white/50 hover:text-red-400 hover:bg-white/5 rounded-lg transition-all [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 focus-visible:opacity-100"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          )}
          {!isAuthor && (
            <ReportButton
              targetType="post"
              targetId={postId}
              aria-label={t.feed.reportPost}
              className="p-1.5 text-white/50 hover:text-red-400 hover:bg-white/5 rounded-lg transition-all [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 focus-visible:opacity-100"
            >
              <Flag className="w-4 h-4" />
            </ReportButton>
          )}
        </div>
        <span className="flex items-center gap-1 text-xs text-white/50">
          {cityName && (
            <>
              <MapPin className="w-3 h-3 shrink-0" aria-hidden />
              <span className="truncate">{cityName}</span>
              <span aria-hidden>·</span>
            </>
          )}
          <span className="shrink-0">{formattedDate}{edited && ` · ${t.feed.edited}`}</span>
        </span>
      </div>
    </div>
  )
}
