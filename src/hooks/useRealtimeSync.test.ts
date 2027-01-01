import { renderHook, act } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { supabase } from '@/lib/supabase'
import { useStore } from '@/store/useStore'
import { useAuth } from '@/store/useAuth'
import type { User } from '@supabase/supabase-js'
import type { ChatRoom } from '@/types/friend'
import { useRealtimeSync } from './useRealtimeSync'

// 채널에 걸린 실시간 핸들러를 잡아서 테스트에서 직접 이벤트를 넣는다. 정리(removeChannel)된 채널의 핸들러는 더 안 불린다
type Binding = { filter: { event: string; table: string; filter?: string }; cb: (payload?: unknown) => void; ch: { removed?: boolean } }
const h = vi.hoisted(() => ({
  bindings: [] as Binding[],
  subscribeCbs: {} as Record<string, (status: string) => void>,
  // 내가 보낸 익명 메시지 id: 이 메시지에는 내 닉네임 번호(0.0)가, 나머지에는 남의 번호가 실려 온다
  myAnon: new Set<string>(),
  anonError: null as null | { message: string },
  anonQueries: 0,
}))

vi.mock('@/lib/supabase', () => {
  const channel = (topic: string) => {
    const ch = {
      removed: false,
      on: vi.fn((_type: string, filter: Binding['filter'], cb: Binding['cb']) => {
        h.bindings.push({ filter, cb, ch })
        return ch
      }),
      subscribe: vi.fn((cb?: (status: string) => void) => {
        if (cb) h.subscribeCbs[topic.replace(/:\d+$/, '')] = cb
        return ch
      }),
    }
    return ch
  }
  const rpc = vi.fn(async (fn: string) => {
    if (fn !== 'my_lounge_nickname') return { data: null, error: null }
    h.anonQueries++
    return { data: h.anonError ? null : '0.0', error: h.anonError }
  })
  return { supabase: { channel: vi.fn(channel), removeChannel: vi.fn((ch: { removed: boolean }) => { ch.removed = true }), rpc } }
})
// 늘 같은 캐시를 쓰고, 테스트마다 새로
const q = vi.hoisted(() => ({ client: null as unknown }))
vi.mock('@tanstack/react-query', async (original) => ({ ...(await original<typeof import('@tanstack/react-query')>()), useQueryClient: () => q.client }))
vi.mock('sonner', () => ({ toast: { info: vi.fn() } }))

const me = { id: 'me' } as User
const live = () => h.bindings.filter((b) => !b.ch.removed)

// 서버 필터 흉내 (앱이 쓰는 eq·in만): 필터에 안 맞는 행은 서버가 보내지 않는다
function matches(filter: string | undefined, row: Record<string, unknown>) {
  if (!filter) return true
  const [, col, op, value] = filter.match(/^(\w+)=(eq|in)\.(.*)$/)!
  const v = String(row[col])
  return op === 'eq' ? v === value : value.slice(1, -1).split(',').includes(v)
}
function emit(table: string, event: string, row: Record<string, unknown>) {
  for (const b of live()) if (b.filter.table === table && b.filter.event === event && matches(b.filter.filter, row)) b.cb({ new: row })
}

beforeEach(() => {
  h.bindings = []
  h.subscribeCbs = {}
  q.client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  h.myAnon = new Set()
  h.anonError = null
  vi.clearAllMocks()
  useAuth.setState({ user: me })
})

