import { renderHook, act } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createElement, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider, type InfiniteData } from '@tanstack/react-query'
import type { User } from '@supabase/supabase-js'
import { toast } from 'sonner'
import { useAuth } from '@/store/useAuth'
import type { FeedPost } from './useInfinitePosts'
import { usePostDelete } from './usePostDelete'

const h = vi.hoisted(() => ({
  result: { error: null as unknown, count: 1 as number | null },
  // 글 행 삭제·파일 삭제가 일어난 순서
  calls: [] as string[],
  removeResult: { data: [], error: null } as unknown,
  removeThrows: false,
}))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => ({
      delete: () => {
        const q = {
          eq: () => q,
          then: (ok: (v: unknown) => void) => {
            h.calls.push('delete post')
            ok(h.result)
          },
        }
        return q
      },
    }),
    storage: {
      from: (bucket: string) => ({
        remove: async (paths: string[]) => {
          h.calls.push(`remove ${bucket} ${paths.join(',')}`)
          if (h.removeThrows) throw new TypeError('Failed to fetch')
          return h.removeResult
        },
      }),
    },
  },
}))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

const post = (id: string) => ({ id, author_id: 'me' }) as FeedPost
const FEED = ['posts', 'all', 'seoul']

const STORAGE = 'https://proj.supabase.co/storage/v1/object/public'

function setup(imageUrls: string[] = []) {
  const client = new QueryClient()
  client.setQueryData<InfiniteData<FeedPost[]>>(FEED, { pages: [[post('a'), post('b')], [post('c')]], pageParams: [null, 'x'] })
  const reset = vi.spyOn(client, 'resetQueries')
  const invalidate = vi.spyOn(client, 'invalidateQueries')
  const onDelete = vi.fn()
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children)
  const { result } = renderHook(() => usePostDelete({ postId: 'b', authorId: 'me', imageUrls, onDelete }), { wrapper })
  const ids = () => client.getQueryData<InfiniteData<FeedPost[]>>(FEED)!.pages.map((page) => page.map((p) => p.id))
  return { result, ids, reset, invalidate, onDelete }
}

beforeEach(() => {
  h.result = { error: null, count: 1 }
  h.calls = []
  h.removeResult = { data: [], error: null }
  h.removeThrows = false
  vi.stubEnv('VITE_SUPABASE_URL', 'https://proj.supabase.co')
  useAuth.setState({ user: { id: 'me' } as User, fetchProfile: vi.fn(async () => {}) })
  vi.mocked(toast.error).mockClear()
  vi.mocked(toast.success).mockClear()
})
afterEach(() => vi.unstubAllEnvs())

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

describe('usePostDelete 첨부 파일 정리 (D-30)', () => {
  const mine = [`${STORAGE}/post-images/me/a.webp`, `${STORAGE}/post-videos/me/b.mp4`, `${STORAGE}/post-images/me/c.gif`]
  const notMine = [
    `${STORAGE}/post-images/other/x.webp`, // 다른 사람 폴더
    'https://tracker.example/storage/v1/object/public/post-images/me/y.webp', // 다른 서버
    `${STORAGE}/avatars/me/z.webp`, // 글 첨부 버킷이 아님
    'not a url',
  ]

  it('되어야 함: 글 행을 지운 뒤에만 내 파일을 버킷별로 지우고, 남의 파일·외부 주소는 건드리지 않음', async () => {
    const { result, onDelete } = setup([...mine, ...notMine])
    await act(() => result.current.handleDelete())

    expect(h.calls).toEqual(['delete post', 'remove post-images me/a.webp,me/c.gif', 'remove post-videos me/b.mp4'])
    expect(toast.success).toHaveBeenCalledWith('게시글을 삭제했어요.')
    expect(onDelete).toHaveBeenCalledTimes(1)
  })

  it('엣지: 첨부가 없거나 지울 내 파일이 없으면 remove를 부르지 않음', async () => {
    const { result } = setup(notMine)
    await act(() => result.current.handleDelete())
    expect(h.calls).toEqual(['delete post'])
  })

  it.each([
    ['오류를 돌려줌', () => { h.removeResult = { data: null, error: { message: 'Object not found' } } }],
    ['던짐(네트워크)', () => { h.removeThrows = true }],
  ])('파일 정리가 실패해도(%s) 글은 지워졌으니 성공으로 끝남', async (_, fail) => {
    fail()
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { result, ids, onDelete } = setup(mine)
    await act(() => result.current.handleDelete())

    expect(ids()).toEqual([['a'], ['c']])
    expect(toast.success).toHaveBeenCalled()
    expect(toast.error).not.toHaveBeenCalled()
    expect(onDelete).toHaveBeenCalledTimes(1)
    expect(error).toHaveBeenCalled() // 기록은 남김
    error.mockRestore()
  })

  it('막혀야 함: 글 행 삭제가 실패하면 파일을 지우지 않음', async () => {
    h.result = { error: { code: '42501', message: 'permission denied for table posts' }, count: null }
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { result } = setup(mine)
    await act(() => result.current.handleDelete())
    expect(h.calls).toEqual(['delete post'])
    error.mockRestore()
  })

  it('막혀야 함: 지워진 행이 없으면(이미 삭제·남의 글) 파일을 지우지 않음', async () => {
    h.result = { error: null, count: 0 }
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { result } = setup(mine)
    await act(() => result.current.handleDelete())
    expect(h.calls).toEqual(['delete post'])
    warn.mockRestore()
  })

  it('막혀야 함: 작성자가 아니면 행도 파일도 지우지 않음', async () => {
    useAuth.setState({ user: { id: 'other' } as User })
    const { result } = setup(mine)
    await act(() => result.current.handleDelete())
    expect(h.calls).toEqual([])
  })
})
