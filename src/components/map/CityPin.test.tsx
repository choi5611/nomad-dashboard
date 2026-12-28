import { describe, it, expect, vi } from 'vitest'
import { createRef } from 'react'
import { render, screen, fireEvent } from '@testing-library/react'
import CityPin from './CityPin'

describe('CityPin', () => {
  it('도시 이름이 단추 이름이고, 누르면 고르되 지도 클릭으로 번지지 않는다 (바탕 지명 찾기가 같이 돌지 않게)', () => {
    const onSelect = vi.fn()
    const onMapClick = vi.fn()
    render(<div onClick={onMapClick}><CityPin label="서울" onSelect={onSelect} /></div>)
    fireEvent.click(screen.getByRole('button', { name: '서울' }))
    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(onMapClick).not.toHaveBeenCalled()
  })

  it('키보드로도 고를 수 있다 (button이라 Tab·Enter)', () => {
    render(<CityPin label="서울" onSelect={() => {}} />)
    expect(screen.getByRole('button', { name: '서울' })).toHaveAttribute('type', 'button')
  })

  it('활동이 없으면 빨간 핀·빛 없음, 있으면 하늘색과 빛, 5보다 많으면 🔥 (경계 5는 아님)', () => {
    const { container, rerender } = render(<CityPin label="서울" onSelect={() => {}} />)
    const glow = () => container.querySelector('.animate-pulse, [class*="motion-safe:animate-pulse"]')
    expect(container.querySelector('svg')).toHaveClass('text-red-500')
    expect(glow()).toBeNull()

    rerender(<CityPin label="서울" activityCount={5} onSelect={() => {}} />)
    expect(container.querySelector('svg')).toHaveClass('text-cyan-300')
    expect(glow()).not.toBeNull()
    expect(screen.queryByText('🔥')).toBeNull()

    rerender(<CityPin label="서울" activityCount={6} onSelect={() => {}} />)
    expect(screen.getByText('🔥')).toHaveAttribute('aria-hidden', 'true') // 단추 이름은 '서울' 그대로
    expect(screen.getByRole('button', { name: '서울' })).toBeInTheDocument()
  })

  it('동작 줄이기: 빛의 깜빡임은 motion-safe에서만 (CSS가 꺼 줌)', () => {
    const { container } = render(<CityPin label="서울" activityCount={1} onSelect={() => {}} />)
    expect(container.querySelector('[class*="animate-pulse"]')?.className).toMatch(/(^|\s)motion-safe:animate-pulse(\s|$)/)
  })

  it('이름표 상자(글자 부분)를 ref로 넘긴다 (WorldMap이 겹침을 봄)', () => {
    const ref = createRef<HTMLSpanElement>()
    render(<CityPin label="서울" onSelect={() => {}} pillRef={ref} />)
    expect(ref.current).toHaveAttribute('data-label', '서울')
    expect(ref.current).toHaveTextContent('서울')
  })

  it('small이면 이름표 글자·아이콘이 작고, 기본은 보통 크기 (UX-21 발견 도시)', () => {
    const { container, rerender } = render(<CityPin label="우붓" onSelect={() => {}} />)
    expect(container.querySelector('[data-label]')).toHaveClass('text-xs')
    expect(container.querySelector('svg')).toHaveClass('w-3.5')
    rerender(<CityPin label="우붓" small onSelect={() => {}} />)
    expect(container.querySelector('[data-label]')).toHaveClass('text-[11px]')
    expect(container.querySelector('svg')).toHaveClass('w-2.5')
  })
})