describe('useRealtimeSync 내 방 목록', () => {
  it('다른 기기에서 방을 나가면(room_members DELETE) 내 방 목록을 다시 받는다', () => {
    const fetchJoinedRooms = vi.fn()
    useStore.setState({ fetchJoinedRooms, joinedRooms: [{ id: 'r0', name: 'R0' }, { id: 'r1', name: 'R', member_id: 'my-row' }] })
    renderHook(() => useRealtimeSync(me))
    fetchJoinedRooms.mockClear()

    const onDelete = h.bindings.find((b) => b.filter.table === 'room_members' && b.filter.event === 'DELETE')
    // 필터를 걸면 서버가 DELETE를 보내지 않는다 (old에 PK만 있어 거를 수 없음)
    expect(onDelete?.filter.filter).toBeUndefined()
    onDelete!.cb({ old: { id: 'my-row' } })
    expect(fetchJoinedRooms).toHaveBeenCalledExactlyOnceWith('me')
  })

  it('막혀야 함: 남이 나간 것은 몇 번이 와도 서버에 묻지 않는다 (한 사람이 들락날락하면 접속자 전원이 요청을 보내던 것)', () => {
    const fetchJoinedRooms = vi.fn()
    useStore.setState({ fetchJoinedRooms, joinedRooms: [{ id: 'r0', name: 'R0' }, { id: 'r1', name: 'R', member_id: 'my-row' }] })
    renderHook(() => useRealtimeSync(me))
    fetchJoinedRooms.mockClear()
    const onDelete = h.bindings.find((b) => b.filter.table === 'room_members' && b.filter.event === 'DELETE')!
    for (let i = 0; i < 20; i++) onDelete.cb({ old: { id: `other-${i}` } })
    onDelete.cb({ old: { id: 'r1' } }) // 방 id가 아니라 멤버십 id로 본다
    expect(fetchJoinedRooms).not.toHaveBeenCalled()
  })

  it('끊겼다 다시 붙으면 그 사이 바뀐 내 방 목록을 다시 받는다 (처음 붙을 땐 한 번만) (RT-01)', () => {
    const fetchJoinedRooms = vi.fn()
    useStore.setState({ fetchJoinedRooms })
    renderHook(() => useRealtimeSync(me))
    const status = h.subscribeCbs['joined-rooms-sync']
    expect(fetchJoinedRooms).toHaveBeenCalledTimes(1)

    status('SUBSCRIBED')
    expect(fetchJoinedRooms).toHaveBeenCalledTimes(1)
    status('CHANNEL_ERROR')
    expect(fetchJoinedRooms).toHaveBeenCalledTimes(1)
    status('SUBSCRIBED')
    expect(fetchJoinedRooms).toHaveBeenCalledTimes(2)
  })

  it('엣지: 로그아웃 상태면 채널을 만들지 않고 내 방 목록을 비운다', () => {
    const fetchJoinedRooms = vi.fn()
    useStore.setState({ fetchJoinedRooms, joinedRooms: [{ id: 'r1', name: 'R', created_by: 'x' }] })
    renderHook(() => useRealtimeSync(null))

    expect(supabase.channel).not.toHaveBeenCalled()
    expect(fetchJoinedRooms).not.toHaveBeenCalled()
    expect(useStore.getState().joinedRooms).toEqual([])
  })

  it('엣지: 정리 직후 다시 만들어도(StrictMode·로그인 전환) 채널 이름이 겹치지 않는다 (RT-04)', () => {
    useStore.setState({ fetchJoinedRooms: vi.fn() })
    const first = renderHook(() => useRealtimeSync(me))
    first.unmount()
    renderHook(() => useRealtimeSync(me))
    const topics = vi.mocked(supabase.channel).mock.calls.map(([topic]) => topic)
    expect(topics.length).toBeGreaterThanOrEqual(4) // 한 번에 내 방 목록·DM 2개 (방이 없으면 내 방 채널은 없음)
    expect(new Set(topics).size).toBe(topics.length)
  })

  it('엣지: 언마운트하면 만든 채널을 모두 정리한다', () => {
    useStore.setState({ fetchJoinedRooms: vi.fn() })
    const { unmount } = renderHook(() => useRealtimeSync(me))
    const created = vi.mocked(supabase.channel).mock.calls.length
    unmount()
    expect(supabase.removeChannel).toHaveBeenCalledTimes(created)
  })
})

