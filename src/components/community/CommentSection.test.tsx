import { render, screen } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import CommentSection from './CommentSection'

// 댓글 페이지(오래된 순 10개씩)를 테스트가 정한다
const h = vi.hoisted(() => ({
  pages: [] as { comments: unknown[]; totalCount: number }[],
  hasNextPage: false,
  isFetchingNextPage: false,
  fetchNextPage: vi.fn(),
}))

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('react-intersection-observer', () => ({ useInView: () => ({ ref: () => {}, inView: false }) }))
vi.mock('@/hooks/useInfiniteComments', () => ({
  useInfiniteComments: () => ({
    data: { pages: h.pages },
    fetchNextPage: h.fetchNextPage,
    hasNextPage: h.hasNextPage,
    isFetchingNextPage: h.isFetchingNextPage,
    isLoading: false,
  }),
}))
vi.mock('@/hooks/useCommentSubmit', () => ({ useCommentSubmit: () => ({ content: '', setContent: vi.fn(), submitting: false, handleSubmit: vi.fn() }) }))
vi.mock('@/hooks/useCommentDelete', () => ({
  useCommentDelete: () => ({ isDeleteModalOpen: false, setIsDeleteModalOpen: vi.fn(), handleDelete: vi.fn(), openDeleteModal: vi.fn() }),
}))
vi.mock('@/hooks/useReplyState', () => ({ useReplyState: () => ({ replyTo: null, inputRef: { current: null }, handleReplyClick: vi.fn(), clearReply: vi.fn() }) }))
vi.mock('./CommentInput', () => ({ default: () => null }))
vi.mock('./UserProfileModal', () => ({ default: () => null }))

Element.prototype.scrollIntoView = vi.fn()

const comment = (n: number) => ({
  id: `c${n}`, content: `댓글 ${n}`, created_at: '2026-12-22T00:00:00.000Z', parent_id: null,
  author: { id: 'a', username: 'writer', avatar_url: null },
})
const page = (from: number) => ({ comments: Array.from({ length: 10 }, (_, i) => comment(from + i)), totalCount: 25 })

beforeEach(() => {
  h.pages = [page(1)]
  h.hasNextPage = true
  h.isFetchingNextPage = false
  h.fetchNextPage.mockClear()
})

describe('CommentSection 알림으로 온 댓글', () => {
  it('아직 안 불러온 페이지에 있으면 다음 페이지를 부르고, 찾으면 멈추고 그 댓글을 강조', () => {
    const { rerender } = render(<CommentSection postId="p1" highlightCommentId="c15" />)
    expect(h.fetchNextPage).toHaveBeenCalledTimes(1)

    h.pages = [page(1), page(11)]
    rerender(<CommentSection postId="p1" highlightCommentId="c15" />)
    expect(h.fetchNextPage).toHaveBeenCalledTimes(1)
    expect(screen.getByText('댓글 15').closest('.group')).toHaveClass('ring-cyan-500/50')
  })

  it('막혀야 함: 이미 불러온 댓글이거나 알림으로 온 게 아니면 더 부르지 않는다', () => {
    render(<CommentSection postId="p1" highlightCommentId="c3" />)
    render(<CommentSection postId="p2" />)
    expect(h.fetchNextPage).not.toHaveBeenCalled()
  })

  it('엣지: 지워진 댓글이라 끝까지 없거나 불러오는 중이면 더 부르지 않는다', () => {
    h.hasNextPage = false
    render(<CommentSection postId="p1" highlightCommentId="gone" />)
    h.hasNextPage = true
    h.isFetchingNextPage = true
    render(<CommentSection postId="p2" highlightCommentId="gone" />)
    expect(h.fetchNextPage).not.toHaveBeenCalled()
  })
})
