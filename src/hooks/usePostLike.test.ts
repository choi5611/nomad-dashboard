import { renderHook, act } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createElement, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider, InfiniteQueryObserver, type InfiniteData } from '@tanstack/react-query'
import type { User } from '@supabase/supabase-js'
import { toast } from 'sonner'
import type { FeedPost } from './useInfinitePosts'
import { useStore } from '@/store/useStore'
import { usePostLike } from './usePostLike'

// likes insert/delete 응답을 테스트가 직접 끝낸다 (요청 중 연타 재현)
const h = vi.hoisted(() => ({
  inserts: 0,
  deletes: 0,
  pending: [] as ((v: { error: unknown }) => void)[],
}))
const respond = () => new Promise<{ error: unknown }>((resolve) => h.pending.push(resolve))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => ({
      insert: () => {
        h.inserts++
        return respond()
      },
      delete: () => {
        h.deletes++
        const q = { eq: () => q, then: (ok: (v: unknown) => void, fail: (e: unknown) => void) => respond().then(ok, fail) }
        return q
      },
    }),
  },
}))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

const me = { id: 'me' } as User
const post = { id: 'p1', likes_count: 3, liked_by_me: false } as FeedPost
const FEED = ['posts', 'all', 'seoul']
const BY_ID = ['posts', 'byId', 'p1']

function setup(user: User | null = me) {
  const client = new QueryClient()
  client.setQueryData<InfiniteData<FeedPost[]>>(FEED, { pages: [[post]], pageParams: [null] })
  client.setQueryData(BY_ID, post)
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children)
  const { result } = renderHook(() => usePostLike(post, user), { wrapper })
  const cached = () => {
    const p = client.getQueryData<InfiniteData<FeedPost[]>>(FEED)!.pages[0][0]
    const byId = client.getQueryData<FeedPost>(BY_ID)!
    return [p.liked_by_me, p.likes_count, byId.liked_by_me, byId.likes_count]
  }
  // 누르기 (취소를 기다린 뒤 캐시를 고치고 요청을 보내는 데까지, 응답은 finish로)
  const click = () => act(async () => void result.current.toggleLike())
  return { result, cached, client, click }
}
const finish = (error: unknown = null) => act(async () => h.pending.shift()!({ error }))
// 테스트가 끝낼 시점을 정하는 조회 응답
function deferred<T>() {
  let resolve!: (v: T) => void
  const promise = new Promise<T>((r) => (resolve = r))
  return { promise, resolve }
}

beforeEach(() => {
  h.inserts = 0
  h.deletes = 0
  h.pending = []
  vi.mocked(toast.error).mockClear()
})

