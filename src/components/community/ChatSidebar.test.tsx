import { render, screen, fireEvent, act } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { useState } from 'react'
import { useStore } from '@/store/useStore'
import { renderCountingUpdates, rotateGlobe } from '@/test/renderCount'
import ChatSidebar from './ChatSidebar'

const h = vi.hoisted(() => ({ mounts: [] as string[], cityArgs: [] as (string | undefined)[], noBlocks: new Set<string>() }))

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/store/useAuth', () => {
  const state = { user: null, profile: null }
  return { useAuth: (select?: (s: typeof state) => unknown) => (select ? select(state) : state) }
})
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => false }))
vi.mock('@/hooks/useBlocks', () => ({ useBlocks: () => ({ blockedIds: h.noBlocks }) }))
vi.mock('@/hooks/useCityChat', () => ({
  useCityChat: (city: string | undefined) => (h.cityArgs.push(city), { messages: [], onlineCount: 0, handleSendMessage: vi.fn(), loading: false, hasNextPage: false, isFetchingNextPage: false, fetchNextPage: vi.fn() }),
}))
vi.mock('./UserProfileModal', () => ({ default: () => null }))
vi.mock('./FriendsList', () => ({ default: () => null }))
vi.mock('./ChatTabSwitcher', () => ({ default: () => null }))
vi.mock('./CityChat', () => ({ default: () => null }))
vi.mock('./OpenChatRoomList', () => ({ default: () => null }))
// 대화 화면 대역: 마운트될 때마다 대화 id를 기록하고, 쓰던 글을 자기 state로 들고 있다
vi.mock('./DirectMessageView', () => ({
  default: function DirectMessageViewStub({ chat }: { chat: { id: string } }) {
    const [draft, setDraft] = useState(() => {
      h.mounts.push(chat.id)
      return ''
    })
    return <input aria-label="쓰던 글" value={draft} onChange={(e) => setDraft(e.target.value)} />
  },
}))

type Chat = NonNullable<ReturnType<typeof useStore.getState>['activeChat']>
const dmA: Chat = { type: 'dm', id: 'A', name: 'A' }
const dmB: Chat = { type: 'dm', id: 'B', name: 'B' }
const unread = () => useStore.getState().unreadState

beforeEach(() => {
  h.mounts = []
  useStore.setState({
    isChatOpen: true,
    activeChat: null,
    activeTab: 'city',
    joinedRooms: [],
    unreadState: { city: 5, dms: { A: 2, B: 3 }, rooms: { r1: 4, r2: 1 } },
  })
})

describe('ChatSidebar 대화 전환', () => {
  it('다른 대화로 바꾸면 대화 화면을 새로 그려 쓰던 글이 따라가지 않는다', () => {
    useStore.setState({ activeChat: dmA, activeTab: 'friends' })
    render(<ChatSidebar />)
    fireEvent.change(screen.getByLabelText('쓰던 글'), { target: { value: 'A에게 쓰던 글' } })

    act(() => useStore.getState().setActiveChat(dmB))

    expect(screen.getByLabelText('쓰던 글')).toHaveValue('')
    expect(h.mounts).toEqual(['A', 'B'])
  })

  it('같은 대화를 다시 지정하면(새 객체라도) 다시 그리지 않아 쓰던 글이 남는다', () => {
    useStore.setState({ activeChat: dmA, activeTab: 'friends' })
    render(<ChatSidebar />)
    fireEvent.change(screen.getByLabelText('쓰던 글'), { target: { value: '쓰던 글' } })

    act(() => useStore.getState().setActiveChat({ ...dmA }))

    expect(screen.getByLabelText('쓰던 글')).toHaveValue('쓰던 글')
    expect(h.mounts).toEqual(['A'])
  })
})

