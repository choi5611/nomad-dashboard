import { renderHook, act } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { User } from '@supabase/supabase-js'
import type { ChatInfo } from '@/types/message'
import { toast } from 'sonner'
import { supabase } from '@/lib/supabase'
import { useStore } from '@/store/useStore'
import { useMessages } from './useMessages'

// 실시간 콜백을 이벤트(INSERT·UPDATE)별로 잡아서 테스트에서 직접 payload를 넣는다
type Handler = (payload: { new: Record<string, unknown> }) => Promise<void> | void
const h = vi.hoisted(() => ({
  handlers: {} as Record<string, Handler>,
  deleteError: null as null | { message: string },
  rpcError: null as null | { message: string },
  history: [] as Record<string, unknown>[],
  deleteCount: 1 as number | null,
  insertError: null as null | { code: string; message: string },
  subscribeCbs: [] as ((status: string) => void)[],
  filters: [] as string[],
  invalidate: vi.fn(),
  // useQueryClient는 실제처럼 늘 같은 객체 (effect 의존성)
  client: {} as Record<string, unknown>,
}))

vi.mock('@/lib/supabase', () => {
  const channel = {
    on: vi.fn((_type: string, filter: { event: string; filter?: string }, cb: Handler) => {
      h.handlers[filter.event] = cb
      h.filters.push(`${filter.event} ${filter.filter}`)
      return channel
    }),
    subscribe: vi.fn((cb: (status: string) => void) => {
      h.subscribeCbs.push(cb)
      return channel
    }),
  }
  return {
    supabase: {
      channel: vi.fn(() => channel),
      removeChannel: vi.fn(),
      rpc: vi.fn(async () => ({ error: h.rpcError })),
      from: vi.fn(() => ({
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { username: 'friend', avatar_url: null }, error: null }) }) }),
        insert: async () => ({ error: h.insertError }),
        // 방 나가기: from('room_members').delete().eq().eq()
        delete: () => ({ eq: () => ({ eq: async () => ({ error: h.deleteError, count: h.deleteCount }) }) }),
      })),
    },
  }
})

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

vi.mock('@tanstack/react-query', () => ({
  // fetchQuery는 캐시 없이 바로 queryFn (캐시 동작은 messageSenders.test.ts)
  useQueryClient: () => Object.assign(h.client, { invalidateQueries: h.invalidate, fetchQuery: (o: { queryFn: () => unknown }) => Promise.resolve(o.queryFn()) }),
  useQuery: () => ({ data: undefined }),
}))

vi.mock('./useInfiniteMessages', () => ({
  useInfiniteMessages: () => ({
    data: { pages: [{ messages: h.history }] },
    isLoading: false,
    membershipData: { joinedAt: '1970-01-01T00:00:00.000Z' },
  }),
}))

const me = { id: 'me' } as User
const groupChat: ChatInfo = { type: 'group', id: 'room-1', name: 'Room' }
const dmChat: ChatInfo = { type: 'dm', id: 'friend', name: 'Friend' }

async function receive(row: Record<string, unknown>) {
  await act(async () => {
    await h.handlers.INSERT({ new: { created_at: new Date().toISOString(), content: 'hi', ...row } })
  })
}

