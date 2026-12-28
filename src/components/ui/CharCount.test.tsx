import { render, screen } from '@testing-library/react'
import { describe, it, expect } from 'vitest'
import CharCount from './CharCount'

describe('CharCount', () => {
  it('한도의 80% 전에는 안 보이고, 80%부터 "글자 수/한도"', () => {
    const { container, rerender } = render(<CharCount value={'가'.repeat(79)} max={100} />)
    expect(container).toBeEmptyDOMElement()
    rerender(<CharCount value={'가'.repeat(80)} max={100} />)
    expect(screen.getByText('80/100')).toHaveClass('text-white/50')
  })

  it('엣지: 한도에 닿으면 빨갛게 (입력칸이 더 못 쓰게 막은 상태)', () => {
    render(<CharCount value={'a'.repeat(100)} max={100} />)
    expect(screen.getByText('100/100')).toHaveClass('text-red-400')
  })
})
