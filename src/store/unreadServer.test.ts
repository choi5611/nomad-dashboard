import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { User } from '@supabase/supabase-js'

// 안 읽음 수를 서버와 맞추기 (RT-06): 로그인·다시 연결 때 서버 값으로, 본 대화는 서버에 '읽음'으로 (대화마다 2초에 한 번)
const h = vi.hoisted(() => ({
  calls: [] as { fn: string; args?: unknown }[],
  result: { data: [] as unknown, error: null as unknown },
}))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: async (fn: string, args?: unknown) => {
      h.calls.push({ fn, args })
      return fn === 'my_unread_counts' ? h.result : { data: null, error: null }
    },
  },
}))

import { useStore } from './useStore'
import { useAuth } from './useAuth'

const marks = () => h.calls.filter((c) => c.fn === 'mark_chat_read').map((c) => c.args)

beforeEach(() => {
  h.calls = []
  h.result = { data: [], error: null }
  useAuth.setState({ user: { id: 'me' } as User })
  useStore.setState({ unreadState: { city: 3, dms: { old: 5 }, rooms: { r0: 1 } }, isChatOpen: false, activeChat: null })
})

describe('fetchUnread', () => {
  it('1:1·방은 서버 값으로 바꾸고 도시는 그대로', async () => {
    h.result = { data: [{ kind: 'dm', id: 'bob', n: 2 }, { kind: 'room', id: 'g', n: 99 }], error: null }
    await useStore.getState().fetchUnread('me')
    expect(useStore.getState().unreadState).toEqual({ city: 3, dms: { bob: 2 }, rooms: { g: 99 } })
  })

  it('지금 보고 있는 대화는 0으로 둔다', async () => {
    h.result = { data: [{ kind: 'dm', id: 'bob', n: 2 }, { kind: 'room', id: 'g', n: 4 }], error: null }
    useStore.setState({ isChatOpen: true, activeChat: { type: 'group', id: 'g', name: 'G' } })
    await useStore.getState().fetchUnread('me')
    expect(useStore.getState().unreadState.rooms).toEqual({})
    expect(useStore.getState().unreadState.dms).toEqual({ bob: 2 })
  })

  it('실패하거나 그 사이 계정이 바뀌면 그대로 둔다', async () => {
    h.result = { data: null, error: { message: 'boom' } }
    await useStore.getState().fetchUnread('me')
    expect(useStore.getState().unreadState).toEqual({ city: 3, dms: { old: 5 }, rooms: { r0: 1 } })

    h.result = { data: [{ kind: 'dm', id: 'bob', n: 2 }], error: null }
    const pending = useStore.getState().fetchUnread('me')
    useAuth.setState({ user: { id: 'someone-else' } as User })
    await pending
    expect(useStore.getState().unreadState.dms).toEqual({ old: 5 })
  })
})

describe('resetUnread → 서버에 읽음', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('처음은 바로, 2초 안에 또 보면 2초 뒤 한 번만 더, 그 뒤엔 다시 바로', async () => {
    const { resetUnread } = useStore.getState()
    resetUnread('dm', 'bob')
    await vi.advanceTimersByTimeAsync(0)
    expect(marks()).toEqual([{ p_kind: 'dm', p_id: 'bob' }])

    resetUnread('dm', 'bob')
    resetUnread('dm', 'bob')
    await vi.advanceTimersByTimeAsync(1999)
    expect(marks()).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(marks()).toHaveLength(2)

    resetUnread('dm', 'bob')
    await vi.advanceTimersByTimeAsync(0)
    expect(marks()).toHaveLength(3)
    await vi.advanceTimersByTimeAsync(2000) // 다음 테스트에 대기가 남지 않게
    expect(marks()).toHaveLength(3)
  })

  it('대화마다 따로 세고, 도시·전체 지우기는 서버에 안 보냄', async () => {
    const { resetUnread } = useStore.getState()
    resetUnread('dm', 'bob')
    resetUnread('room', 'g')
    resetUnread('city')
    resetUnread('dm')
    await vi.advanceTimersByTimeAsync(2000)
    expect(marks()).toEqual([{ p_kind: 'dm', p_id: 'bob' }, { p_kind: 'room', p_id: 'g' }])
    expect(useStore.getState().unreadState).toEqual({ city: 0, dms: {}, rooms: { r0: 1, g: 0 } })
  })
})