describe('useMessages 실시간 필터', () => {
  beforeEach(() => {
    h.handlers = {}
    h.history = []
  })

  it('그룹방을 보는 중 친구가 보낸 DM은 방 메시지로 보이지 않는다', async () => {
    const { result } = renderHook(() => useMessages(groupChat, me))
    await receive({ id: 'dm-1', sender_id: 'friend', receiver_id: 'me', room_id: null })
    expect(result.current.messages).toHaveLength(0)
  })

  it('실시간 메시지에 보낸 사람 프로필을 붙이고, 익명 라운지 메시지에는 붙이지 않는다', async () => {
    const group = renderHook(() => useMessages(groupChat, me))
    await receive({ id: 'g1', sender_id: 'friend', room_id: 'room-1' })
    expect(group.result.current.messages[0].sender).toEqual({ username: 'friend', avatar_url: null })

    const lounge = renderHook(() => useMessages({ type: 'open', id: 'lounge-1', name: 'L' }, me))
    await receive({ id: 'a1', sender_id: null, room_id: 'lounge-1', is_anonymous: true, nickname: '용감한 노마드' })
    expect(lounge.result.current.messages[0].sender).toBeUndefined()
  })

  it('그룹방 메시지는 그 방에서만 보인다', async () => {
    const { result } = renderHook(() => useMessages(groupChat, me))
    await receive({ id: 'other-room', sender_id: 'friend', room_id: 'room-2' })
    await receive({ id: 'this-room', sender_id: 'friend', room_id: 'room-1' })
    expect(result.current.messages.map(m => m.id)).toEqual(['this-room'])
  })

  it('DM 화면에는 이 상대와의 DM만 보인다', async () => {
    const { result } = renderHook(() => useMessages(dmChat, me))
    await receive({ id: 'room-msg', sender_id: 'friend', room_id: 'room-1' })
    await receive({ id: 'stranger-dm', sender_id: 'stranger', receiver_id: 'me', room_id: null })
    await receive({ id: 'our-dm', sender_id: 'friend', receiver_id: 'me', room_id: null })
    expect(result.current.messages.map(m => m.id)).toEqual(['our-dm'])
  })

  it('다른 기기에서 보낸 내 메시지(그룹·DM)도 실시간으로 한 번 보인다', async () => {
    const group = renderHook(() => useMessages(groupChat, me))
    await receive({ id: 'my-room-msg', sender_id: 'me', room_id: 'room-1' })
    expect(group.result.current.messages.map(m => m.id)).toEqual(['my-room-msg'])

    // 다시 불러온 히스토리와 겹쳐도 하나
    h.history = [{ id: 'my-room-msg', sender_id: 'me', room_id: 'room-1', created_at: new Date().toISOString() }]
    group.rerender()
    expect(group.result.current.messages).toHaveLength(1)

    h.history = []
    const dm = renderHook(() => useMessages(dmChat, me))
    await receive({ id: 'my-dm', sender_id: 'me', receiver_id: 'friend', room_id: null })
    expect(dm.result.current.messages.map(m => m.id)).toEqual(['my-dm'])
  })
})

describe('useMessages 서버 필터 (RT-02)', () => {
  beforeEach(() => {
    h.filters = []
  })

  it('DM은 상대가 보낸 것과 내가 상대에게 보낸 것만 (새 메시지·삭제 모두)', () => {
    renderHook(() => useMessages(dmChat, me))
    expect(h.filters.sort()).toEqual(['INSERT receiver_id=eq.friend', 'INSERT sender_id=eq.friend', 'UPDATE receiver_id=eq.friend', 'UPDATE sender_id=eq.friend'])
  })

  it('방(그룹·라운지)은 이 방 것만', () => {
    renderHook(() => useMessages({ type: 'open', id: 'lounge-1', name: 'L' }, me))
    expect(h.filters.sort()).toEqual(['INSERT room_id=eq.lounge-1', 'UPDATE room_id=eq.lounge-1'])
  })

  it('엣지: 같은 대화를 닫았다 바로 열어도 채널 이름이 겹치지 않는다 (RT-04)', () => {
    renderHook(() => useMessages(groupChat, me)).unmount()
    renderHook(() => useMessages(groupChat, me))
    const [a, b] = vi.mocked(supabase.channel).mock.calls.slice(-2).map(([t]) => t)
    expect(a).not.toBe(b)
  })
})

