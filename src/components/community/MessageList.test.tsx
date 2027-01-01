import { render, screen, fireEvent, within } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { DMMessage } from '@/types/message'
import MessageList from './MessageList'

// 말풍선은 몇 번 그려지는지만 센다 (memo 확인)
const h = vi.hoisted(() => ({ renders: {} as Record<string, number> }))
vi.mock('./DeletableBubble', () => ({
  default: ({ children, createdAt }: { children: React.ReactNode; createdAt: string }) => {
    h.renders[createdAt] = (h.renders[createdAt] ?? 0) + 1
    return children
  },
}))

const OPENED = Date.now()
const t = (msFromOpen: number) => new Date(OPENED + msFromOpen).toISOString()
const msg = (id: string, sender: string, created_at: string, patch: Partial<DMMessage> = {}): DMMessage => ({
  id, sender_id: sender, content: `${id} 내용`, created_at, sender: { username: sender, avatar_url: null }, ...patch,
})
const isOwn = (m: DMMessage) => m.sender_id === 'me'

function renderList(messages: DMMessage[], extra: Partial<Parameters<typeof MessageList>[0]> = {}) {
  const props = {
    messages, isOwn, loading: false, loadError: false, onReload: vi.fn(), isReconnecting: false, isThemeAmber: false, scrollRef: { current: null },
    showNewMessageAlert: false, onScroll: vi.fn(), onScrollToBottom: vi.fn(), sentinelRef: vi.fn(), isFetchingNextPage: false, loadOlderFailed: false, onLoadOlder: vi.fn(),
    onDeleteMessage: vi.fn(), ...extra,
  }
  const view = render(<MessageList {...props} />)
  return { ...view, rerenderWith: (next: DMMessage[]) => view.rerender(<MessageList {...props} messages={next} />) }
}
const live = () => document.querySelector('[aria-live="polite"]')!