// ChatSidebar는 activeChat이 있으면 탭과 무관하게 그 대화를 그린다 → "보이는 중"은 탭이 아니라 열린 대화로 판정
describe('useRealtimeSync 안읽음은 실제로 보이는 대화 기준', () => {
  const hiddenLounge: ChatRoom = { id: 'lounge', name: 'L', created_by: 'x', is_open: false, is_anonymous: true }
  const group: ChatRoom = { id: 'group', name: 'G', created_by: 'x', is_open: false, is_anonymous: false }
  const seoul = { name: 'Seoul', lat: 0, lng: 0, timezone: 'Asia/Seoul', countryCode: 'KR', currencyCode: 'KRW' }
  const unread = () => useStore.getState().unreadState

  const insert = (table: string, row: Record<string, unknown>) => emit(table, 'INSERT', row)
  const receiveRoomMessage = (roomId: string, sender = 'other') =>
    insert('direct_messages', { sender_id: sender, receiver_id: null, room_id: roomId })
  const receiveDm = (sender: string) => insert('direct_messages', { sender_id: sender, receiver_id: 'me', room_id: null })

  beforeEach(() => {
    useStore.setState({
      fetchJoinedRooms: vi.fn(),
      joinedRooms: [hiddenLounge, group],
      unreadState: { dms: {}, rooms: {} },
      selectedCity: seoul,
      isChatOpen: true,
      activeTab: 'city',
      activeChat: null,
    })
    renderHook(() => useRealtimeSync(me))
  })

  it('라운지를 라운지 탭에서 보는 중이면 안 는다', () => {
    useStore.setState({ activeTab: 'open', activeChat: { type: 'open', id: 'lounge', name: 'L' } })
    receiveRoomMessage('lounge')
    expect(unread().rooms.lounge).toBeUndefined()
  })

  it('라운지를 친구 탭(Joined Lounges·방 만든 직후)에서 보는 중이어도 안 는다', () => {
    useStore.setState({ activeTab: 'friends', activeChat: { type: 'open', id: 'lounge', name: 'L' } })
    receiveRoomMessage('lounge')
    expect(unread().rooms.lounge).toBeUndefined()
  })

  it('실명 그룹을 보는 중이면 어느 탭이든 안 는다', () => {
    useStore.setState({ activeTab: 'open', activeChat: { type: 'group', id: 'group', name: 'G' } })
    receiveRoomMessage('group')
    expect(unread().rooms.group).toBeUndefined()
  })

  it('DM을 도시 탭 위에서(프로필 DM 버튼) 보는 중이면 안 는다', () => {
    useStore.setState({ activeTab: 'city', activeChat: { type: 'dm', id: 'other', name: 'O' } })
    receiveDm('other')
    expect(unread().dms.other).toBeUndefined()
  })

  it('막혀야 함: 다른 방 메시지는 는다', () => {
    useStore.setState({ activeTab: 'friends', activeChat: { type: 'open', id: 'lounge', name: 'L' } })
    receiveRoomMessage('group')
    expect(unread().rooms.group).toBe(1)
  })

  it('막혀야 함: 다른 사람 DM은 는다', () => {
    useStore.setState({ activeChat: { type: 'dm', id: 'other', name: 'O' } })
    receiveDm('third')
    expect(unread().dms.third).toBe(1)
  })

  it('막혀야 함: 채팅이 닫혀 있으면 그 대화가 activeChat이어도 는다', () => {
    useStore.setState({ isChatOpen: false, activeTab: 'friends', activeChat: { type: 'open', id: 'lounge', name: 'L' } })
    receiveRoomMessage('lounge')
    useStore.setState({ activeChat: { type: 'dm', id: 'other', name: 'O' } })
    receiveDm('other')
    expect(unread().rooms.lounge).toBe(1)
    expect(unread().dms.other).toBe(1)
  })

  it('막혀야 함: 도시 채팅은 여기서 구독하지 않는다 — 채팅을 닫아 둔 사람에게 도시 메시지가 가지 않음 (C29 1단계)', () => {
    expect(live().some((b) => b.filter.table === 'messages')).toBe(false)
  })

  it('엣지: 그룹 id와 같은 id의 DM 대화가 열려 있어도 DM 판정은 type까지 본다', () => {
    useStore.setState({ activeChat: { type: 'group', id: 'other', name: 'G' } })
    receiveDm('other')
    expect(unread().dms.other).toBe(1)
  })

  it('엣지: 내 메시지·가입 안 한 방·다른 도시 메시지는 세지 않는다', () => {
    useStore.setState({ isChatOpen: false })
    receiveRoomMessage('group', 'me')
    receiveRoomMessage('not-joined')
    expect(unread()).toEqual({ dms: {}, rooms: {} })
  })
})

