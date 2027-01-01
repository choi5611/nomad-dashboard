import { useState, useEffect, useRef, memo, useCallback } from "react"
import { useAuth } from "@/store/useAuth"
import { useStore } from "@/store/useStore"
import { usePostLike } from "@/hooks/usePostLike"
import { useImageCarousel } from "@/hooks/useImageCarousel"
import { usePostDelete } from "@/hooks/usePostDelete"
import PostHeader from "./PostHeader"
import EditPostDialog from "./EditPostDialog"
import PostContent from "./PostContent"
import ImageCarousel from "./ImageCarousel"
import PostActions from "./PostActions"
import CommentSection, { NAV_HIGHLIGHT_MS } from "./CommentSection"
import ConfirmModal from "../ui/ConfirmModal"
import { avatarSrc } from "@/utils/media"
import UserProfileModal from "./UserProfileModal"
import type { LucideIcon } from "lucide-react"
import { formatAgo } from "@/utils/formatDate"
import { useT } from "@/store/useLocale"

interface PostCardProps {
  post: {
    id: string
    content: string
    category: string
    created_at: string
    edited_at?: string | null
    author_id: string
    image_urls?: string[] | null
    profiles: {
      username: string | null
      avatar_url: string | null
      country_code?: string | null
      country_uncertain?: boolean | null
    } | null
    likes_count?: number
    comments_count?: number
    liked_by_me?: boolean
  }
  typeIcon: LucideIcon
  typeLabel: string
  onDelete?: () => void
  onTagClick?: (tag: string) => void
  disableProfileClick?: boolean
  cityName?: string // 모든 도시 피드에서 어느 도시 글인지
}

