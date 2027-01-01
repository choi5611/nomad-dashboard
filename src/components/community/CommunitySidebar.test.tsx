import { render, screen, act, fireEvent, within, waitFor } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useStore } from '@/store/useStore'
import { useAuth } from '@/store/useAuth'
import type { User } from '@supabase/supabase-js'
import { renderCountingUpdates, rotateGlobe } from '@/test/renderCount'
import CommunitySidebar from './CommunitySidebar'
import { NAV_HIGHLIGHT_MS } from './CommentSection'
import { useLocale } from '@/store/useLocale'
import { defaultAvatar } from '@/utils/media'

// 피드 조회: from('searchable_posts')...then → 그 도시 글(검색·태그 ilike, 커서 lt 반영) / 글 하나 조회: ...eq('id').maybeSingle()
// failFeed: 첫 페이지 조회 실패, failNextPage: 다음 페이지(lt) 조회 실패. tables: 보낸 요청의 테이블, ilikes: 검색 패턴
// 추천 피드: rpc('get_feed') → QA 글을 뺀 h.feed를 그 순서 그대로(= 서버가 매긴 추천순), rpcArgs: 넘긴 인자
const h = vi.hoisted(() => ({
  feed: [] as Record<string, unknown>[],
  byId: {} as Record<string, Record<string, unknown> | 'error'>,
  byIdCalls: [] as unknown[],
  failFeed: false,
  failNextPage: false,
  inView: false,
  tables: [] as string[],
  ilikes: [] as string[],
  rpcArgs: [] as Record<string, unknown>[],
  similar: [] as Record<string, unknown>[],
  people: [] as Record<string, unknown>[],
}))

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: vi.fn((table: string) => {
      const filters: Record<string, unknown> = {}
      const q: Record<string, unknown> = {}
      for (const m of ['select', 'order', 'limit', 'in', 'returns']) q[m] = () => q
      q.eq = (col: string, v: unknown) => {
        filters[col] = v
        return q
      }
      q.lt = (_col: string, v: unknown) => {
        filters.lt = v
        return q
      }
      q.ilike = (_col: string, pattern: string) => {
        h.ilikes.push(pattern)
        filters.ilike = pattern.replace(/^%|%$/g, '')
        return q
      }
      q.maybeSingle = async () => {
        h.byIdCalls.push(filters.id)
        const row = h.byId[filters.id as string]
        return row === 'error' ? { data: null, error: { message: 'network' } } : { data: row ?? null, error: null }
      }
      q.then = (resolve: (v: unknown) => void) => {
        h.tables.push(table)
        if (table === 'listed_profiles') return resolve({ data: h.people, error: null })
        if (h.failFeed || (h.failNextPage && filters.lt)) return resolve({ data: null, error: { message: 'network' } })
        resolve({
          data: h.feed.filter(
            (p) =>
              (filters.city_id === undefined || p.city_id === filters.city_id) &&
              (filters.author_is_test === undefined || !!p.author_is_test === filters.author_is_test) &&
              (!filters.lt || String(p.created_at) < String(filters.lt)) &&
              (!filters.ilike || String(p.content).includes(String(filters.ilike))),
          ),
          error: null,
        })
      }
      return q
    }),
    rpc: vi.fn(async (fn: string, args: Record<string, unknown>) => {
      h.tables.push(`rpc:${fn}`)
      h.rpcArgs.push(args)
      if (h.failFeed) return { data: null, error: { message: 'network' } }
      // 검색이면 서버처럼 맞는 글 → 비슷한 글(h.similar)만
      const q = args.p_query as string | undefined
      const all = h.feed.filter((p) => !p.author_is_test && (!args.p_category || p.category === args.p_category))
      const rows = q === undefined ? all : [...all.filter((p) => String(p.content).includes(q)), ...h.similar.map((p) => ({ ...p, similar_post: true }))]
      return { data: rows.map((p, i) => ({ ...p, score: 100 - i, as_of: '2026-12-29T00:00:00Z' })), error: null }
    }),
  },
}))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock('react-intersection-observer', () => ({ useInView: () => ({ ref: () => {}, inView: h.inView }) }))
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => false }))
vi.mock('@/hooks/usePostLike', () => ({ usePostLike: () => ({ isLiked: false, likeCount: 0, toggleLike: vi.fn() }) }))
vi.mock('@/hooks/usePostDelete', () => ({
  usePostDelete: () => ({ isDeleteModalOpen: false, setIsDeleteModalOpen: vi.fn(), handleDelete: vi.fn() }),
}))
// 댓글 영역 대역: 펼쳐졌는지와 강조할 댓글 id만 보여 주고, "댓글 강조 끝" 버튼으로 강조가 끝난 상황을 만든다
vi.mock('./CommentSection', () => ({
  NAV_HIGHLIGHT_MS: 3000,
  default: ({ highlightCommentId, onHighlightDone }: { highlightCommentId?: string; onHighlightDone?: () => void }) => (
    <div data-testid="comments">
      {highlightCommentId ?? ''}
      <input aria-label="쓰던 댓글" />
      {onHighlightDone && <button onClick={onHighlightDone}>댓글 강조 끝</button>}
    </div>
  ),
}))
vi.mock('./UserProfileModal', () => ({ default: () => null }))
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
const searchBox = () => screen.getByPlaceholderText('글·사용자·태그 검색')
const type = (value: string) => fireEvent.change(searchBox(), { target: { value } })
const navigate = (postId: string, commentId?: string) => act(() => useStore.getState().setNavigationTarget({ postId, commentId }))

