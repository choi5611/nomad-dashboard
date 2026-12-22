import { render, screen, act } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import ExchangeRateWidget from './ExchangeRateWidget'

// 애니메이션 없이 최종 숫자만 보이게
vi.mock('@/components/ui/AnimatedNumber', () => ({
  default: ({ value, suffix }: { value: number; suffix?: string }) => <span>{`${value}${suffix ?? ''}`}</span>,
}))

// 통화별 응답을 테스트가 정한 순서로 돌려준다
let pending: Record<string, (r: Response) => void>
let failing: Record<string, (e: unknown) => void>
const fetchMock = vi.fn((url: string) => {
  const currency = new URL(url).searchParams.get('to')!
  return new Promise<Response>((resolve, reject) => {
    pending[currency] = resolve
    failing[currency] = reject
  })
})
const respond = (currency: string, rates: Record<string, number>) =>
  act(async () => pending[currency]({ ok: true, json: async () => ({ rates }) } as Response))

beforeEach(() => {
  pending = {}
  failing = {}
  fetchMock.mockClear()
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('ExchangeRateWidget', () => {
  it('받은 환율을 보여 준다', async () => {
    render(<ExchangeRateWidget targetCurrency="KRW" />)
    expect(screen.getByText('Loading...')).toBeInTheDocument()

    await respond('KRW', { KRW: 1400 })

    expect(screen.getByText('1400 KRW')).toBeInTheDocument()
    expect(screen.getByText('Live Rate')).toBeInTheDocument()
  })

  it('원화 → 엔화로 빨리 바꾸고 원화 응답이 나중에 와도 엔화 값만 보인다', async () => {
    const { rerender } = render(<ExchangeRateWidget targetCurrency="KRW" />)
    rerender(<ExchangeRateWidget targetCurrency="JPY" />)

    await respond('JPY', { JPY: 150 })
    await respond('KRW', { KRW: 1400 })

    expect(screen.getByText('150 JPY')).toBeInTheDocument()
    expect(screen.queryByText('1400 JPY')).not.toBeInTheDocument()
  })

  it('늦은 원화 응답이 엔화 로딩을 먼저 끝내지 않는다', async () => {
    const { rerender } = render(<ExchangeRateWidget targetCurrency="KRW" />)
    rerender(<ExchangeRateWidget targetCurrency="JPY" />)

    await respond('KRW', { KRW: 1400 })

    expect(screen.getByText('Loading...')).toBeInTheDocument()
    expect(screen.queryByText('1400 JPY')).not.toBeInTheDocument()
  })

  it('원화 로딩 중 USD 도시로 바꾸면 로딩이 끝나고 늦은 원화 응답이 덮어쓰지 않는다', async () => {
    const { rerender } = render(<ExchangeRateWidget targetCurrency="KRW" />)
    rerender(<ExchangeRateWidget targetCurrency="USD" />)

    expect(screen.queryByText('Loading...')).not.toBeInTheDocument()
    await respond('KRW', { KRW: 1400 })

    expect(screen.getByText('1 USD')).toBeInTheDocument()
    expect(screen.getByText('Base Currency')).toBeInTheDocument()
  })

  it('늦은 실패 응답이 새 통화 값을 지우지 않는다', async () => {
    const { rerender } = render(<ExchangeRateWidget targetCurrency="KRW" />)
    rerender(<ExchangeRateWidget targetCurrency="JPY" />)

    await respond('JPY', { JPY: 150 })
    await act(async () => failing.KRW(new TypeError('Failed to fetch')))

    expect(screen.getByText('150 JPY')).toBeInTheDocument()
    expect(screen.queryByText('Not Available')).not.toBeInTheDocument()
  })

  it('요청이 실패하면 0을 환율처럼 보이지 않고 Not Available', async () => {
    render(<ExchangeRateWidget targetCurrency="KRW" />)

    await act(async () => failing.KRW(new TypeError('Failed to fetch')))

    expect(screen.getByText('Not Available')).toBeInTheDocument()
    expect(screen.queryByText('0 KRW')).not.toBeInTheDocument()
  })

  it('응답에 그 통화가 없으면 Not Available', async () => {
    render(<ExchangeRateWidget targetCurrency="KRW" />)

    await respond('KRW', {})

    expect(screen.getByText('Not Available')).toBeInTheDocument()
  })

  it('실패 뒤 다른 통화로 바꾸면 다시 받아서 보여 준다', async () => {
    const { rerender } = render(<ExchangeRateWidget targetCurrency="KRW" />)
    await act(async () => failing.KRW(new TypeError('Failed to fetch')))
    rerender(<ExchangeRateWidget targetCurrency="JPY" />)

    await respond('JPY', { JPY: 150 })

    expect(screen.getByText('150 JPY')).toBeInTheDocument()
    expect(screen.queryByText('Not Available')).not.toBeInTheDocument()
  })

  it('지원하지 않는 통화는 요청하지 않고 Not Available', () => {
    render(<ExchangeRateWidget targetCurrency="VND" />)

    expect(screen.getByText('Not Available')).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
