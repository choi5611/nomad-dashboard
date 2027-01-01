import { renderHook, act } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { useScrollBehavior } from './useScrollBehavior'

// 위 끝 센티널이 보이는지는 테스트가 정한다
const h = vi.hoisted(() => ({ inView: false }))
vi.mock('react-intersection-observer', () => ({ useInView: () => ({ ref: vi.fn(), inView: h.inView }) }))

type Msg = { id: string; clientKey?: string; author: string }
const msg = (id: string, author = 'other', clientKey?: string): Msg => ({ id, author, clientKey })

// jsdom은 레이아웃이 없어 스크롤 상자를 흉내 낸다 (높이 1000, 보이는 높이 400)
function fakeBox() {
  return { scrollHeight: 1000, clientHeight: 400, scrollTop: 600, scrollTo: vi.fn() }
}

interface Props {
  messages: Msg[]
  loading?: boolean
  hasNextPage?: boolean
  isFetchingNextPage?: boolean
  loadOlderFailed?: boolean
}

function setup(initial: Props) {
  const box = fakeBox()
  const fetchNextPage = vi.fn()
  const hook = renderHook(
    (p: Props) => {
      const r = useScrollBehavior({
        messages: p.messages,
        isOwn: (m) => m.author === 'me',
        loading: p.loading ?? false,
        hasNextPage: p.hasNextPage ?? false,
        isFetchingNextPage: p.isFetchingNextPage ?? false,
        loadOlderFailed: p.loadOlderFailed ?? false,
        fetchNextPage,
      })
      ;(r.scrollRef as { current: unknown }).current = box
      return r
    },
    { initialProps: { ...initial, loading: true } as Props },
  )
  hook.rerender(initial)
  return { ...hook, box, fetchNextPage }
}

// 사용자가 스크롤해서 바닥에서 떨어지거나 바닥으로 돌아옴
function scrollTo(hook: ReturnType<typeof setup>, top: number) {
  hook.box.scrollTop = top
  act(() => hook.result.current.handleScroll())
}

describe('useScrollBehavior 새 메시지 (CH-02)', () => {
  beforeEach(() => {
    h.inView = false
  })

  it('처음 불러오면 애니메이션 없이 맨 아래 (불러오는 중엔 아무것도 안 함)', () => {
    const t = setup({ messages: [msg('a'), msg('b')] })
    expect(t.box.scrollTop).toBe(1000)
    expect(t.box.scrollTo).not.toHaveBeenCalled()
  })

  it('바닥에 있을 때 남의 새 메시지가 오면 따라 내려가고 알림은 없다', () => {
    const t = setup({ messages: [msg('a')] })
    t.rerender({ messages: [msg('a'), msg('b')] })
    expect(t.box.scrollTo).toHaveBeenCalledWith({ top: 1000, behavior: 'smooth' })
    expect(t.result.current.showNewMessageAlert).toBe(false)
  })

  it('올려 보는 중 남의 새 메시지는 위치를 그대로 두고 알림, 알림을 누르면 내려가고 꺼진다', () => {
    const t = setup({ messages: [msg('a')] })
    scrollTo(t, 100)
    t.rerender({ messages: [msg('a'), msg('b')] })
    expect(t.box.scrollTo).not.toHaveBeenCalled()
    expect(t.result.current.showNewMessageAlert).toBe(true)

    act(() => t.result.current.scrollToBottom())
    expect(t.box.scrollTo).toHaveBeenCalledWith({ top: 1000, behavior: 'smooth' })
    expect(t.result.current.showNewMessageAlert).toBe(false)
  })

  it('올려 보는 중이라도 내 메시지면 내려가고 알림은 없다', () => {
    const t = setup({ messages: [msg('a')] })
    scrollTo(t, 100)
    t.rerender({ messages: [msg('a'), msg('mine', 'me')] })
    expect(t.box.scrollTo).toHaveBeenCalledTimes(1)
    expect(t.result.current.showNewMessageAlert).toBe(false)
  })

  it('엣지: 올려 보다가 직접 바닥으로 내려가면 알림이 꺼진다', () => {
    const t = setup({ messages: [msg('a')] })
    scrollTo(t, 100)
    t.rerender({ messages: [msg('a'), msg('b')] })
    scrollTo(t, 600)
    expect(t.result.current.showNewMessageAlert).toBe(false)
  })

  it('막혀야 함: 바닥에서 이미 본 메시지는 나중에 올려 봐도 알림을 띄우지 않는다', () => {
    const t = setup({ messages: [msg('a')] })
    t.rerender({ messages: [msg('a'), msg('b')] })
    scrollTo(t, 100)
    expect(t.result.current.showNewMessageAlert).toBe(false)
  })

  it('막혀야 함: 보내는 중이던 메시지가 실제 id로 바뀌는 건 새 메시지가 아니다 (다시 내리지 않음)', () => {
    const t = setup({ messages: [msg('a'), msg('tmp-1', 'other', 'tmp-1')] })
    scrollTo(t, 100)
    t.rerender({ messages: [msg('a'), msg('real-1', 'other', 'tmp-1')] })
    expect(t.box.scrollTo).not.toHaveBeenCalled()
    expect(t.result.current.showNewMessageAlert).toBe(false)
  })

  it('엣지: 위에 옛 메시지가 붙는 건 새 메시지가 아니다', () => {
    const t = setup({ messages: [msg('b')] })
    scrollTo(t, 100)
    t.rerender({ messages: [msg('a'), msg('b')] })
    expect(t.box.scrollTo).not.toHaveBeenCalled()
    expect(t.result.current.showNewMessageAlert).toBe(false)
  })
})