function renderSidebar() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <CommunitySidebar />
    </QueryClientProvider>,
  )
  return client
}

async function mount() {
  const client = renderSidebar()
  await screen.findByText('s0 내용')
  return client
}

beforeEach(() => {
  // 피드 = 각 도시 첫 페이지 (old·b-old는 그보다 오래돼 목록에 없음)
  h.feed = [...seoulFeed, post('b0', 'busan', 21)]
  h.byId = { old, 'b-old': post('b-old', 'busan', 1) }
  h.byIdCalls = []
  h.failFeed = false
  h.failNextPage = false
  h.inView = false
  h.tables = []
  h.ilikes = []
  h.rpcArgs = []
  h.similar = []
  h.people = []
  vi.mocked(toast.error).mockClear()
  useStore.setState({ selectedCity: city('Seoul'), navigationTarget: null })
  useAuth.setState({ user: null })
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

  it('막혀야 함: 다른 도시로 옮기거나 검색하면 붙인 글은 빠진다', async () => {
    await mount()
    navigate('old')
    await screen.findByText('old 내용')

    fireEvent.focus(searchBox())
    await screen.findByText('b0 내용') // 추천 목록이 다 불러와진 뒤
    expect(screen.queryByText('old 내용')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '검색 닫기' }))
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

describe('CommunitySidebar 알림 이동은 한 번만 (N4)', () => {
  const scrolls = () => vi.mocked(Element.prototype.scrollIntoView).mock.calls.length
  const target = () => useStore.getState().navigationTarget
  const advance = (ms: number) => act(() => vi.advanceTimersByTime(ms))

  beforeEach(() => {
    // 실제 시간과 함께 흐르는 가짜 타이머 (findBy 대기는 그대로, 강조 시간은 건너뛸 수 있게)
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.mocked(Element.prototype.scrollIntoView).mockClear()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('강조를 잠깐 보여 준 뒤 대상을 지운다: 테두리 사라지고, 사이드바는 열린 채, 댓글 없는 알림', async () => {
    await mount()
    navigate('s3')
    await advance(200)
    expect(card('s3')).toHaveClass('border-cyan-500')
    expect(scrolls()).toBe(1)

    await advance(NAV_HIGHLIGHT_MS)
    expect(target()).toBeNull()
    expect(useStore.getState().isSidebarOpen).toBe(true)
    expect(card('s3')).not.toHaveClass('border-cyan-500')
  })

  it('지운 뒤 그 글이 다시 그려져도(검색 열고 닫기·도시 왕복) 다시 스크롤·강조하지 않는다', async () => {
    await mount()
    navigate('s3')
    await advance(200 + NAV_HIGHLIGHT_MS)
    const before = scrolls()

    fireEvent.focus(searchBox())
    await screen.findByText('s3 내용')
    fireEvent.click(screen.getByRole('button', { name: '검색 닫기' }))
    act(() => useStore.getState().setSelectedCity(city('Busan')))
    await screen.findByText('b0 내용')
    act(() => useStore.getState().setSelectedCity(city('Seoul')))
    await screen.findByText('s3 내용')
    await advance(500)

    expect(scrolls()).toBe(before)
    expect(card('s3')).not.toHaveClass('border-cyan-500')
  })

  it('새 알림은 다시 이동한다 (같은 글이어도)', async () => {
    await mount()
    navigate('s3')
    await advance(200 + NAV_HIGHLIGHT_MS)
    const before = scrolls()

    navigate('s3')
    await advance(200)
    expect(scrolls()).toBe(before + 1)
    expect(card('s3')).toHaveClass('border-cyan-500')
  })

  it('엣지: 강조 중에 다른 글 알림이 오면 이전 타이머가 새 대상을 지우지 않는다', async () => {
    await mount()
    navigate('s3')
    await advance(NAV_HIGHLIGHT_MS - 1000)
    navigate('s5')
    await advance(1500) // s3의 원래 끝 시각을 지남
    expect(target()?.postId).toBe('s5')
    expect(card('s5')).toHaveClass('border-cyan-500')

    await advance(NAV_HIGHLIGHT_MS)
    expect(target()).toBeNull()
  })

  it('엣지: 새 알림과 이전 글의 끝 타이머가 같은 순간이어도(화면 갱신 전) 새 대상은 남는다', async () => {
    await mount()
    navigate('s3')
    await advance(NAV_HIGHLIGHT_MS - 10)
    act(() => {
      useStore.getState().setNavigationTarget({ postId: 's5' })
      vi.advanceTimersByTime(20) // 다시 그리기(이전 타이머 정리) 전에 s3의 끝 타이머가 돈다
    })
    expect(target()?.postId).toBe('s5')
  })

  it('붙인 글(목록에 없던 글)은 대상을 지운 뒤에도 맨 위에 남고, 댓글은 펼친 채', async () => {
    await mount()
    navigate('old', 'c-11')
    await screen.findByText('old 내용')
    fireEvent.click(within(card('old')).getByText('댓글 강조 끝'))
    expect(target()).toBeNull()

    expect(shownIds()[0]).toBe('old')
    expect(card('old')).not.toHaveClass('border-cyan-500')
    expect(within(card('old')).getByTestId('comments').textContent).toBe('') // 펼친 채, 강조할 댓글은 없음
  })

  it('막혀야 함: 계정이 바뀌면(로그아웃) 앞사람이 알림으로 간 글을 위에 남기지 않는다', async () => {
    act(() => useAuth.setState({ user: { id: 'u1' } as User }))
    const client = await mount()
    navigate('old')
    await screen.findByText('old 내용')
    await advance(200 + NAV_HIGHLIGHT_MS)
    expect(shownIds()[0]).toBe('old')

    // App의 로그아웃 처리와 같게: 캐시·이동 대상 비움
    act(() => {
      useAuth.setState({ user: null })
      client.clear()
      useStore.setState({ navigationTarget: null })
    })
    await screen.findByText('s0 내용')
    await advance(500)
    expect(screen.queryByText('old 내용')).toBeNull()
  })

  it('막혀야 함: 댓글 알림은 댓글 영역이 강조를 끝내기 전엔 시간이 지나도 지우지 않는다', async () => {
    await mount()
    navigate('s3', 'c-30')
    await advance(NAV_HIGHLIGHT_MS * 3) // 댓글 페이지를 오래 불러오는 중
    expect(target()).toEqual({ postId: 's3', commentId: 'c-30' })
    expect(within(card('s3')).getByTestId('comments')).toHaveTextContent('c-30')

    fireEvent.click(within(card('s3')).getByText('댓글 강조 끝'))
    expect(target()).toBeNull()
  })

  it('엣지: 댓글 알림인데 댓글을 접으면 기다리지 않고 잠시 뒤 지운다', async () => {
    await mount()
    navigate('s3', 'c-30')
    await advance(200)
    fireEvent.click(within(card('s3')).getByRole('button', { name: '댓글 0' }))
    expect(within(card('s3')).queryByTestId('comments')).not.toBeVisible()

    await advance(NAV_HIGHLIGHT_MS)
    expect(target()).toBeNull()
  })
})

describe('CommunitySidebar 조회 실패 (BUG-03)', () => {
  it('막혀야 함: 피드 조회가 실패하면 "글 없음" 대신 오류 카드, 다시 시도하면 불러온다', async () => {
    h.failFeed = true
    renderSidebar()
    await screen.findByText('글을 불러오지 못했어요.')
    expect(screen.queryByText(/아직 게시글이 없어요/)).toBeNull()

    h.failFeed = false
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }))
    await screen.findByText('s0 내용')
    expect(screen.queryByText('글을 불러오지 못했어요.')).toBeNull()
  })

  it('엣지: 다음 페이지가 실패하면 불러온 글은 두고 아래에 다시 시도, 저절로 다시 부르지 않는다', async () => {
    h.inView = true // 목록 끝이 보이는 상태
    h.failNextPage = true
    await mount()
    await screen.findByText('다음 글을 불러오지 못했어요.')
    expect(shownIds()).toEqual(seoulFeed.map((p) => p.id))
    await act(async () => {})
    const requests = h.tables.length

    h.failNextPage = false
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }))
    await waitFor(() => expect(screen.queryByText('다음 글을 불러오지 못했어요.')).toBeNull())
    expect(h.tables.length).toBe(requests + 1)
  })
})

