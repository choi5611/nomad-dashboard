import { render, screen, act, fireEvent, within, waitFor } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useStore } from '@/store/useStore'
import CommunitySidebar from './CommunitySidebar'

// 피드 조회: from('searchable_posts')...then → 그 도시 글 / 글 하나 조회: ...eq('id').maybeSingle()
const h = vi.hoisted(() => ({
  feed: [] as Record<string, unknown>[],
  byId: {} as Record<string, Record<string, unknown> | 'error'>,
  byIdCalls: [] as unknown[],
}))

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: vi.fn(() => {
      const filters: Record<string, unknown> = {}
      const q: Record<string, unknown> = {}
      for (const m of ['select', 'order', 'limit', 'lt', 'ilike', 'in', 'returns']) q[m] = () => q
      q.eq = (col: string, v: unknown) => {
        filters[col] = v
        return q
      }
      q.maybeSingle = async () => {
        h.byIdCalls.push(filters.id)
        const row = h.byId[filters.id as string]
        return row === 'error' ? { data: null, error: { message: 'network' } } : { data: row ?? null, error: null }
      }
      q.then = (resolve: (v: unknown) => void) => resolve({ data: h.feed.filter((p) => p.city_id === filters.city_id), error: null })
      return q
    }),
  },
}))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock('react-intersection-observer', () => ({ useInView: () => ({ ref: () => {}, inView: false }) }))
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => false }))
vi.mock('@/hooks/usePostLike', () => ({ usePostLike: () => ({ isLiked: false, likeCount: 0, toggleLike: vi.fn() }) }))
vi.mock('@/hooks/usePostDelete', () => ({
  usePostDelete: () => ({ isDeleteModalOpen: false, setIsDeleteModalOpen: vi.fn(), handleDelete: vi.fn() }),
}))
// 댓글 영역 대역: 펼쳐졌는지와 강조할 댓글 id만 보여 준다
vi.mock('./CommentSection', () => ({
  default: ({ highlightCommentId }: { highlightCommentId?: string }) => <div data-testid="comments">{highlightCommentId ?? ''}</div>,
}))
vi.mock('./UserProfileModal', () => ({ default: () => null }))
vi.mock('./LeaderboardModal', () => ({ default: () => null }))
vi.mock('./PullToRefresh', () => ({ default: ({ children }: { children: React.ReactNode }) => <>{children}</> }))

Element.prototype.scrollIntoView = vi.fn()

const city = (name: string) => ({ name, lat: 0, lng: 0, timezone: 'UTC', countryCode: 'KR', currencyCode: 'KRW' })
const post = (id: string, city_id: string, day: number) => ({
  id, city_id, content: `${id} 내용`, category: 'experience', author_id: 'a', author_username: 'writer', author_avatar_url: null,
  created_at: `2026-12-${String(day).padStart(2, '0')}T00:00:00.000Z`, image_urls: null, likes_count: 0, comments_count: 0,
})
// 서울 최신 10개(첫 페이지)와, 그보다 오래된 11번째 글
const seoulFeed = Array.from({ length: 10 }, (_, i) => post(`s${i}`, 'seoul', 20 - i))
const old = post('old', 'seoul', 1)

const card = (id: string) => screen.getByText(`${id} 내용`).closest('.group') as HTMLElement
const shownIds = () => screen.getAllByText(/ 내용$/).map((el) => el.textContent!.replace(' 내용', ''))
const navigate = (postId: string, commentId?: string) => act(() => useStore.getState().setNavigationTarget({ postId, commentId }))

async function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <CommunitySidebar />
    </QueryClientProvider>,
  )
  await screen.findByText('s0 내용')
  return client
}

beforeEach(() => {
  // 피드 = 각 도시 첫 페이지 (old·b-old는 그보다 오래돼 목록에 없음)
  h.feed = [...seoulFeed, post('b0', 'busan', 21)]
  h.byId = { old, 'b-old': post('b-old', 'busan', 1) }
  h.byIdCalls = []
  vi.mocked(toast.error).mockClear()
  useStore.setState({ selectedCity: city('Seoul'), navigationTarget: null })
})