describe('useScrollBehavior 옛 메시지 불러오기 (CH-02)', () => {
  beforeEach(() => {
    h.inView = false
  })

  it('위 끝이 보이면 한 번 불러오고, 끝나면 위에 붙은 만큼 내려 보던 메시지를 제자리에', () => {
    h.inView = true
    const t = setup({ messages: [msg('b')], hasNextPage: true })
    expect(t.fetchNextPage).toHaveBeenCalledTimes(1)
    t.box.scrollTop = 20 // 불러오는 사이 조금 움직였어도 저장한 시점 기준

    t.rerender({ messages: [msg('b')], hasNextPage: true, isFetchingNextPage: true })
    expect(t.fetchNextPage).toHaveBeenCalledTimes(1)

    const savedTop = 1000 // 처음 맨 아래로 내린 뒤 불러오기 시작 (불러오는 중엔 부르지 않음)
    t.box.scrollHeight = 1600
    h.inView = false
    t.rerender({ messages: [msg('a'), msg('b')], hasNextPage: true, isFetchingNextPage: false })
    expect(t.box.scrollTop).toBe(savedTop + 600)
  })

  it('엣지: 불러오는 사이 아래에 새 메시지가 붙어도 위에 붙은 만큼만 내린다 (맨 위 메시지 기준)', () => {
    h.inView = true
    const anchor = { offsetTop: 16, isConnected: true }
    const t = setup({ messages: [msg('b')], hasNextPage: false })
    act(() => t.result.current.sentinelRef({ nextElementSibling: anchor } as unknown as Element))
    t.rerender({ messages: [msg('b')], hasNextPage: true })
    expect(t.fetchNextPage).toHaveBeenCalledTimes(1)
    t.rerender({ messages: [msg('b')], hasNextPage: true, isFetchingNextPage: true })

    anchor.offsetTop = 16 + 600 // 위에 옛 메시지 600px
    t.box.scrollHeight = 1000 + 600 + 200 // 아래에 새 메시지 200px
    h.inView = false
    t.rerender({ messages: [msg('a'), msg('b'), msg('c')], hasNextPage: true, isFetchingNextPage: false })
    expect(t.box.scrollTop).toBe(1000 + 600)
  })

  it('막혀야 함: 더 불러올 게 없거나 이미 불러오는 중이면 부르지 않는다', () => {
    h.inView = true
    expect(setup({ messages: [msg('a')], hasNextPage: false }).fetchNextPage).not.toHaveBeenCalled()
    expect(setup({ messages: [msg('a')], hasNextPage: true, isFetchingNextPage: true }).fetchNextPage).not.toHaveBeenCalled()
  })

  it('엣지: 불러온 게 없으면(높이 그대로) 위치를 건드리지 않는다', () => {
    h.inView = true
    const t = setup({ messages: [msg('b')], hasNextPage: true })
    t.rerender({ messages: [msg('b')], hasNextPage: true, isFetchingNextPage: true })
    t.box.scrollTop = 30
    h.inView = false
    t.rerender({ messages: [msg('b')], hasNextPage: false, isFetchingNextPage: false })
    expect(t.box.scrollTop).toBe(30)
  })
})

describe('useScrollBehavior 옛 메시지를 못 받았을 때', () => {
  beforeEach(() => {
    h.inView = true
  })
  const page = { messages: [msg('a')], hasNextPage: true }

  it('막혀야 함: 실패하면 위 끝이 계속 보여도 저절로 다시 받지 않는다 (예전엔 쉬지 않고 이어짐)', () => {
    const t = setup(page)
    expect(t.fetchNextPage).toHaveBeenCalledTimes(1)
    for (let i = 0; i < 5; i++) {
      t.rerender({ ...page, isFetchingNextPage: true, loadOlderFailed: i > 0 })
      t.rerender({ ...page, loadOlderFailed: true })
    }
    expect(t.fetchNextPage).toHaveBeenCalledTimes(1)
  })

  it('누르면 다시 받고, 성공하면 다음 쪽부터 다시 저절로 받는다', () => {
    const t = setup(page)
    t.rerender({ ...page, loadOlderFailed: true })
    act(() => t.result.current.loadOlder())
    expect(t.fetchNextPage).toHaveBeenCalledTimes(2)
    t.rerender({ ...page, isFetchingNextPage: true, loadOlderFailed: true })
    t.rerender({ ...page, messages: [msg('z'), msg('a')] })
    expect(t.fetchNextPage).toHaveBeenCalledTimes(3)
  })
})
