import { useState, useEffect } from "react"
import { useAuth } from "@/store/useAuth"
import { useInView } from "react-intersection-observer"
import { useInfiniteComments } from "@/hooks/useInfiniteComments"
import { useCommentSubmit } from "@/hooks/useCommentSubmit"
import { useCommentDelete } from "@/hooks/useCommentDelete"
import { useReplyState } from "@/hooks/useReplyState"
import CommentList from "./CommentList"
import CommentInput from "./CommentInput"
import ConfirmModal from "../ui/ConfirmModal"
import UserProfileModal from "./UserProfileModal"

// 알림으로 간 글·댓글의 강조를 보여 주는 시간 (그 뒤 이동 대상을 지운다, PostCard도 같이 씀)
export const NAV_HIGHLIGHT_MS = 3000

interface CommentSectionProps {
  postId: string
  onCommentCountChange?: (count: number) => void
  highlightCommentId?: string
  // 강조할 댓글을 찾아 잠깐 보여 줬거나, 끝까지 불러와도 없을 때 (알림 이동 끝)
  onHighlightDone?: () => void
}

export default function CommentSection({ postId, onCommentCountChange, highlightCommentId, onHighlightDone }: CommentSectionProps) {
  const user = useAuth((state) => state.user)
  const {
    data,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isLoading
  } = useInfiniteComments(postId)

  const { ref, inView } = useInView()

  const [selectedUserId, setSelectedUserId] = useState<string | null>(null)
  const [isProfileOpen, setIsProfileOpen] = useState(false)

  const { content, setContent, submitting, handleSubmit } = useCommentSubmit(postId)
  const { isDeleteModalOpen, setIsDeleteModalOpen, handleDelete, openDeleteModal } = useCommentDelete(postId)
  const { replyTo, inputRef, handleReplyClick, clearReply } = useReplyState()

  // 마운트 시 자동 포커스
  useEffect(() => {
    if (user) {
      inputRef.current?.focus()
    }
  }, [user])

  const allComments = data?.pages.flatMap(page => page.comments) || []
  // 알림으로 온 댓글이 아직 안 불러온 페이지(오래된 순 10개씩)에 있으면 찾을 때까지 이어서 불러온다
  // shortcut: 지워진 댓글이면 끝까지 다 불러옴, 댓글이 아주 많아지면 그 댓글이 있는 페이지만 가져오기
  const isHighlightMissing = !!highlightCommentId && !allComments.some(c => c.id === highlightCommentId)

  useEffect(() => {
    if ((inView || isHighlightMissing) && hasNextPage && !isFetchingNextPage) {
      fetchNextPage()
    }
  }, [inView, isHighlightMissing, hasNextPage, isFetchingNextPage, fetchNextPage])

  // 그 댓글을 찾았거나(CommentItem이 스크롤·강조) 지워져서 마지막 페이지까지 없으면, 잠시 뒤 알림 이동을 끝낸다
  const highlightSettled = !!highlightCommentId && !isLoading && (!isHighlightMissing || !hasNextPage)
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
        <CommentList
          comments={allComments}
          isLoading={isLoading}
          currentUserId={user?.id}
          onReply={(comment) => handleReplyClick(comment, setContent)}
          onDelete={openDeleteModal}
          onAvatarClick={openProfile}
          sentinelRef={ref}
          isFetchingNextPage={isFetchingNextPage}
          highlightCommentId={highlightCommentId}
        />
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

      {/* Confirm Modal */}
      <ConfirmModal
        isOpen={isDeleteModalOpen}
        title="댓글 삭제"
        message="정말로 이 댓글을 삭제하시겠습니까?"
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

