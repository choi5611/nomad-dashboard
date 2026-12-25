import { render, screen, fireEvent, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach, beforeAll, afterEach } from 'vitest'
import type { CityMessage } from '@/types/city-chat'
import { useStore } from '@/store/useStore'
import { useLocale } from '@/store/useLocale'
import CityChat from './CityChat'

vi.mock('react-intersection-observer', () => ({ useInView: () => ({ ref: vi.fn(), inView: false }) }))

const OPENED = Date.now()
const t = (ms: number) => new Date(OPENED + ms).toISOString()
const msg = (id: string, author: string, created_at: string): CityMessage => ({
  id, author_id: author, city_id: 'seoul', content: `${id} 내용`, created_at, profiles: { username: author, avatar_url: null, country_code: null },
})

function renderChat(patch: Partial<Parameters<typeof CityChat>[0]> = {}) {
  const props = {
    cityName: 'Seoul', messages: [] as CityMessage[], onlineCount: 1, isReconnecting: false, userId: 'me', onSendMessage: vi.fn(),
    onProfileClick: vi.fn(), disabled: false, loading: false, hasNextPage: false, isFetchingNextPage: false, onFetchNextPage: vi.fn(),
    onDeleteMessage: vi.fn(), ...patch,
  }
  const view = render(<CityChat {...props} />)
  return { ...view, props, rerenderWith: (messages: CityMessage[]) => view.rerender(<CityChat {...props} messages={messages} />) }
}

describe('CityChat', () => {
  beforeAll(() => {
    Element.prototype.scrollTo = vi.fn() // jsdom에 없음 (새 메시지 따라 내리기)
  })
  beforeEach(() => {
    useStore.setState({ isLoginModalOpen: false })
  })

  it('로그인 전에는 꺼진 입력창 대신 로그인 버튼 → 누르면 로그인 창 (UX-12)', () => {
    renderChat({ disabled: true, userId: undefined })
    expect(screen.queryByPlaceholderText('메시지를 입력하세요')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '로그인하고 대화에 참여하기' }))
    expect(useStore.getState().isLoginModalOpen).toBe(true)
  })

  it('로그인하면 입력창으로 보내고, 빈 글은 막는다', () => {
    const { props } = renderChat()
    expect(screen.queryByRole('button', { name: '로그인하고 대화에 참여하기' })).not.toBeInTheDocument()
    const send = screen.getByRole('button', { name: '메시지 전송' })
    expect(send).toBeDisabled()
    fireEvent.change(screen.getByLabelText('메시지'), { target: { value: '  안녕  ' } })
    fireEvent.click(send)
    expect(props.onSendMessage).toHaveBeenCalledWith('안녕')
  })

  it('날짜 구분선·새 남의 메시지 읽기·재연결 안내 (BUG-32, A11Y-05, RT-01)', () => {
    const yesterday = new Date(OPENED - 86_400_000).toISOString()
    const { rerenderWith } = renderChat({ messages: [msg('a', 'kim', yesterday)], isReconnecting: true })
    expect(screen.getByRole('status')).toHaveTextContent('다시 연결하는 중')
    const live = document.querySelector('[aria-live="polite"]')!
    expect(live).toHaveTextContent('')

    rerenderWith([msg('a', 'kim', yesterday), msg('b', 'me', t(4_000)), msg('c', 'lee', t(5_000))])
    expect(screen.getAllByRole('separator').map((s) => s.getAttribute('aria-label'))).toEqual(['어제', '오늘'])
    expect(live).toHaveTextContent('lee: c 내용')
  })

  it('A11Y-02: 보낸 사람 이름은 버튼 — Tab으로 가서 Enter로 그 사람 프로필', async () => {
    const user = userEvent.setup()
    const { props } = renderChat({ messages: [msg('m1', 'alice', t(-1000))] })
    const name = screen.getByRole('button', { name: 'alice' })
    name.focus()
    await user.keyboard('{Enter}')
    expect(props.onProfileClick).toHaveBeenCalledWith('alice')
  })
})

describe('CityChat 차단한 사람 접기 (D-44)', () => {
  beforeAll(() => {
    Element.prototype.scrollTo = vi.fn()
  })

  it('되어야 함: 차단한 사람의 메시지만 접히고 눌러서 펼친다, 새 메시지 안내도 하지 않는다', () => {
    renderChat({ messages: [msg('a', 'friend', t(4000)), msg('b', 'blocked', t(5000))], blockedIds: new Set(['blocked']) })
    expect(screen.getByText('b 내용')).not.toBeVisible()
    expect(screen.getByText('a 내용')).toBeVisible()
    expect(document.querySelector('[aria-live="polite"]')).toHaveTextContent('friend: a 내용')
    fireEvent.click(screen.getByText('차단한 사용자의 메시지'))
    expect(screen.getByText('b 내용')).toBeVisible()
  })

  it('엣지: 차단한 사람이 없으면 접지 않는다', () => {
    renderChat({ messages: [msg('b', 'blocked', t(-1000))] })
    expect(screen.queryByText('차단한 사용자의 메시지')).toBeNull()
  })
})

describe('CityChat 화면 언어 (D-56)', () => {
  beforeAll(() => {
    Element.prototype.scrollTo = vi.fn()
  })
  afterEach(async () => {
    await act(() => useLocale.getState().setLocale('ko'))
  })

  it('되어야 함: 영어로 바꾸면 접속자 줄·입력칸·날짜 구분선·삭제 표시가 영어로 (사용자가 쓴 글·이름은 그대로)', async () => {
    const deleted = { ...msg('d', 'friend', t(-1_000)), deleted_at: t(-500), content: '삭제된 메시지입니다' }
    renderChat({ onlineCount: 3, messages: [msg('m', 'friend', t(-2_000)), deleted] })
    expect(screen.getByText('Seoul • 3명 접속 중')).toBeInTheDocument()

    await act(() => useLocale.getState().setLocale('en'))
    expect(screen.getByText('Seoul • 3 online')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Type a message')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Send message' })).toBeInTheDocument()
    expect(screen.getByRole('separator', { name: 'Today' })).toBeInTheDocument()
    expect(screen.getByText('This message was deleted')).toBeInTheDocument()
    expect(screen.getByText('m 내용')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'friend' })).toHaveLength(2)
  })

  it('되어야 함: 로그인 전 버튼도 영어로', async () => {
    await act(() => useLocale.getState().setLocale('en'))
    renderChat({ disabled: true, userId: undefined })
    expect(screen.getByRole('button', { name: 'Log in to join the chat' })).toBeInTheDocument()
  })
})
