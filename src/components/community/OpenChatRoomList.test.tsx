import { render, screen, fireEvent, act, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { User } from '@supabase/supabase-js'
import { useStore } from '@/store/useStore'
import type { ChatRoom } from '@/types/friend'
import OpenChatRoomList from './OpenChatRoomList'

type Sub = { event: string; schema: string; table: string; filter?: string }
type Payload = { new?: Record<string, unknown>; old?: Record<string, unknown> }

// 라운지 목록 rpc 호출·직접 조회한 테이블·구독 조건과 콜백을 기록한다
const h = vi.hoisted(() => ({
  rpcs: [] as [string, Record<string, unknown>][],
  rooms: [] as Record<string, unknown>[],
  rpcError: null as null | { message: string },
  tables: [] as string[],
  joinError: null as null | { code: string; message: string },
  subs: [] as { opts: Sub; cb: (p: Payload) => void }[],
  removed: 0,
}))

vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      h.rpcs.push([fn, args])
      return h.rpcError ? { data: null, error: h.rpcError } : { data: h.rooms, error: null }
    },
    from: (table: string) => {
      h.tables.push(table)
      return { insert: async () => ({ error: h.joinError }) }
    },
    channel: () => {
      const ch = {
        on: (_type: string, opts: Sub, cb: (p: Payload) => void) => {
          h.subs.push({ opts, cb })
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
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))
vi.mock('./CreateChatModal', () => ({
  default: ({ isOpen }: { isOpen: boolean }) => (isOpen ? <div>만들기 창</div> : null),
}))
vi.mock('./RoomPreviewModal', () => ({
  default: ({ isOpen, room, onJoin }: { isOpen: boolean; room: ChatRoom | null; onJoin: (id: string, name: string) => void }) =>
    isOpen ? (
      <div role="dialog">
        {room?.name} 미리보기
        <button onClick={() => onJoin(room!.id, room!.name)}>입장</button>
      </div>
    ) : null,
}))

const lounge = (id: string, name: string, extra: Record<string, unknown> = {}) =>
  ({ id, name, description: null, is_open: true, is_anonymous: true, tags: [], ...extra })
const joined = (id: string) => ({ id, name: id, is_open: true, is_anonymous: true }) as ChatRoom
const onRoomClick = vi.fn()
const listRpcs = () => h.rpcs.filter(([fn]) => fn === 'search_open_rooms')
// Query는 캐시 변경을 다음 틱에 알리므로 한 틱 기다린다
const fire = (event: string, payload: Payload) =>
  act(async () => {
    h.subs.filter((s) => s.opts.event === event).forEach((s) => s.cb(payload))
    await new Promise((r) => setTimeout(r, 0))
  })

async function mount(user: User | null, rooms: Record<string, number> = {}, waitFor = 'Joined Lounge') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  useStore.setState({ unreadState: { city: 0, dms: {}, rooms } })
  const view = render(
    <QueryClientProvider client={client}>
      <OpenChatRoomList user={user} onRoomClick={onRoomClick} />
    </QueryClientProvider>,
  )
  await screen.findByText(waitFor)
  return view
}

beforeEach(() => {
  h.rpcs = []
  h.rooms = [lounge('r1', 'Joined Lounge'), lounge('r2', 'Other Lounge')]
  h.rpcError = null
  h.tables = []
  h.joinError = null
  h.subs = []
  h.removed = 0
  onRoomClick.mockClear()
  useStore.setState({ joinedRooms: [], isLoginModalOpen: false })
})

