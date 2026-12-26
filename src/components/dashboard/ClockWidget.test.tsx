import { Profiler } from 'react'
import { render, screen, act } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import ClockWidget from './ClockWidget'

// 2026-12-22 15:05 UTC
const NOW = new Date('2026-12-22T15:05:00Z')

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
})
afterEach(() => {
  vi.useRealTimers()
})

const shows = (time: string, dateLine: string) => {
  expect(screen.getByText(time)).toBeInTheDocument()
  expect(screen.getByText(dateLine)).toBeInTheDocument()
}

describe('ClockWidget', () => {
  it('도시 시간대의 시:분(24시간, 두 자리)과 yyyy-MM-dd, 도시 이름을 보여 준다', () => {
    render(<ClockWidget timezone="Asia/Seoul" />)
    shows('00:05', '2026-12-23 (Seoul)')
  })

  it('날짜가 하루 이른 시간대와 30분 단위 시간대도 맞게 보여 준다', () => {
    const { unmount } = render(<ClockWidget timezone="America/Los_Angeles" />)
    shows('07:05', '2026-12-22 (Los Angeles)') // 시간대 이름의 밑줄은 띄어쓰기로 (BUG-13)
    unmount()

    render(<ClockWidget timezone="Asia/Kolkata" />)
    shows('20:35', '2026-12-22 (Kolkata)')
  })

  it('자정은 24:00이 아니라 00:00', () => {
    vi.setSystemTime(new Date('2026-12-22T15:00:30Z'))
    render(<ClockWidget timezone="Asia/Seoul" />)
    shows('00:00', '2026-12-23 (Seoul)')
  })

  it('시간대가 UTC인 도시는 (undefined)가 아니라 (UTC)', () => {
    render(<ClockWidget timezone="UTC" />)
    shows('15:05', '2026-12-22 (UTC)')
    expect(screen.queryByText(/undefined/)).not.toBeInTheDocument()
  })

  it('세 단계 시간대는 나라가 아니라 도시 이름', () => {
    render(<ClockWidget timezone="America/Argentina/Buenos_Aires" />)
    shows('12:05', '2026-12-22 (Buenos Aires)')
  })

  it('잘못된 시간대나 빈 값이 와도 앱이 죽지 않고 UTC로 보여 준다', () => {
    const { unmount } = render(<ClockWidget timezone="Not/AZone" />)
    shows('15:05', '2026-12-22 (UTC)')
    unmount()

    render(<ClockWidget timezone="" />)
    shows('15:05', '2026-12-22 (UTC)')
  })

  it('1분이 지나면 시각이 바뀐다', () => {
    render(<ClockWidget timezone="Asia/Seoul" />)
    act(() => vi.advanceTimersByTime(60_000))
    shows('00:06', '2026-12-23 (Seoul)')
  })

  it('분 경계 사이에는 다시 그리지 않고, 분 경계에서 한 번만 다시 그린다', () => {
    const onRender = vi.fn()
    render(
      <Profiler id="clock" onRender={onRender}>
        <ClockWidget timezone="Asia/Seoul" />
      </Profiler>,
    )
    onRender.mockClear()

    act(() => vi.advanceTimersByTime(59_999))
    expect(onRender).not.toHaveBeenCalled()
    shows('00:05', '2026-12-23 (Seoul)')

    act(() => vi.advanceTimersByTime(1))
    expect(onRender).toHaveBeenCalledTimes(1)
    shows('00:06', '2026-12-23 (Seoul)')
  })

  it('분 중간(30.5초)에 열어도 다음 분 경계에 바로 바뀐다', () => {
    vi.setSystemTime(new Date('2026-12-22T15:05:30.500Z'))
    render(<ClockWidget timezone="Asia/Seoul" />)

    act(() => vi.advanceTimersByTime(29_499))
    shows('00:05', '2026-12-23 (Seoul)')
    act(() => vi.advanceTimersByTime(1))
    shows('00:06', '2026-12-23 (Seoul)')
  })

  it('날짜가 바뀌는 자정 경계에서 날짜도 함께 바뀐다', () => {
    vi.setSystemTime(new Date('2026-12-22T14:59:59Z'))
    render(<ClockWidget timezone="Asia/Seoul" />)
    shows('23:59', '2026-12-22 (Seoul)')

    act(() => vi.advanceTimersByTime(1000))
    shows('00:00', '2026-12-23 (Seoul)')
  })

  it('사라지면 타이머를 남기지 않는다', () => {
    const { unmount } = render(<ClockWidget timezone="Asia/Seoul" />)
    unmount()
    expect(vi.getTimerCount()).toBe(0)
  })
})