// 글이 하나도 없는 도시에서 빈 목록 문구를 기다린다
const emptyCity = () => useStore.setState({ selectedCity: city('Empty') })
const empty = (text: string) => screen.findByText(text, { exact: false })

describe('CommunitySidebar 빈 목록 문구 (UX-11)·태그 거르기', () => {
  beforeEach(emptyCity)

  it('걸러서 없을 때는 "첫 글을 써 달라" 대신 무엇으로 걸러서 없는지 알려 준다', async () => {
    renderSidebar()
    await empty('아직 게시글이 없어요.')

    type('없는말')
    await empty("'없는말' 검색 결과가 없어요.")
    expect(screen.queryByText(/첫 번째 소식/)).toBeNull()
  })

  it('본문의 태그를 누르면 TAG 필터로 건다 (검색창에 넣지 않음), 초기화하면 풀린다', async () => {
    h.feed = [{ ...post('s0', 'empty', 20), content: '점심 #카페' }]
    renderSidebar()
    fireEvent.click(await screen.findByRole('button', { name: '#카페' }))
    await waitFor(() => expect(h.ilikes).toEqual(['%#카페%']))
    expect(screen.getByText('태그')).toBeInTheDocument()
    expect(searchBox()).toHaveValue('')
    fireEvent.click(screen.getByRole('button', { name: '필터 초기화' }))
    expect(screen.queryByText('태그')).toBeNull()
  })
})

