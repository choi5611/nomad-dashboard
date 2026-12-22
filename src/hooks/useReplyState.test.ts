import { renderHook, act } from '@testing-library/react'
import { describe, it, expect, vi, afterEach } from 'vitest'
import type { Comment } from '@/types/comment'
import { useReplyState } from './useReplyState'

const comment = (username: string | null): Comment => ({
  id: 'c1', content: '댓글', created_at: '2026-12-22T00:00:00Z', parent_id: null, author: { id: 'a', username, avatar_url: null },
})

afterEach(() => {
  vi.useRealTimers()
  document.body.innerHTML = ''
})

// 댓글을 열 때는 포커스하지 않고(BUG-30) 답글을 누를 때만 입력창으로
describe('useReplyState', () => {
  it('되어야 함: 답글을 누르면 "@이름 "을 넣고 입력창에 포커스, 커서는 끝에', () => {
    vi.useFakeTimers()
    const input = document.body.appendChild(document.createElement('input'))
    const setContent = vi.fn((v: string) => { input.value = v })
    const { result } = renderHook(() => useReplyState())
    result.current.inputRef.current = input

    act(() => result.current.handleReplyClick(comment('minho'), setContent))
    act(() => vi.runAllTimers())

    expect(setContent).toHaveBeenCalledWith('@minho ')
    expect(result.current.replyTo?.id).toBe('c1')
    expect(document.activeElement).toBe(input)
    expect(input.selectionStart).toBe('@minho '.length)
  })

  it('엣지: 이름이 없는 사람에게 답글이면 "@사용자 ", 취소하면 답글 대상이 비워진다', () => {
    const { result } = renderHook(() => useReplyState())
    const setContent = vi.fn()
    act(() => result.current.handleReplyClick(comment(null), setContent))
    expect(setContent).toHaveBeenCalledWith('@사용자 ')

    act(() => result.current.clearReply())
    expect(result.current.replyTo).toBeNull()
  })
})
