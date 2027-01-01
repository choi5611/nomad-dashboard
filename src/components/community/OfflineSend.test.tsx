import { render, screen, act, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest'
import { useState, type ReactElement } from 'react'
import type { User } from '@supabase/supabase-js'
import MessageInput from './MessageInput'
import CityChat from './CityChat'
import CommentInput from './CommentInput'
import WritePostForm from './WritePostForm'

// UX-06: 오프라인이면 보내기(채팅·DM·방·라운지)·댓글·글 올리기 버튼을 잠그고, 쓰던 글은 그대로 둔다

const h = vi.hoisted(() => ({ inserts: [] as unknown[] }))

vi.mock('@/lib/supabase', () => ({
  supabase: {
    storage: { from: () => ({}) },
    from: () => ({
      insert: async (row: unknown) => {
        h.inserts.push(row)
        return { error: null }
      },
    }),
  },
}))
vi.mock('@/store/useAuth', () => {
  const state = { user: { id: 'me' }, fetchProfile: vi.fn() }
  const useAuth = (sel: (s: typeof state) => unknown) => sel(state)
  useAuth.getState = () => state
  return { useAuth }
})
vi.mock('@/store/useStore', () => {
  const state = { registerCity: async () => {}, selectedCity: { name: 'Seoul' }, openLoginModal: vi.fn() }
  return { useStore: (sel: (s: typeof state) => unknown) => sel(state) }
})
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => false }))
vi.mock('react-intersection-observer', () => ({ useInView: () => ({ ref: vi.fn(), inView: false }) }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

let online = true
const setOnline = (v: boolean) =>
  act(() => {
    online = v
    window.dispatchEvent(new Event(v ? 'online' : 'offline'))
  })

beforeAll(() => {
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => online })
  Element.prototype.scrollTo = vi.fn() // jsdom에 없음 (CityChat 새 메시지 따라 내리기)
})
beforeEach(() => {
  online = true
  h.inserts = []
})

const OFFLINE_SEND = '오프라인이라 보낼 수 없어요'

// 각 화면: 그리기, 입력칸, 보내기 버튼, 보냈는지
type Case = {
  name: string
  ui: () => { el: ReactElement; sent: () => unknown[] }
  input: () => HTMLElement
  button: () => HTMLElement
  title: string
}

function messageInputCase(type: 'dm' | 'group' | 'open'): Case {
  return {
    name: `MessageInput (${type})`,
    ui: () => {
      const onSend = vi.fn()
      return { el: <MessageInput chat={{ type, id: 'c1', name: '방' }} anonNickname="여우" onSend={onSend} />, sent: () => onSend.mock.calls }
    },
    input: () => screen.getByRole('textbox'),
    button: () => screen.getByRole('button', { name: '메시지 전송' }),
    title: OFFLINE_SEND,
  }
}

const cases: Case[] = [
  messageInputCase('dm'),
  messageInputCase('group'),
  messageInputCase('open'),
  {
    name: 'CityChat',
    ui: () => {
      const onSendMessage = vi.fn()
      return {
        el: (
          <CityChat cityName="Seoul" messages={[]} onlineCount={1} channel={1} channels={[{ n: 1, count: 1, full: false }]} onSwitchChannel={vi.fn()} isReconnecting={false} userId="me" onSendMessage={onSendMessage}
            onProfileClick={vi.fn()} disabled={false} loading={false} loadError={false} onReload={vi.fn()} hasNextPage={false} isFetchingNextPage={false} loadOlderFailed={false}
            onFetchNextPage={vi.fn()} onDeleteMessage={vi.fn()} />
        ),
        sent: () => onSendMessage.mock.calls,
      }
    },
    input: () => screen.getByLabelText('메시지'),
    button: () => screen.getByRole('button', { name: '메시지 전송' }),
    title: OFFLINE_SEND,
  },
  {
    name: 'CommentInput',
    ui: () => {
      const onSubmit = vi.fn((e: React.FormEvent) => e.preventDefault())
      // 입력값은 부모(CommentSection)가 갖고 있으므로 여기서 상태를 흉내 냄
      function Host() {
        const [content, setContent] = useState('')
        return (
          <CommentInput content={content} setContent={setContent} submitting={false} replyTo={null} onSubmit={onSubmit}
            onCancelReply={vi.fn()} inputRef={{ current: null }} user={{ id: 'me' } as User} />
        )
      }
      return { el: <Host />, sent: () => onSubmit.mock.calls }
    },
    input: () => screen.getByRole('textbox'),
    button: () => screen.getByRole('button', { name: '댓글 등록' }),
    title: OFFLINE_SEND,
  },
  {
    name: 'WritePostForm',
    ui: () => ({ el: <WritePostForm onClose={vi.fn()} onPostCreate={vi.fn()} />, sent: () => h.inserts }),
    input: () => screen.getByRole('textbox'),
    button: () => screen.getByRole('button', { name: /게시물 올리기/ }),
    title: '오프라인이라 올릴 수 없어요',
  },
]

describe.each(cases)('$name 오프라인 보내기 잠금 (UX-06)', (c) => {
  it('온라인이면 보낼 수 있고 버튼에 오프라인 안내가 없다', async () => {
    const { el, sent } = c.ui()
    render(el)
    const user = userEvent.setup()
    await user.type(c.input(), '안녕')
    expect(c.button()).toBeEnabled()
    expect(c.button()).not.toHaveAttribute('title')
    await user.click(c.button())
    await vi.waitFor(() => expect(sent()).toHaveLength(1))
  })

  it('막혀야 함: 오프라인이면 버튼이 잠기고 이유(title)를 알리며, 눌러도·Enter로도 보내지 않고 쓰던 글은 그대로', async () => {
    const { el, sent } = c.ui()
    render(el)
    const user = userEvent.setup()
    await user.type(c.input(), '안녕')
    setOnline(false)

    expect(c.button()).toBeDisabled()
    expect(c.button()).toHaveAttribute('title', c.title)
    await user.click(c.button())
    if (c.input().tagName === 'INPUT') await user.type(c.input(), '{Enter}')
    expect(sent()).toHaveLength(0)
    // 입력 자체는 막지 않음
    expect(c.input()).toBeEnabled()
    expect(c.input()).toHaveValue('안녕')
  })

  it('엣지: 오프라인→온라인이 되면 바로 풀려 쓰던 글을 보낼 수 있다', async () => {
    const { el, sent } = c.ui()
    render(el)
    const user = userEvent.setup()
    setOnline(false)
    await user.type(c.input(), '안녕')
    expect(c.button()).toBeDisabled()

    setOnline(true)
    expect(c.button()).toBeEnabled()
    expect(c.button()).not.toHaveAttribute('title')
    await user.click(c.button())
    await vi.waitFor(() => expect(sent()).toHaveLength(1))
  })
})

describe('엣지: 오프라인 중 폼 제출(버튼을 거치지 않음)도 보내지 않고 글을 지우지 않는다', () => {
  it.each([cases[0], cases[3]])('$name', (c) => {
    const { el, sent } = c.ui()
    render(el)
    fireEvent.change(c.input(), { target: { value: '안녕' } })
    setOnline(false)
    fireEvent.submit(c.input().closest('form')!)
    expect(sent()).toHaveLength(0)
    expect(c.input()).toHaveValue('안녕')
  })
})
