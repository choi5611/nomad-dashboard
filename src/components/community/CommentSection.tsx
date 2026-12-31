import { useState, useEffect } from "react"
import { useAuth } from "@/store/useAuth"
import { useInView } from "react-intersection-observer"
import { useInfiniteComments } from "@/hooks/useInfiniteComments"
import { useCommentSubmit } from "@/hooks/useCommentSubmit"
import { useCommentDelete } from "@/hooks/useCommentDelete"
import { useCommentEdit } from "@/hooks/useCommentEdit"
import { useReplyState } from "@/hooks/useReplyState"
import { useStore } from "@/store/useStore"
import CommentList from "./CommentList"
import CommentInput from "./CommentInput"
import EditTextDialog from "./EditTextDialog"
import ConfirmModal from "../ui/ConfirmModal"
import UserProfileModal from "./UserProfileModal"
import ErrorState from "../common/ErrorState"
import { useT } from "@/store/useLocale"
import { TEXT_LIMITS } from "@/constants/limits"
import type { Comment } from "@/types/comment"

// 알림으로 간 글·댓글의 강조를 보여 주는 시간 (그 뒤 이동 대상을 지운다, PostCard도 같이 씀)
export const NAV_HIGHLIGHT_MS = 3000

interface CommentSectionProps {
  postId: string
  onCommentCountChange?: (count: number) => void
  highlightCommentId?: string
  // 강조할 댓글을 찾아 잠깐 보여 줬거나, 끝까지 불러와도 없을 때 (알림 이동 끝)
  onHighlightDone?: () => void
  // 댓글 속 #태그를 누르면 본문 태그처럼 그 태그로 피드를 거름 (D-11)
  onTagClick?: (tag: string) => void
}

export default function CommentSection({ postId, onCommentCountChange, highlightCommentId, onHighlightDone, onTagClick }: CommentSectionProps) {
  const t = useT()
  const user = useAuth((state) => state.user)
  const {
    data,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isLoading,
    isError,
    isFetchNextPageError,
    refetch
  } = useInfiniteComments(postId)

  const { ref, inView } = useInView()

  const [selectedUserId, setSelectedUserId] = useState<string | null>(null)
  const [isProfileOpen, setIsProfileOpen] = useState(false)

  const { content, setContent, submitting, handleSubmit } = useCommentSubmit(postId)
  const { isDeleteModalOpen, setIsDeleteModalOpen, handleDelete, openDeleteModal } = useCommentDelete(postId)
  const editComment = useCommentEdit(postId)
  const [editing, setEditing] = useState<Comment | null>(null)
  const { replyTo, inputRef, handleReplyClick, clearReply } = useReplyState()

  // 열 때 입력창에 자동으로 포커스하지 않는다: 휴대폰에서 댓글만 읽으려 해도 키보드가 올라와 화면 반을 가림 (BUG-30)
  // 포커스는 답글을 누를 때만 (useReplyState)

  const allComments = data?.pages.flatMap(page => page.comments) || []
  // 알림으로 온 댓글이 아직 안 불러온 페이지(오래된 순 10개씩)에 있으면 찾을 때까지 이어서 불러온다
  // shortcut: 지워진 댓글이면 끝까지 다 불러옴, 댓글이 아주 많아지면 그 댓글이 있는 페이지만 가져오기
  const isHighlightMissing = !!highlightCommentId && !allComments.some(c => c.id === highlightCommentId)

  // 다음 페이지가 실패하면 자동으로 다시 부르지 않는다 (실패할 때마다 다시 불러 끝없이 요청함) → 아래 '다시 시도'
  useEffect(() => {
    if ((inView || isHighlightMissing) && hasNextPage && !isFetchingNextPage && !isFetchNextPageError) {
      fetchNextPage()
    }
  }, [inView, isHighlightMissing, hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage])

  // 그 댓글을 찾았거나(CommentItem이 스크롤·강조) 지워져서 마지막 페이지까지 없으면, 잠시 뒤 알림 이동을 끝낸다
  const highlightSettled = !!highlightCommentId && !isLoading && (!isHighlightMissing || !hasNextPage || !!isFetchNextPageError)
  useEffect(() => {
    if (!highlightSettled || !onHighlightDone) return
    const t = setTimeout(onHighlightDone, NAV_HIGHLIGHT_MS)
    return () => clearTimeout(t)
  }, [highlightSettled, onHighlightDone])

  const totalCount = data?.pages[0]?.totalCount || 0

  useEffect(() => {
    if (onCommentCountChange) onCommentCountChange(totalCount)
  }, [totalCount, onCommentCountChange])

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    handleSubmit(replyTo, clearReply)
  }

  const onCancelReply = () => {
    clearReply()
    setContent("")
  }

  const openProfile = (id: string) => {
    setSelectedUserId(id)
    setIsProfileOpen(true)
  }

  return (
    <div className="mt-4 pt-4 border-t border-white/10 space-y-4">
      {/* 댓글 목록 */}
      <div className="space-y-4 max-h-[400px] overflow-y-auto pr-2 no-scrollbar">
        {isError && !data ? (
          // 조회 실패를 '댓글 없음'으로 보이지 않게
          <ErrorState message={t.feed.commentsLoadFailed} onRetry={() => refetch()} />
        ) : (
          <CommentList
            comments={allComments}
            isLoading={isLoading}
            currentUserId={user?.id}
            onReply={(comment) => (user ? handleReplyClick(comment, setContent) : useStore.getState().openLoginModal())}
            onEdit={setEditing}
            onDelete={openDeleteModal}
            onAvatarClick={openProfile}
            sentinelRef={ref}
            isFetchingNextPage={isFetchingNextPage}
            highlightCommentId={highlightCommentId}
            onTagClick={onTagClick}
          />
        )}
        {isFetchNextPageError && (
          <ErrorState message={t.feed.moreCommentsFailed} onRetry={() => fetchNextPage()} />
        )}
      </div>

      {/* 입력 폼 */}
      <CommentInput
        content={content}
        setContent={setContent}
        submitting={submitting}
        replyTo={replyTo}
        onSubmit={onSubmit}
        onCancelReply={onCancelReply}
        inputRef={inputRef}
        user={user}
      />

      {editing && (
        <EditTextDialog
          title={t.feed.editComment}
          initialText={editing.content}
          maxLength={TEXT_LIMITS.comment}
          rows={4}
          onSave={(text) => editComment(editing.id, text)}
          savedMessage={t.feed.commentEdited}
          goneMessage={t.feed.commentNotEditable}
          onClose={() => setEditing(null)}
        />
      )}

      {/* Confirm Modal */}
      <ConfirmModal
        isOpen={isDeleteModalOpen}
        title={t.feed.deleteComment}
        message={t.feed.deleteCommentConfirm}
        onConfirm={handleDelete}
        onClose={() => setIsDeleteModalOpen(false)}
      />

      {/* User Profile Modal */}
      {selectedUserId && (
        <UserProfileModal
          userId={selectedUserId}
          isOpen={isProfileOpen}
          onClose={() => setIsProfileOpen(false)}
        />
      )}
    </div>
  )
}

