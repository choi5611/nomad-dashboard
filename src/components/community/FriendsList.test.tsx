import { render, screen, within, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { User } from '@supabase/supabase-js'
import { useAuth } from '@/store/useAuth'
import { useStore } from '@/store/useStore'
import FriendsList from './FriendsList'

// supabase.from() 호출마다 체인(메서드, 인자)을 기록하고, DB 행은 테스트가 정한다
type Op = [string, ...unknown[]]
const h = vi.hoisted(() => ({
  queries: [] as { table: string; ops: [string, ...unknown[]][] }[],
  members: [] as Record<string, unknown>[],
  rooms: [] as Record<string, unknown>[],
  // useFriends가 돌려줄 값 (테스트가 바꿈)
  friendsError: false,
  acceptedFriends: [] as unknown[],
  refetch: vi.fn(),
  deleteFriend: vi.fn(async () => {}),
}))

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) => {
      const q = { table, ops: [] as Op[] }
      h.queries.push(q)
      const builder: Record<string, unknown> = {}
      for (const m of ['select', 'update', 'eq', 'in', 'order']) {
        builder[m] = (...args: unknown[]) => {
          q.ops.push([m, ...args])
          return builder
        }
      }
      builder.then = (resolve: (v: unknown) => void) =>
        resolve(
          q.ops.some(([m]) => m === 'update')
            ? { data: [], error: null }
            : { data: table === 'room_members' ? h.members : h.rooms, error: null },
        )
      return builder
    },
    // fetchJoinedRooms: 방장 조회는 이 테스트와 무관, 나에게만 보이는 이름은 my_room_custom_names
    rpc: async (fn: string) => ({ data: fn === 'my_room_custom_names' ? h.members.filter((m) => m.custom_name) : [], error: null }),
  },
}))

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() } }))

vi.mock('@/hooks/useFriends', () => ({
  useFriends: () => ({
    loading: false,
    isError: h.friendsError,
    refetch: h.refetch,
    processingId: null,
    isSelectionMode: false,
    setIsSelectionMode: vi.fn(),
    selectedIds: [],
    isCreating: false,
    pendingRequests: [],
    acceptedFriends: h.acceptedFriends,
    sentRequests: [],
    handleAction: vi.fn(),
    handleDeleteFriend: h.deleteFriend,
    toggleSelection: vi.fn(),
    handleCreateGroup: vi.fn(),
  }),
}))

// 실제 fetchJoinedRooms로 DB 응답 → 스토어 joinedRooms를 채운다
async function loadRooms(rooms: Record<string, unknown>[], customNames: Record<string, string> = {}) {
  h.rooms = rooms
  h.members = rooms.map((r) => ({ room_id: r.id, custom_name: customNames[r.id as string] ?? null }))
  await act(async () => {
    await useStore.getState().fetchJoinedRooms('me')
  })
}

const updates = () => h.queries.filter((q) => q.ops.some(([m]) => m === 'update'))
const sectionOf = (title: string) => screen.getByText(title).closest('section') as HTMLElement

// 방장이 아닌 멤버로 들어가 있는 실명 그룹
const othersGroup = { id: 'g1', name: 'Crew', created_by: 'other', is_open: false, is_anonymous: false }

