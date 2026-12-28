import { render, screen, fireEvent, act } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import MessageInput from './MessageInput'

const chat = { type: 'dm' as const, id: 'f1', name: 'F' }

describe('MessageInput BUG-01: 보내기가 실패해도 쓰던 글이 사라지지 않음 (1:1·그룹·라운지)', () => {
  function setup() {
    let done!: (ok: boolean) => void
    const onSend = vi.fn(() => new Promise<boolean>((r) => { done = r }))
    render(<MessageInput chat={chat} anonNickname="" onSend={onSend} />)
    const input = screen.getByRole('textbox') as HTMLInputElement
    const type = (v: string) => fireEvent.change(input, { target: { value: v } })
    const submit = () => fireEvent.submit(input.closest('form')!)
    return { onSend, input, type, submit, done: (ok: boolean) => act(async () => done(ok)) }
  }

  it('보내는 동안은 바로 비우고(앞뒤 공백은 빼고 보냄), 실패하면 되돌린다', async () => {
    const s = setup()
    s.type('  긴 메시지 ')
    s.submit()
    expect(s.onSend).toHaveBeenCalledWith('긴 메시지')
    expect(s.input.value).toBe('')
    await s.done(false)
    expect(s.input.value).toBe('긴 메시지')
  })

  it('성공하면 빈 칸 그대로', async () => {
    const s = setup()
    s.type('안녕')
    s.submit()
    await s.done(true)
    expect(s.input.value).toBe('')
  })

  it('엣지: 기다리는 사이 새로 쓰기 시작했으면 실패해도 새 글을 덮지 않는다', async () => {
    const s = setup()
    s.type('첫 글')
    s.submit()
    s.type('다음 글')
    await s.done(false)
    expect(s.input.value).toBe('다음 글')
  })
})

describe('MessageInput 라운지 안내 문구 (D-01)', () => {
  it('내 닉네임을 받으면 "○○(으)로 메시지 보내기", 받기 전에는 보통 안내', () => {
    const lounge = { type: 'open' as const, id: 'l1', name: 'L' }
    const { rerender } = render(<MessageInput chat={lounge} anonNickname="" onSend={vi.fn()} />)
    expect(screen.getByPlaceholderText('메시지를 입력하세요')).toBeInTheDocument()
    rerender(<MessageInput chat={lounge} anonNickname="고독한 항해사" onSend={vi.fn()} />)
    expect(screen.getByPlaceholderText('고독한 항해사(으)로 메시지 보내기…')).toBeInTheDocument()
  })
})

describe('MessageInput 여러 줄 (D-05)', () => {
  it('Shift+Enter로 줄을 바꾸고 Enter로 보냄, 빈 줄 여러 개는 하나로', () => {
    const onSend = vi.fn(async () => true)
    render(<MessageInput chat={chat} anonNickname="" onSend={onSend} />)
    const box = screen.getByRole('textbox', { name: '메시지' })
    fireEvent.change(box, { target: { value: '첫 줄\n\n\n\n둘째 줄' } })
    fireEvent.keyDown(box, { key: 'Enter', shiftKey: true })
    expect(onSend).not.toHaveBeenCalled()
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(onSend).toHaveBeenCalledWith('첫 줄\n\n둘째 줄')
  })
})

describe('MessageInput 글자 수 한도 (D-10)', () => {
  it('1:1·그룹·라운지는 DB 한도(2000)까지 쓸 수 있고, 1600자부터 글자 수를 보인다', () => {
    render(<MessageInput chat={chat} anonNickname="" onSend={vi.fn()} />)
    const input = screen.getByRole('textbox')
    expect(input).toHaveAttribute('maxLength', '2000')
    fireEvent.change(input, { target: { value: 'a'.repeat(1599) } })
    expect(screen.queryByText(/\/2000$/)).toBeNull()
    fireEvent.change(input, { target: { value: 'a'.repeat(1600) } })
    expect(screen.getByText('1600/2000')).toBeInTheDocument()
  })
})
