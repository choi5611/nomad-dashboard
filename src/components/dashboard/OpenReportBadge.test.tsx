import { render, screen } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { useLocale } from '@/store/useLocale'
import OpenReportBadge from './OpenReportBadge'

const h = vi.hoisted(() => ({ reports: 0, cities: 0 }))
vi.mock('@/hooks/useModeration', () => ({ useOpenReportCount: () => h.reports }))
vi.mock('@/hooks/useCitySuggestions', () => ({ useOpenSuggestionCount: () => h.cities }))

beforeEach(() => {
  useLocale.setState({ locale: 'ko' })
  h.reports = 0
  h.cities = 0
})

describe('OpenReportBadge', () => {
  it('되면 안 됨: 처리할 일이 없으면 아무것도 안 그림', () => {
    const { container } = render(<OpenReportBadge />)
    expect(container).toBeEmptyDOMElement()
  })

  it('되어야 함: 신고와 도시 건의를 더한 수, 스크린리더엔 "처리할 일 N건"', () => {
    h.reports = 3
    h.cities = 2
    render(<OpenReportBadge />)
    expect(screen.getByText('5')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByText('처리할 일 5건')).toHaveClass('sr-only')
  })

  it('되어야 함: 한쪽만 세는 배지는 다른 쪽을 섞지 않고, 그쪽이 0이면 안 보임', () => {
    h.reports = 3
    const { container, rerender } = render(<OpenReportBadge of="reports" />)
    expect(screen.getByText('3')).toBeInTheDocument()
    rerender(<OpenReportBadge of="cities" />)
    expect(container).toBeEmptyDOMElement()
    h.reports = 0
    h.cities = 4
    rerender(<OpenReportBadge of="cities" />)
    expect(screen.getByText('4')).toBeInTheDocument()
    rerender(<OpenReportBadge of="reports" />)
    expect(container).toBeEmptyDOMElement()
  })

  it('엣지: 100건부터는 99+', () => {
    h.reports = 120
    render(<OpenReportBadge />)
    expect(screen.getByText('99+')).toBeInTheDocument()
    expect(screen.getByText('처리할 일 120건')).toBeInTheDocument()
  })
})