// 익명 라운지 메시지는 보낸 사람 칸이 비어 있다 (C10)
describe('useRealtimeSync 익명 라운지의 내 메시지는 안 읽음으로 세지 않는다', () => {
  const lounge: ChatRoom = { id: 'lounge', name: 'L', created_by: null, is_open: true, is_anonymous: true }
  const unread = () => useStore.getState().unreadState
  const anonMessage = async (id: string) => {
    emit('direct_messages', 'INSERT', { id, sender_id: null, receiver_id: null, room_id: 'lounge', is_anonymous: true, nickname_code: h.myAnon.has(id) ? '0.0' : '1.1' })
    await act(async () => { await new Promise((r) => setTimeout(r)) }) // 내 번호를 받는 동안
  }

  beforeEach(() => {
    useStore.setState({ fetchJoinedRooms: vi.fn(), joinedRooms: [lounge], unreadState: { dms: {}, rooms: {} }, isChatOpen: false, activeChat: null })
    renderHook(() => useRealtimeSync(me))
  })

  it('다른 기기에서 보낸 내 익명 메시지는 세지 않는다', async () => {
    h.myAnon = new Set(['phone-1'])
    await anonMessage('phone-1')
    expect(unread().rooms.lounge).toBeUndefined()
  })

  it('막혀야 함: 남의 익명 메시지는 센다', async () => {
    await anonMessage('other-1')
    expect(unread().rooms.lounge).toBe(1)
  })

  it('메시지가 여러 개 와도 서버에는 방마다 한 번만 묻는다 (예전엔 메시지마다 멤버 수만큼 요청)', async () => {
    h.anonQueries = 0
    h.myAnon = new Set(['phone-1'])
    for (const id of ['a', 'b', 'phone-1', 'c']) await anonMessage(id)
    expect(unread().rooms.lounge).toBe(3)
    expect(h.anonQueries).toBe(1)
  })

  it('막혀야 함: 서버에 못 물으면(오류) 남의 것으로 센다', async () => {
    h.myAnon = new Set(['phone-1'])
    h.anonError = { message: 'boom' }
    await anonMessage('phone-1')
    expect(unread().rooms.lounge).toBe(1)
  })

  it('엣지: 지금 보고 있는 라운지면 서버에 묻지 않는다 (세지도 않음)', async () => {
    h.anonQueries = 0
    useStore.setState({ isChatOpen: true, activeChat: { type: 'open', id: 'lounge', name: 'L' } })
    await anonMessage('other-1')
    expect(h.anonQueries).toBe(0)
    expect(unread().rooms.lounge).toBeUndefined()
  })

  it('경쟁: 서버에 묻는 사이 그 라운지를 열면 세지 않는다', async () => {
    emit('direct_messages', 'INSERT', { id: 'other-1', sender_id: null, receiver_id: null, room_id: 'lounge', is_anonymous: true, nickname_code: '1.1' })
    useStore.setState({ isChatOpen: true, activeChat: { type: 'open', id: 'lounge', name: 'L' } })
    await act(async () => {})
    expect(unread().rooms.lounge).toBeUndefined()
  })
})