describe('CommunitySidebar 카테고리 배지 (CH-02)', () => {
  it('카테고리 라벨은 공용 정의에서, 모르는 값은 "기타"', async () => {
    h.feed = [{ ...post('s0', 'seoul', 20), category: 'tip' }, { ...post('s1', 'seoul', 19), category: 'cafe' }, { ...post('s2', 'seoul', 18), category: 'users' }]
    await mount()
    expect(within(card('s0')).getByText('팁')).toBeInTheDocument()
    expect(within(card('s1')).getByText('카페')).toBeInTheDocument()
    expect(within(card('s2')).getByText('기타')).toBeInTheDocument()
  })

  it('막혀야 함: category가 "constructor"인 글(API로 넣을 수 있음)이 있어도 피드가 깨지지 않는다', async () => {
    h.feed = [{ ...post('s0', 'seoul', 20), category: 'constructor' }, post('s1', 'seoul', 19)]
    await mount()
    expect(within(card('s0')).getByText('기타')).toBeInTheDocument()
    expect(screen.getByText('s1 내용')).toBeInTheDocument()
  })
})

describe('CommunitySidebar 글 작성자 아바타 (BUG-34·N22)', () => {
  const avatar = (id: string) => within(card(id)).getByRole('img', { name: 'writer' }).getAttribute('src')

  it('막혀야 함: 사진 없는 같은 작성자의 기본 아바타가 글마다 바뀌지 않는다 (예전엔 글 id로 만듦)', async () => {
    await mount()
    expect(avatar('s0')).toBe(defaultAvatar('a'))
    expect(avatar('s1')).toBe(avatar('s0'))
  })

  it('막혀야 함: 허용 목록 밖 주소는 띄우지 않고 작성자 기본 그림, 허용된 주소는 그대로', async () => {
    h.feed = [
      { ...post('s0', 'seoul', 20), author_avatar_url: 'https://tracker.example/p.png' },
      { ...post('s1', 'seoul', 19), author_avatar_url: 'https://avatars.githubusercontent.com/u/1' },
    ]
    await mount()
    expect(avatar('s0')).toBe(defaultAvatar('a'))
    expect(avatar('s1')).toBe('https://avatars.githubusercontent.com/u/1')
  })
})

describe('CommunitySidebar 글쓴이 국기', () => {
  it('되어야 함: 다른 나라 도시의 글에도 이름 옆에 글쓴이의 접속 국가 국기, 불확실하면 설명에, 모르면 없음', async () => {
    h.feed = [
      { ...post('s0', 'seoul', 20), author_country_code: 'JP', author_country_uncertain: false },
      { ...post('s1', 'seoul', 19), author_country_code: 'VN', author_country_uncertain: true },
      { ...post('s2', 'seoul', 18), author_country_code: null, author_country_uncertain: null },
    ]
    await mount()
    expect(within(card('s0')).getByRole('img', { name: '접속 국가: 일본' })).toHaveTextContent('🇯🇵')
    expect(within(card('s1')).getByRole('img', { name: /^접속 국가: 베트남 · .*정확하지 않을 수 있/ })).toBeInTheDocument()
    expect(within(card('s2')).queryByRole('img', { name: /접속 국가/ })).toBeNull()
  })
})