const PostCard = memo(function PostCard({ 
  post, 
  typeIcon, 
  typeLabel, 
  onDelete, 
  onTagClick, 
  disableProfileClick,
  cityName,
}: PostCardProps) {
  const t = useT()
  const user = useAuth((state) => state.user)
  const navigationTarget = useStore((state) => state.navigationTarget)
  // 알림 이동 뒤에 그려진 카드(다른 도시 목록·위에 붙인 글)도 댓글을 펼친 채 시작
  const [showComments, setShowComments] = useState(navigationTarget?.postId === post.id)
  // 한 번 펼친 댓글은 접어도 숨기기만: 쓰던 댓글이 지워지지 않게
  const [hasOpenedComments, setHasOpenedComments] = useState(showComments)
  if (showComments && !hasOpenedComments) setHasOpenedComments(true)
  const [commentCount, setCommentCount] = useState(post.comments_count || 0)
  const [isProfileOpen, setIsProfileOpen] = useState(false)
  const [isEditing, setIsEditing] = useState(false)
  const cardRef = useRef<HTMLElement>(null)

  const authorName = post.profiles?.username || t.feed.anonymous
  // 허용된 주소만 띄우고(N22), 사진이 없으면 다른 화면처럼 작성자 id로 만든 기본 그림 (예전엔 글 id라 글마다 얼굴이 바뀜, BUG-34)
  const avatarUrl = avatarSrc(post.profiles?.avatar_url, post.author_id)
  const formattedDate = formatAgo(post.created_at)
  const isAuthor = user?.id === post.author_id

  // 좋아요 훅 (좋아요 여부는 피드가 페이지마다 한 번에 받아 둔 값)
  const { isLiked, likeCount, toggleLike } = usePostLike(post, user)

  // 이미지 캐러셀 훅
  const images = post.image_urls || []
  const { page, direction, currentImageIndex, hasMultipleImages, paginate } = useImageCarousel(images.length)

  // 삭제 훅
  const { 
    isDeleteModalOpen, 
    setIsDeleteModalOpen, 
    handleDelete 
  } = usePostDelete({
    postId: post.id,
    authorId: post.author_id,
    imageUrls: images,
    onDelete
  })

  // 알림 네비게이션: 댓글 펼치기는 렌더 단계 조정으로 처리
  const [prevNavTarget, setPrevNavTarget] = useState(navigationTarget)
  if (navigationTarget !== prevNavTarget) {
    setPrevNavTarget(navigationTarget)
    if (navigationTarget?.postId === post.id) {
      setShowComments(true)
    }
  }

  // 스크롤은 side effect이므로 effect에서 처리 (UI 확장 후 스크롤되도록 지연)
  useEffect(() => {
    if (navigationTarget?.postId === post.id) {
      const t = setTimeout(() => {
        cardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }, 100)
      return () => clearTimeout(t)
    }
  }, [navigationTarget, post.id])

  // 알림 이동은 한 번만: 강조를 잠깐 보여 준 뒤 대상을 지워, 이 글이 다시 그려져도(탭 전환·새로고침) 다시 스크롤하지 않게
  // setNavigationTarget(null)은 사이드바까지 닫아서 직접 비운다. 그 사이 새 알림으로 바뀌었으면 그건 남김
  const finishNavigation = useCallback(() => {
    if (useStore.getState().navigationTarget === navigationTarget) useStore.setState({ navigationTarget: null })
  }, [navigationTarget])
  // 댓글 알림이면 댓글 영역이 그 댓글을 찾아 강조한 뒤 끝낸다 (댓글을 접었으면 기다리지 않음)
  const waitsForComment = !!navigationTarget?.commentId && showComments
  useEffect(() => {
    if (navigationTarget?.postId !== post.id || waitsForComment) return
    const t = setTimeout(finishNavigation, NAV_HIGHLIGHT_MS)
    return () => clearTimeout(t)
  }, [navigationTarget, post.id, waitsForComment, finishNavigation])

  return (
    <article
      ref={cardRef}
      className={`bg-white/5 rounded-xl p-4 border transition-colors group relative ${
        navigationTarget?.postId === post.id ? 'border-cyan-500 bg-cyan-500/5' : 'border-white/10 hover:border-cyan-500/30'
      }`}
    >
      {/* Post Header */}
      <PostHeader
        postId={post.id}
        authorName={authorName}
        avatarUrl={avatarUrl}
        countryCode={post.profiles?.country_code}
        countryUncertain={post.profiles?.country_uncertain}
        formattedDate={formattedDate}
        cityName={cityName}
        isAuthor={isAuthor}
        typeIcon={typeIcon}
        typeLabel={typeLabel}
        onProfileClick={disableProfileClick ? undefined : () => setIsProfileOpen(true)}
        edited={!!post.edited_at}
        onEdit={() => setIsEditing(true)}
        onDelete={() => setIsDeleteModalOpen(true)}
      />

      {/* Content */}
      <PostContent content={post.content} onTagClick={onTagClick} onOpen={() => setShowComments(!showComments)} />

      {/* Image Carousel */}
      <ImageCarousel
        images={images}
        page={page}
        direction={direction}
        currentImageIndex={currentImageIndex}
        hasMultipleImages={hasMultipleImages}
        onPaginate={paginate}
      />

      {/* Actions */}
      <PostActions
        isLiked={isLiked}
        likeCount={likeCount}
        commentCount={commentCount}
        showComments={showComments}
        onToggleLike={toggleLike}
        onToggleComments={() => setShowComments(!showComments)}
        postId={post.id}
      />

      {/* Comment Section */}
      {hasOpenedComments && (
        <div hidden={!showComments}>
          <CommentSection
            postId={post.id}
            onCommentCountChange={setCommentCount}
            highlightCommentId={navigationTarget?.postId === post.id ? navigationTarget.commentId : undefined}
            onHighlightDone={navigationTarget?.postId === post.id ? finishNavigation : undefined}
            onTagClick={onTagClick}
          />
        </div>
      )}

      {isEditing && <EditPostDialog post={post} onClose={() => setIsEditing(false)} />}

      {/* Confirm Modal */}
      <ConfirmModal
        isOpen={isDeleteModalOpen}
        title={t.feed.deletePost}
        message={t.feed.deletePostConfirm}
        onConfirm={handleDelete}
        onClose={() => setIsDeleteModalOpen(false)}
      />

      {/* User Profile Modal */}
      {!disableProfileClick && (
        <UserProfileModal
          userId={post.author_id}
          isOpen={isProfileOpen}
          onClose={() => setIsProfileOpen(false)}
        />
      )}
    </article>
  )
})

export default PostCard
