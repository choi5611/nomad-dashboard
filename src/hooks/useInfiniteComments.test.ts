import { renderHook, waitFor, act } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import { createElement, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useInfiniteComments } from './useInfiniteComments'

// 페이지마다 select에 넘긴 옵션(count)을 기록. 댓글 25개 = 10·10·5
const h = vi.hoisted(() => ({ selectOptions: [] as unknown[], blocked: new Set<string>() }))
vi.mock('./useBlocks', () => ({ useBlocks: () => ({ blockedIds: h.blocked }) }))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => {
      let range: [number, number] = [0, 0]
      let options: { count?: string } | undefined
      const q: Record<string, unknown> = {
        select: (_cols: string, opts?: { count?: string }) => {
          options = opts
          h.selectOptions.push(opts?.count)
          return q
        },
        eq: () => q,
        order: () => q,
        range: (from: number, to: number) => {
          range = [from, to]
          return q
        },
        then: (resolve: (v: unknown) => void) => {
          const data = Array.from({ length: 25 }, (_, i) => ({ id: `c${i}`, author: { id: i % 2 ? 'blocked' : 'a' } })).slice(range[0], range[1] + 1)
          resolve({ data, error: null, count: options?.count === 'exact' ? 25 : null })
        },
      }
      return q
    },
  },
}))

describe('useInfiniteComments (PERF-17)', () => {
  it('전체 개수는 첫 페이지에서만 세고, 다음 페이지는 세지 않는다 (개수는 첫 페이지 값 그대로)', async () => {
    const client = new QueryClient()
    const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children)
    // 펼쳐서 모든 값을 읽어 둔다 (안 읽은 값이 바뀌면 TanStack이 다시 그리지 않음)
    const { result } = renderHook(() => ({ ...useInfiniteComments('p1') }), { wrapper })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    await act(() => result.current.fetchNextPage())
    await waitFor(() => expect(result.current.data!.pages).toHaveLength(2))
    await act(() => result.current.fetchNextPage())
    await waitFor(() => expect(result.current.data!.pages).toHaveLength(3))

    expect(h.selectOptions).toEqual(['exact', undefined, undefined])
    expect(result.current.data!.pages.map((p) => p.comments.length)).toEqual([10, 10, 5])
    expect(result.current.data!.pages[0].totalCount).toBe(25)
    expect(result.current.hasNextPage).toBe(false)
  })

  it('차단한 사람의 댓글은 빼고, 페이지·전체 개수는 받은 그대로 (D-44)', async () => {
    h.blocked = new Set(['blocked'])
    const client = new QueryClient()
    const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children)
    const { result } = renderHook(() => ({ ...useInfiniteComments('p2') }), { wrapper })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    expect(result.current.data!.pages[0].comments.map((c) => c.id)).toEqual(['c0', 'c2', 'c4', 'c6', 'c8'])
    expect(result.current.data!.pages[0].totalCount).toBe(25)
    expect(result.current.hasNextPage).toBe(true)
  })
})