describe('OpenChatRoomList 목록 조회', () => {
  it('비로그인: 서버 함수로 최신 50개만 받고, chat_rooms 변경만 구독한다 (room_members 조회·user_id=eq.undefined 구독 없음)', async () => {
    const { unmount } = await mount(null)

    expect(listRpcs()).toEqual([['search_open_rooms', { p_term: '', p_limit: 50 }]])
    expect(h.tables).toEqual([])
    expect(h.subs.map((s) => s.opts)).toEqual([
      { event: 'INSERT', schema: 'public', table: 'chat_rooms', filter: 'is_open=eq.true' },
      // 내린 UPDATE·DELETE는 is_open=eq.true 필터를 못 지나오므로 필터 없이
      { event: 'UPDATE', schema: 'public', table: 'chat_rooms' },
      { event: 'DELETE', schema: 'public', table: 'chat_rooms' },
    ])

    unmount()
    expect(h.removed).toBe(1)
  })

  it('검색은 서버가: 입력이 멈춘 뒤 한 번만 보내고(글자마다 아님), 받은 결과를 그대로 보여 준다', async () => {
    await mount(null)
    h.rooms = [lounge('t1', 'Tokyo Night')]
    fireEvent.change(screen.getByPlaceholderText(/Search by/), { target: { value: 't' } })
    fireEvent.change(screen.getByPlaceholderText(/Search by/), { target: { value: 'to' } })
    fireEvent.change(screen.getByPlaceholderText(/Search by/), { target: { value: ' tok ' } })

    expect(await screen.findByText('Tokyo Night')).toBeInTheDocument()
    expect(listRpcs().map(([, a]) => a.p_term)).toEqual(['', 'tok'])
    expect(screen.queryByText('Joined Lounge')).not.toBeInTheDocument()
  })
})

describe('OpenChatRoomList 실시간: 목록을 다시 받지 않고 바뀐 행만', () => {
  it('새 라운지는 맨 위에 추가', async () => {
    await mount(null)
    await fire('INSERT', { new: lounge('r3', 'New Lounge') })
    const names = screen.getAllByRole('button').map((b) => b.textContent)
    expect(names.findIndex((t) => t?.includes('New Lounge'))).toBeLessThan(names.findIndex((t) => t?.includes('Joined Lounge')))
    expect(listRpcs()).toHaveLength(1)
  })

  it('이름 수정은 그 행만 바꾼다', async () => {
    await mount(null)
    await fire('UPDATE', { new: lounge('r2', 'Renamed') })
    expect(screen.getByText('Renamed')).toBeInTheDocument()
    expect(screen.queryByText('Other Lounge')).not.toBeInTheDocument()
    expect(listRpcs()).toHaveLength(1)
  })

  it('방장이 목록에서 내리거나(is_open=false) 지우면 열어 둔 목록에서도 빠진다', async () => {
    await mount(null)
    await fire('UPDATE', { new: lounge('r2', 'Other Lounge', { is_open: false }) })
    expect(screen.queryByText('Other Lounge')).not.toBeInTheDocument()

    await fire('DELETE', { old: { id: 'r1' } })
    expect(screen.queryByText('Joined Lounge')).not.toBeInTheDocument()
    expect(listRpcs()).toHaveLength(1)
  })

  it('엣지: 목록에 없던 라운지가 다시 올라오면(숨김 해제) 순서를 맞추려 다시 받는다, 남의 방 삭제는 무시', async () => {
    await mount(null)
    await fire('DELETE', { old: { id: 'not-listed' } })
    expect(screen.getByText('Other Lounge')).toBeInTheDocument()

    h.rooms = [lounge('r9', 'Back Again'), ...h.rooms]
    await fire('UPDATE', { new: lounge('r9', 'Back Again') })
    expect(await screen.findByText('Back Again')).toBeInTheDocument()
    expect(listRpcs()).toHaveLength(2)
  })

  it('엣지: 같은 INSERT가 두 번 와도 한 번만 보인다', async () => {
    await mount(null)
    await fire('INSERT', { new: lounge('r3', 'New Lounge') })
    await fire('INSERT', { new: lounge('r3', 'New Lounge') })
    expect(screen.getAllByText('New Lounge')).toHaveLength(1)
  })
})