describe('FriendsList 나에게만 보이는 방 이름 (연필)', () => {
  beforeEach(() => {
    h.queries = []
    useAuth.setState({ user: { id: 'me' } as User, profile: null })
    useStore.setState({ activeChat: null })
  })

  it('방장이 아닌 멤버에게도 연필이 보인다', async () => {
    render(<FriendsList />)
    await loadRooms([othersGroup])
    expect(within(sectionOf('My Crews')).getByRole('button', { name: /방 이름 수정/ })).toBeInTheDocument()
  })

  it('저장하면 내 room_members.custom_name만 바꾸고 chat_rooms는 건드리지 않는다', async () => {
    const user = userEvent.setup()
    render(<FriendsList />)
    await loadRooms([othersGroup])
    h.queries = []

    await user.click(screen.getByRole('button', { name: /방 이름 수정/ }))
    const input = screen.getByRole('textbox')
    await user.clear(input)
    await user.type(input, '  우리 크루  ')
    await user.click(screen.getByRole('button', { name: '방 이름 저장' }))

    expect(updates()).toEqual([
      {
        table: 'room_members',
        // 돌려받지 않음 (.select()는 RETURNING *이라 읽을 수 없는 custom_name 때문에 권한 오류)
        ops: [['update', { custom_name: '우리 크루' }], ['eq', 'room_id', 'g1'], ['eq', 'user_id', 'me']],
      },
    ])
  })

  it.each([
    ['빈 값', ''],
    ['공백뿐', '   '],
  ])('%s이면 저장하지 않고 편집만 닫는다', async (_label, typed) => {
    const user = userEvent.setup()
    render(<FriendsList />)
    await loadRooms([othersGroup])
    h.queries = []

    await user.click(screen.getByRole('button', { name: /방 이름 수정/ }))
    const input = screen.getByRole('textbox')
    await user.clear(input)
    if (typed) await user.type(input, typed)
    await user.click(screen.getByRole('button', { name: '방 이름 저장' }))

    expect(updates()).toEqual([])
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.getByText('Crew')).toBeInTheDocument()
  })

  it('목록에는 나에게만 보이는 이름이 원래 이름보다 먼저 보인다', async () => {
    render(<FriendsList />)
    await loadRooms([othersGroup], { g1: '내가 붙인 이름' })
    expect(screen.getByText('내가 붙인 이름')).toBeInTheDocument()
    expect(screen.queryByText('Crew')).not.toBeInTheDocument()
  })
})

describe('FriendsList 방 분류 (익명 여부 기준)', () => {
  beforeEach(() => {
    h.queries = []
    useAuth.setState({ user: { id: 'me' } as User, profile: null })
    useStore.setState({ activeChat: null })
  })

  const hiddenLounge = { id: 'l-hidden', name: 'Hidden', created_by: 'other', is_open: false, is_anonymous: true }
  const listedLounge = { id: 'l-listed', name: 'Listed', created_by: 'other', is_open: true, is_anonymous: true }

  it('목록에서 숨긴 라운지(is_open=false)도 라운지로, 실명 그룹은 My Crews로', async () => {
    render(<FriendsList />)
    await loadRooms([othersGroup, hiddenLounge, listedLounge])

    const lounges = sectionOf('Joined Lounges')
    const crews = sectionOf('My Crews')
    expect(within(lounges).getByText('Hidden')).toBeInTheDocument()
    expect(within(lounges).getByText('Listed')).toBeInTheDocument()
    expect(within(crews).queryByText('Hidden')).not.toBeInTheDocument()
    expect(within(crews).getByText('Crew')).toBeInTheDocument()
    expect(within(lounges).queryByText('Crew')).not.toBeInTheDocument()
  })

  it('숨긴 라운지를 열면 익명(open) 방으로, 실명 그룹은 group으로 연다', async () => {
    const user = userEvent.setup()
    render(<FriendsList />)
    await loadRooms([othersGroup, hiddenLounge])

    await user.click(screen.getByText('Hidden'))
    expect(useStore.getState().activeChat).toEqual({ type: 'open', id: 'l-hidden', name: 'Hidden' })

    await user.click(screen.getByText('Crew'))
    expect(useStore.getState().activeChat).toEqual({ type: 'group', id: 'g1', name: 'Crew' })
  })

  it('엣지: is_anonymous 컬럼이 없는 응답(마이그레이션 전 DB)이면 is_open으로 대신 분류한다', async () => {
    render(<FriendsList />)
    await loadRooms([
      { id: 'old-lounge', name: 'OldLounge', created_by: 'other', is_open: true },
      { id: 'old-group', name: 'OldGroup', created_by: 'other', is_open: false },
    ])

    expect(within(sectionOf('Joined Lounges')).getByText('OldLounge')).toBeInTheDocument()
    expect(within(sectionOf('My Crews')).getByText('OldGroup')).toBeInTheDocument()
  })
})

