import { render, screen, act, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Mock } from 'vitest'
import type { User } from '@supabase/supabase-js'
import type { ChatInfo } from '@/types/message'
import type { ChatRoom } from '@/types/friend'
import { useAuth } from '@/store/useAuth'
import { useStore } from '@/store/useStore'
import { toast } from 'sonner'
import DirectMessageView from './DirectMessageView'

// 방 정보 조회(useRoomInfo): maybeSingle()은 방, 목록은 멤버 user_id(라운지는 RLS로 내 행만). rpc(인원 세기·방장 넘기기·삭제)는 기록
const h = vi.hoisted(() => ({
  memberIds: [] as string[],
  room: null as null | Record<string, unknown>,
  roomError: null as null | { code?: string; message: string },
  messages: [] as Record<string, unknown>[],
  tables: [] as string[],
  friendsLoading: false,
  blocked: new Set<string>(),
  rpc: vi.fn(async (..._args: unknown[]): Promise<unknown> => ({ data: null, error: null })) as Mock<(...args: unknown[]) => Promise<unknown>>,
}))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) => {
      h.tables.push(table)
      const builder: Record<string, unknown> = {}
      for (const m of ['select', 'eq']) builder[m] = () => builder
      builder.maybeSingle = async () => ({ data: h.room, error: h.roomError })
      builder.then = (resolve: (v: unknown) => void) => resolve({ data: h.memberIds.map((user_id) => ({ user_id })), error: null })
      return builder
    },
    rpc: (...args: unknown[]) => h.rpc(...args),
  },
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

vi.mock('@/hooks/useMessages', () => ({
  useMessages: () => ({
    messages: h.messages,
    ownMessageIds: new Set(),
    loading: false,
    fetchNextPage: vi.fn(),
    hasNextPage: false,
    isFetchingNextPage: false,
    handleSendMessage: vi.fn(),
    handleLeaveChat: vi.fn(),
  }),
}))
vi.mock('@/hooks/useScrollBehavior', () => ({
  useScrollBehavior: () => ({
    scrollRef: { current: null },
    sentinelRef: vi.fn(),
    handleScroll: vi.fn(),
    scrollToBottom: vi.fn(),
    showNewMessageAlert: false,
  }),
}))
// friends에는 수락 안 된 요청(보낸·받은)도 섞여 있다
vi.mock('@/hooks/useFriends', () => {
  const f = (id: string, status: string, isRequester = false) => ({ id, friendship_id: `f-${id}`, username: id, avatar_url: null, status, isRequester })
  const accepted = f('bob', 'accepted')
  return { useFriends: () => ({ friends: [accepted, f('sent', 'pending', true), f('received', 'pending')], acceptedFriends: [accepted], loading: h.friendsLoading }) }
})
vi.mock('@/hooks/useBlocks', () => ({ useBlocks: () => ({ blockedIds: h.blocked }) }))
vi.mock('react-intersection-observer', () => ({ useInView: () => ({ ref: vi.fn(), inView: false }) }))
// 헤더(ChatHeader)만 실제로 그린다
// 목록은 접을 사람(blockedIds)만, 입력창은 있는지만 보인다
vi.mock('./MessageList', () => ({
  default: ({ blockedIds, hiddenNicknames, onToggleNickname }: { blockedIds?: Set<string>; hiddenNicknames?: Set<string>; onToggleNickname?: (n: string) => void }) => (
    <>
      <div>fold:{blockedIds ? [...blockedIds].join(',') : 'none'}</div>
      <div>hidden:{hiddenNicknames ? [...hiddenNicknames].join(',') : 'none'}</div>
      {onToggleNickname && <button onClick={() => onToggleNickname('0.0')}>toggle-nickname</button>}
    </>
  ),
}))
vi.mock('./MessageInput', () => ({ default: () => <div>message-input</div> }))
vi.mock('./CreateChatModal', () => ({ default: () => null }))
vi.mock('./InviteFriendsModal', () => ({
  default: ({ isOpen, friends }: { isOpen: boolean; friends: { id: string }[] }) => (isOpen ? <div>invite-list:{friends.map((f) => f.id).join(',')}</div> : null),
}))
vi.mock('./RoomPreviewModal', () => ({
  default: ({ isOpen, room, onJoin }: { isOpen: boolean; room: { name: string } | null; onJoin?: unknown }) =>
    isOpen && room ? <div>room-info:{room.name}{onJoin ? ':join' : ''}</div> : null,
}))
// 그룹 넘기기 멤버 선택창은 TransferOwnerModal.test.tsx에서 따로 본다
vi.mock('./TransferOwnerModal', () => ({
  default: ({ isOpen, memberIds }: { isOpen: boolean; memberIds: string[] }) => (isOpen ? <div>member-picker:{memberIds.join(',')}</div> : null),
}))

