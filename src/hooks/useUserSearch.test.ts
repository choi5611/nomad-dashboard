import { renderHook, waitFor } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, expect, it, vi } from 'vitest'
import { useUserSearch } from './useUserSearch'

const h = vi.hoisted(() => ({ rows: [] as unknown[], ops: [] as unknown[][] }))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) => {
      h.ops.push(['from', table])
      const q: Record<string, unknown> = { then: (resolve: (v: unknown) => void) => resolve({ data: h.rows, error: null }) }
      for (const m of ['select', 'ilike', 'order', 'limit']) q[m] = (...args: unknown[]) => (h.ops.push([m, ...args]), q)
      return q
    },
  },
}))
const setup = (query: string) => {
  const client = new QueryClient()
  return renderHook(() => useUserSearch(query), { wrapper: ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children) })
}
beforeEach(() => { h.rows = []; h.ops = [] })

it('닉네임이 검색어로 시작하는 사람이 먼저(대소문자 무관), 그 안은 서버가 준 XP 순', async () => {
  h.rows = ['xKim', 'kimA', null, 'KimB', 'yKim'].map((username, i) => ({ id: String(i), username }))
  const { result } = setup('kim')
  await waitFor(() => expect(result.current.isSuccess).toBe(true))
  expect(result.current.data!.map((u) => u.username)).toEqual(['kimA', 'KimB', 'xKim', null, 'yKim'])
  expect(h.ops).toContainEqual(['order', 'xp', { ascending: false }]) // 스무 명까지만 받으므로 서버에서 먼저 줄 세움
})

it('막혀야 함: 두 글자가 안 되면 묻지 않음', () => {
  setup('k')
  expect(h.ops).toEqual([])
})
