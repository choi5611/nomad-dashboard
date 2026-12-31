import { Loader2 } from "lucide-react"
import CommentItem from "./CommentItem"
import type { Comment } from "@/types/comment"
import { useT } from "@/store/useLocale"

interface CommentListProps {
  comments: Comment[]
  isLoading: boolean
  currentUserId?: string
  onReply: (comment: Comment) => void
  onEdit: (comment: Comment) => void
  onDelete: (commentId: string) => void
  onAvatarClick: (userId: string) => void
  sentinelRef: (node?: Element | null) => void
  isFetchingNextPage: boolean
  highlightCommentId?: string
  onTagClick?: (tag: string) => void
}

export default function CommentList({
  comments,
  isLoading,
  currentUserId,
  onReply,
  onEdit,
  onDelete,
  onAvatarClick,
  sentinelRef,
  isFetchingNextPage,
  highlightCommentId,
  onTagClick
}: CommentListProps) {
  const t = useT()
  // 댓글과 그 답글. 부모가 지워진 답글은(20261231070000) 첫 답글 자리에 '삭제된 댓글'로 묶음
  // 부모의 id가 아예 없을 때만: 답글은 늘 부모보다 뒤에 오므로 아직 안 불러온 것일 수는 없음
  const ids = new Set(comments.map(c => c.id))
  const threads = new Map<string, Comment | null>()
  for (const c of comments) {
    if (!c.parent_id) threads.set(c.id, c)
    else if (!ids.has(c.parent_id) && !threads.has(c.parent_id)) threads.set(c.parent_id, null)
  }
  const getReplies = (parentId: string) => comments.filter(c => c.parent_id === parentId)
  const renderItem = (comment: Comment) => (
    <CommentItem
      key={comment.id}
      comment={comment}
      currentUserId={currentUserId}
      onReply={() => onReply(comment)}
      onEdit={() => onEdit(comment)}
      onDelete={() => onDelete(comment.id)}
      onAvatarClick={() => onAvatarClick(comment.author.id)}
      isHighlighted={highlightCommentId === comment.id}
      onTagClick={onTagClick}
    />
  )

  if (isLoading) {
    return (
      <div className="flex justify-center py-8">
        <Loader2 className="w-6 h-6 animate-spin text-cyan-500" />
      </div>
    )
  }

  if (threads.size === 0) {
    return (
      <p className="text-center text-white/50 text-xs py-4">{t.feed.firstComment}</p>
    )
  }

  return (
    <>
      {[...threads].map(([id, comment]) => (
        <div key={id} className="space-y-2">
          {comment ? renderItem(comment) : <p className="px-2 text-sm text-white/50">{t.feed.deletedComment}</p>}
          {/* 대댓글 */}
          <div className="pl-8 space-y-2 border-l-2 border-white/5 ml-2">
            {getReplies(id).map(renderItem)}
          </div>
        </div>
      ))}

      {/* Sentinel for Infinite Scroll */}
      <div ref={sentinelRef} className="h-4 flex justify-center items-center">
        {isFetchingNextPage && <Loader2 className="w-4 h-4 animate-spin text-cyan-500/50" />}
      </div>
    </>
  )
}
