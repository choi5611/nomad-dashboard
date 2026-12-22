import { render, screen, fireEvent, act } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { User } from '@supabase/supabase-js'
import { useStore } from '@/store/useStore'
import type { ChatRoom } from '@/types/friend'
import OpenChatRoomList from './OpenChatRoomList'

// 조회한 테이블과 구독 조건을 기록한다
const h = vi.hoisted(() => ({
  tables: [] as string[],
  subs: [] as { table: string; filter?: string; event: string }[],
  removed: 0,
}))

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) => {
      h.tables.push(table)
      const q: Record<string, unknown> = {}
      for (const m of ['select', 'eq', 'order']) q[m] = () => q
      q.then = (resolve: (v: unknown) => void) =>
        resolve({
          data: [
            { id: 'r1', name: 'Joined Lounge', description: null, is_open: true, is_anonymous: true, tags: [] },
            { id: 'r2', name: 'Other Lounge', description: null, is_open: true, is_anonymous: true, tags: [] },
          ],
          error: null,
        })
      return q
    },
    channel: () => {
      const ch = {
        on: (_type: string, opts: { table: string; filter?: string; event: string }) => {
          h.subs.push(opts)
          return ch
        },
        subscribe: () => ch,
      }
      return ch
    },
    removeChannel: () => {
      h.removed++
    },
  },
}))
vi.mock('./CreateChatModal', () => ({ default: () => null }))
vi.mock('./RoomPreviewModal', () => ({
  default: ({ isOpen, room }: { isOpen: boolean; room: ChatRoom | null }) => (isOpen ? <div role="dialog">{room?.name} 미리보기</div> : null),
}))

const joined = (id: string) => ({ id, name: id, is_open: true, is_anonymous: true }) as ChatRoom
const onRoomClick = vi.fn()

async function mount(user: User | null, rooms: Record<string, number> = {}) {
  const view = render(<OpenChatRoomList user={user} unreadState={{ rooms }} onRoomClick={onRoomClick} />)
  await screen.findByText('Joined Lounge')
  return view
}

beforeEach(() => {
  h.tables = []
  h.subs = []
  h.removed = 0
  onRoomClick.mockClear()
  useStore.setState({ joinedRooms: [] })
})

describe('OpenChatRoomList 참여 중인 방', () => {
  it('비로그인: 공개 방만 읽고 구독하며, room_members 조회·user_id=eq.undefined 구독은 없다', async () => {
    const { unmount } = await mount(null)

    expect(h.tables).toEqual(['chat_rooms'])
    expect(h.subs).toEqual([{ event: '*', schema: 'public', table: 'chat_rooms', filter: 'is_open=eq.true' }])

    unmount()
    expect(h.removed).toBe(1)
  })

  it('로그인해도 들어간 방을 따로 조회·구독하지 않는다 (스토어의 joinedRooms를 씀)', async () => {
    useStore.setState({ joinedRooms: [joined('r1')] })
    await mount({ id: 'u1' } as User)

    expect(h.tables).not.toContain('room_members')
    expect(h.subs.map((s) => s.table)).toEqual(['chat_rooms'])
  })

  it('들어간 방은 미리보기 없이 바로 입장, 아닌 방은 미리보기', async () => {
    useStore.setState({ joinedRooms: [joined('r1')] })
    await mount({ id: 'u1' } as User)

    fireEvent.click(screen.getByText('Joined Lounge'))
    expect(onRoomClick).toHaveBeenCalledWith('r1', 'Joined Lounge')
    expect(screen.queryByRole('dialog')).toBeNull()

    fireEvent.click(screen.getByText('Other Lounge'))
    expect(onRoomClick).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('dialog')).toHaveTextContent('Other Lounge 미리보기')
  })

  it('들어간 방이 실시간으로 바뀌면(다른 기기에서 입장·퇴장) 목록을 다시 받지 않아도 바로 반영', async () => {
    await mount({ id: 'u1' } as User)
    const reads = h.tables.length

    act(() => useStore.setState({ joinedRooms: [joined('r2')] }))
    fireEvent.click(screen.getByText('Other Lounge'))
    expect(onRoomClick).toHaveBeenCalledWith('r2', 'Other Lounge')

    act(() => useStore.setState({ joinedRooms: [] }))
    fireEvent.click(screen.getByText('Other Lounge'))
    expect(onRoomClick).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(h.tables.length).toBe(reads)
  })
})

describe('OpenChatRoomList 안 읽음 배지', () => {
  it('들어간 방만 안 읽음을 보이고, 나간 방에 남은 수는 숨긴다 (헤더·탭 합계와 같은 규칙)', async () => {
    useStore.setState({ joinedRooms: [joined('r1')] })
    await mount({ id: 'u1' } as User, { r1: 2, r2: 3 })

    expect(screen.getByText('Joined Lounge').closest('button')).toHaveTextContent('2')
    expect(screen.getByText('Other Lounge').closest('button')!.textContent).toBe('Other Lounge')
  })
})
