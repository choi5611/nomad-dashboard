import type { ReactNode } from 'react'
import { render, screen, act } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import ExchangeRateWidget from './ExchangeRateWidget'
import { EXCHANGE_RATE_RETRY_MS, EXCHANGE_RATE_STALE_MS } from '@/hooks/useExchangeRate'

// 애니메이션 없이 최종 숫자만 보이게
vi.mock('@/components/ui/AnimatedNumber', () => ({
  default: ({ value, suffix }: { value: number; suffix?: string }) => <span>{`${value}${suffix ?? ''}`}</span>,
}))

// frankfurter 응답 형태 (2026-12-22 실제 GET): {"amount":1.0,"base":"USD","date":"2026-12-21","rates":{"KRW":1333.26}}
const ok = (rates: Record<string, number>) =>
  ({ ok: true, json: async () => ({ amount: 1, base: 'USD', date: '2026-12-21', rates }) }) as Response

// 통화별 요청: always에 든 통화는 바로 그 결과, 아니면 테스트가 respond/fail로 답할 때까지 기다린다
let always: Record<string, () => Promise<Response>>
let pending: Record<string, { resolve: (r: Response) => void; reject: (e: unknown) => void }>
const fetchMock = vi.fn((url: string) => {
  const currency = new URL(url).searchParams.get('to')!
  if (always[currency]) return always[currency]()
  return new Promise<Response>((resolve, reject) => {
    pending[currency] = { resolve, reject }
  })
})
const callsFor = (currency: string) => fetchMock.mock.calls.filter(([url]) => url.endsWith(`to=${currency}`)).length
// 응답 처리와 Query의 알림(setTimeout 0)까지 끝나게 기다린다
const settle = () => new Promise((r) => setTimeout(r, 10))
const respond = (currency: string, rates: Record<string, number>) =>
  act(async () => {
    pending[currency].resolve(ok(rates))
    await settle()
  })
const fail = (currency: string) =>
  act(async () => {
    pending[currency].reject(new TypeError('Failed to fetch'))
    await settle()
  })

let client: QueryClient
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
const show = (currency: string) => <ExchangeRateWidget targetCurrency={currency} home="USD" />

