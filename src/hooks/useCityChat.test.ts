import { renderHook, act } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import type { User } from '@supabase/supabase-js'
import type { CityMessage } from '@/types/city-chat'
import { supabase } from '@/lib/supabase'
import { useCityChat } from './useCityChat'

type Handler = (payload: { new: Record<string, unknown> }) => void
const h = vi.hoisted(() => ({
  history: undefined as undefined | { pages: unknown[][] },
  handlers: {} as Record<string, Handler>,
}))

vi.mock('@/lib/supabase', () => {
  const channel = {
    // postgres_changes는 이벤트별로 콜백을 잡는다 (presence는 무시)
    on: vi.fn((_type: string, filter: { event: string }, cb: Handler) => {
      h.handlers[filter.event] = cb
      return channel
    }),
    subscribe: vi.fn(() => channel),
    presenceState: vi.fn(() => ({})),
    track: vi.fn(),
    untrack: vi.fn(),
  }
  return {
    supabase: {
      channel: vi.fn(() => channel),
      removeChannel: vi.fn(),
      rpc: vi.fn(async () => ({ error: null })),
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

describe('useCityChat 메시지 삭제', () => {
  const t = '2026-12-22T00:00:00.000Z'
  const row = (id: string, content: string) => ({ id, content, author_id: 'other', city_id: 'seoul', created_at: t, profiles: { username: 'other' } })

  it('이 도시 메시지의 삭제 UPDATE만 반영하고 다른 메시지·다른 도시 이벤트는 그대로', () => {
    h.history = { pages: [[row('c2', '둘'), row('c1', '하나')]] }
    const { result } = renderHook(() => useCityChat('Seoul', me, null))
    act(() => {
      h.handlers.UPDATE({ new: { id: 'c2', city_id: 'busan', content: '삭제된 메시지입니다', deleted_at: t } })
    })
    expect(result.current.messages.every(m => !m.deleted_at)).toBe(true)

    act(() => {
      h.handlers.UPDATE({ new: { id: 'c1', city_id: 'seoul', author_id: 'other', content: '삭제된 메시지입니다', deleted_at: t } })
    })
    const [c1, c2] = result.current.messages
    expect(c1).toMatchObject({ id: 'c1', deleted_at: t, content: '삭제된 메시지입니다', profiles: { username: 'other' } })
    expect(c2).toMatchObject({ id: 'c2', content: '둘' })
    expect(c2.deleted_at).toBeUndefined()
  })

  it('내 메시지 삭제는 서버 함수에 id를 넘긴다', async () => {
    h.history = { pages: [[row('c1', '하나')]] }
    const { result } = renderHook(() => useCityChat('Seoul', me, null))
    await act(() => result.current.handleDeleteMessage('c1'))
    expect(supabase.rpc).toHaveBeenCalledWith('delete_own_message', { p_id: 'c1' })
    expect(result.current.messages[0]).toMatchObject({ id: 'c1', content: '삭제된 메시지입니다' })
  })
})