describe('MessageList', () => {
  beforeEach(() => {
    h.renders = {}
  })

  it('기록을 못 받으면 알리고 다시 시도한다. 그사이 온 메시지는 그대로 보인다', () => {
    const onReload = vi.fn()
    renderList([msg('live', 'friend', t(1000))], { loadError: true, onReload })
    fireEvent.click(within(screen.getByRole('alert')).getByRole('button'))
    expect(onReload).toHaveBeenCalledTimes(1)
    expect(screen.getByText('live 내용')).toBeInTheDocument()
  })

  it('옛 메시지를 못 받으면 다시 시도 단추를 보인다', () => {
    const onLoadOlder = vi.fn()
    renderList([msg('a', 'friend', t(-1000))], { loadOlderFailed: true, onLoadOlder })
    fireEvent.click(screen.getByRole('button', { name: /이전 메시지를 불러오지 못했어요/ }))
    expect(onLoadOlder).toHaveBeenCalledTimes(1)
  })

  it('막혀야 함: 정말 빈 대화에는 오류를 보이지 않는다', () => {
    renderList([])
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('날짜가 바뀌는 곳마다 구분선 (BUG-32)', () => {
    const yesterday = new Date(OPENED - 86_400_000).toISOString()
    renderList([msg('a', 'friend', yesterday), msg('b', 'friend', yesterday), msg('c', 'friend', t(-1000))])
    expect(screen.getAllByRole('separator').map((s) => s.getAttribute('aria-label'))).toEqual(['어제', '오늘'])
  })

  it('목록을 연 뒤에 온 남의 메시지만 스크린리더가 읽는다 (A11Y-05)', () => {
    const history = [msg('old', 'friend', t(-60_000))]
    const { rerenderWith } = renderList(history)
    expect(live()).toHaveTextContent('')

    rerenderWith([...history, msg('new', 'friend', t(5_000))])
    expect(live()).toHaveTextContent('friend: new 내용')
  })

  it('막혀야 함: 내 메시지·지운 메시지는 읽지 않는다, 익명은 닉네임으로', () => {
    const { rerenderWith } = renderList([])
    rerenderWith([msg('mine', 'me', t(5_000))])
    expect(live()).toHaveTextContent('')
    rerenderWith([msg('del', 'friend', t(6_000), { deleted_at: t(7_000), content: '삭제된 메시지입니다' })])
    expect(live()).toHaveTextContent('')
    rerenderWith([msg('anon', 'x', t(8_000), { sender_id: null, sender: undefined, is_anonymous: true, nickname: '용감한 노마드' })])
    expect(live()).toHaveTextContent('용감한 노마드: anon 내용')
  })

  it('새 메시지만 등장 애니메이션, 기록은 그대로 (PERF-10)', () => {
    renderList([msg('old', 'friend', t(-60_000)), msg('new', 'friend', t(5_000))])
    expect(screen.getByText('old 내용').closest('[class*="animate-in"]')).toBeNull()
    expect(screen.getByText('new 내용').closest('[class*="animate-in"]')).not.toBeNull()
  })

  it('새 메시지가 와도 이미 있던 메시지는 다시 그리지 않는다 (memo, PERF-10)', () => {
    const a = msg('a', 'friend', t(-60_000))
    const { rerenderWith } = renderList([a])
    rerenderWith([a, msg('b', 'friend', t(5_000))])
    expect(h.renders[a.created_at]).toBe(1)
  })

  it('끊겨서 다시 연결 중이면 알린다 (RT-01)', () => {
    renderList([], { isReconnecting: true })
    expect(screen.getByRole('status')).toHaveTextContent('다시 연결하는 중')
  })
})

describe('MessageList 차단한 사람 접기 (D-44)', () => {
  it('되어야 함: 차단한 사람의 메시지는 "차단한 사용자의 메시지"로 접히고, 누르면 펼쳐진다. 다른 사람은 그대로', () => {
    renderList([msg('x', 'blocked', t(-2000)), msg('y', 'friend', t(-1000))], { blockedIds: new Set(['blocked']) })
    expect(screen.getByText('x 내용')).not.toBeVisible()
    expect(screen.getByText('y 내용')).toBeVisible()
    fireEvent.click(screen.getByText('차단한 사용자의 메시지'))
    expect(screen.getByText('x 내용')).toBeVisible()
  })

  it('막혀야 함: 차단한 사람의 새 메시지는 스크린리더가 읽지 않는다 (그 앞의 다른 사람 메시지를 읽음)', () => {
    renderList([msg('y', 'friend', t(4000)), msg('x', 'blocked', t(5000))], { blockedIds: new Set(['blocked']) })
    expect(live()).toHaveTextContent('friend: y 내용')
  })

  it('엣지: 접을 사람을 안 넘기면(1:1·라운지) 아무것도 접지 않는다', () => {
    renderList([msg('x', 'blocked', t(-2000))])
    expect(screen.queryByText('차단한 사용자의 메시지')).toBeNull()
    expect(screen.getByText('x 내용')).toBeVisible()
  })
})

describe('MessageList 라운지에서 닉네임 숨기기 (R3)', () => {
  const anon = (id: string, code: string, at: string, patch: Partial<DMMessage> = {}) =>
    msg(id, '', at, { sender_id: null, sender: undefined, is_anonymous: true, nickname: '저장된 이름', nickname_code: code, ...patch })

  it('되어야 함: 숨긴 닉네임만 접히고, 펼치면 "숨김 풀기"가 그 닉네임으로 불린다', () => {
    const onToggleNickname = vi.fn()
    renderList([anon('x', '0.0', t(-2000)), anon('y', '0.1', t(-1000))], { hiddenNicknames: new Set(['0.0']), onToggleNickname })
    expect(screen.getByText('x 내용')).not.toBeVisible()
    expect(screen.getByText('y 내용')).toBeVisible()
    fireEvent.click(screen.getByText('숨긴 사람의 메시지'))
    fireEvent.click(screen.getByRole('button', { name: '숨김 풀기' }))
    expect(onToggleNickname).toHaveBeenLastCalledWith('0.0')
    fireEvent.click(screen.getByRole('button', { name: '이 사람 글 숨기기' }))
    expect(onToggleNickname).toHaveBeenLastCalledWith('0.1')
  })

  it('막혀야 함: 숨긴 사람의 새 메시지는 읽지 않고, 내 메시지는 같은 닉네임이어도 접지 않으며 숨기기 버튼도 없다', () => {
    renderList([anon('mine', '0.0', t(3000), { sender_id: 'me' }), anon('y', '0.1', t(4000)), anon('x', '0.0', t(5000))],
      { hiddenNicknames: new Set(['0.0']), onToggleNickname: vi.fn() })
    expect(live()).toHaveTextContent('y 내용')
    expect(screen.getByText('mine 내용')).toBeVisible()
    expect(screen.getAllByRole('button', { name: /숨기기|숨김 풀기/, hidden: true })).toHaveLength(2)
  })

  it('엣지: 닉네임 코드가 없는 옛 메시지는 저장된 이름으로, 시스템 문구·실명 메시지는 그대로', () => {
    renderList([anon('old', '', t(-3000), { nickname_code: null }), anon('sys', '', t(-2000), { nickname: null, nickname_code: null, content: '[SYSTEM] 누가 나감' }), msg('real', 'friend', t(-1000), { nickname: '저장된 이름' })],
      { hiddenNicknames: new Set(['저장된 이름']), onToggleNickname: vi.fn() })
    expect(screen.getByText('old 내용')).not.toBeVisible()
    expect(screen.getByText('누가 나감')).toBeVisible()
    expect(screen.getByText('real 내용')).toBeVisible()
  })
})
