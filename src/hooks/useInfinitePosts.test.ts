import { renderHook, waitFor, act } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createElement, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider, type InfiniteData } from '@tanstack/react-query'
import type { User } from '@supabase/supabase-js'
import { useAuth } from '@/store/useAuth'
import { useInfinitePosts, updateCachedPost, type FeedPost } from './useInfinitePosts'

// supabase.from(table)의 체인 호출을 기록하고, 테이블마다 테스트가 정한 행을 돌려준다 (sent: 실제로 보낸 요청 순서)
type Call = { table: string; ops: unknown[][] }
const h = vi.hoisted(() => ({
  calls: [] as Call[], sent: [] as string[], rows: {} as Record<string, unknown[]>, blocked: new Set<string>(),
  rpcArgs: [] as Record<string, unknown>[], rpcRows: [] as unknown[], rpcError: null as unknown,
}))
vi.mock('./useBlocks', () => ({ useBlocks: () => ({ blockedIds: h.blocked }) }))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) => {
      const call: Call = { table, ops: [] }
      h.calls.push(call)
      const q: Record<string, unknown> = {}
      for (const m of ['select', 'order', 'limit', 'lt', 'eq', 'in', 'ilike', 'returns']) {
        q[m] = (...args: unknown[]) => {
          call.ops.push([m, ...args])
          return q
        }
      }
      q.then = (resolve: (v: unknown) => void) => {
        h.sent.push(table)
        resolve({ data: h.rows[table] ?? [], error: null })
      }
      return q
    },
    rpc: (fn: string, args: Record<string, unknown>) => {
      h.sent.push(`rpc:${fn}`)
      h.rpcArgs.push(args)
      return Promise.resolve({ data: h.rpcError ? null : h.rpcRows, error: h.rpcError })
    },
  },
}))

const row = (id: string, minute = 0) => ({
  id, content: `${id} 내용`, category: 'tip', created_at: `2026-12-22T00:${String(minute).padStart(2, '0')}:00+00:00`,
  author_id: 'a', author_username: 'writer', author_avatar_url: null, image_urls: null, likes_count: 1, comments_count: 0, city_id: 'seoul',
})
const ops = (table: string, op: string) => h.calls.filter((c) => c.table === table).flatMap((c) => c.ops.filter((o) => o[0] === op))

function setup(props: Parameters<typeof useInfinitePosts>[0]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children)
  return renderHook(() => useInfinitePosts(props), { wrapper })
}

beforeEach(() => {
  h.calls = []
  h.sent = []
  h.rows = {}
  h.blocked = new Set()
  h.rpcArgs = []
  h.rpcRows = []
  h.rpcError = null
  useAuth.setState({ user: { id: 'me' } as User })
})