describe('CommunitySidebar 검색 (맞는 글·비슷한 글·사람·추천)', () => {
  const scope = (name: string, pressed: boolean) => screen.getByRole('button', { name, pressed })
  const headings = () => screen.queryAllByRole('heading', { level: 3 }).map((el) => el.textContent)
  const person = (id: string, username: string) => ({ id, username, avatar_url: null, country_code: null, xp: 0 })

  it('종류 탭과 해시태그 예시가 없고, 평소에는 소제목 없이 그 도시 글만', async () => {
    await mount()
    for (const name of ['전체', '맛집', '카페', '노마드', '#맛집', '#카페']) expect(screen.queryByRole('button', { name })).toBeNull()
    expect(headings()).toEqual([])
    expect(screen.queryByRole('button', { name: '검색 닫기' })).toBeNull()
  })

  it('검색창에 들어오면 추천 게시물(모든 도시), X나 Esc로 닫으면 보던 도시 글로', async () => {
    await mount()
    for (const close of [() => fireEvent.click(screen.getByRole('button', { name: '검색 닫기' })), () => fireEvent.keyDown(searchBox(), { key: 'Escape' })]) {
      fireEvent.focus(searchBox())
      await screen.findByText('b0 내용')
      expect(headings()).toEqual(['추천 게시물'])
      expect(scope('모든 도시', true)).toBeInTheDocument()
      expect(h.rpcArgs.at(-1)).toMatchObject({ p_city: 'seoul', p_query: undefined })
      close()
      await waitFor(() => expect(screen.queryByText('b0 내용')).toBeNull())
      expect(scope('Seoul', true)).toBeInTheDocument()
    }
    expect(h.tables).not.toContain('listed_profiles') // 글자를 치기 전엔 사람을 찾지 않음
  })

  it('글자를 치면 사람 → 맞는 글 → 비슷한 글 순서로 한 화면에', async () => {
    h.similar = [post('t0', 'tokyo', 3)]
    h.people = [person('u1', 'b0킴')]
    await mount()
    type(' b0 ')
    await screen.findByText('t0 내용')
    await screen.findByText('b0킴')
    expect(headings()).toEqual(['사람', '게시물', '비슷한 게시물'])
    expect(shownIds()).toEqual(['b0', 't0'])
    expect(h.rpcArgs.at(-1)).toMatchObject({ p_query: 'b0', p_city: undefined })
  })

  it('맞는 글이 없으면 그 소제목 없이 비슷한 글만, 사람만 있으면 "결과 없음"을 보이지 않음', async () => {
    h.similar = [post('t0', 'tokyo', 3)]
    await mount()
    type('zz')
    await screen.findByText('t0 내용')
    expect(headings()).toEqual(['비슷한 게시물'])

    h.similar = []
    h.people = [person('u1', 'yy')]
    type('yy')
    await screen.findByText('yy')
    expect(headings()).toEqual(['사람'])
    expect(screen.queryByText(/검색 결과가 없어요/)).toBeNull()
  })

  it('막혀야 함: 검색 중 도시·범위를 고르거나 알림으로 가면 검색이 닫힌다', async () => {
    await mount()
    for (const leave of [
      () => fireEvent.click(scope('Seoul', false)),
      () => act(() => useStore.getState().setSelectedCity(city('Busan'))),
      () => navigate('s3'),
    ]) {
      act(() => useStore.setState({ selectedCity: city('Seoul') }))
      type('b0')
      await screen.findByRole('heading', { level: 3, name: '게시물' })
      leave()
      expect(searchBox()).toHaveValue('')
      expect(screen.queryByRole('button', { name: '검색 닫기' })).toBeNull()
    }
  })

  it('검색 결과의 태그를 누르면 모든 도시에서 그 태그로 (다른 도시 글이라 사라지지 않게), 다시 검색하면 태그는 풀림', async () => {
    h.feed = [...seoulFeed, { ...post('b0', 'busan', 21), content: 'b0 #바다' }]
    await mount()
    type('b0')
    await screen.findByRole('heading', { level: 3, name: '게시물' })
    fireEvent.click(await screen.findByRole('button', { name: '#바다' }))
    expect(screen.queryByRole('button', { name: '검색 닫기' })).toBeNull()
    expect(scope('모든 도시', true)).toBeInTheDocument()
    expect(searchBox()).toHaveValue('')
    expect(await screen.findByRole('button', { name: '#바다' })).toBeInTheDocument()
    fireEvent.focus(searchBox())
    expect(screen.queryByText('태그')).toBeNull()
  })

  it('검색이 실패하면 "결과 없음"이 아니라 오류', async () => {
    await mount()
    h.failFeed = true
    type('b0')
    await screen.findByText('글을 불러오지 못했어요.')
    expect(screen.queryByText(/검색 결과가 없어요/)).toBeNull()
  })
})