describe('usePostLike', () => {
  it('되어야 함: 캐시의 값(liked_by_me, likes_count)을 그대로 보여 주고, 누르면 피드·id로 가져온 글을 먼저 +1 한 뒤 insert 한 번', async () => {
    const { result, cached, click } = setup()
    expect(result.current.isLiked).toBe(false)
    expect(result.current.likeCount).toBe(3)

    await click()
    expect(cached()).toEqual([true, 4, true, 4])
    await finish()
    expect(cached()).toEqual([true, 4, true, 4])
    expect(h.inserts).toBe(1)
  })

  it('막혀야 함 (BUG-26): 요청 중 연타는 무시해 반대 요청이 엇갈려 가지 않는다, 끝나면 다시 누를 수 있다', async () => {
    const { result, cached } = setup()
    await act(async () => {
      void result.current.toggleLike()
      void result.current.toggleLike()
      void result.current.toggleLike()
    })
    expect(h.inserts).toBe(1)
    expect(h.deletes).toBe(0)
    await finish()
    expect(cached()).toEqual([true, 4, true, 4])

    await act(async () => void result.current.toggleLike())
    expect(h.inserts).toBe(2)
  })

  it('실패하면 되돌리고 서버 원문 대신 한국어 이유', async () => {
    const { cached, click } = setup()
    await click()
    await finish({ code: '42501', message: 'new row violates row-level security policy for table "likes"' })

    expect(cached()).toEqual([false, 3, false, 3])
    expect(toast.error).toHaveBeenCalledWith('좋아요를 처리하지 못했어요. 이 작업을 할 권한이 없어요')
  })

  it('엣지: 다른 탭에서 이미 눌러 둔 좋아요(23505)는 성공으로 두고 되돌리지 않는다', async () => {
    const { cached, click } = setup()
    await click()
    await finish({ code: '23505', message: 'duplicate key value violates unique constraint "likes_post_id_user_id_key"' })

    expect(cached()).toEqual([true, 4, true, 4])
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('막혀야 함: 로그아웃이면 요청 없이 로그인 창을 바로 엶, 캐시 그대로', async () => {
    const { result, cached } = setup(null)
    await act(() => result.current.toggleLike())

    expect(h.inserts).toBe(0)
    expect(cached()).toEqual([false, 3, false, 3])
    expect(toast.error).not.toHaveBeenCalled()
    expect(useStore.getState().isLoginModalOpen).toBe(true)
    useStore.setState({ isLoginModalOpen: false })
  })
})

describe('usePostLike 요청 중 다시 받은 목록 (N27)', () => {
  it('막혀야 함: 누르기 전에 시작한 새로고침이 옛 값(안 누름)을 가져와도 좋아요를 덮어쓰지 않는다', async () => {
    const { cached, client, click } = setup()
    const stale = deferred<FeedPost>()
    const refetch = client.fetchQuery({ queryKey: BY_ID, queryFn: () => stale.promise })

    await click()
    await act(async () => {
      stale.resolve(post) // 누르기 전 값 (liked_by_me false, 3)
      await refetch
    })
    expect(cached()).toEqual([true, 4, true, 4])
    await finish()
    expect(cached()).toEqual([true, 4, true, 4])
  })

  it('요청 중에 다시 받은 목록이 옛 값을 가져오면, 요청이 끝난 뒤 다시 맞춘다 (개수를 두 번 더하지 않음)', async () => {
    const { cached, client, click } = setup()
    await click()
    act(() => {
      client.setQueryData<InfiniteData<FeedPost[]>>(FEED, { pages: [[post]], pageParams: [null] })
      client.setQueryData(BY_ID, post)
    })
    expect(cached()).toEqual([false, 3, false, 3])

    await finish()
    expect(cached()).toEqual([true, 4, true, 4])
  })

  it('엣지: 그 사이 다시 받은 값이 이미 서버 결과(눌림)면 그대로 둔다', async () => {
    const { cached, client, click } = setup()
    await click()
    act(() => client.setQueryData(BY_ID, { ...post, liked_by_me: true, likes_count: 7 })) // 다른 사람 좋아요까지 반영된 값
    await finish()
    expect(cached()).toEqual([true, 4, true, 7])
  })

  it('엣지: 실패해 되돌릴 때 그 사이 받은 값이 이미 안 누름이면 개수를 또 빼지 않는다', async () => {
    const { cached, client, click } = setup()
    await click()
    act(() => client.setQueryData(BY_ID, post))
    await finish({ code: '42501', message: 'denied' })
    expect(cached()).toEqual([false, 3, false, 3])
  })

  it('막혀야 함: 처음 불러오는 목록(아직 데이터 없음)은 취소하지 않는다 — 첫 화면이 로딩에서 멈추지 않게', async () => {
    const { client, click } = setup()
    const first = deferred<FeedPost[]>()
    const loading = client.fetchQuery({ queryKey: ['posts', 'restaurant', 'seoul'], queryFn: () => first.promise })

    await click()
    await act(async () => {
      first.resolve([post])
      await expect(loading).resolves.toEqual([post])
    })
    expect(client.getQueryData(['posts', 'restaurant', 'seoul'])).toEqual([post])
  })

  it('막혀야 함: 불러오는 중인 다음 페이지는 취소하지 않는다(무한 스크롤이 멈추지 않게), 옛 값을 가져와도 요청이 끝나면 다시 맞춘다', async () => {
    const { client, click } = setup()
    const next = deferred<FeedPost[]>()
    const key = ['posts', 'all', 'busan']
    client.setQueryData<InfiniteData<FeedPost[], number>>(key, { pages: [[post]], pageParams: [0] })
    const observer = new InfiniteQueryObserver<FeedPost[], Error, InfiniteData<FeedPost[]>, string[], number>(client, {
      queryKey: key,
      queryFn: () => next.promise,
      initialPageParam: 0,
      getNextPageParam: (_last, all) => all.length,
    })
    const nextPage = observer.fetchNextPage()

    await click()
    await act(async () => {
      next.resolve([{ ...post, id: 'p2' }])
      await nextPage
    })
    const pages = () => client.getQueryData<InfiniteData<FeedPost[]>>(key)!.pages
    expect(pages()).toHaveLength(2)
    expect(pages()[0][0].liked_by_me).toBe(false) // 다음 페이지가 누르기 전 첫 페이지를 들고 와 덮어씀

    await finish()
    expect(pages()[0][0]).toMatchObject({ liked_by_me: true, likes_count: 4 })
  })
})