describe('useMessages 방 나가기', () => {
  beforeEach(() => {
    vi.mocked(toast.error).mockClear()
    h.deleteError = null
    h.deleteCount = 1
    useStore.setState({ fetchJoinedRooms: vi.fn(), unreadState: { city: 0, dms: { friend: 2 }, rooms: { 'room-1': 4, 'room-2': 1 } } })
  })

  it('나가기에 성공하면 그 방의 안 읽음만 0 (다른 방·DM은 그대로)', async () => {
    const onBack = vi.fn()
    const { result } = renderHook(() => useMessages(groupChat, me))
    await act(() => result.current.handleLeaveChat(onBack))

    expect(useStore.getState().unreadState).toEqual({ city: 0, dms: { friend: 2 }, rooms: { 'room-1': 0, 'room-2': 1 } })
    expect(useStore.getState().fetchJoinedRooms).toHaveBeenCalledWith('me')
    expect(onBack).toHaveBeenCalled()
  })

  it('나가기에 실패하면(아직 멤버) 안 읽음을 지우지 않고 화면도 그대로, 원문 대신 안내', async () => {
    h.deleteError = { message: 'denied' }
    const onBack = vi.fn()
    const { result } = renderHook(() => useMessages(groupChat, me))
    await act(() => result.current.handleLeaveChat(onBack))

    expect(toast.error).toHaveBeenCalledWith('나가지 못했어요: 잠시 후 다시 시도해 주세요')
    expect(useStore.getState().unreadState.rooms['room-1']).toBe(4)
    expect(onBack).not.toHaveBeenCalled()
  })

  it('막혀야 함: 오류 없이 0행이면(다른 멤버가 있는 방장, RLS) 나간 것으로 처리하지 않는다', async () => {
    h.deleteCount = 0
    const onBack = vi.fn()
    const { result } = renderHook(() => useMessages(groupChat, me))
    await act(() => result.current.handleLeaveChat(onBack))

    expect(toast.error).toHaveBeenCalledWith('방장을 넘긴 뒤 나갈 수 있어요')
    expect(useStore.getState().unreadState.rooms['room-1']).toBe(4)
    expect(useStore.getState().fetchJoinedRooms).not.toHaveBeenCalled()
    expect(onBack).not.toHaveBeenCalled()
  })
})

describe('useMessages 메시지 삭제', () => {
  const t = '2026-12-22T00:00:00.000Z'
  beforeEach(() => {
    h.handlers = {}
    h.rpcError = null
    h.history = [
      { id: 'm1', sender_id: 'friend', receiver_id: 'me', content: '안녕', created_at: t, sender: { username: 'friend', avatar_url: null } },
      { id: 'm2', sender_id: 'me', receiver_id: 'friend', content: '반가워', created_at: t },
    ]
    vi.mocked(supabase.rpc).mockClear()
    vi.mocked(toast.error).mockClear()
  })

  it('상대가 지운 UPDATE 이벤트가 오면 그 메시지만 삭제 상태로 바뀐다 (보낸 사람 정보는 유지)', async () => {
    const { result } = renderHook(() => useMessages(dmChat, me))
    await act(async () => {
      await h.handlers.UPDATE({ new: { id: 'm1', sender_id: 'friend', receiver_id: 'me', content: '삭제된 메시지입니다', deleted_at: t, created_at: t } })
    })
    const [m1, m2] = result.current.messages
    expect(m1).toMatchObject({ id: 'm1', deleted_at: t, content: '삭제된 메시지입니다', sender: { username: 'friend' } })
    expect(m2).toMatchObject({ id: 'm2', content: '반가워' })
    expect(m2.deleted_at).toBeUndefined()
  })

  it('deleted_at이 없는 UPDATE는 무시한다', async () => {
    const { result } = renderHook(() => useMessages(dmChat, me))
    await act(async () => {
      await h.handlers.UPDATE({ new: { id: 'm1', content: '안녕', deleted_at: null, created_at: t } })
    })
    expect(result.current.messages[0]).toMatchObject({ id: 'm1', content: '안녕' })
    expect(result.current.messages[0].deleted_at).toBeUndefined()
  })

  it('내 메시지 삭제: 서버 함수에 id를 넘기고, 성공하면 바로 삭제 상태', async () => {
    const { result } = renderHook(() => useMessages(dmChat, me))
    await act(() => result.current.handleDeleteMessage('m2'))
    expect(supabase.rpc).toHaveBeenCalledWith('delete_own_message', { p_id: 'm2' })
    expect(result.current.messages[1]).toMatchObject({ id: 'm2', content: '삭제된 메시지입니다' })
    expect(result.current.messages[1].deleted_at).toBeTruthy()
    expect(result.current.messages[0].deleted_at).toBeUndefined()
  })

  it('서버가 거부하면(5분 지남) 토스트만 띄우고 메시지는 그대로', async () => {
    h.rpcError = { message: 'delete_window_expired' }
    const { result } = renderHook(() => useMessages(dmChat, me))
    await act(() => result.current.handleDeleteMessage('m2'))
    expect(toast.error).toHaveBeenCalledWith('메시지를 삭제하지 못했어요: 보낸 지 5분이 지난 메시지는 삭제할 수 없어요')
    expect(result.current.messages[1]).toMatchObject({ id: 'm2', content: '반가워' })
    expect(result.current.messages[1].deleted_at).toBeUndefined()
  })
})

