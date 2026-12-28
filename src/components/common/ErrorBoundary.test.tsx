import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { ErrorBoundary } from './ErrorBoundary'
import { captureError } from '@/lib/sentry'

vi.mock('@/lib/sentry', () => ({ captureError: vi.fn() }))

function Boom(): never {
  throw new Error('boom')
}

beforeEach(() => {
  vi.mocked(captureError).mockClear()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => vi.restoreAllMocks())

describe('ErrorBoundary', () => {
  it('렌더 오류를 Sentry로 보낸다 (어느 컴포넌트에서 났는지 포함)', () => {
    render(
      <ErrorBoundary fallback={<p>fallback</p>}>
        <Boom />
      </ErrorBoundary>,
    )
    expect(screen.getByText('fallback')).toBeInTheDocument()
    expect(captureError).toHaveBeenCalledTimes(1)
    expect(captureError).toHaveBeenCalledWith(expect.objectContaining({ message: 'boom' }), expect.stringContaining('Boom'))
  })

  it('오류가 없으면 보내지 않는다', () => {
    render(
      <ErrorBoundary>
        <p>ok</p>
      </ErrorBoundary>,
    )
    expect(captureError).not.toHaveBeenCalled()
  })
})
