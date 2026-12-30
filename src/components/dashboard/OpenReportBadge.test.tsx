import { render, screen } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { useLocale } from '@/store/useLocale'
import OpenReportBadge from './OpenReportBadge'

const h = vi.hoisted(() => ({ n: 0 }))
vi.mock('@/hooks/useModeration', () => ({ useOpenReportCount: () => h.n }))

beforeEach(() => useLocale.setState({ locale: 'ko' }))

describe('OpenReportBadge', () => {
  it('되면 안 됨: 열린 신고가 없으면 아무것도 안 그림', () => {
    h.n = 0
    const { container } = render(<OpenReportBadge />)
    expect(container).toBeEmptyDOMElement()
  })

  it('되어야 함: 숫자는 눈으로, 스크린리더엔 "열린 신고 N건"', () => {
    h.n = 3
    render(<OpenReportBadge />)
    expect(screen.getByText('3')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByText('열린 신고 3건')).toHaveClass('sr-only')
  })

  it('엣지: 100건부터는 99+', () => {
    h.n = 120
    render(<OpenReportBadge />)
    expect(screen.getByText('99+')).toBeInTheDocument()
    expect(screen.getByText('열린 신고 120건')).toBeInTheDocument()
  })
})
