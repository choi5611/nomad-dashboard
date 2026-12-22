import { renderHook, act } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createElement, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider, type InfiniteData } from '@tanstack/react-query'
import type { User } from '@supabase/supabase-js'
import { toast } from 'sonner'
import type { FeedPost } from './useInfinitePosts'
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
  return { result, cached }
}
const finish = (error: unknown = null) => act(async () => h.pending.shift()!({ error }))

beforeEach(() => {
  h.inserts = 0
  h.deletes = 0
  h.pending = []
  vi.mocked(toast.error).mockClear()
})

describe('usePostLike', () => {
  it('되어야 함: 캐시의 값(liked_by_me, likes_count)을 그대로 보여 주고, 누르면 피드·id로 가져온 글을 먼저 +1 한 뒤 insert 한 번', async () => {
    const { result, cached } = setup()
    expect(result.current.isLiked).toBe(false)
    expect(result.current.likeCount).toBe(3)

    act(() => void result.current.toggleLike())
    expect(cached()).toEqual([true, 4, true, 4])
    await finish()
    expect(cached()).toEqual([true, 4, true, 4])
    expect(h.inserts).toBe(1)
  })

  it('막혀야 함 (BUG-26): 요청 중 연타는 무시해 반대 요청이 엇갈려 가지 않는다, 끝나면 다시 누를 수 있다', async () => {
    const { result, cached } = setup()
    act(() => void result.current.toggleLike())
    act(() => void result.current.toggleLike())
    act(() => void result.current.toggleLike())
    expect(h.inserts).toBe(1)
    expect(h.deletes).toBe(0)
    await finish()
    expect(cached()).toEqual([true, 4, true, 4])

    act(() => void result.current.toggleLike())
    expect(h.inserts).toBe(2)
  })

  it('실패하면 되돌리고 서버 원문 대신 한국어 이유', async () => {
    const { result, cached } = setup()
    act(() => void result.current.toggleLike())
    await finish({ code: '42501', message: 'new row violates row-level security policy for table "likes"' })

    expect(cached()).toEqual([false, 3, false, 3])
    expect(toast.error).toHaveBeenCalledWith('좋아요를 처리하지 못했어요. 이 작업을 할 권한이 없어요')
  })

  it('엣지: 다른 탭에서 이미 눌러 둔 좋아요(23505)는 성공으로 두고 되돌리지 않는다', async () => {
    const { result, cached } = setup()
    act(() => void result.current.toggleLike())
    await finish({ code: '23505', message: 'duplicate key value violates unique constraint "likes_post_id_user_id_key"' })

    expect(cached()).toEqual([true, 4, true, 4])
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('막혀야 함: 로그아웃이면 요청 없이 로그인 안내, 캐시 그대로', async () => {
    const { result, cached } = setup(null)
    await act(() => result.current.toggleLike())

    expect(h.inserts).toBe(0)
    expect(cached()).toEqual([false, 3, false, 3])
    expect(toast.error).toHaveBeenCalledWith('로그인이 필요합니다.')
  })
})