describe('CommunitySidebar 모든 도시 피드 (D-42)', () => {
  afterEach(async () => {
    await act(() => useLocale.getState().setLocale('ko'))
  })
  const scope = (name: string, pressed: boolean) => screen.getByRole('button', { name, pressed })

  it('막혀야 함: 머리에 리더보드 단추가 없고(프로필 랭크 카드로 옮김), 모든 도시는 줄지 않고 도시 이름만 말줄임 — 전에는 같이 줄어 글자가 오른쪽 단추 위로 넘침', async () => {
    await act(() => useLocale.getState().setLocale('ko', true))
    await mount()
    expect(screen.queryByTitle('리더보드')).toBeNull()
    expect(scope('모든 도시', false)).toHaveClass('shrink-0')
    expect(scope('모든 도시', false)).not.toHaveClass('min-w-0')
    expect(scope('Seoul', true)).toHaveClass('min-w-0')
    expect(scope('Seoul', true)).not.toHaveClass('shrink-0')
  })

  it('되어야 함: 모든 도시를 누르면 도시 구분 없이 보여 주고, 카드마다 어느 도시 글인지, QA 계정 글은 뺌', async () => {
    h.feed.push(post('t0', 'tokyo', 22), { ...post('qa0', 'seoul', 23), author_is_test: true })
    useStore.setState({ cities: [{ ...city('Seoul'), names: { ko: '서울' } }, city('Busan')] })
    await act(() => useLocale.getState().setLocale('ko', true)) // 고른 화면 언어의 도시 이름 (안 고르면 jsdom 브라우저 언어 en)
    await mount()
    expect(screen.queryByText('b0 내용')).toBeNull()
    expect(screen.getByText('qa0 내용')).toBeInTheDocument() // 도시 피드에서는 QA 글도 그대로 (거르는 건 모든 도시만)

    fireEvent.click(scope('모든 도시', false))
    await screen.findByText('b0 내용')
    expect(scope('모든 도시', true)).toBeInTheDocument()
    expect(scope('Seoul', false)).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('모든 도시')
    expect(screen.queryByText('qa0 내용')).toBeNull()
    expect(within(card('s0')).getByText('서울')).toBeInTheDocument() // 등록 도시는 화면 언어 이름
    expect(within(card('b0')).getByText('Busan')).toBeInTheDocument()
    expect(within(card('t0')).getByText('tokyo')).toBeInTheDocument() // 목록에 없는 도시는 저장된 값 그대로

    fireEvent.click(scope('Seoul', false))
    await screen.findByText('qa0 내용')
    expect(screen.queryByText('b0 내용')).toBeNull()
    expect(within(card('s0')).queryByText('서울')).toBeNull() // 한 도시를 볼 때는 도시 이름표 없음
  })

  it('다른 도시를 고르면 그 도시 피드로, 같은 도시를 다시 받으면(도시 목록 새로고침) 모든 도시 그대로', async () => {
    await mount()
    fireEvent.click(scope('모든 도시', false))
    await screen.findByText('b0 내용')

    act(() => useStore.setState({ selectedCity: city('Seoul') })) // 같은 이름의 새 객체
    expect(scope('모든 도시', true)).toBeInTheDocument()

    act(() => useStore.getState().setSelectedCity(city('Busan')))
    expect(scope('Busan', true)).toBeInTheDocument()
    await screen.findByText('b0 내용')
    expect(screen.queryByText('s0 내용')).toBeNull()
  })

  it('알림으로 간 글: 모든 도시를 보다가도 그 도시 피드로 돌아가 강조', async () => {
    await mount()
    fireEvent.click(scope('모든 도시', false))
    await screen.findByText('b0 내용')

    navigate('s3')
    expect(scope('Seoul', true)).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText('b0 내용')).toBeNull())
    expect(card('s3')).toHaveClass('border-cyan-500')
  })

  it('모든 도시는 추천순(서버가 매긴 순서, 보는 도시를 넘김), 한 도시 피드는 그대로 최신순', async () => {
    await mount()
    expect(h.tables).not.toContain('rpc:get_feed')

    fireEvent.click(scope('모든 도시', false))
    await screen.findByText('b0 내용')
    expect(h.rpcArgs).toEqual([expect.objectContaining({ p_city: 'seoul', p_category: undefined })])
    // 가장 최근 글(b0)이 맨 위가 아니라 서버가 준 순서대로
    expect(shownIds()).toEqual([...seoulFeed.map((p) => p.id), 'b0'])
  })

  it('도시를 안 골랐으면 제목이 모든 도시, 전환 버튼 없이 모든 도시 글 (QA 글 뺌)', async () => {
    h.feed.push({ ...post('qa0', 'seoul', 23), author_is_test: true })
    useStore.setState({ selectedCity: null })
    renderSidebar()
    await screen.findByText('b0 내용')
    expect(screen.getByRole('heading', { level: 2, name: '모든 도시' })).toBeVisible()
    expect(screen.queryByRole('group', { name: '피드 범위' })).toBeNull()
    expect(screen.getByText('s0 내용')).toBeInTheDocument()
    expect(screen.queryByText('qa0 내용')).toBeNull()
  })
})

