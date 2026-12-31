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