describe('useMessages 보내기 실패 문구', () => {
  beforeEach(() => {
    vi.mocked(toast.error).mockClear()
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    h.insertError = null
    vi.mocked(console.error).mockRestore()
  })

  it.each([
    [{ code: '23514', message: 'new row for relation "direct_messages" violates check constraint "dm_len"' }, '전송 실패: 메시지는 2000자까지 보낼 수 있어요'],
    [{ code: '42501', message: 'new row violates row-level security policy for table "direct_messages"' }, '전송 실패: 이 작업을 할 권한이 없어요'],
    [{ code: 'XX000', message: 'some internal english error' }, '전송 실패: 잠시 후 다시 시도해 주세요'],
  ])('DB 오류를 한국어 안내로: %o', async (err, expected) => {
    h.insertError = err
    const { result } = renderHook(() => useMessages(groupChat, me))
    await act(() => result.current.handleSendMessage('hi', ''))
    expect(toast.error).toHaveBeenCalledWith(expected)
  })
})


describe('useMessages 끊겼다 다시 붙으면 (RT-01)', () => {
  beforeEach(() => {
    h.subscribeCbs = []
    h.invalidate.mockClear()
  })

  it('붙을 때마다 이 대화 기록을 다시 받고, 끊긴 동안은 isReconnecting', () => {
    const { result } = renderHook(() => useMessages(dmChat, me))
    const [cb] = h.subscribeCbs
    act(() => cb('SUBSCRIBED'))
    expect(h.invalidate).toHaveBeenCalledWith({ queryKey: ['messages', 'dm', 'friend', 'me'] })

    act(() => cb('CHANNEL_ERROR'))
    expect(result.current.isReconnecting).toBe(true)
    act(() => cb('SUBSCRIBED'))
    expect(result.current.isReconnecting).toBe(false)
    expect(h.invalidate).toHaveBeenCalledTimes(2)
  })

  it('라운지는 내 익명 메시지 목록도 다시 받는다 (다른 기기에서 보낸 것)', () => {
    renderHook(() => useMessages({ type: 'open', id: 'lounge-1', name: 'L' }, me))
    act(() => h.subscribeCbs[0]('SUBSCRIBED'))
    expect(h.invalidate).toHaveBeenCalledWith({ queryKey: ['ownAnonMessages', 'lounge-1', 'me'] })
  })

  it('막혀야 함: 정리된 채널의 상태 알림(CLOSED)은 무시한다', () => {
    const { result, unmount } = renderHook(() => useMessages(groupChat, me))
    const [cb] = h.subscribeCbs
    unmount()
    cb('CLOSED')
    cb('SUBSCRIBED')
    expect(result.current.isReconnecting).toBe(false)
    expect(h.invalidate).not.toHaveBeenCalled()
  })
})