describe('FriendsList 안 읽음 배지는 스토어를 구독한다 (부모가 다시 그리지 않아도)', () => {
  beforeEach(() => {
    h.queries = []
    h.acceptedFriends = [{ id: 'bob', friendship_id: 'f1', username: 'bob', avatar_url: null, status: 'accepted', isRequester: true }]
    useAuth.setState({ user: { id: 'me' } as User, profile: null })
    useStore.setState({ activeChat: null, unreadState: { city: 0, rooms: {}, dms: {} } })
  })

  it('방·DM 안 읽음이 바뀌면 바로 보인다', async () => {
    render(<FriendsList />)
    await loadRooms([othersGroup])
    expect(screen.getByRole('button', { name: '메시지 보내기' })).toBeInTheDocument()

    // 방 수만 바뀜 (DM 객체는 그대로라 목록 전체는 다시 그려지지 않음)
    const { dms } = useStore.getState().unreadState
    act(() => useStore.setState({ unreadState: { city: 0, rooms: { g1: 3 }, dms } }))
    expect(within(sectionOf('My Crews')).getByText('3')).toBeInTheDocument()

    act(() => useStore.setState({ unreadState: { city: 0, rooms: { g1: 3 }, dms: { bob: 2 } } }))
    expect(screen.getByRole('button', { name: '메시지 보내기 (안 읽음 2)' })).toBeInTheDocument()

    act(() => useStore.setState({ unreadState: { city: 0, rooms: {}, dms: {} } }))
    expect(within(sectionOf('My Crews')).queryByText('3')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '메시지 보내기' })).toBeInTheDocument()
  })
})

