import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { User } from '@supabase/supabase-js'
import { useAuth } from '@/store/useAuth'
import MyActivityList from './MyActivityList'

// 내 글·좋아요한 글 조회 결과를 테스트가 정한다 (useInfinitePosts가 돌려주는 값 그대로)
const h = vi.hoisted(() => ({
  status: 'success' as 'pending' | 'error' | 'success',
  pages: [] as { id: string; content: string; category: string }[][],
  hasNextPage: false,
  isFetchNextPageError: false,
  refetch: vi.fn(),
  fetchNextPage: vi.fn(),
}))

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/hooks/useInfinitePosts', () => ({
  useInfinitePosts: () => ({
    data: h.pages.length ? { pages: h.pages } : undefined,
    status: h.status,
    hasNextPage: h.hasNextPage,
    isFetchingNextPage: false,
    isFetchNextPageError: h.isFetchNextPageError,
    refetch: h.refetch,
    fetchNextPage: h.fetchNextPage,
  }),
}))
// 카드 대역: 본문과 카테고리 라벨만
vi.mock('./PostCard', () => ({
  default: ({ post, typeLabel }: { post: { content: string }; typeLabel: string }) => (
    <p>
      {post.content}·{typeLabel}
    </p>
  ),
}))

const post = (id: string, category = 'experience') => ({ id, content: `${id} 내용`, category })

beforeEach(() => {
  h.status = 'success'
  h.pages = []
  h.hasNextPage = false
  h.isFetchNextPageError = false
  h.refetch.mockClear()
  h.fetchNextPage.mockClear()
  useAuth.setState({ user: { id: 'me' } as User })
})

describe('MyActivityList 조회 실패 (BUG-03)', () => {
  it('막혀야 함: 조회가 실패하면 "활동 내역이 없습니다" 대신 오류 카드, 다시 시도 → 다시 조회', () => {
    h.status = 'error'
    render(<MyActivityList />)
    expect(screen.getByRole('alert')).toHaveTextContent('활동 내역을 불러오지 못했어요.')
    expect(screen.queryByText('활동 내역이 없습니다.')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }))
    expect(h.refetch).toHaveBeenCalledTimes(1)
  })

  it('되어야 함: 성공했는데 글이 없으면 그대로 "활동 내역이 없습니다"', () => {
    render(<MyActivityList />)
    expect(screen.getByText('활동 내역이 없습니다.')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('엣지: 다시 받기만 실패(불러온 글 있음)면 글은 그대로 두고 오류 카드를 띄우지 않는다', () => {
    h.status = 'error'
    h.pages = [[post('p1')]]
    render(<MyActivityList />)
    expect(screen.getByText('p1 내용·경험담')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('엣지: 다음 페이지가 실패하면 불러온 글 아래 오류 카드, 다시 시도 → 다음 페이지만 다시', () => {
    h.status = 'error'
    h.pages = [[post('p1')]]
    h.hasNextPage = true
    h.isFetchNextPageError = true
    render(<MyActivityList />)
    expect(screen.getByText('p1 내용·경험담')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('다음 글을 불러오지 못했어요.')
    expect(screen.queryByRole('button', { name: /LOAD 10 MORE/ })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }))
    expect(h.fetchNextPage).toHaveBeenCalledTimes(1)
    expect(h.refetch).not.toHaveBeenCalled()
  })
})

describe('MyActivityList 카테고리 라벨 (CH-02)', () => {
  it('피드와 같은 정의: 카페는 "카페"(예전엔 기타), 없는 카테고리는 "기타"', () => {
    h.pages = [[post('p1', 'tip'), post('p2', 'cafe'), post('p3', 'emergency')]]
    render(<MyActivityList />)
    expect(screen.getByText('p1 내용·팁')).toBeInTheDocument()
    expect(screen.getByText('p2 내용·카페')).toBeInTheDocument()
    expect(screen.getByText('p3 내용·기타')).toBeInTheDocument()
  })
})

describe('MyActivityList 탭 선택 상태 (A11Y-09)', () => {
  it('고른 탭만 aria-pressed=true, 누르면 바뀐다', () => {
    render(<MyActivityList />)
    const posts = screen.getByRole('button', { name: /MY POSTS/ })
    const likes = screen.getByRole('button', { name: /LIKED/ })
    expect(posts).toHaveAttribute('aria-pressed', 'true')
    expect(likes).toHaveAttribute('aria-pressed', 'false')

    fireEvent.click(likes)
    expect(posts).toHaveAttribute('aria-pressed', 'false')
    expect(likes).toHaveAttribute('aria-pressed', 'true')
  })
})

