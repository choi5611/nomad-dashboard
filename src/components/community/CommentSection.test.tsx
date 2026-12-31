import { render, screen, act, fireEvent, within } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { User } from '@supabase/supabase-js'
import { useAuth } from '@/store/useAuth'
import { useStore } from '@/store/useStore'
import CommentSection, { NAV_HIGHLIGHT_MS } from './CommentSection'

// 댓글 페이지(오래된 순 10개씩)를 테스트가 정한다
const h = vi.hoisted(() => ({
  reply: vi.fn(),
  pages: [] as { comments: unknown[]; totalCount: number }[],
  hasNextPage: false,
  isFetchingNextPage: false,
  isLoading: false,
  isError: false, // 첫 페이지 실패 (data 없음)
  isFetchNextPageError: false,
  fetchNextPage: vi.fn(),
  refetch: vi.fn(),
  edit: vi.fn(async () => true),
  inputRef: { current: null as { focus: () => void } | null },
}))

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('react-intersection-observer', () => ({ useInView: () => ({ ref: () => {}, inView: false }) }))
vi.mock('@/hooks/useInfiniteComments', () => ({
  useInfiniteComments: () => ({
    data: h.isLoading || h.isError ? undefined : { pages: h.pages },
    fetchNextPage: h.fetchNextPage,
    hasNextPage: h.isLoading || h.isError ? false : h.hasNextPage,
    isFetchingNextPage: h.isFetchingNextPage,
    isLoading: h.isLoading,
    isError: h.isError || h.isFetchNextPageError,
    isFetchNextPageError: h.isFetchNextPageError,
    refetch: h.refetch,
  }),
}))
vi.mock('@/hooks/useCommentSubmit', () => ({ useCommentSubmit: () => ({ content: '', setContent: vi.fn(), submitting: false, handleSubmit: vi.fn() }) }))
vi.mock('@/hooks/useCommentDelete', () => ({
  useCommentDelete: () => ({ isDeleteModalOpen: false, setIsDeleteModalOpen: vi.fn(), handleDelete: vi.fn(), openDeleteModal: vi.fn() }),
}))
vi.mock('@/hooks/useCommentEdit', () => ({ useCommentEdit: () => h.edit }))
vi.mock('@/hooks/useReplyState', () => ({ useReplyState: () => ({ replyTo: null, inputRef: h.inputRef, handleReplyClick: h.reply, clearReply: vi.fn() }) }))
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
  h.isLoading = false
  h.isError = false
  h.isFetchNextPageError = false
  h.fetchNextPage.mockClear()
  h.refetch.mockClear()
  h.edit.mockClear()
  h.reply.mockClear()
  h.inputRef.current = null
  useAuth.setState({ user: null })
})

