import { renderHook } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { supabase } from '@/lib/supabase'
import { useStore } from '@/store/useStore'
import type { ChatRoom } from '@/types/friend'
import { useRealtimeSync } from './useRealtimeSync'

// 채널에 걸린 실시간 핸들러를 잡아서 테스트에서 직접 이벤트를 넣는다
type Binding = { filter: { event: string; table: string; filter?: string }; cb: (payload?: unknown) => void }
const h = vi.hoisted(() => ({ bindings: [] as Binding[] }))

vi.mock('@/lib/supabase', () => {
  const channel = {
    on: vi.fn((_type: string, filter: Binding['filter'], cb: Binding['cb']) => {
      h.bindings.push({ filter, cb })
      return channel
    }),
    subscribe: vi.fn(() => channel),
  }
  return { supabase: { channel: vi.fn(() => channel), removeChannel: vi.fn() } }
})

beforeEach(() => {
  h.bindings = []
  vi.clearAllMocks()
})

describe('useRealtimeSync 내 방 목록', () => {
  it('다른 기기에서 방을 나가면(room_members DELETE) 내 방 목록을 다시 받는다', () => {
    const fetchJoinedRooms = vi.fn()
    useStore.setState({ fetchJoinedRooms })
    renderHook(() => useRealtimeSync({ id: 'me' }))
    fetchJoinedRooms.mockClear()

    const onDelete = h.bindings.find((b) => b.filter.table === 'room_members' && b.filter.event === 'DELETE')
    // 필터를 걸면 서버가 DELETE를 보내지 않는다 (old에 PK만 있어 거를 수 없음)
    expect(onDelete?.filter.filter).toBeUndefined()
    onDelete!.cb()
    expect(fetchJoinedRooms).toHaveBeenCalledWith('me')
  })

  it('엣지: 로그아웃 상태면 채널을 만들지 않고 내 방 목록을 비운다', () => {
    const fetchJoinedRooms = vi.fn()
    useStore.setState({ fetchJoinedRooms, joinedRooms: [{ id: 'r1', name: 'R', created_by: 'x' }] })
    renderHook(() => useRealtimeSync(null))

    expect(supabase.channel).not.toHaveBeenCalled()
    expect(fetchJoinedRooms).not.toHaveBeenCalled()
    expect(useStore.getState().joinedRooms).toEqual([])
  })

  it('엣지: 언마운트하면 만든 채널을 모두 정리한다', () => {
    useStore.setState({ fetchJoinedRooms: vi.fn() })
    const { unmount } = renderHook(() => useRealtimeSync({ id: 'me' }))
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

  function insert(table: string, row: Record<string, unknown>) {
    h.bindings.find((b) => b.filter.table === table && b.filter.event === 'INSERT')!.cb({ new: row })
  }
  const receiveRoomMessage = (roomId: string, sender = 'other') =>
    insert('direct_messages', { sender_id: sender, receiver_id: null, room_id: roomId })
  const receiveDm = (sender: string) => insert('direct_messages', { sender_id: sender, receiver_id: 'me', room_id: null })
  const receiveCityMessage = (cityId = 'seoul', author = 'other') => insert('messages', { author_id: author, city_id: cityId })

  beforeEach(() => {
    useStore.setState({
      fetchJoinedRooms: vi.fn(),
      joinedRooms: [hiddenLounge, group],
      unreadState: { city: 0, dms: {}, rooms: {} },
      selectedCity: seoul,
      isChatOpen: true,
      activeTab: 'city',
      activeChat: null,
    })
    renderHook(() => useRealtimeSync({ id: 'me' }))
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

  it('막혀야 함: 대화가 열려 있으면 도시 탭이어도 도시 채팅은 안 보이므로 city가 는다', () => {
    useStore.setState({ activeTab: 'city', activeChat: { type: 'dm', id: 'other', name: 'O' } })
    receiveCityMessage()
    expect(unread().city).toBe(1)
  })

  it('도시 채팅을 보는 중(도시 탭, 열린 대화 없음)이면 city가 안 는다', () => {
    receiveCityMessage()
    expect(unread().city).toBe(0)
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
    receiveCityMessage('tokyo')
    receiveCityMessage('seoul', 'me')
    expect(unread()).toEqual({ city: 0, dms: {}, rooms: {} })
  })
})