describe('CommunitySidebar 닫히면 Tab 순서·스크린 리더에서 빠짐 (A11Y-03)', () => {
  // jsdom·user-event는 inert로 포커스를 막지 않아 속성으로 확인 (실제 Tab 이동은 브라우저에서)
  const panel = () => screen.getByRole('heading', { level: 2 }).closest('.fixed')!

  it('닫힌 사이드바는 inert, 열면 풀리고 다시 닫으면 다시 inert', async () => {
    useStore.setState({ isSidebarOpen: false })
    renderSidebar()
    expect(panel()).toHaveAttribute('inert')

    act(() => useStore.getState().openSidebar())
    expect(panel()).not.toHaveAttribute('inert')
    expect(screen.getByPlaceholderText('글·사용자·태그 검색')).toBeEnabled()

    act(() => useStore.getState().closeSidebar())
    expect(panel()).toHaveAttribute('inert')
  })
})

describe('CommunitySidebar 사용자 검색 (PERF-08)', () => {
  beforeEach(emptyCity)

  it('사용자 검색은 키 입력마다가 아니라 입력이 멈춘 뒤 한 번만 조회', async () => {
    renderSidebar()
    await empty('아직 게시글이 없어요.')
    h.tables = []

    const input = screen.getByPlaceholderText('글·사용자·태그 검색')
    for (const value of ['노마', '노마드', '노마드킴']) fireEvent.change(input, { target: { value } })
    await empty("'노마드킴' 검색 결과가 없어요.")
    // QA 테스트 계정을 서버가 뺀 목록(listed_profiles 뷰)에서 찾는다 (D-82)
    expect(h.tables.filter((t) => t === 'listed_profiles')).toHaveLength(1)
    expect(h.tables).not.toContain('profiles')
    expect(new Set(h.ilikes)).toEqual(new Set(['%노마드킴%'])) // 중간 입력('노마', '노마드')으로는 묻지 않음
  })
})

describe('CommunitySidebar 다시 그리기 (PERF-11)', () => {
  it('막혀야 함: 피드를 연 채 지구본을 돌려도 피드·글 카드를 다시 그리지 않는다', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const counted = renderCountingUpdates(
      <QueryClientProvider client={client}>
        <CommunitySidebar />
      </QueryClientProvider>,
    )
    await screen.findByText('s0 내용')
    counted.updates = 0
    rotateGlobe(10)
    expect(counted.updates).toBe(0)
  })
})

describe('CommunitySidebar 화면 언어 (D-56)', () => {
  afterEach(async () => {
    await act(() => useLocale.getState().setLocale('ko'))
  })

  it('되어야 함: 연 채로 영어로 바꾸면 검색창·글 카드의 카테고리·댓글 수 라벨이 바로 영어로 (글 내용은 그대로)', async () => {
    h.feed = [{ ...post('s0', 'seoul', 20), category: 'restaurant' }]
    await mount()
    expect(within(card('s0')).getByText('맛집')).toBeInTheDocument()

    await act(() => useLocale.getState().setLocale('en'))
    expect(screen.getByPlaceholderText('Search posts, users, tags')).toBeInTheDocument()
    expect(within(card('s0')).getByText('Food')).toBeInTheDocument()
    expect(within(card('s0')).getByRole('button', { name: '0 comments' })).toBeInTheDocument()
    expect(screen.getByText('s0 내용')).toBeInTheDocument()
  })

  it('엣지: 영어로 걸러서 없을 때 문구도 영어 (검색어가 문장 안에 들어감)', async () => {
    emptyCity()
    await act(() => useLocale.getState().setLocale('en'))
    renderSidebar()
    await empty('No posts yet.')
    fireEvent.change(screen.getByPlaceholderText('Search posts, users, tags'), { target: { value: 'zz' } })
    await empty("No results for 'zz'.")
  })
})