describe('ChatSidebar 보고 있는 채팅의 안 읽음', () => {
  it('채팅이 열려 도시 탭을 보고 있으면(대화 없음) 도시 안 읽음만 0', () => {
    render(<ChatSidebar />)
    expect(unread()).toEqual({ city: 0, dms: { A: 2, B: 3 }, rooms: { r1: 4, r2: 1 } })
  })

  it('채팅이 닫혀 있으면 도시 안 읽음을 지우지 않고, 열면 그때 0', () => {
    useStore.setState({ isChatOpen: false })
    render(<ChatSidebar />)
    expect(unread().city).toBe(5)

    act(() => useStore.setState({ isChatOpen: true }))
    expect(unread().city).toBe(0)
  })

  it('DM B를 보고 있으면 B만 0 — 다른 DM·방·도시는 그대로 (도시 탭이어도 도시 채팅은 안 보이는 중)', () => {
    useStore.setState({ activeChat: dmB })
    render(<ChatSidebar />)
    expect(unread()).toEqual({ city: 5, dms: { A: 2, B: 0 }, rooms: { r1: 4, r2: 1 } })
  })

  it('닫힌 채 쌓인 DM 안 읽음은 그 대화가 열린 채로 채팅을 다시 열면 0', () => {
    useStore.setState({ isChatOpen: false, activeChat: dmB, activeTab: 'friends' })
    render(<ChatSidebar />)
    expect(unread().dms.B).toBe(3)

    act(() => useStore.setState({ isChatOpen: true }))
    expect(unread().dms).toEqual({ A: 2, B: 0 })
  })

  it.each(['group', 'open'] as const)('%s 방을 보고 있으면 그 방만 0 — 다른 방·DM은 그대로', (type) => {
    useStore.setState({ activeChat: { type, id: 'r1', name: 'Room' }, activeTab: type === 'open' ? 'open' : 'friends' })
    render(<ChatSidebar />)
    expect(unread()).toEqual({ city: 5, dms: { A: 2, B: 3 }, rooms: { r1: 0, r2: 1 } })
  })

  it('친구 탭에서 대화를 안 열었으면 도시 안 읽음은 그대로, 다른 경로로 도시 탭이 되면 0', () => {
    useStore.setState({ activeTab: 'friends' })
    render(<ChatSidebar />)
    expect(unread().city).toBe(5)

    // 탭 버튼이 아닌 경로(알림·하단바 등)로 도시 탭이 된 경우
    act(() => useStore.getState().setActiveTab('city'))
    expect(unread().city).toBe(0)
  })

  it('대화에서 뒤로 나와 도시 탭이 보이면 도시 안 읽음도 0', () => {
    useStore.setState({ activeChat: dmB })
    render(<ChatSidebar />)
    expect(unread().city).toBe(5)

    act(() => useStore.getState().setActiveChat(null))
    expect(unread().city).toBe(0)
  })
})

// 채팅이 닫혀 있으면 도시 채팅 기록·접속자·실시간을 받지 않는다
describe('ChatSidebar 도시 채팅 (PERF-12)', () => {
  beforeEach(() => {
    h.cityArgs = []
    useStore.setState({ selectedCity: { name: 'Seoul' } as ReturnType<typeof useStore.getState>['selectedCity'] })
  })

  it('막혀야 함: 채팅이 닫혀 있으면 도시를 넘기지 않는다', () => {
    useStore.setState({ isChatOpen: false })
    render(<ChatSidebar />)
    expect(h.cityArgs.every((c) => c === undefined)).toBe(true)
  })

  it('채팅을 열면 그 도시, 닫으면 다시 끊는다', () => {
    useStore.setState({ isChatOpen: false })
    render(<ChatSidebar />)
    act(() => useStore.setState({ isChatOpen: true }))
    expect(h.cityArgs.at(-1)).toBe('Seoul')
    act(() => useStore.setState({ isChatOpen: false }))
    expect(h.cityArgs.at(-1)).toBeUndefined()
  })
})

// 스토어 전체를 구독하면 지구본을 돌릴 때마다(lastInteraction·isAutoRotating) 채팅 화면 전체가 다시 그려진다
describe('ChatSidebar 다시 그리기 (PERF-11)', () => {
  it('막혀야 함: 채팅이 열린 채 지구본을 돌려도 다시 그리지 않는다', () => {
    const counted = renderCountingUpdates(<ChatSidebar />)
    rotateGlobe(10)
    expect(counted.updates).toBe(0)
  })

  it('되어야 함: 탭 배지 숫자·보는 탭이 바뀌면 다시 그린다', () => {
    useStore.setState({ activeTab: 'friends' })
    const counted = renderCountingUpdates(<ChatSidebar />)
    act(() => useStore.getState().incrementUnread('dm', 'A'))
    expect(counted.updates).toBe(1)
    act(() => useStore.getState().setActiveTab('open'))
    expect(counted.updates).toBe(2)
  })

  it('막혀야 함: 합계가 그대로인 안 읽음 변화(나간 방의 수)에는 다시 그리지 않는다', () => {
    const counted = renderCountingUpdates(<ChatSidebar />)
    act(() => useStore.getState().incrementUnread('room', 'left-room'))
    expect(counted.updates).toBe(0)
  })
})
