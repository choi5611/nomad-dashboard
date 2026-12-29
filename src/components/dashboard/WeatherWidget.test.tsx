import type { ReactNode } from 'react'
import { render, screen, act, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import WeatherWidget from './WeatherWidget'
import { WEATHER_STALE_MS } from '@/hooks/useWeather'

// 번들 실행 직후 선요청(첫 도시)은 이 테스트와 상관없으니 끈다
vi.mock('@/store/useStore', () => ({ useStore: { getState: () => ({ selectedCity: null }) } }))
// 애니메이션 없이 최종 숫자만 보이게
vi.mock('@/components/ui/AnimatedNumber', () => ({
  default: ({ value, suffix }: { value: number; suffix?: string }) => <span>{`${value}${suffix ?? ''}`}</span>,
}))

const SEOUL = { lat: 37.5665, lng: 126.978 }
const TOKYO = { lat: 35.6762, lng: 139.6503 }
type Coord = typeof SEOUL

// 좌표별 요청을 테스트가 정한 순서로 답한다. failing에 든 좌표는 바로 503
let pending: { lat: string; settle: (r: Response) => void }[]
let failing: Set<number>
const fetchMock = vi.fn((url: string) => {
  const lat = new URL(url).searchParams.get('latitude')!
  if (failing.has(Number(lat))) return Promise.resolve({ ok: false, status: 503 } as Response)
  return new Promise<Response>((settle) => pending.push({ lat, settle }))
})
const callsFor = (c: Coord) => fetchMock.mock.calls.filter(([url]) => url.includes(`latitude=${c.lat}&`)).length
const reply = (c: Coord, temperature: number, weathercode = 0) =>
  act(async () => {
    const i = pending.findIndex((p) => p.lat === String(c.lat))
    pending.splice(i, 1)[0].settle({ ok: true, json: async () => ({ current_weather: { temperature, weathercode } }) } as Response)
    // 응답이 캐시에 들어갈 때까지 기다린 뒤, 그때 걸린 Query의 알림(setTimeout 0)보다 늦게 끝낸다
    // (고정 10ms만 기다리면 전체 테스트·커버리지로 바쁠 때 알림보다 먼저 끝나 화면이 안 바뀐 채로 검사함)
    const query = client.getQueryCache().find({ queryKey: ['weather', `${c.lat.toFixed(2)},${c.lng.toFixed(2)}`] })!
    // vi.waitFor는 가짜 Date를 앞으로 돌려(15분 경계 테스트가 어긋남) 진짜 setTimeout으로 돈다. 끝나지 않으면 테스트 시간 초과
    while (query.state.fetchStatus !== 'idle') await new Promise((r) => setTimeout(r, 0))
    await new Promise((r) => setTimeout(r, 0))
  })

let client: QueryClient
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
const show = (c: Coord) => <WeatherWidget lat={c.lat} lng={c.lng} />

beforeEach(() => {
  pending = []
  failing = new Set()
  fetchMock.mockClear()
  localStorage.clear()
  // 다시 시도는 기다리지 않고 바로
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  client.clear()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('WeatherWidget', () => {
  it('받은 날씨를 보여 준다', async () => {
    render(show(SEOUL), { wrapper })
    expect(screen.getByText('불러오는 중…')).toBeInTheDocument()

    await reply(SEOUL, 3, 81)

    expect(screen.getByText('3°C')).toBeInTheDocument()
    expect(screen.getByText('소나기')).toBeInTheDocument()
  })

  it('요청이 실패하면 Loading...에 멈추지 않고 한 번 더 시도한 뒤 Not Available', async () => {
    failing.add(SEOUL.lat)
    render(show(SEOUL), { wrapper })

    expect(await screen.findByText('정보 없음')).toBeInTheDocument()
    expect(screen.queryByText('불러오는 중…')).not.toBeInTheDocument()
    expect(callsFor(SEOUL)).toBe(2)
  })

  it('서울 날씨를 본 뒤 도쿄가 실패하면 서울 날씨가 아니라 Not Available', async () => {
    const { rerender } = render(show(SEOUL), { wrapper })
    await reply(SEOUL, 3)
    failing.add(TOKYO.lat)

    rerender(show(TOKYO))

    expect(await screen.findByText('정보 없음')).toBeInTheDocument()
    expect(screen.queryByText('3°C')).not.toBeInTheDocument()
  })

  it('서울 → 도쿄로 빨리 바꾸고 서울 응답이 나중에 와도 도쿄 날씨만 보인다', async () => {
    const { rerender } = render(show(SEOUL), { wrapper })
    rerender(show(TOKYO))

    await reply(TOKYO, 10)
    await reply(SEOUL, 3)

    expect(screen.getByText('10°C')).toBeInTheDocument()
    expect(screen.queryByText('3°C')).not.toBeInTheDocument()
  })

  it('15분 안에 같은 도시를 다시 고르면 다시 요청하지 않고 바로 보여 준다', async () => {
    const { rerender } = render(show(SEOUL), { wrapper })
    await reply(SEOUL, 3)
    rerender(show(TOKYO))
    await reply(TOKYO, 10)

    rerender(show(SEOUL))

    expect(screen.getByText('3°C')).toBeInTheDocument()
    expect(callsFor(SEOUL)).toBe(1)
  })

  it('15분 경계: 1ms 전에는 그대로, 15분이 되면 캐시 값을 보여 주면서 다시 받는다', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const t0 = new Date('2026-12-22T09:00:00Z').getTime()
    vi.setSystemTime(t0)
    const { rerender } = render(show(SEOUL), { wrapper })
    await reply(SEOUL, 3)
    rerender(show(TOKYO))
    await reply(TOKYO, 10)

    vi.setSystemTime(t0 + WEATHER_STALE_MS - 1)
    rerender(show(SEOUL))
    expect(callsFor(SEOUL)).toBe(1)

    rerender(show(TOKYO))
    vi.setSystemTime(t0 + WEATHER_STALE_MS)
    rerender(show(SEOUL))
    expect(screen.getByText('3°C')).toBeInTheDocument()
    await waitFor(() => expect(callsFor(SEOUL)).toBe(2))
    await reply(SEOUL, 4)
    expect(screen.getByText('4°C')).toBeInTheDocument()
  })

  it('새로고침 직후엔 저장된 같은 좌표 날씨를 먼저 보여 주고, 요청이 실패해도 그 값을 유지한다', async () => {
    localStorage.setItem(
      'nomad_weather',
      JSON.stringify({ key: '37.57,126.98', data: { temperature: -2, weathercode: 71 }, savedAt: Date.now() }),
    )
    failing.add(SEOUL.lat)
    render(show(SEOUL), { wrapper })

    expect(screen.getByText('-2°C')).toBeInTheDocument()
    await waitFor(() => expect(callsFor(SEOUL)).toBe(2))
    expect(screen.getByText('-2°C')).toBeInTheDocument()
    expect(screen.queryByText('정보 없음')).not.toBeInTheDocument()
  })

  it('저장된 값이 다른 도시 것이면 쓰지 않는다', async () => {
    localStorage.setItem(
      'nomad_weather',
      JSON.stringify({ key: '35.68,139.65', data: { temperature: 10, weathercode: 0 }, savedAt: Date.now() }),
    )
    failing.add(SEOUL.lat)
    render(show(SEOUL), { wrapper })

    expect(await screen.findByText('정보 없음')).toBeInTheDocument()
    expect(screen.queryByText('10°C')).not.toBeInTheDocument()
  })
})