describe('CommunitySidebar 핀이 없는 곳 (건의)', () => {
  const NARA = { ...city('Nara (Nara, Japan)'), countryCode: 'JP' }
  afterEach(() => act(() => useStore.setState({ discoveredCity: null, selectedCity: null })))
  const write = () => fireEvent.click(screen.getByRole('button', { name: '글쓰기' }))

  it('막혀야 함: 지도에 없는 곳에서는 글쓰기 대신 건의 창이 열린다', async () => {
    renderSidebar()
    act(() => useStore.setState({ selectedCity: NARA, discoveredCity: NARA }))
    write()
    expect(await screen.findByRole('dialog', { name: '핀 건의하기' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: '글쓰기' })).toBeNull()
  })

  it('빈 피드의 안내 아래 버튼으로도 건의 창이 열리고, 핀이 있는 도시의 빈 피드에는 그 버튼이 없다', async () => {
    renderSidebar()
    act(() => useStore.setState({ selectedCity: NARA, discoveredCity: NARA }))
    fireEvent.click(await screen.findByRole('button', { name: '핀 건의하기' }))
    expect(await screen.findByRole('dialog', { name: '핀 건의하기' })).toBeInTheDocument()

    act(() => useStore.setState({ selectedCity: city('Tokyo'), discoveredCity: null }))
    expect(await screen.findByText(/아직 게시글이 없어요/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '핀 건의하기' })).toBeNull()
  })

  it('되어야 함: 핀이 있는 도시는 (다른 나라여도) 건의 창이 열리지 않는다', () => {
    renderSidebar()
    act(() => useStore.setState({ selectedCity: { ...city('Tokyo'), countryCode: 'JP' }, discoveredCity: NARA }))
    write()
    expect(screen.queryByRole('dialog', { name: '핀 건의하기' })).toBeNull()
  })
})

it('글쓰기 버튼: 로그인 전에는 로그인 창을 바로 열고 글쓰기 창은 안 엶', async () => {
  await mount()
  fireEvent.click(screen.getByRole('button', { name: '글쓰기' }))
  expect(useStore.getState().isLoginModalOpen).toBe(true)
  useStore.setState({ isLoginModalOpen: false })
})

it('랭킹: 로그인 전에도 피드에서 바로 열고 닫는다 (U5)', async () => {
  await mount()
  fireEvent.click(screen.getByRole('button', { name: '랭킹' }))
  const dialog = screen.getByRole('dialog')
  fireEvent.click(within(dialog).getByRole('button', { name: '닫기' }))
  expect(screen.queryByRole('dialog')).toBeNull()
})

describe('글을 누르면 댓글 펼치기 (U14)', () => {
  const comments = () => screen.queryAllByTestId('comments').length
  it('글 내용을 누르면 펼쳐지고 다시 누르면 접힘, 쓰던 댓글은 다시 펼쳐도 남아 있음', async () => {
    await mount()
    expect(comments()).toBe(0) // 펼친 적 없는 글은 댓글을 받지도 않음
    fireEvent.click(await screen.findByText('s0 내용'))
    expect(screen.getByTestId('comments')).toBeVisible()
    fireEvent.change(screen.getByLabelText('쓰던 댓글'), { target: { value: '반쯤 쓴 댓글' } })
    fireEvent.click(screen.getByText('s0 내용'))
    expect(screen.getByTestId('comments')).not.toBeVisible()
    fireEvent.click(screen.getByText('s0 내용'))
    expect(screen.getByLabelText('쓰던 댓글')).toBeVisible()
    expect(screen.getByLabelText('쓰던 댓글')).toHaveValue('반쯤 쓴 댓글')
  })
  it('막혀야 함: 글자를 끌어 고르는 중에는 펼치지 않음', async () => {
    await mount()
    const text = await screen.findByText('s0 내용')
    const selection = vi.spyOn(window, 'getSelection').mockReturnValue({ toString: () => '내용' } as Selection)
    fireEvent.click(text)
    expect(comments()).toBe(0)
    selection.mockRestore()
  })
})
