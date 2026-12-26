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
  // 테스트가 저장 응답 시점을 정할 때 채운다 (없으면 바로 성공)
  insertResult: null as null | Promise<{ data: Record<string, unknown> | null; error: unknown }>,
  inserts: [] as Record<string, unknown>[],
  // anonymous_message_senders: 내가 보낸 익명 메시지 id (본인 행만 읽힘)
  myAnon: new Set<string>(),
  anonError: null as null | { message: string },
  subscribeCbs: [] as ((status: string) => void)[],
  filters: [] as string[],
  invalidate: vi.fn(),
  hasNextPage: false,
  // 떠날 때 캐시 페이지 정리 (filters, updater)
  setQueriesData: vi.fn(),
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
      from: vi.fn((table: string) => ({
        select: () => ({
          eq: (_col: string, id: string) => ({
            maybeSingle: async () =>
              table === 'anonymous_message_senders'
                ? { data: h.myAnon.has(id) ? { message_id: id } : null, error: h.anonError }
                : { data: { username: 'friend', avatar_url: null }, error: null },
          }),
        }),
        // 저장: insert(row).select().single() → 실제 id·서버 시각 (익명은 서버가 보낸 사람 칸을 비움)
        insert: (row: Record<string, unknown>) => {
          h.inserts.push(row)
          return {
            select: () => ({
              single: async () =>
                h.insertResult ??
                (h.insertError
                  ? { data: null, error: h.insertError }
                  : { data: { ...row, id: 'real-1', created_at: '2026-12-22T00:00:00.000Z', ...(row.is_anonymous ? { sender_id: null } : {}) }, error: null }),
            }),
          }
        },
        // 방 나가기: from('room_members').delete().eq().eq()
        delete: () => ({ eq: () => ({ eq: async () => ({ error: h.deleteError, count: h.deleteCount }) }) }),
      })),
    },
  }
})

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

vi.mock('@tanstack/react-query', () => ({
  // fetchQuery는 캐시 없이 바로 queryFn (캐시 동작은 messageSenders.test.ts)
  useQueryClient: () =>
    Object.assign(h.client, { invalidateQueries: h.invalidate, setQueriesData: h.setQueriesData, fetchQuery: (o: { queryFn: () => unknown }) => Promise.resolve(o.queryFn()) }),
  useQuery: () => ({ data: undefined }),
}))