describe('CommentSection 알림으로 온 댓글', () => {
  it('아직 안 불러온 페이지에 있으면 다음 페이지를 부르고, 찾으면 멈추고 그 댓글을 강조', () => {
    const { rerender } = render(<CommentSection postId="p1" highlightCommentId="c15" />)
    expect(h.fetchNextPage).toHaveBeenCalledTimes(1)

    h.pages = [page(1), page(11)]
    rerender(<CommentSection postId="p1" highlightCommentId="c15" />)
    expect(h.fetchNextPage).toHaveBeenCalledTimes(1)
    expect(screen.getByText('댓글 15').closest('[class*="group/comment"]')).toHaveClass('ring-cyan-500/50')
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

describe('CommentSection 알림 이동 끝 (onHighlightDone)', () => {
  const done = vi.fn()
  beforeEach(() => {
    vi.useFakeTimers()
    done.mockClear()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('강조할 댓글을 찾으면 강조를 보여 줄 시간이 지난 뒤 한 번 끝낸다', () => {
    const { rerender } = render(<CommentSection postId="p1" highlightCommentId="c3" onHighlightDone={done} />)
    act(() => vi.advanceTimersByTime(NAV_HIGHLIGHT_MS - 1))
    expect(done).not.toHaveBeenCalled()
    act(() => vi.advanceTimersByTime(1))
    expect(done).toHaveBeenCalledTimes(1)

    rerender(<CommentSection postId="p1" highlightCommentId="c3" onHighlightDone={done} />)
    act(() => vi.advanceTimersByTime(NAV_HIGHLIGHT_MS * 2))
    expect(done).toHaveBeenCalledTimes(1)
  })

  it('막혀야 함: 다음 페이지에 있을 수 있으면(아직 못 찾음)·불러오는 중이면 끝내지 않는다', () => {
    render(<CommentSection postId="p1" highlightCommentId="c15" onHighlightDone={done} />)
    h.isLoading = true
    render(<CommentSection postId="p2" highlightCommentId="c3" onHighlightDone={done} />)
    act(() => vi.advanceTimersByTime(NAV_HIGHLIGHT_MS * 3))
    expect(done).not.toHaveBeenCalled()
  })

  it('다음 페이지를 불러와 찾으면 그때부터 잠시 뒤 끝낸다', () => {
    const { rerender } = render(<CommentSection postId="p1" highlightCommentId="c15" onHighlightDone={done} />)
    act(() => vi.advanceTimersByTime(NAV_HIGHLIGHT_MS))
    h.pages = [page(1), page(11)]
    rerender(<CommentSection postId="p1" highlightCommentId="c15" onHighlightDone={done} />)
    act(() => vi.advanceTimersByTime(NAV_HIGHLIGHT_MS))
    expect(done).toHaveBeenCalledTimes(1)
  })

  it('엣지: 지워진 댓글이라 마지막 페이지까지 없으면 기다리지 않고 끝낸다', () => {
    h.hasNextPage = false
    render(<CommentSection postId="p1" highlightCommentId="gone" onHighlightDone={done} />)
    act(() => vi.advanceTimersByTime(NAV_HIGHLIGHT_MS))
    expect(done).toHaveBeenCalledTimes(1)
  })

  it('막혀야 함: 알림으로 온 댓글이 없거나, 끝나기 전에 닫히면(언마운트) 부르지 않는다', () => {
    render(<CommentSection postId="p1" onHighlightDone={done} />)
    const { unmount } = render(<CommentSection postId="p2" highlightCommentId="c3" onHighlightDone={done} />)
    unmount()
    act(() => vi.advanceTimersByTime(NAV_HIGHLIGHT_MS * 2))
    expect(done).not.toHaveBeenCalled()
  })
})

describe('CommentSection 조회 실패 (BUG-03)', () => {
  it('막혀야 함: 댓글 조회가 실패하면 "첫 댓글을 남겨보세요" 대신 오류 카드, 다시 시도 → 다시 조회', () => {
    h.isError = true
    render(<CommentSection postId="p1" />)
    expect(screen.getByText('댓글을 불러오지 못했어요.')).toBeInTheDocument()
    expect(screen.queryByText('첫 번째 댓글을 남겨보세요!')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }))
    expect(h.refetch).toHaveBeenCalledTimes(1)
  })

  it('엣지: 다음 페이지가 실패하면 저절로 다시 부르지 않고(끝없는 요청 방지) 불러온 댓글 아래 다시 시도', () => {
    h.isFetchNextPageError = true
    render(<CommentSection postId="p1" highlightCommentId="c15" />)
    expect(h.fetchNextPage).not.toHaveBeenCalled()
    expect(screen.getByText('댓글 1')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }))
    expect(h.fetchNextPage).toHaveBeenCalledTimes(1)
  })
})

describe('CommentSection 자동 포커스 없음 (BUG-30)', () => {
  it('막혀야 함: 로그인한 채 댓글을 열어도 입력창에 포커스하지 않는다 (휴대폰 키보드가 올라오지 않게)', () => {
    const focus = vi.fn()
    h.inputRef.current = { focus }
    useAuth.setState({ user: { id: 'me' } as User })
    render(<CommentSection postId="p1" />)
    expect(focus).not.toHaveBeenCalled()

    // 로그인 상태가 바뀌어 다시 그려져도 마찬가지
    act(() => useAuth.setState({ user: { id: 'other' } as User }))
    expect(focus).not.toHaveBeenCalled()
  })
})

describe('CommentSection 댓글 속 #태그 (D-11)', () => {
  it('댓글·답글의 #태그를 누르면 # 없이 그 태그로 거름, @멘션·보통 글자는 버튼이 아님', () => {
    const onTagClick = vi.fn()
    h.hasNextPage = false
    h.pages = [{ totalCount: 2, comments: [
      { ...comment(1), content: '여기 #카페 좋아요 @writer' },
      { ...comment(2), parent_id: 'c1', content: '저도 #치앙마이' },
    ] }]
    render(<CommentSection postId="p1" onTagClick={onTagClick} />)
    fireEvent.click(screen.getByRole('button', { name: '#카페' }))
    fireEvent.click(screen.getByRole('button', { name: '#치앙마이' }))
    expect(onTagClick.mock.calls).toEqual([['카페'], ['치앙마이']])
    expect(screen.queryByRole('button', { name: '@writer' })).toBeNull()
  })

  it('엣지: 거를 곳이 없으면(onTagClick 없음) 강조만, 버튼 아님', () => {
    h.hasNextPage = false
    h.pages = [{ totalCount: 1, comments: [{ ...comment(1), content: '#카페' }] }]
    render(<CommentSection postId="p1" />)
    expect(screen.getByText('#카페')).toHaveClass('text-cyan-400')
    expect(screen.queryByRole('button', { name: '#카페' })).toBeNull()
  })
})

describe('CommentSection 댓글 수정', () => {
  it('되어야 함: 내 댓글의 수정을 누르면 그 내용이 든 창이 뜨고, 저장하면 그 댓글만 고친 뒤 닫힌다', async () => {
    h.hasNextPage = false
    useAuth.setState({ user: { id: 'a' } as User })
    render(<CommentSection postId="p1" />)
    fireEvent.click(screen.getAllByRole('button', { name: '수정' })[1])
    const dialog = screen.getByRole('dialog', { name: '댓글 수정' })
    const input = within(dialog).getByLabelText('내용')
    expect(input).toHaveValue('댓글 2')
    expect(input).toHaveAttribute('maxlength', '1000')
    fireEvent.change(input, { target: { value: ' 고친 댓글 ' } })
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: '저장' })) })
    expect(h.edit).toHaveBeenCalledExactlyOnceWith('c2', '고친 댓글')
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('CommentSection 부모가 지워진 답글', () => {
  const reply = (n: number, parent: string) => ({ ...comment(n), parent_id: parent, content: `답글 ${n}` })

  it('되어야 함: 같은 부모의 답글들 위에 "삭제된 댓글이에요."를 한 번만, 다른 댓글은 그대로', () => {
    h.hasNextPage = false
    h.pages = [{ totalCount: 5, comments: [comment(1), reply(2, 'gone'), reply(3, 'c1'), reply(4, 'gone'), comment(5)] }]
    const { container } = render(<CommentSection postId="p1" />)
    const order = Array.from(container.querySelectorAll('.leading-relaxed, p')).map((e) => e.textContent)
    expect(order).toEqual(['댓글 1', '답글 3', '삭제된 댓글이에요.', '답글 2', '답글 4', '댓글 5'])
  })

  it('엣지: 남은 댓글이 그런 답글뿐이어도 "첫 댓글을 남겨보세요"가 아니다', () => {
    h.hasNextPage = false
    h.pages = [{ totalCount: 1, comments: [reply(2, 'gone')] }]
    render(<CommentSection postId="p1" />)
    expect(screen.getByText('답글 2')).toBeInTheDocument()
    expect(screen.queryByText('첫 번째 댓글을 남겨보세요!')).toBeNull()
  })
})

describe('CommentSection 답글', () => {
  const reply = () => fireEvent.click(screen.getAllByRole('button', { name: '답글' })[0])
  afterEach(() => useStore.setState({ isLoginModalOpen: false }))
  it('로그인 전에는 로그인 창을 바로 열고, 로그인했으면 답글 쓰기', () => {
    render(<CommentSection postId="p1" />)
    reply()
    expect(useStore.getState().isLoginModalOpen).toBe(true)
    expect(h.reply).not.toHaveBeenCalled()
    act(() => useStore.setState({ isLoginModalOpen: false }))
    act(() => useAuth.setState({ user: { id: 'me' } as User }))
    reply()
    expect(h.reply).toHaveBeenCalledTimes(1)
    expect(useStore.getState().isLoginModalOpen).toBe(false)
  })
})