const room = (patch: Partial<ChatRoom> = {}): ChatRoom => ({
  id: 'r1',
  name: 'Server Name',
  created_by: 'other',
  is_open: false,
  is_anonymous: false,
  custom_name: null,
  ...patch,
})
const groupChat: ChatInfo = { type: 'group', id: 'r1', name: 'Opened Name' }
const heading = () => screen.getByRole('heading', { level: 3 })
const flush = () => act(() => new Promise((r) => setTimeout(r, 0)))
// 방 정보 조회(Query)까지 끝난 뒤 검사한다
const renderView = async (chat: ChatInfo, onBack = vi.fn()) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } })
  const view = render(
    <QueryClientProvider client={client}>
      <DirectMessageView chat={chat} onBack={onBack} />
    </QueryClientProvider>,
  )
  await flush()
  await flush()
  return { ...view, client }
}

describe('DirectMessageView 헤더 이름', () => {
  beforeEach(() => {
    useAuth.setState({ user: { id: 'me' } as User, profile: null })
    useStore.setState({ joinedRooms: [] })
  })

  it('내 방 목록의 나에게만 보이는 이름을 쓴다 (열 때 받은 이름보다 우선)', async () => {
    useStore.setState({ joinedRooms: [room({ custom_name: 'My Label' })] })
    await renderView(groupChat)
    expect(heading()).toHaveTextContent('My Label')
  })

  it('목록 이름이 바뀌면(실시간 갱신) 열린 방 헤더도 다시 그려진다', async () => {
    useStore.setState({ joinedRooms: [room()] })
    await renderView(groupChat)
    expect(heading()).toHaveTextContent('Server Name')

    act(() => useStore.setState({ joinedRooms: [room({ name: 'Renamed By Owner' })] }))
    expect(heading()).toHaveTextContent('Renamed By Owner')

    act(() => useStore.setState({ joinedRooms: [room({ name: 'Renamed By Owner', custom_name: 'Mine' })] }))
    expect(heading()).toHaveTextContent('Mine')
  })

  it('엣지: 목록에 아직 없는 방이면 열 때 받은 이름, 목록에 들어오면 그 이름으로 바뀐다', async () => {
    await renderView(groupChat)
    expect(heading()).toHaveTextContent('Opened Name')

    act(() => useStore.setState({ joinedRooms: [room()] }))
    expect(heading()).toHaveTextContent('Server Name')
  })

  it('엣지: DM은 같은 id의 방이 목록에 있어도 열 때 받은 상대 이름을 쓴다', async () => {
    useStore.setState({ joinedRooms: [room({ id: 'friend-1', custom_name: 'Room Label' })] })
    await renderView({ type: 'dm', id: 'friend-1', name: 'Friend' })
    expect(heading()).toHaveTextContent('Friend')
  })
})

