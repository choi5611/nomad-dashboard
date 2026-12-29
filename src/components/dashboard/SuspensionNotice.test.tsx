import { render, screen } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import SuspensionNotice from './SuspensionNotice'

const h = vi.hoisted(() => ({ data: null as null | { reason: string; ends_at: string | null } }))
vi.mock('@/hooks/useModeration', () => ({ useMySuspension: () => ({ data: h.data }) }))

beforeEach(() => {
  h.data = null
})

describe('SuspensionNotice', () => {
  it('되면 안 됨: 정지가 아니면 아무것도 없다', () => {
    const { container } = render(<SuspensionNotice />)
    expect(container).toBeEmptyDOMElement()
  })

  it('되어야 함: 기간 정지면 사유(화면 언어)·끝나는 날·이의 메일', () => {
    h.data = { reason: 'spam', ends_at: '2027-01-06T03:00:00Z' }
    render(<SuspensionNotice />)
    expect(screen.getByRole('status')).toHaveTextContent('이용 정지 중')
    expect(screen.getByText('사유: 스팸·광고')).toBeInTheDocument()
    expect(screen.getByText(/2027.*까지 글·댓글·메시지/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '157350@naver.com' })).toHaveAttribute('href', 'mailto:157350@naver.com')
  })

  it('엣지: 영구 정지(끝나는 때 없음)면 "운영자가 풀 때까지"', () => {
    h.data = { reason: 'hate', ends_at: null }
    render(<SuspensionNotice />)
    expect(screen.getByText(/^운영자가 풀 때까지/)).toBeInTheDocument()
    expect(screen.getByText('사유: 혐오 표현')).toBeInTheDocument()
  })
})
