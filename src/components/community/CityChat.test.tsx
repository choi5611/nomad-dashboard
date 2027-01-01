import { render, screen, fireEvent, act, within } from '@testing-library/react'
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
    cityName: 'Seoul', messages: [] as CityMessage[], onlineCount: 1, channel: 1, channels: [{ n: 1, count: 1, full: false }], onSwitchChannel: vi.fn(), isReconnecting: false, userId: 'me', onSendMessage: vi.fn(async () => true),
    onProfileClick: vi.fn(), disabled: false, loading: false, loadError: false, onReload: vi.fn(), hasNextPage: false, isFetchingNextPage: false, loadOlderFailed: false, onFetchNextPage: vi.fn(),
    onDeleteMessage: vi.fn(), ...patch,
  }
  const view = render(<CityChat {...props} />)
  return { ...view, props, rerenderWith: (messages: CityMessage[]) => view.rerender(<CityChat {...props} messages={messages} />) }
}

describe('CityChat', () => {
  it('옛 메시지를 못 받으면 다시 시도 단추를 보이고, 받는 중에는 감춘다', () => {
    const { props, unmount } = renderChat({ hasNextPage: true, loadOlderFailed: true })
    fireEvent.click(screen.getByRole('button', { name: /이전 메시지를 불러오지 못했어요/ }))
    expect(props.onFetchNextPage).toHaveBeenCalledTimes(1)
    unmount()
    renderChat({ hasNextPage: true, loadOlderFailed: true, isFetchingNextPage: true })
    expect(screen.queryByRole('button', { name: /이전 메시지를 불러오지 못했어요/ })).toBeNull()
  })

  it('기록을 못 받으면 빈 대화 대신 알리고 다시 시도한다, 받았으면 안 보인다', () => {
    const { props, unmount } = renderChat({ loadError: true })
    fireEvent.click(within(screen.getByRole('alert')).getByRole('button'))
    expect(props.onReload).toHaveBeenCalledTimes(1)
    unmount()
    renderChat()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  beforeAll(() => {
    Element.prototype.scrollTo = vi.fn() // jsdom에 없음 (새 메시지 따라 내리기)
  })
  beforeEach(() => {
    useStore.setState({ isLoginModalOpen: false })
  })

  it('접속자 수를 받으면 숫자, 아직 모르면 도시 이름만 (RT-05)', () => {
    const { unmount } = renderChat({ onlineCount: 3 })
    expect(screen.getByText('Seoul • 3명 접속 중')).toBeInTheDocument()
    unmount()
    renderChat({ onlineCount: null })
    expect(screen.getByText('Seoul')).toBeInTheDocument()
    expect(screen.queryByText(/접속 중/)).toBeNull()
  })

  it('채널이 하나(평소)면 채널 고르기를 보이지 않는다', () => {
    renderChat()
    expect(screen.queryByRole('combobox', { name: '채널' })).toBeNull()
  })

  it('붐벼서 채널이 둘 이상이면 고르기를 보이고, 정원이 찬 채널은 못 고르고, 고르면 그 채널로 옮긴다', async () => {
    const { props } = renderChat({
      channel: 2,
      onlineCount: 12,
      channels: [{ n: 1, count: 200, full: true }, { n: 2, count: 12, full: false }, { n: 3, count: 4, full: false }],
    })
    const select = screen.getByRole('combobox', { name: '채널' })
    expect(select).toHaveValue('2')
    expect(screen.getByText('Seoul • 12명 접속 중')).toBeInTheDocument()
    expect(screen.getByRole('option', { name: '채널 1 · 200명 (가득 참)' })).toBeDisabled()
    expect(screen.getByRole('option', { name: '채널 3 · 4명' })).toBeEnabled()
    await userEvent.selectOptions(select, '3')
    expect(props.onSwitchChannel).toHaveBeenCalledWith(3)
  })

  it('영어 화면에서도 채널 이름이 영어로', async () => {
    await act(() => useLocale.getState().setLocale('en'))
    renderChat({ channels: [{ n: 1, count: 3, full: false }, { n: 2, count: 200, full: true }] })
    expect(screen.getByRole('combobox', { name: 'Channel' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Channel 2 · 200 (full)' })).toBeDisabled()
    await act(() => useLocale.getState().setLocale('ko'))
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

  describe('BUG-01: 보내기가 실패해도 쓰던 글이 사라지지 않음', () => {
    const input = () => screen.getByLabelText<HTMLInputElement>('메시지')
    const type = (v: string) => fireEvent.change(input(), { target: { value: v } })
    const send = () => fireEvent.click(screen.getByRole('button', { name: '메시지 전송' }))
    const holdSend = () => {
      let done!: (ok: boolean) => void
      const onSendMessage = vi.fn(() => new Promise<boolean>((r) => { done = r }))
      return { onSendMessage, done: (ok: boolean) => act(async () => done(ok)) }
    }

    it('보내는 동안은 바로 비우고, 실패하면 쓰던 글을 되돌린다', async () => {
      const s = holdSend()
      renderChat({ onSendMessage: s.onSendMessage })
      type('긴 메시지')
      send()
      expect(input().value).toBe('')
      await s.done(false)
      expect(input().value).toBe('긴 메시지')
    })

    it('성공하면 빈 칸 그대로', async () => {
      const s = holdSend()
      renderChat({ onSendMessage: s.onSendMessage })
      type('안녕')
      send()
      await s.done(true)
      expect(input().value).toBe('')
    })

    it('엣지: 기다리는 사이 새로 쓰기 시작했으면 실패해도 새 글을 덮지 않는다', async () => {
      const s = holdSend()
      renderChat({ onSendMessage: s.onSendMessage })
      type('첫 글')
      send()
      type('다음 글')
      await s.done(false)
      expect(input().value).toBe('다음 글')
    })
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

describe('CityChat 글자 수 한도 (D-10)', () => {
  it('도시 채팅은 1000자까지, 800자부터 글자 수', () => {
    renderChat()
    const input = screen.getByLabelText('메시지')
    expect(input).toHaveAttribute('maxLength', '1000')
    fireEvent.change(input, { target: { value: 'a'.repeat(800) } })
    expect(screen.getByText('800/1000')).toBeInTheDocument()
  })
})