describe('useInfinitePosts 차단한 사람의 글 (D-44)', () => {
  it('되어야 함: 내가 차단한 사람의 글은 빼고, 다음 페이지 커서는 받은 그대로', async () => {
    h.blocked = new Set(['blocked'])
    h.rows = { searchable_posts: Array.from({ length: 10 }, (_, i) => ({ ...row(`p${i}`, 59 - i), author_id: i >= 8 ? 'blocked' : 'a' })) }
    const { result } = setup({ category: 'all' })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    expect(result.current.data!.pages[0].map((p) => p.id)).toEqual(['p0', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7'])
    // 마지막(차단한 사람의) 글 시각으로 다음 페이지를 받는다 (빼고 나서 셌으면 일찍 끝나거나 같은 글을 다시 받음)
    expect(result.current.hasNextPage).toBe(true)
    await act(() => result.current.fetchNextPage())
    expect(ops('searchable_posts', 'lt')).toEqual([['lt', 'created_at', row('p9', 50).created_at]])
  })

  it('엣지: 차단한 사람이 없으면 그대로, 작성자를 모르는 글(null)도 그대로', async () => {
    h.blocked = new Set(['someone'])
    h.rows = { searchable_posts: [row('p1'), { ...row('p2'), author_id: null }] }
    const { result } = setup({ category: 'all' })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data!.pages[0].map((p) => p.id)).toEqual(['p1', 'p2'])
  })
})

describe('useInfinitePosts 좋아요 여부 (PERF-05)', () => {
  it('되어야 함: 한 페이지에 글 조회 1번 + 내 좋아요 조회 1번(그 페이지 글 id로), 글마다 liked_by_me', async () => {
    h.rows = { searchable_posts: [row('p1'), row('p2'), row('p3')], likes: [{ post_id: 'p2' }] }
    const { result } = setup({ category: 'all', cityId: 'seoul' })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    expect(result.current.data!.pages[0].map((p) => [p.id, p.liked_by_me])).toEqual([['p1', false], ['p2', true], ['p3', false]])
    expect(h.sent).toEqual(['searchable_posts', 'likes'])
    expect(ops('likes', 'eq')).toEqual([['eq', 'user_id', 'me']])
    expect(ops('likes', 'in')).toEqual([['in', 'post_id', ['p1', 'p2', 'p3']]])
  })

  it('막혀야 함: 로그아웃이면 좋아요를 묻지 않고 모두 false', async () => {
    useAuth.setState({ user: null })
    h.rows = { searchable_posts: [row('p1')], likes: [{ post_id: 'p1' }] }
    const { result } = setup({ category: 'all', cityId: 'seoul' })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    expect(result.current.data!.pages[0][0].liked_by_me).toBe(false)
    expect(h.sent).toEqual(['searchable_posts'])
  })

  it('PERF-06: 검색용 search_blob은 받지 않고 카드에 쓰는 컬럼만', async () => {
    h.rows = { searchable_posts: [row('p1')] }
    const { result } = setup({ category: 'all', cityId: 'seoul' })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    const columns = String(ops('searchable_posts', 'select')[0][1])
    expect(columns).not.toContain('search_blob')
    expect(columns).not.toBe('*')
    for (const c of ['id', 'content', 'created_at', 'likes_count', 'comments_count', 'city_id', 'image_urls']) expect(columns).toContain(c)
  })
})

describe('useInfinitePosts 좋아요한 글 (PERF-07)', () => {
  // 좋아요 10개 = 한 페이지 (좋아요한 시각 최신순). 글은 순서 없이 온다
  const likes = Array.from({ length: 10 }, (_, i) => ({ post_id: `l${i}`, created_at: `2026-12-21T10:${String(59 - i).padStart(2, '0')}:00.123456+00:00` }))

  it('되어야 함: likes를 10개씩 넘기고 그 글 10개만 가져와 좋아요한 순으로, 다음 커서는 likes.created_at', async () => {
    h.rows = { likes, searchable_posts: [...likes].reverse().map((l, i) => row(l.post_id, i)) }
    const { result } = setup({ category: 'all', likedByUserId: 'me' })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    expect(result.current.data!.pages[0].map((p) => p.id)).toEqual(likes.map((l) => l.post_id))
    expect(result.current.data!.pages[0].every((p) => p.liked_by_me)).toBe(true)
    expect(ops('likes', 'limit')).toEqual([['limit', 10]])
    expect(ops('searchable_posts', 'in')).toEqual([['in', 'id', likes.map((l) => l.post_id)]])
    // 내 좋아요 목록이라 좋아요 여부를 다시 묻지 않음 (likes 조회는 커서용 1번)
    expect(h.sent).toEqual(['likes', 'searchable_posts'])
    expect(result.current.hasNextPage).toBe(true)

    h.calls = []
    h.sent = []
    h.rows = { likes: [], searchable_posts: [] }
    await act(() => result.current.fetchNextPage())
    expect(ops('likes', 'lt')).toEqual([['lt', 'created_at', likes[9].created_at]])
    expect(ops('searchable_posts', 'lt')).toEqual([]) // 글 작성 시각 커서는 쓰지 않음
  })

  it('엣지: 좋아요한 글이 없으면 글을 조회하지 않고 빈 목록', async () => {
    const { result } = setup({ category: 'all', likedByUserId: 'me' })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    expect(result.current.data!.pages[0]).toEqual([])
    expect(h.sent).toEqual(['likes'])
    expect(result.current.hasNextPage).toBe(false)
  })
})

describe('useInfinitePosts 검색 (PERF-08)', () => {
  it('막혀야 함: 해시태그의 %, _ 는 와일드카드가 아니라 글자 그대로 찾는다', async () => {
    const { result } = setup({ category: 'all', cityId: 'seoul', hashtag: 'tag_1' })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    expect(ops('searchable_posts', 'ilike')).toEqual([
      ['ilike', 'search_blob', '%#tag\\_1%'],
    ])
  })
})

describe('useInfinitePosts 모든 도시 (D-42)', () => {
  it('되어야 함: QA 계정 글을 빼라고 하면 author_is_test = false로 거르고, 도시는 거르지 않음', async () => {
    const { result } = setup({ category: 'all', excludeTestAccounts: true })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(ops('searchable_posts', 'eq')).toEqual([['eq', 'author_is_test', false]])
  })

  it('막혀야 함: 그 밖의 목록(도시 피드·내 글)은 QA 글을 거르지 않음', async () => {
    const city = setup({ category: 'all', cityId: 'Seoul' })
    await waitFor(() => expect(city.result.current.isSuccess).toBe(true))
    const mine = setup({ category: 'all', authorId: 'qa' })
    await waitFor(() => expect(mine.result.current.isSuccess).toBe(true))
    expect(ops('searchable_posts', 'eq')).toEqual([['eq', 'city_id', 'seoul'], ['eq', 'author_id', 'qa']])
  })
})

describe('useInfinitePosts 추천순 (D-42 추천)', () => {
  const ranked = (n: number) => Array.from({ length: n }, (_, i) => ({ ...row(`r${i}`), score: 100 - i, as_of: '2026-12-29T00:00:00+00:00' }))

  it('되어야 함: 글 뷰 대신 get_feed를 보는 도시와 부르고, 다음 페이지는 마지막 글의 (기준 시각, 점수, id)로', async () => {
    h.rpcRows = ranked(10)
    h.rows = { likes: [{ post_id: 'r1' }] }
    const { result } = setup({ category: 'all', recommended: true, viewCity: 'Tokyo' })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    expect(h.sent).toEqual(['rpc:get_feed', 'likes'])
    expect(h.rpcArgs).toEqual([{ p_city: 'Tokyo', p_category: undefined, p_as_of: undefined, p_after_score: undefined, p_after_id: undefined, p_limit: 10 }])
    expect(result.current.data!.pages[0].slice(0, 2).map((p) => [p.id, p.liked_by_me])).toEqual([['r0', false], ['r1', true]])

    h.rpcRows = ranked(3)
    await act(() => result.current.fetchNextPage())
    expect(h.rpcArgs[1]).toMatchObject({ p_city: 'Tokyo', p_as_of: '2026-12-29T00:00:00+00:00', p_after_score: 91, p_after_id: 'r9' })
    // 10개보다 적게 오면 끝
    await waitFor(() => expect(result.current.data!.pages).toHaveLength(2))
    expect(result.current.hasNextPage).toBe(false)
    expect(ops('searchable_posts', 'select')).toEqual([])
  })

  it('엣지: 카테고리를 고르면 같이 넘기고, 차단한 사람 글은 빼도 커서는 받은 그대로', async () => {
    h.blocked = new Set(['blocked'])
    h.rpcRows = ranked(10).map((r, i) => (i === 9 ? { ...r, author_id: 'blocked' } : r))
    const { result } = setup({ category: 'cafe', recommended: true })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    expect(h.rpcArgs[0]).toMatchObject({ p_city: undefined, p_category: 'cafe' })
    expect(result.current.data!.pages[0]).toHaveLength(9)
    await act(() => result.current.fetchNextPage())
    expect(h.rpcArgs[1]).toMatchObject({ p_after_score: 91, p_after_id: 'r9' })
  })

  it('검색어는 앞뒤 공백을 떼고 100자까지 넘기고, 다음 페이지에도 같이', async () => {
    h.rpcRows = ranked(10).map((r, i) => ({ ...r, similar_post: i > 4 }))
    const { result } = setup({ category: 'all', recommended: true, viewCity: 'Tokyo', searchQuery: ` 라멘 ${'x'.repeat(200)}` })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    await act(() => result.current.fetchNextPage())
    expect(h.rpcArgs.map((a) => a.p_city)).toEqual([undefined, undefined]) // 보는 도시는 검색에 보내지 않음
    expect(h.rpcArgs.map((a) => a.p_query)).toEqual(Array(2).fill(`라멘 ${'x'.repeat(97)}`))
    expect(result.current.data!.pages[0].filter((p) => p.similar_post)).toHaveLength(5)
  })

  it('막혀야 함: get_feed가 실패하면 빈 피드가 아니라 오류', async () => {
    h.rpcError = { message: 'boom' }
    const { result } = setup({ category: 'all', recommended: true })
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.data).toBeUndefined()
  })
})