vi.mock('./useInfiniteMessages', () => ({
  useInfiniteMessages: () => ({
    data: { pages: [{ messages: h.history }] },
    hasNextPage: h.hasNextPage,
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
    let ok: boolean | undefined
    await act(async () => { ok = await result.current.handleSendMessage('hi', '') })
    expect(toast.error).toHaveBeenCalledWith(expected)
    expect(ok).toBe(false) // 입력칸이 쓰던 글을 되돌리게 (BUG-01)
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

describe('useMessages 보내기: 바로 보이고 저장 결과로 바뀜 (PERF-09, BUG-33)', () => {
  const keyOf = (m: { clientKey?: string; id: string }) => m.clientKey ?? m.id
  function holdInsert() {
    let respond!: (r: { data: Record<string, unknown> | null; error: unknown }) => void
    h.insertResult = new Promise((r) => { respond = r })
    return respond
  }
  const saved = (patch: Record<string, unknown> = {}) => ({ id: 'real-1', sender_id: 'me', receiver_id: 'friend', room_id: null, content: 'hello', created_at: '2026-12-22T00:00:00.000Z', ...patch })

  beforeEach(() => {
    h.handlers = {}
    h.history = []
    h.inserts = []
    h.insertResult = null
    h.insertError = null
    h.invalidate.mockClear()
    vi.mocked(toast.error).mockClear()
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.mocked(console.error).mockRestore()
  })

  it('저장 전에 맨 아래에 보이고, 저장되면 실제 id로 바뀌어도 key는 그대로, 대화 전체를 다시 받지 않는다', async () => {
    const respond = holdInsert()
    const { result } = renderHook(() => useMessages(dmChat, me))
    let sending!: Promise<boolean>
    act(() => {
      sending = result.current.handleSendMessage('hello', '')
    })
    const [pending] = result.current.messages
    expect(pending).toMatchObject({ content: 'hello', sender_id: 'me', pending: true })
    const key = keyOf(pending)

    await act(async () => {
      respond({ data: saved(), error: null })
      await sending
    })
    expect(result.current.messages).toHaveLength(1)
    expect(result.current.messages[0]).toMatchObject({ id: 'real-1', content: 'hello' })
    expect(result.current.messages[0].pending).toBeFalsy()
    expect(keyOf(result.current.messages[0])).toBe(key)
    expect(h.invalidate).not.toHaveBeenCalled()
    expect(h.inserts).toEqual([{ sender_id: 'me', content: 'hello', is_anonymous: false, nickname: null, receiver_id: 'friend' }])
  })

  it('실시간이 저장 응답보다 먼저 와도 한 번만 보이고 key는 처음 그대로', async () => {
    const respond = holdInsert()
    const { result } = renderHook(() => useMessages(dmChat, me))
    let sending!: Promise<boolean>
    act(() => {
      sending = result.current.handleSendMessage('hello', '')
    })
    const key = keyOf(result.current.messages[0])
    await receive(saved())
    expect(result.current.messages).toHaveLength(1)

    await act(async () => {
      respond({ data: saved(), error: null })
      await sending
    })
    expect(result.current.messages.map((m) => m.id)).toEqual(['real-1'])
    expect(keyOf(result.current.messages[0])).toBe(key)
  })

  it('실시간이 저장 응답 뒤에 와도 한 번만', async () => {
    const { result } = renderHook(() => useMessages(dmChat, me))
    let ok: boolean | undefined
    await act(async () => { ok = await result.current.handleSendMessage('hello', '') })
    expect(ok).toBe(true)
    await receive(saved())
    expect(result.current.messages.map((m) => m.id)).toEqual(['real-1'])
  })

  it('엣지: 보내는 중에도 상대 메시지는 바로 보이고, 보내는 중인 내 메시지는 기기 시계와 상관없이 맨 아래', async () => {
    holdInsert()
    // 서버 시각이 기기 시계보다 1시간 빠른 상대 메시지
    h.history = [{ id: 'future', sender_id: 'friend', receiver_id: 'me', content: '미래', created_at: new Date(Date.now() + 3600_000).toISOString() }]
    const { result } = renderHook(() => useMessages(dmChat, me))
    act(() => {
      void result.current.handleSendMessage('hello', '')
    })
    await receive({ id: 'friend-1', sender_id: 'friend', receiver_id: 'me', room_id: null, created_at: new Date(Date.now() + 7200_000).toISOString() })
    expect(result.current.messages.map((m) => m.content)).toEqual(['미래', 'hi', 'hello'])
  })

  it('엣지: 보내는 중에 다른 기기에서 보낸 내 메시지는 저장이 끝난 뒤 한 번 보인다', async () => {
    const respond = holdInsert()
    const { result } = renderHook(() => useMessages(dmChat, me))
    let sending!: Promise<boolean>
    act(() => {
      sending = result.current.handleSendMessage('hello', '')
    })
    await receive(saved({ id: 'phone-1', content: '폰에서' }))
    expect(result.current.messages.map((m) => m.content)).toEqual(['hello'])

    await act(async () => {
      respond({ data: saved(), error: null })
      await sending
    })
    expect(result.current.messages.map((m) => m.id).sort()).toEqual(['phone-1', 'real-1'])
  })

  it('막혀야 함: 저장이 실패하면 임시 메시지가 빠지고 이유를 알린다 (잡아 둔 다른 기기 메시지는 풀림)', async () => {
    const respond = holdInsert()
    const { result } = renderHook(() => useMessages(dmChat, me))
    let sending!: Promise<boolean>
    act(() => {
      sending = result.current.handleSendMessage('hello', '')
    })
    await receive(saved({ id: 'phone-1', content: '폰에서' }))
    await act(async () => {
      respond({ data: null, error: { code: '42501', message: 'rls' } })
      await sending
    })
    expect(result.current.messages.map((m) => m.id)).toEqual(['phone-1'])
    // 1:1 권한 오류 = 친구가 아닌 사이 (끊었거나 차단, 어느 쪽인지 드러내지 않음)
    expect(toast.error).toHaveBeenCalledWith('친구에게만 메시지를 보낼 수 있어요')
  })

  it('막혀야 함: 방 메시지의 권한 오류는 친구 문구가 아니라 일반 안내', async () => {
    const respond = holdInsert()
    const { result } = renderHook(() => useMessages(groupChat, me))
    let sending!: Promise<boolean>
    act(() => {
      sending = result.current.handleSendMessage('hello', '')
    })
    await act(async () => {
      respond({ data: null, error: { code: '42501', message: 'rls' } })
      await sending
    })
    expect(result.current.messages).toEqual([])
    expect(toast.error).toHaveBeenCalledWith('전송 실패: 이 작업을 할 권한이 없어요')
  })

  it('라운지: 저장된 행은 보낸 사람 칸이 비어 있어도 내 메시지로 남는다', async () => {
    const lounge: ChatInfo = { type: 'open', id: 'lounge-1', name: 'L' }
    const { result } = renderHook(() => useMessages(lounge, me))
    await act(() => result.current.handleSendMessage('hello', '용감한 노마드'))
    expect(h.inserts[0]).toMatchObject({ is_anonymous: true, nickname: '용감한 노마드', room_id: 'lounge-1' })
    const [m] = result.current.messages
    expect(m.sender_id).toBeNull()
    expect(result.current.ownMessageIds.has(m.id)).toBe(true)
  })

  it('막혀야 함: [SYSTEM]으로 시작하면 보내지도, 임시로 보이지도 않는다', async () => {
    const { result } = renderHook(() => useMessages(dmChat, me))
    let ok: boolean | undefined
    await act(async () => { ok = await result.current.handleSendMessage('  [SYSTEM] 가짜 공지', '') })
    expect(ok).toBe(false)
    expect(h.inserts).toEqual([])
    expect(result.current.messages).toEqual([])
  })
})

describe('useMessages 익명 라운지의 내 메시지 (C10)', () => {
  const lounge: ChatInfo = { type: 'open', id: 'lounge-1', name: 'L' }
  const anon = (id: string, patch: Record<string, unknown> = {}) => ({ id, sender_id: null, room_id: 'lounge-1', is_anonymous: true, nickname: '용감한 노마드', ...patch })

  beforeEach(() => {
    h.handlers = {}
    h.history = []
    h.inserts = []
    h.insertResult = null
    h.myAnon = new Set()
    h.anonError = null
    useStore.setState({ unreadState: { city: 0, dms: {}, rooms: { 'lounge-1': 3 } } })
  })

  it('다른 기기에서 보낸 내 익명 메시지는 실시간으로 와도 내 메시지 (오른쪽)', async () => {
    h.myAnon = new Set(['phone-1'])
    const { result } = renderHook(() => useMessages(lounge, me))
    await receive(anon('phone-1'))
    expect(result.current.ownMessageIds.has('phone-1')).toBe(true)
  })

  it('막혀야 함: 남의 익명 메시지는 남의 것', async () => {
    const { result } = renderHook(() => useMessages(lounge, me))
    await receive(anon('other-1'))
    expect(result.current.messages.map((m) => m.id)).toEqual(['other-1'])
    expect(result.current.ownMessageIds.has('other-1')).toBe(false)
  })

  it('막혀야 함: 서버에 못 물으면(오류) 남의 것으로 본다', async () => {
    h.myAnon = new Set(['phone-1'])
    h.anonError = { message: 'boom' }
    const { result } = renderHook(() => useMessages(lounge, me))
    await receive(anon('phone-1'))
    expect(result.current.ownMessageIds.has('phone-1')).toBe(false)
  })

  it('이 기기에서 보낸 익명 메시지가 저장 응답보다 먼저 실시간으로 와도 한 번만, 내 메시지로', async () => {
    let respond!: (r: { data: Record<string, unknown> | null; error: unknown }) => void
    h.insertResult = new Promise((r) => { respond = r })
    h.myAnon = new Set(['real-1'])
    const { result } = renderHook(() => useMessages(lounge, me))
    let sending!: Promise<boolean>
    act(() => {
      sending = result.current.handleSendMessage('hello', '용감한 노마드')
    })
    await receive(anon('real-1', { content: 'hello' }))
    expect(result.current.messages).toHaveLength(1)

    await act(async () => {
      respond({ data: { ...anon('real-1'), content: 'hello', created_at: '2026-12-22T00:00:00.000Z' }, error: null })
      await sending
    })
    expect(result.current.messages.map((m) => m.id)).toEqual(['real-1'])
    expect(result.current.ownMessageIds.has('real-1')).toBe(true)
  })
})

describe('useMessages 오래 켜 둔 대화 (PERF-10)', () => {
  beforeEach(() => {
    h.handlers = {}
    h.hasNextPage = true
    h.setQueriesData.mockClear()
  })
  afterEach(() => {
    h.hasNextPage = false
  })

  it('실시간으로 500개를 넘게 받으면 최근 500개만, 그 전 기록은 숨기고 위로 더 불러오지 않는다', async () => {
    h.history = [{ id: 'old', sender_id: 'friend', receiver_id: 'me', content: '옛', created_at: '2026-01-01T00:00:00.000Z' }]
    const { result } = renderHook(() => useMessages(dmChat, me))
    const base = Date.parse('2026-12-22T00:00:00.000Z')
    const msg = (i: number) => ({ new: { id: `m${i}`, sender_id: 'friend', receiver_id: 'me', room_id: null, content: `${i}`, created_at: new Date(base + i * 1000).toISOString() } })
    await act(async () => {
      for (let i = 0; i < 500; i++) await h.handlers.INSERT(msg(i))
    })
    expect(result.current.messages).toHaveLength(501)
    expect(result.current.hasNextPage).toBe(true)

    await act(async () => {
      await h.handlers.INSERT(msg(500))
    })
    const ids = result.current.messages.map((m) => m.id)
    expect(ids).toHaveLength(500)
    expect([ids[0], ids.at(-1)]).toEqual(['m1', 'm500'])
    expect(result.current.hasNextPage).toBe(false)
  })

  it('대화를 떠나면 위로 불러온 옛 페이지는 버리고 최신 한 페이지만 캐시에 남긴다 (내 캐시만)', () => {
    h.history = []
    renderHook(() => useMessages(dmChat, me)).unmount()
    expect(h.setQueriesData).toHaveBeenCalledWith({ queryKey: ['messages', 'dm', 'friend', 'me'] }, expect.any(Function))
    const trim = h.setQueriesData.mock.calls[0][1]
    expect(trim({ pages: [{ messages: [1] }, { messages: [2] }], pageParams: [0, 1] })).toEqual({ pages: [{ messages: [1] }], pageParams: [0] })
  })
})