describe('FriendsList 친구 목록 조회 실패', () => {
  beforeEach(() => {
    h.queries = []
    h.acceptedFriends = []
    h.refetch.mockClear()
    useAuth.setState({ user: { id: 'me' } as User, profile: null })
  })
  afterEach(() => {
    h.friendsError = false
  })

  it('막혀야 함: 실패하면 오류 카드와 다시 시도 (방 목록은 그대로)', async () => {
    h.friendsError = true
    const user = userEvent.setup()
    render(<FriendsList />)
    await loadRooms([othersGroup])

    expect(screen.getByRole('alert')).toHaveTextContent('친구 목록을 불러오지 못했어요')
    expect(screen.getByText('Crew')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /다시 시도/ }))
    expect(h.refetch).toHaveBeenCalled()
  })

  it('성공하면 오류 카드가 없다', async () => {
    render(<FriendsList />)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('FriendsList 터치 기기에서도 연필이 보인다', () => {
  it('항상 숨기지 않고, 마우스가 있는 기기에서만 올렸을 때 보이게 한다', async () => {
    useAuth.setState({ user: { id: 'me' } as User, profile: null })
    render(<FriendsList />)
    await loadRooms([othersGroup])
    const pencil = screen.getByRole('button', { name: /방 이름 수정/ })
    // jsdom은 미디어 쿼리를 계산하지 않아 클래스로 확인: 맨 opacity-0(모든 기기에서 숨김)이 없어야 함
    expect(pencil.className.split(/\s+/)).not.toContain('opacity-0')
    expect(pencil.className).toContain('[@media(hover:hover)]:opacity-0')
    expect(pencil.className).toContain('focus-visible:opacity-100')
  })
})

describe('FriendsList 방 줄은 키보드로 들어간다 (A11Y-02)', () => {
  beforeEach(() => {
    h.queries = []
    h.acceptedFriends = []
    useAuth.setState({ user: { id: 'me' } as User, profile: null })
    useStore.setState({ activeChat: null, unreadState: { city: 0, rooms: {}, dms: {} } })
  })

  it('방 이름이 버튼 — Tab으로 가서 Enter로 들어가고, 연필 버튼은 따로 Tab이 멈춘다', async () => {
    const user = userEvent.setup()
    render(<FriendsList />)
    await loadRooms([othersGroup])

    const open = within(sectionOf('My Crews')).getByRole('button', { name: 'Crew' })
    await user.tab()
    expect(open).toHaveFocus()
    await user.tab()
    expect(screen.getByRole('button', { name: /방 이름 수정/ })).toHaveFocus()

    open.focus()
    await user.keyboard('{Enter}')
    expect(useStore.getState().activeChat).toEqual({ type: 'group', id: 'g1', name: 'Crew' })
  })

  it('안 읽음이 있으면 버튼 이름에 수가 들어간다', async () => {
    render(<FriendsList />)
    await loadRooms([othersGroup])
    act(() => useStore.setState({ unreadState: { city: 0, rooms: { g1: 3 }, dms: {} } }))
    expect(screen.getByRole('button', { name: 'Crew (안 읽음 3)' })).toBeInTheDocument()
  })

  it('막혀야 함: 연필을 눌러 이름을 고치는 동안에는 방에 들어가지 않는다 (입력창을 눌러도)', async () => {
    const user = userEvent.setup()
    render(<FriendsList />)
    await loadRooms([othersGroup])

    await user.click(screen.getByRole('button', { name: /방 이름 수정/ }))
    expect(useStore.getState().activeChat).toBeNull()
    await user.click(screen.getByRole('textbox'))
    expect(useStore.getState().activeChat).toBeNull()
    expect(screen.queryByRole('button', { name: 'Crew' })).toBeNull()
  })
})

describe('FriendsList 친구 삭제는 확인 창을 거친다 (BUG-04)', () => {
  const bob = { id: 'bob', friendship_id: 'f1', username: 'bob', avatar_url: null, status: 'accepted', isRequester: true }

  beforeEach(() => {
    h.queries = []
    h.acceptedFriends = [bob]
    h.deleteFriend.mockClear()
    useAuth.setState({ user: { id: 'me' } as User, profile: null })
    useStore.setState({ activeChat: null, joinedRooms: [], unreadState: { city: 0, rooms: {}, dms: {} } })
  })

  it('막혀야 함: 삭제 버튼만 눌러서는 지우지 않고 이름이 붙은 확인 창을 연다', async () => {
    const user = userEvent.setup()
    render(<FriendsList />)
    await user.click(screen.getByRole('button', { name: '친구 삭제' }))

    expect(h.deleteFriend).not.toHaveBeenCalled()
    const dialog = screen.getByRole('dialog', { name: '친구 삭제' })
    expect(dialog).toHaveTextContent('bob님을 친구에서 삭제할까요?')
  })

  it('되어야 함: 확인 창에서 삭제를 누르면 그 친구 관계를 지우고 창이 닫힌다', async () => {
    const user = userEvent.setup()
    render(<FriendsList />)
    await user.click(screen.getByRole('button', { name: '친구 삭제' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '삭제' }))

    expect(h.deleteFriend).toHaveBeenCalledWith('f1', 'bob')
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it.each([
    ['취소', async (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: '취소' }))],
    ['Esc', async (user: ReturnType<typeof userEvent.setup>) => user.keyboard('{Escape}')],
  ])('막혀야 함: %s로 닫으면 지우지 않는다', async (_label, close) => {
    const user = userEvent.setup()
    render(<FriendsList />)
    await user.click(screen.getByRole('button', { name: '친구 삭제' }))
    await close(user)

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(h.deleteFriend).not.toHaveBeenCalled()
  })

  it('엣지: 지우는 동안에는 버튼이 잠기고 끝나면 닫힌다 (두 번 눌러도 한 번만)', async () => {
    let finish!: () => void
    h.deleteFriend.mockImplementationOnce(() => new Promise<void>((r) => { finish = r }))
    const user = userEvent.setup()
    render(<FriendsList />)
    await user.click(screen.getByRole('button', { name: '친구 삭제' }))
    const confirm = within(screen.getByRole('dialog')).getByRole('button', { name: '삭제' })
    await user.click(confirm)
    expect(confirm).toBeDisabled()
    await user.click(confirm)
    expect(h.deleteFriend).toHaveBeenCalledTimes(1)

    await act(async () => finish())
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