describe('CommunitySidebar 알림으로 간 글', () => {
  it('11번째 글 알림: 목록에 없던 글을 id로 한 번 가져와 맨 위에 강조, 댓글 알림이면 댓글을 펼쳐 그 댓글로', async () => {
    await mount()
    navigate('old', 'c-11')

    await screen.findByText('old 내용')
    expect(shownIds()[0]).toBe('old')
    expect(card('old')).toHaveClass('border-cyan-500')
    expect(within(card('old')).getByTestId('comments')).toHaveTextContent('c-11')
    expect(h.byIdCalls).toEqual(['old'])
  })

  it('이미 목록에 있는 글은 추가로 가져오지 않고 제자리에서 강조', async () => {
    await mount()
    navigate('s3')
    await act(async () => {})

    expect(card('s3')).toHaveClass('border-cyan-500')
    expect(shownIds().filter((id) => id === 's3')).toHaveLength(1)
    expect(shownIds()[0]).toBe('s0')
    expect(h.byIdCalls).toEqual([])
  })

  it('다른 도시 글: 도시를 바꾼 뒤 그 도시 첫 페이지에 있으면 그 카드가 댓글을 펼친 채 강조', async () => {
    await mount()
    act(() => {
      useStore.getState().setSelectedCity(city('Busan'))
      useStore.getState().setNavigationTarget({ postId: 'b0', commentId: 'c-1' })
    })

    await screen.findByText('b0 내용')
    expect(card('b0')).toHaveClass('border-cyan-500')
    expect(within(card('b0')).getByTestId('comments')).toHaveTextContent('c-1')
    expect(h.byIdCalls).toEqual([])
  })

  it('다른 도시 글: 그 도시 목록에 없으면 가져와 맨 위에 붙인다', async () => {
    await mount()
    act(() => {
      useStore.getState().setSelectedCity(city('Busan'))
      useStore.getState().setNavigationTarget({ postId: 'b-old' })
    })

    await screen.findByText('b-old 내용')
    expect(shownIds()).toEqual(['b-old', 'b0'])
    expect(card('b-old')).toHaveClass('border-cyan-500')
  })

  it('엣지: 붙인 글이 나중에 목록에 들어와도 두 번 보이지 않고 맨 위 그대로', async () => {
    const client = await mount()
    navigate('old')
    await screen.findByText('old 내용')

    // 다시 불러온 목록에 그 글이 들어온 상황 (new는 목록이 갱신됐다는 표시)
    h.feed = [post('new', 'seoul', 25), ...h.feed, old]
    await act(() => client.refetchQueries({ queryKey: ['posts'] }))
    await screen.findByText('new 내용')
    expect(shownIds().filter((id) => id === 'old')).toHaveLength(1)
    expect(shownIds().slice(0, 2)).toEqual(['old', 'new'])
  })

  it('막혀야 함: 다른 도시로 옮기거나 탭으로 거르면 붙인 글은 빠진다', async () => {
    await mount()
    navigate('old')
    await screen.findByText('old 내용')

    fireEvent.click(screen.getByRole('button', { name: '맛집' }))
    await screen.findByText('s0 내용') // 거른 목록이 다 불러와진 뒤
    expect(screen.queryByText('old 내용')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '전체' }))
    await screen.findByText('old 내용')
    act(() => useStore.getState().setSelectedCity(city('Busan')))
    await screen.findByText('b0 내용')
    expect(screen.queryByText('old 내용')).toBeNull()
  })

  it('엣지: 그 사이 지워진 글(결과 없음)이면 아무것도 붙이지 않는다', async () => {
    await mount()
    navigate('gone')
    await waitFor(() => expect(h.byIdCalls).toEqual(['gone']))
    await act(async () => {})

    expect(shownIds()).toEqual(seoulFeed.map((p) => p.id))
  })

  it('가져오기에 실패하면 "글을 불러오지 못했어요"', async () => {
    h.byId.broken = 'error'
    await mount()
    navigate('broken')

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('글을 불러오지 못했어요'))
    expect(toast.error).toHaveBeenCalledTimes(1)
  })
})