// App은 로그아웃(SIGNED_OUT)·계정 전환을 받으면 사용자를 바꾸고 안 읽음을 비운다. 구독 정리(effect cleanup)는 그 뒤에 일어난다
describe('useRealtimeSync 로그아웃 직후 늦게 온 메시지 (BUG-28)', () => {
  const lounge: ChatRoom = { id: 'lounge', name: 'L', created_by: null, is_open: true, is_anonymous: true }
  const seoul = { name: 'Seoul', lat: 0, lng: 0, timezone: 'Asia/Seoul', countryCode: 'KR', currencyCode: 'KRW' }
  const empty = { dms: {}, rooms: {} }
  const unread = () => useStore.getState().unreadState
  const signOut = () => act(() => {
    useAuth.setState({ user: null })
    useStore.setState({ unreadState: empty, joinedRooms: [] })
  })

  beforeEach(() => {
    useStore.setState({ fetchJoinedRooms: vi.fn(), joinedRooms: [lounge], unreadState: empty, selectedCity: seoul, isChatOpen: false, activeChat: null })
    renderHook(() => useRealtimeSync(me))
  })

  it('되어야 함: 로그인 중에는 DM·방 메시지를 센다', async () => {
    emit('direct_messages', 'INSERT', { sender_id: 'friend', receiver_id: 'me', room_id: null })
    emit('direct_messages', 'INSERT', { id: 'm1', sender_id: 'other', receiver_id: null, room_id: 'lounge' })
    await act(async () => {})
    expect(unread()).toEqual({ dms: { friend: 1 }, rooms: { lounge: 1 } })
  })

  it('막혀야 함: 로그아웃 뒤 구독을 정리하기 전에 온 메시지는 비운 안 읽음을 다시 채우지 않는다', async () => {
    signOut()
    emit('direct_messages', 'INSERT', { sender_id: 'friend', receiver_id: 'me', room_id: null })
    await act(async () => {})
    expect(unread()).toEqual(empty)
  })

  it('경쟁: 익명 메시지를 서버에 묻는 사이 다른 계정으로 바뀌면(같은 라운지에 있어도) 앞사람 몫으로 세지 않는다', async () => {
    emit('direct_messages', 'INSERT', { id: 'other-1', sender_id: null, receiver_id: null, room_id: 'lounge', is_anonymous: true })
    act(() => {
      useAuth.setState({ user: { id: 'next' } as User })
      useStore.setState({ unreadState: empty, joinedRooms: [lounge] })
    })
    await act(async () => {})
    expect(unread()).toEqual(empty)
  })
})

// 방장이 방을 지우면 chat_rooms DELETE (필터·RLS 없이 모든 방 삭제가 오고 old에는 id만)
describe('useRealtimeSync 방 삭제 실시간 반영', () => {
  const group: ChatRoom = { id: 'group', name: 'G', created_by: 'owner', is_open: false, is_anonymous: false, custom_name: null }
  const mine: ChatRoom = { id: 'mine', name: 'Mine', created_by: 'me', is_open: false, is_anonymous: false }
  const fetchJoinedRooms = vi.fn()
  // DELETE는 서버가 필터 없이 모든 방 삭제를 보낸다 (old에 id만)
  const roomEvent = (eventType: string, id: string) => {
    for (const b of live()) {
      if (b.filter.table !== 'chat_rooms' || b.filter.event !== eventType) continue
      if (eventType === 'DELETE') b.cb({ eventType, old: { id }, new: {} })
      else if (matches(b.filter.filter, { id })) b.cb({ eventType, old: { id }, new: { id } })
    }
  }

  beforeEach(() => {
    useStore.setState({
      fetchJoinedRooms,
      joinedRooms: [group, mine],
      isChatOpen: true,
      activeChat: { type: 'group', id: 'group', name: 'Opened' },
      unreadState: { dms: {}, rooms: { group: 2, other: 5 } },
    })
    renderHook(() => useRealtimeSync(me))
    fetchJoinedRooms.mockClear()
  })

  it('열어 둔 방이 지워지면 닫고 "방장이 \'이름\' 방을 삭제했어요", 내 방 목록 갱신', () => {
    roomEvent('DELETE', 'group')
    expect(useStore.getState().activeChat).toBeNull()
    expect(toast.info).toHaveBeenCalledWith("방장이 'G' 방을 삭제했어요")
    expect(fetchJoinedRooms).toHaveBeenCalledWith('me')
    expect(useStore.getState().unreadState.rooms.group).toBe(0)
  })

  it('토스트 이름은 나에게만 보이는 이름 우선', () => {
    useStore.setState({ joinedRooms: [{ ...group, custom_name: 'My Label' }] })
    roomEvent('DELETE', 'group')
    expect(toast.info).toHaveBeenCalledWith("방장이 'My Label' 방을 삭제했어요")
  })

  it('막혀야 함: 다른 방이 지워지면 열린 방은 그대로, 토스트 없음 (안 읽음만 정리)', () => {
    useStore.setState({ joinedRooms: [group, mine, { ...group, id: 'other' }] })
    roomEvent('DELETE', 'other')
    expect(useStore.getState().activeChat).toEqual({ type: 'group', id: 'group', name: 'Opened' })
    expect(toast.info).not.toHaveBeenCalled()
    expect(useStore.getState().unreadState.rooms).toEqual({ group: 2, other: 0 })
  })

  it('막혀야 함: 내가 없는 방(남의 방) 삭제는 아무것도 바꾸지 않는다 (내 방 목록도 다시 받지 않음)', () => {
    roomEvent('DELETE', 'stranger')
    expect(fetchJoinedRooms).not.toHaveBeenCalled()
    expect(useStore.getState().activeChat?.id).toBe('group')
    expect(toast.info).not.toHaveBeenCalled()
    expect(useStore.getState().unreadState.rooms).toEqual({ group: 2, other: 5 })
  })

  it('엣지: 내가 지운 방은 닫기만 하고 "방장이" 토스트는 띄우지 않는다', () => {
    useStore.setState({ activeChat: { type: 'group', id: 'mine', name: 'Mine' } })
    roomEvent('DELETE', 'mine')
    expect(useStore.getState().activeChat).toBeNull()
    expect(toast.info).not.toHaveBeenCalled()
  })

  it('엣지: 같은 id의 DM 대화는 닫지 않는다', () => {
    useStore.setState({ activeChat: { type: 'dm', id: 'group', name: 'Friend' } })
    roomEvent('DELETE', 'group')
    expect(useStore.getState().activeChat?.type).toBe('dm')
    expect(toast.info).not.toHaveBeenCalled()
  })

  it('엣지: 목록에 아직 없는 방을 열어 둔 채 지워지면 열 때 받은 이름으로 알린다', () => {
    useStore.setState({ joinedRooms: [] })
    roomEvent('DELETE', 'group')
    expect(useStore.getState().activeChat).toBeNull()
    expect(toast.info).toHaveBeenCalledWith("방장이 'Opened' 방을 삭제했어요")
  })

  it('방 정보가 바뀌면(UPDATE: 방장 넘기기 등) 열린 방은 그대로 두고 내 방 목록만 갱신', () => {
    roomEvent('UPDATE', 'group')
    expect(useStore.getState().activeChat?.id).toBe('group')
    expect(fetchJoinedRooms).toHaveBeenCalledWith('me')
    expect(toast.info).not.toHaveBeenCalled()
  })
})

