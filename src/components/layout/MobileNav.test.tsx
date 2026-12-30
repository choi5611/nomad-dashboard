import { render, screen, act } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { useStore } from '@/store/useStore'
import { renderCountingUpdates, rotateGlobe } from '@/test/renderCount'
import MobileNav from './MobileNav'
import { useLocale } from '@/store/useLocale'
import { useAuth } from '@/store/useAuth'
import type { User } from '@supabase/supabase-js'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/components/dashboard/OpenReportBadge', () => ({ default: () => <span data-testid="open-report-badge" /> }))

const button = (label: string) => screen.getByRole('button', { name: new RegExp(label) })
// 강조된 탭은 text-cyan-400, 나머지는 text-white/40
const activeLabels = () =>
  ['지구본', '피드', '채팅', '내 정보'].filter((l) => button(l).className.includes('text-cyan-400'))

const dm = { type: 'dm' as const, id: 'B', name: 'B' }
const room = (id: string) => ({ id, name: id, is_open: false, is_anonymous: false })

beforeEach(() => {
  useStore.setState({
    isSidebarOpen: false,
    isChatOpen: false,
    isSettingsOpen: false,
    activeChat: null,
    unreadState: { dms: {}, rooms: {} },
    joinedRooms: [],
  })
})

describe('MobileNav 강조', () => {
  it('채팅을 닫으면 열어 둔 대화가 남아 있어도 Chat이 아니라 지구본이 강조된다', () => {
    useStore.setState({ activeChat: dm })
    render(<MobileNav />)
    expect(activeLabels()).toEqual(['지구본'])
  })

  it('대화가 남아 있어도 피드를 보고 있으면 Feed가 강조된다', () => {
    useStore.setState({ activeChat: dm, isSidebarOpen: true })
    render(<MobileNav />)
    expect(activeLabels()).toEqual(['피드'])
  })

  it('채팅이 열려 있으면 Chat이 강조된다', () => {
    useStore.setState({ isChatOpen: true, isSidebarOpen: true })
    render(<MobileNav />)
    expect(activeLabels()).toEqual(['채팅'])
  })

  it('스크린리더에도 지금 화면을 알린다: 강조된 탭만 aria-current=page', () => {
    useStore.setState({ isChatOpen: true })
    render(<MobileNav />)
    const current = ['지구본', '피드', '채팅', '내 정보'].filter((l) => button(l).getAttribute('aria-current') === 'page')
    expect(current).toEqual(['채팅'])
    expect(button('지구본')).not.toHaveAttribute('aria-current')
  })

  it('설정이 열려 있으면 채팅·피드보다 Me가 우선', () => {
    useStore.setState({ isSettingsOpen: true, isChatOpen: true, isSidebarOpen: true, activeChat: dm })
    render(<MobileNav />)
    expect(activeLabels()).toEqual(['내 정보'])
  })
})

describe('MobileNav 안 읽음 배지', () => {
  it('DM·들어가 있는 방 안 읽음을 모두 더해 Chat에 표시한다', () => {
    useStore.setState({ unreadState: { dms: { a: 3, b: 0 }, rooms: { r: 5 } }, joinedRooms: [room('r')] })
    render(<MobileNav />)
    expect(button('채팅')).toHaveTextContent('8')
  })

  it('막혀야 함: 나간 방(내 방 목록에 없음)의 남은 안 읽음은 세지 않는다', () => {
    useStore.setState({ unreadState: { dms: { a: 1 }, rooms: { left: 7, r: 2 } }, joinedRooms: [room('r')] })
    render(<MobileNav />)
    expect(button('채팅').textContent).toBe('3채팅')

    act(() => useStore.setState({ unreadState: { dms: {}, rooms: { left: 7 } } }))
    expect(button('채팅').textContent).toBe('채팅')
  })

  it('합계가 0이면 배지를 그리지 않는다', () => {
    useStore.setState({ unreadState: { dms: { a: 0 }, rooms: { r: 0 } } })
    render(<MobileNav />)
    expect(button('채팅').textContent).toBe('채팅')
  })

  it('99를 넘으면 99+로 표시한다', () => {
    useStore.setState({ unreadState: { dms: { a: 99, b: 1 }, rooms: {} } })
    render(<MobileNav />)
    expect(button('채팅')).toHaveTextContent('99+')
  })
})

describe('MobileNav 안전 영역 (UX-05)', () => {
  it('아이폰 홈 표시줄만큼 높이와 아래 여백을 더한다 (tailwind에 없는 pb-safe 대신 env())', () => {
    render(<MobileNav />)
    const nav = screen.getByRole('navigation')
    expect(nav).toHaveClass('h-[calc(72px+env(safe-area-inset-bottom))]', 'pb-[env(safe-area-inset-bottom)]')
    expect(nav).not.toHaveClass('pb-safe')
  })
})

describe('MobileNav 다시 그리기 (PERF-11)', () => {
  it('막혀야 함: 지구본을 돌려도 하단바를 다시 그리지 않는다', () => {
    const counted = renderCountingUpdates(<MobileNav />)
    rotateGlobe(10)
    expect(counted.updates).toBe(0)
  })

  it('되어야 함: 보는 화면이 바뀌면 다시 그린다', () => {
    const counted = renderCountingUpdates(<MobileNav />)
    act(() => useStore.getState().setActiveView('community'))
    expect(counted.updates).toBe(1)
    expect(activeLabels()).toEqual(['피드'])
  })
})

describe('MobileNav 화면 언어 (D-56)', () => {
  afterEach(async () => {
    await act(() => useLocale.getState().setLocale('ko'))
  })

  it('언어를 바꾸면 다시 열지 않아도 탭 이름이 바로 바뀐다', async () => {
    render(<MobileNav />)
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['지구본', '피드', '채팅', '내 정보'])
    await act(() => useLocale.getState().setLocale('en'))
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Explore', 'Feed', 'Chat', 'Me'])
  })
})

describe('MobileNav 신고 배지 (운영자만)', () => {
  afterEach(() => useAuth.setState({ user: null }))

  it('되어야 함: 운영자면 내 정보 탭에 열린 신고 배지', () => {
    useAuth.setState({ user: { id: 'op', app_metadata: { admin: true }, user_metadata: {} } as unknown as User })
    render(<MobileNav />)
    expect(button('내 정보')).toContainElement(screen.getByTestId('open-report-badge'))
  })

  it('막혀야 함: 일반 사용자·user_metadata.admin이면 배지가 없다', () => {
    useAuth.setState({ user: { id: 'u', app_metadata: {}, user_metadata: { admin: true } } as unknown as User })
    render(<MobileNav />)
    expect(screen.queryByTestId('open-report-badge')).toBeNull()
  })
})
