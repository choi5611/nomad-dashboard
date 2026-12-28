import { createElement, type ReactNode } from 'react'
import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { useAnonymousNickname } from './useAnonymousNickname'
import { useLocale } from '@/store/useLocale'
import ko from '@/i18n/ko'
import en from '@/i18n/en'

const h = vi.hoisted(() => ({
  rpc: vi.fn(),
  response: { data: '3.5' as string | null, error: null as unknown },
}))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (fn: string, args: unknown) => {
      h.rpc(fn, args)
      return Promise.resolve(h.response)
    },
  },
}))

let client: QueryClient
const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children)
const render = (chatId: string, type: string, user: string | undefined) =>
  renderHook(({ u }) => useAnonymousNickname(chatId, type, u), { wrapper, initialProps: { u: user } })

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  h.rpc.mockClear()
  h.response = { data: '3.5', error: null }
  useLocale.setState({ locale: 'ko', dict: ko })
})

describe('useAnonymousNickname (서버가 정한 라운지 닉네임, D-01)', () => {
  it('서버가 준 번호를 화면 언어 닉네임으로 (기기에 저장하지 않음)', async () => {
    const { result } = render('l1', 'open', 'A')
    await waitFor(() => expect(result.current).toBe('고독한 항해사'))
    expect(h.rpc).toHaveBeenCalledWith('my_lounge_nickname', { p_room_id: 'l1' })
    expect(localStorage.length).toBe(0)
  })

  it('영어 화면이면 같은 번호가 영어 닉네임', async () => {
    useLocale.setState({ locale: 'en', dict: en })
    const { result } = render('l1', 'open', 'A')
    await waitFor(() => expect(result.current).toBe('Solitary Navigator'))
  })

  it('막혀야 함: 그룹·1:1·로그아웃이면 서버에 묻지 않고 빈 글자', async () => {
    expect(render('g1', 'group', 'A').result.current).toBe('')
    expect(render('d1', 'dm', 'A').result.current).toBe('')
    expect(render('l1', 'open', undefined).result.current).toBe('')
    await new Promise((r) => setTimeout(r, 0))
    expect(h.rpc).not.toHaveBeenCalled()
  })

  it('계정을 바꾸면 그 계정의 닉네임을 다시 받고, 로그아웃하면 바로 비움', async () => {
    const { result, rerender } = render('l1', 'open', 'A')
    await waitFor(() => expect(result.current).toBe('고독한 항해사'))
    h.response = { data: '0.0.1', error: null }
    rerender({ u: 'B' })
    await waitFor(() => expect(result.current).toBe('용감한 노마드 2'))
    rerender({ u: undefined })
    expect(result.current).toBe('')
  })

  it('엣지: 멤버가 아니면(null)·오류면 빈 글자', async () => {
    h.response = { data: null, error: null }
    const a = render('l1', 'open', 'A')
    await waitFor(() => expect(h.rpc).toHaveBeenCalledTimes(1))
    expect(a.result.current).toBe('')
    h.response = { data: null, error: { message: 'boom' } }
    const b = render('l2', 'open', 'A')
    await waitFor(() => expect(h.rpc).toHaveBeenCalledTimes(2))
    expect(b.result.current).toBe('')
  })
})