describe('OpenChatRoomList 빈 목록·조회 실패', () => {
  it('라운지가 하나도 없으면 "아직 라운지가 없습니다" (검색 결과 문구 아님)', async () => {
    h.rooms = []
    await mount(null, {}, '아직 라운지가 없습니다.')
    expect(screen.queryByText('검색 결과가 없습니다.')).not.toBeInTheDocument()
    expect(screen.getByText(/Be the first/)).toBeInTheDocument()
  })

  it('검색해서 없으면 "검색 결과가 없습니다"', async () => {
    await mount(null)
    h.rooms = []
    fireEvent.change(screen.getByPlaceholderText(/Search by/), { target: { value: '없는말' } })
    expect(await screen.findByText('검색 결과가 없습니다.')).toBeInTheDocument()
    expect(screen.queryByText(/Be the first/)).not.toBeInTheDocument()
  })

  it('막혀야 함: 조회가 실패하면 빈 목록 문구 대신 오류 카드, 다시 시도하면 목록', async () => {
    h.rpcError = { message: 'Failed to fetch' }
    await mount(null, {}, '라운지 목록을 불러오지 못했어요')
    expect(screen.queryByText('아직 라운지가 없습니다.')).not.toBeInTheDocument()

    h.rpcError = null
    fireEvent.click(screen.getByRole('button', { name: /다시 시도/ }))
    expect(await screen.findByText('Joined Lounge')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('OpenChatRoomList 비로그인 만들기·입장', () => {
  it('만들기를 누르면 로그인 창을 연다 (만들기 창은 안 열림)', async () => {
    await mount(null)
    fireEvent.click(screen.getByRole('button', { name: /CREATE LOUNGE/ }))
    expect(useStore.getState().isLoginModalOpen).toBe(true)
    expect(screen.queryByText('만들기 창')).not.toBeInTheDocument()
  })

  it('미리보기에서 입장을 누르면 미리보기를 닫고 로그인 창, 가입 요청은 보내지 않는다', async () => {
    await mount(null)
    fireEvent.click(screen.getByText('Other Lounge'))
    fireEvent.click(screen.getByRole('button', { name: '입장' }))
    expect(useStore.getState().isLoginModalOpen).toBe(true)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(h.tables).toEqual([])
  })

  it('로그인했으면 만들기 창을 연다', async () => {
    await mount({ id: 'u1' } as User)
    fireEvent.click(screen.getByRole('button', { name: /CREATE LOUNGE/ }))
    expect(screen.getByText('만들기 창')).toBeInTheDocument()
    expect(useStore.getState().isLoginModalOpen).toBe(false)
  })

  it('막혀야 함: 입장이 거부되면(그 사이 내려간 라운지) 입장하지 않고 목록을 다시 받는다', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await mount({ id: 'u1' } as User)
    h.joinError = { code: '42501', message: 'new row violates row-level security policy' }
    h.rooms = [lounge('r1', 'Joined Lounge')]
    fireEvent.click(screen.getByText('Other Lounge'))
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '입장' }))
    })
    expect(onRoomClick).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.queryByText('Other Lounge 미리보기')).toBeInTheDocument())
    await waitFor(() => expect(listRpcs()).toHaveLength(2))
    vi.mocked(console.error).mockRestore()
  })
})

describe('OpenChatRoomList 참여 중인 방', () => {
  it('로그인해도 들어간 방을 따로 조회·구독하지 않는다 (스토어의 joinedRooms를 씀)', async () => {
    useStore.setState({ joinedRooms: [joined('r1')] })
    await mount({ id: 'u1' } as User)

    expect(h.tables).not.toContain('room_members')
    expect(h.subs.map((s) => s.opts.table)).toEqual(['chat_rooms', 'chat_rooms', 'chat_rooms'])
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
    const reads = h.rpcs.length

    act(() => useStore.setState({ joinedRooms: [joined('r2')] }))
    fireEvent.click(screen.getByText('Other Lounge'))
    expect(onRoomClick).toHaveBeenCalledWith('r2', 'Other Lounge')

    act(() => useStore.setState({ joinedRooms: [] }))
    fireEvent.click(screen.getByText('Other Lounge'))
    expect(onRoomClick).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(h.rpcs.length).toBe(reads)
  })
})

describe('OpenChatRoomList 안 읽음 배지', () => {
  it('들어간 방만 안 읽음을 보이고, 나간 방에 남은 수는 숨긴다 (헤더·탭 합계와 같은 규칙)', async () => {
    useStore.setState({ joinedRooms: [joined('r1')] })
    await mount({ id: 'u1' } as User, { r1: 2, r2: 3 })

    expect(screen.getByText('Joined Lounge').closest('button')).toHaveTextContent('2')
    expect(screen.getByText('Other Lounge').closest('button')!.textContent).toBe('Other Lounge')
  })

  it('부모가 다시 그리지 않아도 새 메시지가 오면 배지가 바뀐다 (PERF-11로 ChatSidebar가 안 읽음을 구독하지 않음)', async () => {
    useStore.setState({ joinedRooms: [joined('r1')] })
    await mount({ id: 'u1' } as User, {})
    act(() => useStore.getState().incrementUnread('room', 'r1'))
    expect(screen.getByText('Joined Lounge').closest('button')).toHaveTextContent('1')
  })
})
