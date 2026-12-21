import { renderHook } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import { useStore } from '@/store/useStore'
import { useRealtimeSync } from './useRealtimeSync'

// 채널에 걸린 실시간 핸들러를 잡아서 테스트에서 직접 이벤트를 넣는다
type Binding = { filter: { event: string; table: string; filter?: string }; cb: () => void }
const h = vi.hoisted(() => ({ bindings: [] as Binding[] }))

vi.mock('@/lib/supabase', () => {
  const channel = {
    on: vi.fn((_type: string, filter: Binding['filter'], cb: () => void) => {
      h.bindings.push({ filter, cb })
      return channel
    }),
    subscribe: vi.fn(() => channel),
  }
  return { supabase: { channel: vi.fn(() => channel), removeChannel: vi.fn() } }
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
})