// 전 세계 메시지를 모든 사용자가 받지 않게 서버 필터로 거른다 (RT-02)
describe('useRealtimeSync 서버 필터', () => {
  const room = (id: string): ChatRoom => ({ id, name: id, created_by: 'x', is_open: false, is_anonymous: false })
  const fetchJoinedRooms = vi.fn()
  const unread = () => useStore.getState().unreadState

  beforeEach(() => {
    fetchJoinedRooms.mockClear()
    useStore.setState({ fetchJoinedRooms, joinedRooms: [room('r2'), room('r1')], unreadState: { dms: {}, rooms: {} }, isChatOpen: false, activeChat: null })
  })

  it('DM은 나에게 온 것만, 방 메시지·방 정보 변경은 내 방 것만 구독한다 (direct_messages 구독은 모두 필터가 있음)', () => {
    renderHook(() => useRealtimeSync(me))
    const filtersOf = (table: string, event: string) => live().filter((b) => b.filter.table === table && b.filter.event === event).map((b) => b.filter.filter)
    expect(filtersOf('direct_messages', 'INSERT').sort()).toEqual(['receiver_id=eq.me', 'room_id=in.(r1,r2)'])
    expect(filtersOf('chat_rooms', 'UPDATE')).toEqual(['id=in.(r1,r2)'])
    // 도시 채팅은 여기서 구독하지 않음 (보는 동안만 useCityChat이, C29 1단계)
    expect(filtersOf('messages', 'INSERT')).toEqual([])
  })

  it('막혀야 함: 남에게 간 DM·내가 없는 방 메시지·남의 방 정보 변경은 서버가 보내지 않는다', () => {
    renderHook(() => useRealtimeSync(me))
    emit('direct_messages', 'INSERT', { sender_id: 'a', receiver_id: 'b', room_id: null })
    emit('direct_messages', 'INSERT', { sender_id: 'a', receiver_id: null, room_id: 'stranger' })
    emit('chat_rooms', 'UPDATE', { id: 'stranger' })
    expect(unread()).toEqual({ dms: {}, rooms: {} })
    expect(fetchJoinedRooms).toHaveBeenCalledTimes(1) // 처음 한 번만
  })

  it('내 방 목록이 바뀌면 새 방 id로 다시 구독하고 옛 채널은 정리한다', () => {
    renderHook(() => useRealtimeSync(me))
    act(() => useStore.setState({ joinedRooms: [room('r1'), room('r3')] }))

    emit('direct_messages', 'INSERT', { sender_id: 'a', room_id: 'r3' })
    emit('direct_messages', 'INSERT', { sender_id: 'a', room_id: 'r2' })
    expect(unread().rooms).toEqual({ r3: 1 })
    // 새 메시지(INSERT)·지운 메시지(UPDATE) 구독 모두 새 방 id로
    expect(live().filter((b) => b.filter.filter?.startsWith('room_id=')).map((b) => `${b.filter.event} ${b.filter.filter}`)).toEqual(['INSERT room_id=in.(r1,r3)', 'UPDATE room_id=in.(r1,r3)'])
  })

  it('엣지: 방 목록이 내용만 바뀌면(이름 변경 등, 같은 id) 다시 구독하지 않는다', () => {
    renderHook(() => useRealtimeSync(me))
    const created = vi.mocked(supabase.channel).mock.calls.length
    act(() => useStore.setState({ joinedRooms: [{ ...room('r1'), name: 'renamed' }, room('r2')] }))
    expect(vi.mocked(supabase.channel).mock.calls.length).toBe(created)
  })

  it('엣지: 들어간 방이 없으면 방 채널을 만들지 않는다', () => {
    useStore.setState({ joinedRooms: [] })
    renderHook(() => useRealtimeSync(me))
    expect(live().some((b) => b.filter.filter?.startsWith('room_id='))).toBe(false)
  })
})

