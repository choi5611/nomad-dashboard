import { render, screen, act } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { User } from '@supabase/supabase-js'
import type { ChatInfo } from '@/types/message'
import type { ChatRoom } from '@/types/friend'
import { useAuth } from '@/store/useAuth'
import { useStore } from '@/store/useStore'
import DirectMessageView from './DirectMessageView'

// 방 정보 조회(fetchRoomInfo)만 응답하는 체인 mock
vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => {
      const builder: Record<string, unknown> = {}
      for (const m of ['select', 'eq']) builder[m] = () => builder
      builder.single = async () => ({ data: null, error: null })
      builder.then = (resolve: (v: unknown) => void) => resolve({ data: [], error: null })
      return builder
    },
  },
}))

vi.mock('@/hooks/useMessages', () => ({
  useMessages: () => ({
    messages: [],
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
    restoreScroll: vi.fn(),
    scrollToBottomInstant: vi.fn(),
  }),
}))
vi.mock('@/hooks/useFriends', () => ({ useFriends: () => ({ friends: [] }) }))
vi.mock('react-intersection-observer', () => ({ useInView: () => ({ ref: vi.fn(), inView: false }) }))
// 헤더(ChatHeader)만 실제로 그린다
vi.mock('./MessageList', () => ({ default: () => null }))
vi.mock('./MessageInput', () => ({ default: () => null }))
vi.mock('./CreateChatModal', () => ({ default: () => null }))
vi.mock('./InviteFriendsModal', () => ({ default: () => null }))
vi.mock('./RoomPreviewModal', () => ({ default: () => null }))
vi.mock('@/components/ui/ConfirmModal', () => ({ default: () => null }))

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
// 방 정보 조회(비동기 setState)까지 끝난 뒤 검사한다
const renderView = async (chat: ChatInfo) => {
  await act(async () => {
    render(<DirectMessageView chat={chat} onBack={vi.fn()} />)
  })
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
    expect(screen.getByTitle('Invite Nomads')).toBeInTheDocument()
  })

  it('라운지(open)에는 초대 버튼이 없다 (동의 없이 익명 방에 넣지 않음)', async () => {
    await renderView({ type: 'open', id: 'l1', name: 'Lounge' })
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('# Lounge')
    expect(screen.queryByTitle('Invite Nomads')).not.toBeInTheDocument()
  })

  it('DM에는 초대 버튼이 없다', async () => {
    await renderView({ type: 'dm', id: 'friend-1', name: 'Friend' })
    expect(screen.queryByTitle('Invite Nomads')).not.toBeInTheDocument()
  })
})
