import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi } from 'vitest'
import type { Friend } from '@/types/friend'
import FriendItem from './FriendItem'

const bob = { id: 'bob', friendship_id: 'f1', username: 'bob', avatar_url: null, status: 'accepted', isRequester: true } as Friend

describe('FriendItem 그룹 만들기 고르기 (A11Y-02)', () => {
  it('고르는 중에는 이름이 붙은 체크 상자 — Space로 고르고 aria-checked로 상태를 알린다', async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    const { rerender } = render(<FriendItem friend={bob} isSelectionMode isSelected={false} onSelect={onSelect} onChat={vi.fn()} />)
    const box = screen.getByRole('checkbox', { name: 'bob' })
    expect(box).toHaveAttribute('aria-checked', 'false')

    box.focus()
    await user.keyboard(' ')
    expect(onSelect).toHaveBeenCalledTimes(1)

    rerender(<FriendItem friend={bob} isSelectionMode isSelected onSelect={onSelect} onChat={vi.fn()} />)
    expect(screen.getByRole('checkbox', { name: 'bob' })).toHaveAttribute('aria-checked', 'true')
  })

  it('엣지: 고르는 중에 메시지 버튼을 눌러도 고르기가 바뀌지 않는다', async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    const onChat = vi.fn()
    render(<FriendItem friend={bob} isSelectionMode onSelect={onSelect} onChat={onChat} />)
    await user.click(screen.getByRole('button', { name: '메시지 보내기' }))
    expect(onChat).toHaveBeenCalledTimes(1)
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('막혀야 함: 고르는 중이 아니면 체크 상자가 없고 줄을 눌러도 아무 일 없다', async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    render(<FriendItem friend={bob} onSelect={onSelect} onChat={vi.fn()} onDelete={vi.fn()} />)
    expect(screen.queryByRole('checkbox')).toBeNull()
    await user.click(screen.getByText('bob'))
    expect(onSelect).not.toHaveBeenCalled()
  })
})

describe('FriendItem 줄을 누르면 대화', () => {
  it('이름(줄 전체를 덮는 버튼)을 누르면 대화가 열리고, 친구 삭제는 대화를 열지 않는다', async () => {
    const user = userEvent.setup()
    const onChat = vi.fn()
    const onDelete = vi.fn()
    render(<FriendItem friend={bob} onChat={onChat} onDelete={onDelete} />)
    await user.click(screen.getByRole('button', { name: 'bob' }))
    expect(onChat).toHaveBeenCalledTimes(1)
    await user.click(screen.getByRole('button', { name: '친구 삭제' }))
    expect(onDelete).toHaveBeenCalledTimes(1)
    expect(onChat).toHaveBeenCalledTimes(1)
  })

  it('엣지: 대화를 열 수 없는 줄(보낸·받은 요청)의 이름은 버튼이 아니다', () => {
    render(<FriendItem friend={bob} isSent />)
    expect(screen.queryByRole('button', { name: 'bob' })).toBeNull()
  })
})
