import { renderHook, waitFor } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createElement, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { User } from '@supabase/supabase-js'
import { useAuth } from '@/store/useAuth'
import { useBlocks } from './useBlocks'

// from(table)의 호출 체인을 기록하고, 조회는 h.rows, 쓰기는 h.writeError를 돌려준다
type Call = [string, unknown[]]
const h = vi.hoisted(() => ({ log: [] as { table: string; calls: Call[] }[], rows: [] as unknown[], writeError: null as unknown }))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) => {
      const entry = { table, calls: [] as Call[] }
      h.log.push(entry)
      const b: Record<string, unknown> = {}
      for (const m of ['select', 'order', 'insert', 'delete', 'eq']) {
        b[m] = (...args: unknown[]) => {
          entry.calls.push([m, args])
          return b
        }
      }
      b.then = (ok: (v: unknown) => unknown) =>
        ok(entry.calls.some(([m]) => m === 'insert' || m === 'delete') ? { data: null, error: h.writeError } : { data: h.rows, error: null })
      return b
    },
  },
}))

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const invalidated: unknown[] = []
  const original = client.invalidateQueries.bind(client)
  client.invalidateQueries = ((filters) => {
    invalidated.push(filters?.queryKey)
    return original(filters)
  }) as typeof client.invalidateQueries
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children)
  return { ...renderHook(() => useBlocks(), { wrapper }), invalidated }
}
const writes = (op: string) => h.log.filter((e) => e.calls.some(([m]) => m === op))

beforeEach(() => {
  h.log = []
  h.rows = [{ blocked_id: 'b1', created_at: '2026-12-24T00:00:00Z', blocked: { username: 'bee', avatar_url: null } }]
  h.writeError = null
  useAuth.setState({ user: { id: 'me' } as User })
})

describe('useBlocks (D-44)', () => {
  it('되어야 함: 내 차단 목록을 최근 순으로 받고 id 집합을 만든다', async () => {
    const { result } = setup()
    await waitFor(() => expect(result.current.blocks).toHaveLength(1))
    expect(result.current.blockedIds.has('b1')).toBe(true)
    expect(h.log[0].table).toBe('user_blocks')
    expect(h.log[0].calls).toContainEqual(['order', ['created_at', { ascending: false }]])
  })

  it('막혀야 함: 로그아웃이면 조회하지 않고 빈 집합', async () => {
    useAuth.setState({ user: null })
    const { result } = setup()
    await new Promise((r) => setTimeout(r, 10))
    expect(h.log).toEqual([])
    expect(result.current.blockedIds.size).toBe(0)
  })

  it('되어야 함: 차단은 blocked_id만 보내고(차단한 사람·시각은 서버), 차단 목록·친구 목록·프로필 친구 상태를 다시 받는다', async () => {
    const { result, invalidated } = setup()
    await result.current.block('b2')
    expect(writes('insert')[0].calls).toEqual([['insert', [{ blocked_id: 'b2' }]]])
    expect(invalidated).toEqual([['blocks', 'me'], ['friends', 'me'], ['friendship', 'me']])
  })

  it('엣지: 이미 차단돼 있으면(23505) 성공으로 본다', async () => {
    h.writeError = { code: '23505', message: 'duplicate' }
    const { result } = setup()
    await expect(result.current.block('b1')).resolves.toBeUndefined()
  })

  it('막혀야 함: 다른 오류는 그대로 던지고 다시 받지 않는다', async () => {
    h.writeError = { code: '42501', message: 'rls' }
    const { result, invalidated } = setup()
    await expect(result.current.block('b2')).rejects.toEqual(h.writeError)
    await expect(result.current.unblock('b1')).rejects.toEqual(h.writeError)
    expect(invalidated).toEqual([])
  })

  it('되어야 함: 해제는 내 행(blocker_id = 나)의 그 사람만 지운다', async () => {
    const { result, invalidated } = setup()
    await result.current.unblock('b1')
    expect(writes('delete')[0].calls).toEqual([['delete', []], ['eq', ['blocker_id', 'me']], ['eq', ['blocked_id', 'b1']]])
    expect(invalidated).toContainEqual(['blocks', 'me'])
  })
})
