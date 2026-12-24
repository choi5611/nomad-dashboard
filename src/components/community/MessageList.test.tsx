import { render, screen, fireEvent } from '@testing-library/react'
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
    messages, isOwn, loading: false, isReconnecting: false, isThemeAmber: false, scrollRef: { current: null },
    showNewMessageAlert: false, onScroll: vi.fn(), onScrollToBottom: vi.fn(), sentinelRef: vi.fn(), isFetchingNextPage: false,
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