beforeEach(() => {
  always = {}
  pending = {}
  fetchMock.mockClear()
  // 다시 시도는 기다리지 않고 바로
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  client.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('ExchangeRateWidget', () => {
  it('받은 환율과 기준일(ECB)을 보여 준다', async () => {
    render(show('KRW'), { wrapper })
    expect(screen.getByText('불러오는 중…')).toBeInTheDocument()

    await respond('KRW', { KRW: 1400 })

    expect(screen.getByText('1400 KRW')).toBeInTheDocument()
    expect(screen.getByText('ECB 기준 환율 · 2026-12-21')).toBeInTheDocument()
    expect(screen.queryByText('Live Rate')).not.toBeInTheDocument()
  })

  it('원화 → 엔화로 빨리 바꾸고 원화 응답이 나중에 와도 엔화 값만 보인다', async () => {
    const { rerender } = render(show('KRW'), { wrapper })
    rerender(show('JPY'))

    await respond('JPY', { JPY: 150 })
    await respond('KRW', { KRW: 1400 })

    expect(screen.getByText('150 JPY')).toBeInTheDocument()
    expect(screen.queryByText('1400 JPY')).not.toBeInTheDocument()
  })

  it('늦은 원화 응답이 엔화 로딩을 먼저 끝내지 않는다', async () => {
    const { rerender } = render(show('KRW'), { wrapper })
    rerender(show('JPY'))

    await respond('KRW', { KRW: 1400 })

    expect(screen.getByText('불러오는 중…')).toBeInTheDocument()
    expect(screen.queryByText('1400 JPY')).not.toBeInTheDocument()
  })

  it('원화 로딩 중 USD 도시로 바꾸면 환율을 숨기고(1 USD = 1 USD) 늦은 원화 응답도 안 보인다', async () => {
    const { rerender, container } = render(show('KRW'), { wrapper })
    rerender(show('USD'))

    expect(screen.queryByText('불러오는 중…')).not.toBeInTheDocument()
    await respond('KRW', { KRW: 1400 })

    expect(container).toBeEmptyDOMElement()
    expect(callsFor('USD')).toBe(0)
  })

  it('늦은 실패 응답이 새 통화 값을 지우지 않는다', async () => {
    const { rerender } = render(show('KRW'), { wrapper })
    rerender(show('JPY'))

    await respond('JPY', { JPY: 150 })
    await fail('KRW')

    expect(screen.getByText('150 JPY')).toBeInTheDocument()
    expect(screen.queryByText('정보 없음')).not.toBeInTheDocument()
  })

  it('요청이 실패하면 한 번 더 시도하고, 또 실패하면 0을 환율처럼 보이지 않고 Not Available', async () => {
    always.KRW = () => Promise.reject(new TypeError('Failed to fetch'))
    render(show('KRW'), { wrapper })

    expect(await screen.findByText('정보 없음')).toBeInTheDocument()
    expect(screen.queryByText('0 KRW')).not.toBeInTheDocument()
    expect(callsFor('KRW')).toBe(2)
  })

  it('첫 시도만 실패하면 다시 받은 값을 보여 준다', async () => {
    render(show('KRW'), { wrapper })
    await fail('KRW')
    await respond('KRW', { KRW: 1400 })

    expect(screen.getByText('1400 KRW')).toBeInTheDocument()
    expect(callsFor('KRW')).toBe(2)
  })

  it('응답에 그 통화가 없으면(또는 HTTP 오류면) Not Available', async () => {
    always.KRW = async () => ok({})
    always.JPY = async () => ({ ok: false, status: 404 }) as Response
    const { rerender } = render(show('KRW'), { wrapper })
    expect(await screen.findByText('정보 없음')).toBeInTheDocument()

    rerender(show('JPY'))
    expect(await screen.findByText('정보 없음')).toBeInTheDocument()
    expect(screen.getByText('JPY')).toBeInTheDocument()
  })

  it('실패 뒤 다른 통화로 바꾸면 다시 받아서 보여 준다', async () => {
    always.KRW = () => Promise.reject(new TypeError('Failed to fetch'))
    const { rerender } = render(show('KRW'), { wrapper })
    await screen.findByText('정보 없음')
    rerender(show('JPY'))

    await respond('JPY', { JPY: 150 })

    expect(screen.getByText('150 JPY')).toBeInTheDocument()
    expect(screen.queryByText('정보 없음')).not.toBeInTheDocument()
  })

  it('지원하지 않는 통화(유로로 바뀐 BGN 포함)는 요청하지 않고 Not Available', () => {
    const { rerender } = render(show('VND'), { wrapper })
    expect(screen.getByText('정보 없음')).toBeInTheDocument()

    rerender(show('BGN'))
    expect(screen.getByText('정보 없음')).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('원화 → 엔화 → 원화로 돌아오면 다시 받지 않고 바로 보여 준다 (PERF-19)', async () => {
    const { rerender } = render(show('KRW'), { wrapper })
    await respond('KRW', { KRW: 1400 })
    rerender(show('JPY'))
    await respond('JPY', { JPY: 150 })

    rerender(show('KRW'))

    expect(screen.getByText('1400 KRW')).toBeInTheDocument()
    expect(screen.queryByText('불러오는 중…')).not.toBeInTheDocument()
    expect(callsFor('KRW')).toBe(1)
  })

  it('6시간이 지나 돌아오면 받아 둔 값을 보여 주면서 다시 받는다', async () => {
    const { rerender } = render(show('KRW'), { wrapper })
    await respond('KRW', { KRW: 1400 })
    rerender(show('JPY'))
    await respond('JPY', { JPY: 150 })

    const now = Date.now()
    vi.spyOn(Date, 'now').mockReturnValue(now + EXCHANGE_RATE_STALE_MS + 1)
    rerender(show('KRW'))

    expect(screen.getByText('1400 KRW')).toBeInTheDocument()
    expect(callsFor('KRW')).toBe(2)
    await respond('KRW', { KRW: 1410 })
    expect(screen.getByText('1410 KRW')).toBeInTheDocument()
  })

  it('다시 받기가 실패해도 받아 둔 값을 Not Available로 바꾸지 않는다', async () => {
    const { rerender } = render(show('KRW'), { wrapper })
    await respond('KRW', { KRW: 1400 })
    rerender(show('JPY'))
    await respond('JPY', { JPY: 150 })

    const now = Date.now()
    vi.spyOn(Date, 'now').mockReturnValue(now + EXCHANGE_RATE_STALE_MS + 1)
    rerender(show('KRW'))
    await fail('KRW')
    await fail('KRW')

    expect(screen.getByText('1400 KRW')).toBeInTheDocument()
    expect(screen.queryByText('정보 없음')).not.toBeInTheDocument()
  })
})

describe('한국어 화면은 원 기준 (U9)', () => {
  const krw = (currency: string) => <ExchangeRateWidget targetCurrency={currency} />
  const text = (c: HTMLElement) => c.textContent?.replace(/\s+/g, ' ')
  it.each([
    ['JPY', 150, '100 JPY = 900 KRW'],
    ['THB', 30, '1 THB = 45 KRW'],
    ['IDR', 16875, '1000 IDR = 80 KRW'],
  ])('%s: 읽기 쉬운 단위로', async (currency, rate, shown) => {
    always.KRW = async () => ok({ KRW: 1350 })
    always[currency] = async () => ok({ [currency]: rate })
    const { container } = render(krw(currency), { wrapper })
    await act(settle)
    expect(text(container)).toContain(shown)
    expect(text(container)).toContain('ECB 기준 환율 · 2026-12-21')
  })

  it('엣지: 달러 도시는 1 USD = 원, 원화 도시도 1 USD = 원 (1 KRW = 1 KRW 아님)', async () => {
    always.KRW = async () => ok({ KRW: 1350 })
    const { container, rerender } = render(krw('USD'), { wrapper })
    await act(settle)
    expect(text(container)).toMatch(/1 USD = 1350 KRW.*2026-12-21/)
    rerender(krw('KRW'))
    expect(text(container)).toContain('1 USD = 1350 KRW')
    expect(callsFor('KRW')).toBe(1)
  })

  it('막혀야 함: 원 환율을 못 받거나 지원하지 않는 통화면 0이나 틀린 값 대신 정보 없음', async () => {
    always.KRW = async () => ok({})
    always.JPY = async () => ok({ JPY: 150 })
    const { container, rerender } = render(krw('JPY'), { wrapper })
    await act(settle)
    expect(await screen.findByText('정보 없음')).toBeInTheDocument()
    rerender(krw('VND'))
    expect(text(container)).toContain('VND 정보 없음')
  })

  it('되어야 함: 원 환율을 한 번 못 받아도 서비스가 돌아오면 저절로 나온다 (도시마다 계속 정보 없음이던 것), 받은 뒤엔 더 묻지 않음', async () => {
    vi.useFakeTimers()
    try {
      always.KRW = () => Promise.reject(new TypeError('Failed to fetch'))
      always.JPY = async () => ok({ JPY: 150 })
      const { container } = render(krw('JPY'), { wrapper })
      await act(() => vi.advanceTimersByTimeAsync(100))
      expect(text(container)).toContain('정보 없음')
      always.KRW = async () => ok({ KRW: 1350 })
      await act(() => vi.advanceTimersByTimeAsync(EXCHANGE_RATE_RETRY_MS + 100))
      expect(text(container)).toContain('100 JPY = 900 KRW')
      await act(() => vi.advanceTimersByTimeAsync(EXCHANGE_RATE_RETRY_MS * 3))
      expect(callsFor('KRW')).toBe(3)
      expect(callsFor('JPY')).toBe(1)
    } finally {
      vi.useRealTimers()
    }
  })
})