describe('updateCachedPost', () => {
  const post = (id: string) => ({ id, likes_count: 1, liked_by_me: false }) as FeedPost

  it('피드 페이지와 id로 가져온 글을 같이 고치고, null이면 빼며, 다른 글·다른 모양의 캐시는 그대로', () => {
    const client = new QueryClient()
    const feed: InfiniteData<FeedPost[]> = { pages: [[post('a'), post('b')], [post('c')]], pageParams: [null, 'x'] }
    client.setQueryData(['posts', 'all'], feed)
    client.setQueryData(['posts', 'byId', 'b'], post('b'))
    client.setQueryData(['posts', 'count'], 7)

    updateCachedPost(client, 'b', (p) => ({ ...p, liked_by_me: true }))
    expect(client.getQueryData<InfiniteData<FeedPost[]>>(['posts', 'all'])!.pages[0][1].liked_by_me).toBe(true)
    expect(client.getQueryData<FeedPost>(['posts', 'byId', 'b'])!.liked_by_me).toBe(true)

    updateCachedPost(client, 'b', () => null)
    const after = client.getQueryData<InfiniteData<FeedPost[]>>(['posts', 'all'])!
    expect(after.pages.map((page) => page.map((p) => p.id))).toEqual([['a'], ['c']])
    expect(after.pages[0][0]).toBe(feed.pages[0][0]) // 다른 글은 같은 객체 (카드 다시 그리기 없음)
    expect(after.pageParams).toEqual([null, 'x'])
    expect(client.getQueryData(['posts', 'byId', 'b'])).toBeNull()
    expect(client.getQueryData(['posts', 'count'])).toBe(7)
  })
})