describe('DirectMessageView 초대 버튼', () => {
  beforeEach(() => {
    useAuth.setState({ user: { id: 'me' } as User, profile: null })
    useStore.setState({ joinedRooms: [] })
  })

  it('실명 그룹(group)에는 초대 버튼이 있다', async () => {
    await renderView(groupChat)
    expect(screen.getByTitle('친구 초대')).toBeInTheDocument()
  })

  it('닉네임 숨기기는 라운지에서만: 숨길 때만 안내하고, 다시 누르면 풀린다 (R3)', async () => {
    localStorage.clear()
    const group = await renderView(groupChat)
    expect(screen.getByText('hidden:none')).toBeInTheDocument()
    expect(screen.queryByText('toggle-nickname')).toBeNull()
    group.unmount()
    vi.mocked(toast.info).mockClear()
    await renderView({ type: 'open', id: 'l1', name: 'Lounge' })
    await userEvent.click(screen.getByText('toggle-nickname'))
    expect(screen.getByText('hidden:0.0')).toBeInTheDocument()
    await userEvent.click(screen.getByText('toggle-nickname'))
    expect(screen.getByText('hidden:')).toBeInTheDocument()
    expect(toast.info).toHaveBeenCalledTimes(1)
    localStorage.clear()
  })

  it('라운지(open)에는 초대 버튼이 없다 (동의 없이 익명 방에 넣지 않음)', async () => {
    await renderView({ type: 'open', id: 'l1', name: 'Lounge' })
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('# Lounge')
    expect(screen.queryByTitle('친구 초대')).not.toBeInTheDocument()
  })

  it('초대 창에는 수락된 친구만 넘긴다 (보낸·받은 요청이 섞이면 묶음 초대 전체가 RLS로 실패)', async () => {
    await renderView(groupChat)
    await userEvent.click(screen.getByTitle('친구 초대'))
    expect(screen.getByText('invite-list:bob')).toBeInTheDocument()
  })

  it('DM에는 초대 버튼이 없다', async () => {
    await renderView({ type: 'dm', id: 'friend-1', name: 'Friend' })
    expect(screen.queryByTitle('친구 초대')).not.toBeInTheDocument()
  })
})

