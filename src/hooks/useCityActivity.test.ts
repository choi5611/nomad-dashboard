import { createElement, type ReactNode } from 'react'
import { renderHook, act } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { useCityActivity } from './useCityActivity'

type Result = { data: { city_id: string; score: number }[] | null; error: unknown }
const h = vi.hoisted(() => ({
  response: { data: null, error: null } as Result,
  rpc: vi.fn(),
}))

// 도시별 점수는 DB(city_activity)가 묶어 센다: 글 3점·채팅 1점, 도시 id 소문자, 최근 30분
vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (fn: string) => {
      h.rpc(fn)
      return Promise.resolve(h.response)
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
// 한 번 갱신 = RPC 한 번
const refreshes = () => h.rpc.mock.calls.length

let client: QueryClient
const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children)

beforeEach(() => {
  vi.useFakeTimers()
  visibility = 'visible'
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })
  h.rpc.mockClear()
  h.response = { data: [{ city_id: 'seoul', score: 4 }, { city_id: 'tokyo', score: 2 }], error: null }
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
})
afterEach(() => {
  client.clear()
  vi.useRealTimers()
})

describe('useCityActivity', () => {
  it('DB가 센 도시별 점수(city_activity)를 도시 id → 점수로 돌려준다 (행을 받아 브라우저에서 세지 않음)', async () => {
    const { result } = renderHook(() => useCityActivity(), { wrapper })
    expect(result.current).toEqual({})

    await advance(0)

    expect(result.current).toEqual({ seoul: 4, tokyo: 2 })
    expect(h.rpc).toHaveBeenCalledWith('city_activity')
    expect(refreshes()).toBe(1)
  })

  it('최근 30분 활동이 없으면 빈 값', async () => {
    h.response = { data: [], error: null }
    const { result } = renderHook(() => useCityActivity(), { wrapper })
    await advance(0)

    expect(result.current).toEqual({})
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

    h.response = { data: null, error: { message: 'boom' } }
    await advance(60_000)

    expect(refreshes()).toBe(2)
    expect(result.current).toEqual({ seoul: 4, tokyo: 2 })
  })

  it('처음부터 실패하면 빈 값(핀 빛남 없음)', async () => {
    h.response = { data: null, error: { message: 'boom' } }
    const { result } = renderHook(() => useCityActivity(), { wrapper })
    await advance(0)

    expect(result.current).toEqual({})
  })
})
