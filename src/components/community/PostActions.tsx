import { motion } from "framer-motion"
import { Heart, MessageCircle, Share2 } from "lucide-react"
import { toast } from "sonner"
import { sharedPostUrl } from "@/hooks/useSharedPostLink"
import { BASE_TITLE } from "@/hooks/useCityDocumentTitle"
import { useT } from "@/store/useLocale"

interface PostActionsProps {
  isLiked: boolean
  likeCount: number
  commentCount: number
  showComments: boolean
  onToggleLike: () => void
  onToggleComments: () => void
  postId: string // 공유 링크용
}

export default function PostActions({
  isLiked,
  likeCount,
  commentCount,
  showComments,
  onToggleLike,
  onToggleComments,
  postId
}: PostActionsProps) {
  const t = useT()
  // 모바일은 공유 시트, 없으면(데스크톱) 링크 복사
  const handleShare = async () => {
    const url = sharedPostUrl(postId)
    if (navigator.share) {
      try {
        await navigator.share({ title: BASE_TITLE, url })
        return
      } catch (e) {
        // 사용자가 공유 시트를 닫은 건 실패가 아님. 그 밖의 실패(공유를 막은 인앱 브라우저 등)는 복사로
        if (e instanceof DOMException && e.name === "AbortError") return
      }
    }
    try {
      await navigator.clipboard.writeText(url)
      toast.success(t.feed.linkCopied)
    } catch {
      toast.error(t.feed.linkCopyFailed)
    }
  }

  return (
    // 버튼마다 안쪽 여백만큼 음수 바깥 여백: 보이는 자리는 그대로, 누르는 곳만 넓힘
    <div className="flex items-center gap-4 text-white/50 text-sm">
      <button
        aria-label={t.feed.likes(likeCount)}
        aria-pressed={isLiked}
        onClick={onToggleLike}
        className={`p-2 -m-2 flex items-center gap-1 transition-colors ${
          isLiked ? "text-pink-500" : "hover:text-pink-400"
        }`}
      >
        <motion.div
          animate={isLiked ? { scale: [1, 1.2, 1] } : { scale: 1 }}
          transition={{ duration: 0.3 }}
        >
          <Heart className={`w-4 h-4 ${isLiked ? "fill-current" : ""}`} />
        </motion.div>
        <span>{likeCount}</span>
      </button>
      
      <button
        aria-label={t.feed.comments(commentCount)}
        onClick={onToggleComments}
        className={`p-2 -m-2 flex items-center gap-1 transition-colors ${
          showComments ? "text-cyan-400" : "hover:text-cyan-400"
        }`}
      >
        <MessageCircle className="w-4 h-4" /> <span>{commentCount}</span>
      </button>

      <button
        onClick={handleShare}
        aria-label={t.feed.shareLink}
        className="px-3.5 py-2.5 -my-2.5 -mr-3.5 flex items-center transition-colors hover:text-green-400 ml-auto"
        title={t.feed.shareLink}
      >
        <Share2 className="w-4 h-4" />
      </button>
    </div>
  )
}