describe('DirectMessageView 방장 메뉴 (넘기기·삭제)', () => {
  const lounge: ChatInfo = { type: 'open', id: 'r1', name: 'Lounge' }
  const leaveButton = () => screen.queryByTitle(/그룹 나가기|라운지 나가기/)
  const transferButton = () => screen.queryByTitle('방장 넘기기')
  const deleteButton = () => screen.queryByTitle(/^(방|라운지) 삭제$/)

  beforeEach(() => {
    vi.clearAllMocks()
    h.memberIds = ['me', 'b', 'c']
    h.tables = []
    h.rpc = vi.fn(async () => ({ data: null, error: null }))
    useAuth.setState({ user: { id: 'me' } as User, profile: null })
    useStore.setState({ joinedRooms: [room({ created_by: 'me' })], fetchJoinedRooms: vi.fn(), unreadState: { dms: {}, rooms: { r1: 3 } } })
  })

  it('일반 멤버는 나가기만 (넘기기·삭제 없음), 나가기는 확인창', async () => {
    useStore.setState({ joinedRooms: [room({ created_by: 'other' })] })
    await renderView(groupChat)
    expect(transferButton()).not.toBeInTheDocument()
    expect(deleteButton()).not.toBeInTheDocument()
    await userEvent.click(leaveButton()!)
    expect(screen.getByText(/이 그룹에서 나갈까요/)).toBeInTheDocument()
  })

  it('다른 멤버가 있는 방장: 넘기기·삭제가 있고, 나가기는 확인창 대신 "방장을 넘긴 뒤" 안내', async () => {
    await renderView(groupChat)
    expect(transferButton()).toBeInTheDocument()
    expect(deleteButton()).toBeInTheDocument()
    await userEvent.click(leaveButton()!)
    expect(toast.info).toHaveBeenCalledWith('방장을 넘긴 뒤 나갈 수 있어요')
    expect(screen.queryByText(/이 그룹에서 나갈까요/)).not.toBeInTheDocument()
  })

  it('혼자 남은 방장: 나가기 자리에 방 삭제 (넘기기 없음)', async () => {
    h.memberIds = ['me']
    await renderView(groupChat)
    expect(leaveButton()).not.toBeInTheDocument()
    expect(transferButton()).not.toBeInTheDocument()
    expect(deleteButton()).toBeInTheDocument()
  })

  it('넘겨받으면(내 방 목록의 방장이 바뀌면) 열린 방에 방장 메뉴가 나타나고, 넘긴 쪽은 사라진다', async () => {
    useStore.setState({ joinedRooms: [room({ created_by: 'other' })] })
    await renderView(groupChat)
    expect(deleteButton()).not.toBeInTheDocument()
    act(() => useStore.setState({ joinedRooms: [room({ created_by: 'me' })] }))
    expect(deleteButton()).toBeInTheDocument()
    act(() => useStore.setState({ joinedRooms: [room({ created_by: 'b' })] }))
    expect(deleteButton()).not.toBeInTheDocument()
  })

  it('그룹 삭제 확인창 문구(멤버 수 포함) → 삭제하기 → delete_room(방 id), 화면 닫고 안 읽음 0', async () => {
    const onBack = vi.fn()
    await renderView(groupChat, onBack)
    await userEvent.click(deleteButton()!)
    expect(screen.getByText("'Server Name' 방을 삭제할까요? 멤버 3명 모두에게서 방이 사라지고, 지금까지 주고받은 메시지가 모두 삭제돼요. 삭제하면 되돌릴 수 없어요.")).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '취소' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '삭제' }))

    expect(h.rpc).toHaveBeenCalledWith('delete_room', { p_room_id: 'r1' })
    expect(toast.success).toHaveBeenCalledWith("'Server Name' 방을 삭제했어요")
    expect(onBack).toHaveBeenCalled()
    expect(useStore.getState().unreadState.rooms.r1).toBe(0)
  })

  it('라운지: 다른 참여자 행이 안 보여도(내 멤버십만) 서버가 센 인원으로 방장 메뉴·삭제 문구를 정한다', async () => {
    h.memberIds = ['me']
    h.rpc = vi.fn(async (fn: unknown) => ({ data: fn === 'room_member_count' ? 3 : null, error: null }))
    await renderView(lounge)
    expect(h.rpc).toHaveBeenCalledWith('room_member_count', { rid: 'r1' })
    expect(transferButton()).toBeInTheDocument()
    expect(leaveButton()).toBeInTheDocument()
    await userEvent.click(deleteButton()!)
    expect(screen.getByText("'Server Name' 라운지를 삭제할까요? 참여자 3명의 익명 대화가 모두 삭제되고 라운지 목록에서도 사라져요. 되돌릴 수 없어요.")).toBeInTheDocument()
  })

  it('엣지: 라운지에 나만 남으면(서버 인원 1) 나가기 자리에 삭제', async () => {
    h.memberIds = ['me']
    h.rpc = vi.fn(async (fn: unknown) => ({ data: fn === 'room_member_count' ? 1 : null, error: null }))
    await renderView(lounge)
    expect(leaveButton()).not.toBeInTheDocument()
    expect(transferButton()).not.toBeInTheDocument()
    expect(deleteButton()).toBeInTheDocument()
  })

  it('라운지 삭제 확인창 문구', async () => {
    await renderView(lounge)
    await userEvent.click(deleteButton()!)
    expect(screen.getByText("'Server Name' 라운지를 삭제할까요? 참여자 3명의 익명 대화가 모두 삭제되고 라운지 목록에서도 사라져요. 되돌릴 수 없어요.")).toBeInTheDocument()
  })

  it('막혀야 함: 취소하면 삭제 요청을 보내지 않는다', async () => {
    const onBack = vi.fn()
    await renderView(groupChat, onBack)
    await userEvent.click(deleteButton()!)
    await userEvent.click(screen.getByRole('button', { name: '취소' }))
    expect(h.rpc).not.toHaveBeenCalledWith('delete_room', expect.anything())
    expect(onBack).not.toHaveBeenCalled()
  })

  it('막혀야 함: 서버가 삭제를 거부하면 오류 토스트, 화면·안 읽음 그대로', async () => {
    h.rpc = vi.fn(async () => ({ data: null, error: { code: '42501', message: 'only the room owner can delete the room' } }))
    const onBack = vi.fn()
    await renderView(groupChat, onBack)
    await userEvent.click(deleteButton()!)
    await userEvent.click(screen.getByRole('button', { name: '삭제' }))
    expect(toast.error).toHaveBeenCalledWith('삭제하지 못했어요: 방장만 방을 삭제할 수 있어요')
    expect(onBack).not.toHaveBeenCalled()
    expect(useStore.getState().unreadState.rooms.r1).toBe(3)
  })

  it('라운지 넘기기: 확인창에 참여자 신원이 없고, 대상 없이 transfer_room_owner를 부른 뒤 나간다', async () => {
    h.memberIds = ['me', 'user-b', 'user-c']
    const onBack = vi.fn()
    await renderView(lounge, onBack)
    await userEvent.click(transferButton()!)

    const dialog = screen.getByText(/가장 오래 있던 참여자에게 방장을 넘기고 라운지에서 나갈까요/).closest('div.relative')!
    expect(dialog.textContent).not.toMatch(/user-b|user-c/)
    expect(screen.queryByText(/member-picker/)).not.toBeInTheDocument()
    expect(h.tables).not.toContain('profiles')

    await userEvent.click(screen.getByRole('button', { name: '넘기고 나가기' }))
    expect(h.rpc).toHaveBeenCalledWith('transfer_room_owner', { p_room_id: 'r1' })
    expect(onBack).toHaveBeenCalled()
  })

  it('그룹 넘기기는 나를 뺀 멤버 선택창을 연다', async () => {
    await renderView(groupChat)
    await userEvent.click(transferButton()!)
    expect(screen.getByText('member-picker:b,c')).toBeInTheDocument()
  })
})

