import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect } from 'vitest'
import MessageText from './MessageText'

describe('MessageText (말풍선 글, D-05)', () => {
  it('줄바꿈을 그대로 보이고, 짧으면 접지 않음', () => {
    render(<MessageText text={'첫 줄\n둘째 줄'} />)
    const text = screen.getByText(/첫 줄/)
    expect(text.textContent).toBe('첫 줄\n둘째 줄')
    expect(text).toHaveClass('whitespace-pre-wrap')
    expect(text).not.toHaveClass('line-clamp-[10]')
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('막혀야 함: 10줄이 넘으면 접고 "더 보기"로 펼치고 "접기"로 다시 접음', () => {
    render(<MessageText text={Array.from({ length: 11 }, (_, i) => `줄${i}`).join('\n')} />)
    const text = screen.getByText(/줄0/)
    expect(text).toHaveClass('line-clamp-[10]')
    fireEvent.click(screen.getByRole('button', { name: '더 보기' }))
    expect(text).not.toHaveClass('line-clamp-[10]')
    expect(screen.getByRole('button', { name: '접기' })).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(screen.getByRole('button', { name: '접기' }))
    expect(text).toHaveClass('line-clamp-[10]')
  })

  it('엣지: 줄바꿈이 없어도 600자가 넘으면 접고, 정확히 10줄·600자는 그대로', () => {
    const { unmount } = render(<MessageText text={'가'.repeat(601)} />)
    expect(screen.getByRole('button', { name: '더 보기' })).toBeInTheDocument()
    unmount()
    render(<MessageText text={'가'.repeat(600)} />)
    render(<MessageText text={Array.from({ length: 10 }, () => 'x').join('\n')} />)
    expect(screen.queryByRole('button')).toBeNull()
  })
})
