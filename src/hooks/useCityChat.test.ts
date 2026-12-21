import { renderHook, act } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import type { User } from '@supabase/supabase-js'
import type { CityMessage } from '@/types/city-chat'
import { useCityChat } from './useCityChat'

const h = vi.hoisted(() => ({
  history: undefined as undefined | { pages: unknown[][] },
}))

vi.mock('@/lib/supabase', () => {
  const channel = {
    on: vi.fn(() => channel),
    subscribe: vi.fn(() => channel),
    presenceState: vi.fn(() => ({})),
    track: vi.fn(),
    untrack: vi.fn(),
  }
  return {
    supabase: {
      channel: vi.fn(() => channel),
      removeChannel: vi.fn(),
      from: vi.fn(() => ({
        insert: (row: Record<string, unknown>) => ({
          select: () => ({
            single: async () => ({ data: { ...row, id: 'real-1', created_at: new Date().toISOString() }, error: null }),
          }),
        }),
      })),
    },
  }
})

vi.mock('@tanstack/react-query', () => ({
  useInfiniteQuery: () => ({
    data: h.history,
    fetchNextPage: vi.fn(),
    hasNextPage: false,
    isFetchingNextPage: false,
    isLoading: false,
  }),
}))

const me = { id: 'me', email: 'me@test.dev' } as User

describe('useCityChat 낙관적 메시지 key', () => {
  it('실제 id로 바뀌고 히스토리가 다시 불러와져도 처음 key(임시 id)를 유지한다', async () => {
    h.history = { pages: [] }
    const { result, rerender } = renderHook(() => useCityChat('Seoul', me, null))

    await act(async () => {
      await result.current.handleSendMessage('hello')
    })
    const [sent] = result.current.messages
    expect(sent.id).toBe('real-1')
    expect(sent.clientKey).toBeTruthy()
    expect(sent.clientKey).not.toBe('real-1')

    // 히스토리 재조회로 같은 메시지가 들어와도 중복 없이 key 유지
    h.history = { pages: [[{ ...sent, clientKey: undefined } as CityMessage]] }
    rerender()
    expect(result.current.messages).toHaveLength(1)
    expect(result.current.messages[0].clientKey).toBe(sent.clientKey)
  })
})