describe('DirectMessageView 방 정보 (BUG-03, BUG-06, CH-07)', () => {
  const infoButton = () => within(heading()).getByRole('button') // 헤더의 방 이름(버튼)을 누르면 정보 창

  beforeEach(() => {
    vi.clearAllMocks()
    h.memberIds = ['me', 'b']
    h.room = { id: 'r1', name: 'Server Name', is_open: false, is_anonymous: false }
    h.roomError = null
    h.messages = []
    h.rpc = vi.fn(async () => ({ data: null, error: null }))
    useAuth.setState({ user: { id: 'me' } as User, profile: null })
    useStore.setState({ joinedRooms: [room({ created_by: 'me' })], fetchJoinedRooms: vi.fn() })
  })

  it('정보 창은 최신 방 정보로 열고, 이미 들어온 방이라 입장 버튼이 없다', async () => {
    await renderView(groupChat)
    h.room = { id: 'r1', name: 'Renamed', is_open: false, is_anonymous: false }
    await userEvent.click(infoButton())
    expect(screen.getByText('room-info:Renamed')).toBeInTheDocument()
  })

  it('A11Y-02: 방 이름은 제목 안의 버튼 — Tab으로 가서 Enter로 정보 창을 연다', async () => {
    const user = userEvent.setup()
    await renderView(groupChat)
    const button = infoButton()
    expect(button).toHaveAccessibleName(heading().textContent!)
    expect(button).toHaveAttribute('aria-haspopup', 'dialog')
    button.focus()
    await user.keyboard('{Enter}')
    expect(await screen.findByText('room-info:Server Name')).toBeInTheDocument()
  })

  it('A11Y-02 막혀야 함: 1:1 대화(정보 창 없음)는 이름이 버튼이 아닌 제목 글자', async () => {
    await renderView({ type: 'dm', id: 'bob', name: 'Friend' })
    expect(heading()).toHaveTextContent('Friend')
    expect(within(heading()).queryByRole('button')).toBeNull()
  })

  it('막혀야 함: 방 정보를 못 받으면 정보·삭제 창을 빈 채로 열지 않고 이유를 알린다', async () => {
    h.roomError = { code: '42501', message: 'permission denied' }
    await renderView(groupChat)
    await userEvent.click(infoButton())
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('방 정보를 불러오지 못했어요: 이 작업을 할 권한이 없어요'))
    expect(screen.queryByText(/room-info/)).not.toBeInTheDocument()

    await userEvent.click(screen.getByTitle(/^(방|라운지) 삭제$/))
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(2))
    expect(screen.queryByText(/방을 삭제할까요/)).not.toBeInTheDocument()
  })

  it('엣지: 처음에 실패해도 다시 누르면(성공하면) 열린다', async () => {
    h.roomError = { message: 'network' }
    await renderView(groupChat)
    h.roomError = null
    await userEvent.click(infoButton())
    expect(await screen.findByText('room-info:Server Name')).toBeInTheDocument()
  })

  it('막혀야 함: 라운지 인원을 못 세면(rpc 실패) "혼자"로 보지 않고 삭제 확인창도 열지 않는다', async () => {
    h.memberIds = ['me'] // 라운지는 내 행만 보인다
    h.room = { id: 'r1', name: 'Server Name', is_open: true, is_anonymous: true }
    h.rpc = vi.fn(async () => ({ data: null, error: { message: 'boom' } }))
    useStore.setState({ joinedRooms: [room({ created_by: 'me', is_open: true, is_anonymous: true })] })
    await renderView({ type: 'open', id: 'r1', name: 'Lounge' })
    expect(screen.getByTitle(/라운지 나가기/)).toBeInTheDocument()
    expect(screen.getByTitle('방장 넘기기')).toBeInTheDocument()

    await userEvent.click(screen.getByTitle(/^(방|라운지) 삭제$/))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/^방 정보를 불러오지 못했어요: /)))
    expect(screen.queryByText(/라운지를 삭제할까요/)).not.toBeInTheDocument()
  })

  it('엣지: 그룹은 인원 세기가 실패해도 보이는 멤버 수로', async () => {
    h.rpc = vi.fn(async () => ({ data: null, error: { message: 'boom' } }))
    await renderView(groupChat)
    await userEvent.click(screen.getByTitle(/^(방|라운지) 삭제$/))
    expect(screen.getByText(/멤버 2명 모두에게서/)).toBeInTheDocument()
  })

  it('엣지: 인원을 받기 전에는 방장을 "혼자"로 보지 않는다 (나가기·넘기기가 삭제로 바뀌지 않음)', async () => {
    h.rpc = vi.fn(() => new Promise(() => {})) // 인원 세기가 끝나지 않음
    await renderView(groupChat)
    expect(screen.getByTitle(/그룹 나가기/)).toBeInTheDocument()
    expect(screen.getByTitle('방장 넘기기')).toBeInTheDocument()
  })
})

