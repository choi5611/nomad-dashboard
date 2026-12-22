import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import ChatTabSwitcher from './ChatTabSwitcher'

const none = { city: 0, friends: 0, open: 0 }

describe('ChatTabSwitcher 선택 상태 (A11Y-09)', () => {
  it('보고 있는 탭만 aria-pressed=true — 색으로만 보이던 선택을 보조기기도 안다', () => {
    const { rerender } = render(<ChatTabSwitcher activeTab="friends" unreadCounts={none} onTabChange={vi.fn()} />)
    const pressed = () => screen.getAllByRole('button').filter((b) => b.getAttribute('aria-pressed') === 'true')
    expect(pressed().map((b) => b.textContent)).toEqual(['FRIENDS'])

    rerender(<ChatTabSwitcher activeTab="open" unreadCounts={none} onTabChange={vi.fn()} />)
    expect(pressed().map((b) => b.textContent)).toEqual(['OPEN'])
  })

  it('누르면 그 탭으로 바꿔 달라고 알린다', () => {
    const onTabChange = vi.fn()
    render(<ChatTabSwitcher activeTab="city" unreadCounts={none} onTabChange={onTabChange} />)
    fireEvent.click(screen.getByRole('button', { name: /OPEN/ }))
    expect(onTabChange).toHaveBeenCalledWith('open')
  })
})