describe('useRealtimeSync 지운 메시지는 대화를 열어 두지 않아도 목록 미리보기에 (D-03)', () => {
  const room = (id: string): ChatRoom => ({ id, name: id, created_by: 'x', is_open: false, is_anonymous: false })
  const pv = (msgId: string) => ({ msgId, at: '2026-12-28T01:00:00Z', content: msgId, deleted: false, senderId: 'other' })
  const previews = () => useStore.getState().chatPreviews

  beforeEach(() => {
    useStore.setState({
      fetchJoinedRooms: vi.fn(), fetchChatPreviews: vi.fn(), joinedRooms: [room('r1')], isChatOpen: false, activeChat: null,
      chatPreviews: { dms: { bob: pv('m1') }, rooms: { r1: pv('m2') } },
    })
    renderHook(() => useRealtimeSync(me))
  })

  it('나에게 온 DM·내 방 메시지의 UPDATE만 구독한다', () => {
    const filters = live().filter((b) => b.filter.table === 'direct_messages' && b.filter.event === 'UPDATE').map((b) => b.filter.filter).sort()
    expect(filters).toEqual(['receiver_id=eq.me', 'room_id=in.(r1)'])
  })

  it('1:1·방 메시지가 지워지면 미리보기가 "삭제됨"으로', () => {
    emit('direct_messages', 'UPDATE', { id: 'm1', sender_id: 'bob', receiver_id: 'me', room_id: null, deleted_at: '2026-12-28T01:01:00Z' })
    emit('direct_messages', 'UPDATE', { id: 'm2', sender_id: 'x', receiver_id: null, room_id: 'r1', deleted_at: '2026-12-28T01:01:00Z' })
    expect(previews().dms.bob).toMatchObject({ content: null, deleted: true })
    expect(previews().rooms.r1).toMatchObject({ content: null, deleted: true })
  })

  it('막혀야 함: 지운 게 아닌 UPDATE·로그아웃 뒤 늦게 온 UPDATE는 미리보기를 바꾸지 않는다', () => {
    emit('direct_messages', 'UPDATE', { id: 'm1', sender_id: 'bob', receiver_id: 'me', room_id: null, deleted_at: null })
    expect(previews().dms.bob.deleted).toBe(false)
    useAuth.setState({ user: null })
    emit('direct_messages', 'UPDATE', { id: 'm2', sender_id: 'x', receiver_id: null, room_id: 'r1', deleted_at: '2026-12-28T01:01:00Z' })
    expect(previews().rooms.r1.deleted).toBe(false)
  })
})