// 라운지 참여자는 남의 room_members 행이 안 보여 입장이 실시간으로 오지 않는다 (RLS)
describe('DirectMessageView 혼자인 라운지 방장에게 누가 들어오면 (N9)', () => {
  const lounge: ChatInfo = { type: 'open', id: 'r1', name: 'Lounge' }
  let count = 1

  beforeEach(() => {
    vi.clearAllMocks()
    count = 1
    h.memberIds = ['me']
    h.room = { id: 'r1', name: 'Server Name', is_open: true, is_anonymous: true }
    h.roomError = null
    h.messages = []
    h.rpc = vi.fn(async (fn: unknown) => ({ data: fn === 'room_member_count' ? count : null, error: null }))
    useAuth.setState({ user: { id: 'me' } as User, profile: null })
    useStore.setState({ joinedRooms: [room({ created_by: 'me', is_open: true, is_anonymous: true })], fetchJoinedRooms: vi.fn() })
  })

  it('남의 메시지가 오면 인원을 다시 세어 나가기·넘기기가 나타난다', async () => {
    const { rerender, client } = await renderView(lounge)
    expect(screen.queryByTitle('방장 넘기기')).not.toBeInTheDocument()

    count = 2
    h.messages = [{ id: 'm1', sender_id: null, room_id: 'r1', content: 'hi', created_at: '2026-12-22T00:00:00Z', is_anonymous: true }]
    rerender(
      <QueryClientProvider client={client}>
        <DirectMessageView chat={lounge} onBack={vi.fn()} />
      </QueryClientProvider>,
    )
    await flush()
    await flush()
    expect(screen.getByTitle('방장 넘기기')).toBeInTheDocument()
    expect(screen.getByTitle(/라운지 나가기/)).toBeInTheDocument()
  })

  it('말이 없어도 30초마다 다시 센다 (혼자인 동안만)', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    try {
      await renderView(lounge)
      const counts = () => h.rpc.mock.calls.filter(([fn]) => fn === 'room_member_count').length
      const before = counts()
      count = 2
      act(() => {
        vi.advanceTimersByTime(30_000)
      })
      await flush()
      await flush()
      expect(counts()).toBe(before + 1)
      expect(screen.getByTitle('방장 넘기기')).toBeInTheDocument()

      // 둘이 되면 폴링을 멈춘다
      act(() => {
        vi.advanceTimersByTime(60_000)
      })
      await flush()
      expect(counts()).toBe(before + 1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('막혀야 함: 혼자가 아닌 방장·방장 아닌 참여자는 폴링하지 않는다', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    try {
      useStore.setState({ joinedRooms: [room({ created_by: 'other', is_open: true, is_anonymous: true })] })
      await renderView(lounge)
      const before = h.rpc.mock.calls.length
      act(() => {
        vi.advanceTimersByTime(90_000)
      })
      await flush()
      expect(h.rpc.mock.calls.length).toBe(before)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('DirectMessageView 1:1은 친구에게만, 끊긴 대화는 읽기만 (D-64)', () => {
  beforeEach(() => {
    useAuth.setState({ user: { id: 'me' } as User, profile: null })
    useStore.setState({ joinedRooms: [] })
    h.room = null
    h.memberIds = []
    h.friendsLoading = false
    h.blocked = new Set(['bob', 'x'])
  })
  const notice = () => screen.queryByText('친구에게만 메시지를 보낼 수 있어요. 지난 대화는 그대로 볼 수 있어요.')

  it('되어야 함: 수락된 친구와의 대화는 입력창', async () => {
    await renderView({ type: 'dm', id: 'bob', name: 'bob' })
    expect(screen.getByText('message-input')).toBeInTheDocument()
    expect(notice()).toBeNull()
  })

  it('막혀야 함: 친구가 아니면(끊었거나 차단, 요청만 보낸 사이 포함) 입력창 대신 안내, 지난 대화 목록은 그대로', async () => {
    for (const id of ['gone', 'sent', 'received']) {
      const view = await renderView({ type: 'dm', id, name: id })
      expect(notice()).toBeInTheDocument()
      expect(screen.queryByText('message-input')).toBeNull()
      expect(screen.getByText('fold:none')).toBeInTheDocument() // 1:1은 접지 않음
      view.unmount()
    }
  })

  it('엣지: 친구 목록을 받는 중에는 읽기만으로 바꾸지 않는다', async () => {
    h.friendsLoading = true
    await renderView({ type: 'dm', id: 'gone', name: 'gone' })
    expect(notice()).toBeNull()
    expect(screen.getByText('message-input')).toBeInTheDocument()
  })

  it('그룹방은 친구와 상관없이 입력창, 차단한 사람 메시지는 접고 / 라운지는 접지 않음 (익명)', async () => {
    h.room = { id: 'r1', name: 'Server Name', is_open: false, is_anonymous: false }
    const group = await renderView(groupChat)
    expect(screen.getByText('message-input')).toBeInTheDocument()
    expect(screen.getByText('fold:bob,x')).toBeInTheDocument()
    group.unmount()

    h.room = { id: 'r1', name: 'Server Name', is_open: true, is_anonymous: true }
    await renderView({ type: 'open', id: 'r1', name: 'L' })
    expect(screen.getByText('message-input')).toBeInTheDocument()
    expect(screen.getByText('fold:none')).toBeInTheDocument()
  })
})
