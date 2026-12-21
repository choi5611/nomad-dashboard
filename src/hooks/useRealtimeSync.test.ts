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

describe('useRealtimeSync 방 안읽음 (익명 여부로 탭 판정)', () => {
  const hiddenLounge: ChatRoom = { id: 'lounge', name: 'L', created_by: 'x', is_open: false, is_anonymous: true }
  const group: ChatRoom = { id: 'group', name: 'G', created_by: 'x', is_open: false, is_anonymous: false }

  function receiveRoomMessage(roomId: string) {
    const onInsert = h.bindings.find((b) => b.filter.table === 'direct_messages' && b.filter.event === 'INSERT')!
    onInsert.cb({ new: { sender_id: 'other', receiver_id: null, room_id: roomId } })
  }

  beforeEach(() => {
    useStore.setState({
      fetchJoinedRooms: vi.fn(),
      joinedRooms: [hiddenLounge, group],
      unreadState: { city: 0, dms: {}, rooms: {} },
      isChatOpen: true,
    })
    renderHook(() => useRealtimeSync({ id: 'me' }))
  })

  it('숨긴 라운지(is_open=false)를 라운지 탭에서 보는 중이면 안읽음이 늘지 않는다', () => {
    useStore.setState({ activeTab: 'open', activeChat: { type: 'open', id: 'lounge', name: 'L' } })
    receiveRoomMessage('lounge')
    expect(useStore.getState().unreadState.rooms.lounge).toBeUndefined()
  })

  it('실명 그룹을 friends 탭에서 보는 중이면 안 늘고, 라운지 탭에 있으면 는다', () => {
    useStore.setState({ activeTab: 'friends', activeChat: { type: 'group', id: 'group', name: 'G' } })
    receiveRoomMessage('group')
    expect(useStore.getState().unreadState.rooms.group).toBeUndefined()

    useStore.setState({ activeTab: 'open' })
    receiveRoomMessage('group')
    expect(useStore.getState().unreadState.rooms.group).toBe(1)
  })
})
