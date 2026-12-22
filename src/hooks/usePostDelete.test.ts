import { renderHook, act } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createElement, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider, type InfiniteData } from '@tanstack/react-query'
import type { User } from '@supabase/supabase-js'
import { toast } from 'sonner'
import { useAuth } from '@/store/useAuth'
import type { FeedPost } from './useInfinitePosts'
import { usePostDelete } from './usePostDelete'

const h = vi.hoisted(() => ({ result: { error: null as unknown, count: 1 as number | null } }))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => ({
      delete: () => {
        const q = { eq: () => q, then: (ok: (v: unknown) => void) => ok(h.result) }
        return q
      },
    }),
  },
}))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

const post = (id: string) => ({ id, author_id: 'me' }) as FeedPost
const FEED = ['posts', 'all', 'seoul']

function setup() {
  const client = new QueryClient()
  client.setQueryData<InfiniteData<FeedPost[]>>(FEED, { pages: [[post('a'), post('b')], [post('c')]], pageParams: [null, 'x'] })
  const reset = vi.spyOn(client, 'resetQueries')
  const invalidate = vi.spyOn(client, 'invalidateQueries')
  const onDelete = vi.fn()
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children)
  const { result } = renderHook(() => usePostDelete({ postId: 'b', authorId: 'me', onDelete }), { wrapper })
  const ids = () => client.getQueryData<InfiniteData<FeedPost[]>>(FEED)!.pages.map((page) => page.map((p) => p.id))
  return { result, ids, reset, invalidate, onDelete }
}

beforeEach(() => {
  h.result = { error: null, count: 1 }
  useAuth.setState({ user: { id: 'me' } as User, fetchProfile: vi.fn(async () => {}) })
  vi.mocked(toast.error).mockClear()
})

describe('usePostDelete (BUG-25)', () => {
  it('되어야 함: 지운 글만 캐시에서 빠지고 나머지 페이지·글은 그대로(피드 초기화 없음), 무효화는 한 번', async () => {
    const { result, ids, reset, invalidate, onDelete } = setup()
    await act(() => result.current.handleDelete())

    expect(ids()).toEqual([['a'], ['c']])
    expect(reset).not.toHaveBeenCalled()
    expect(invalidate).toHaveBeenCalledTimes(1)
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['posts'] })
    expect(onDelete).toHaveBeenCalledTimes(1)
  })

  it('막혀야 함: 지워진 행이 없으면(이미 삭제) 캐시를 건드리지 않고 안내', async () => {
    h.result = { error: null, count: 0 }
    const { result, ids, invalidate, onDelete } = setup()
    await act(() => result.current.handleDelete())

    expect(ids()).toEqual([['a', 'b'], ['c']])
    expect(invalidate).not.toHaveBeenCalled()
    expect(onDelete).not.toHaveBeenCalled()
    expect(toast.error).toHaveBeenCalledWith('이미 삭제됐거나 삭제할 수 없는 게시글이에요.')
  })

  it('실패하면 캐시 그대로, 서버 원문 대신 한국어 이유', async () => {
    h.result = { error: { code: '42501', message: 'permission denied for table posts' }, count: null }
    const { result, ids } = setup()
    await act(() => result.current.handleDelete())

    expect(ids()).toEqual([['a', 'b'], ['c']])
    expect(toast.error).toHaveBeenCalledWith('삭제하지 못했어요. 이 작업을 할 권한이 없어요')
  })
})
