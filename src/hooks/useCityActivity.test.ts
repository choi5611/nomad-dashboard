import { createElement, type ReactNode } from 'react'
import { renderHook, act } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { useCityActivity } from './useCityActivity'

type Result = { data: { city_id: string | null }[] | null; error: unknown }
const h = vi.hoisted(() => ({
  responses: {} as Record<string, Result>,
  from: vi.fn(),
}))

// supabase.from(table).select('city_id').gt('created_at', …) → 테이블별로 정한 응답
vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) => {
      h.from(table)
      return { select: () => ({ gt: () => Promise.resolve(h.responses[table]) }) }
    },
  },
}))

let visibility: DocumentVisibilityState
const setVisibility = (v: DocumentVisibilityState) =>
  act(async () => {
    visibility = v
    window.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(0)
  })
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
// 한 번 갱신 = posts·messages 두 요청
const refreshes = () => h.from.mock.calls.length / 2

let client: QueryClient
const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children)

beforeEach(() => {
  vi.useFakeTimers()
  visibility = 'visible'
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })
  h.from.mockClear()
  h.responses = {
    posts: { data: [{ city_id: 'Seoul' }, { city_id: null }], error: null },
    messages: { data: [{ city_id: 'seoul' }, { city_id: 'tokyo' }, { city_id: 'tokyo' }], error: null },
  }
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
})
afterEach(() => {
  client.clear()
  vi.useRealTimers()
})

describe('useCityActivity', () => {
  it('글은 3점, 채팅은 1점으로 도시별로 센다 (도시 id는 소문자로 합치고 빈 id는 무시)', async () => {
    const { result } = renderHook(() => useCityActivity(), { wrapper })
    expect(result.current).toEqual({})

    await advance(0)

    expect(result.current).toEqual({ seoul: 4, tokyo: 2 })
    expect(refreshes()).toBe(1)
  })

  it('보이는 동안은 1분마다 갱신한다', async () => {
    renderHook(() => useCityActivity(), { wrapper })
    await advance(0)

    await advance(59_999)
    expect(refreshes()).toBe(1)
    await advance(1)
    expect(refreshes()).toBe(2)
    await advance(60_000)
    expect(refreshes()).toBe(3)
  })

  it('탭이 숨겨져 있으면 요청하지 않고, 다시 보이면 1분이 지났을 때만 바로 갱신한다', async () => {
    renderHook(() => useCityActivity(), { wrapper })
    await advance(0)

    await setVisibility('hidden')
    await advance(10 * 60_000)
    expect(refreshes()).toBe(1)

    await setVisibility('visible')
    expect(refreshes()).toBe(2)
  })

  it('1분 안에 탭을 오가면 다시 요청하지 않는다', async () => {
    renderHook(() => useCityActivity(), { wrapper })
    await advance(0)

    await advance(30_000)
    await setVisibility('hidden')
    await setVisibility('visible')

    expect(refreshes()).toBe(1)
  })

  it('조회가 실패하면 마지막으로 받은 값을 유지한다', async () => {
    const { result } = renderHook(() => useCityActivity(), { wrapper })
    await advance(0)
    expect(result.current).toEqual({ seoul: 4, tokyo: 2 })

    h.responses.messages = { data: null, error: { message: 'boom' } }
    await advance(60_000)

    expect(refreshes()).toBe(2)
    expect(result.current).toEqual({ seoul: 4, tokyo: 2 })
  })

  it('처음부터 실패하면 빈 값(핀 빛남 없음)', async () => {
    h.responses.posts = { data: null, error: { message: 'boom' } }
    const { result } = renderHook(() => useCityActivity(), { wrapper })
    await advance(0)

    expect(result.current).toEqual({})
  })
})
