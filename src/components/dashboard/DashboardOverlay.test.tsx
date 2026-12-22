import { render, screen, act, fireEvent } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { User } from '@supabase/supabase-js'
import { useStore, type City } from '@/store/useStore'
import { useAuth } from '@/store/useAuth'
import type { Profile } from '@/types/profile'
import DashboardOverlay from './DashboardOverlay'

type Pending<T> = { userId?: string; cityId: string; resolve: (r: T) => void }
const h = vi.hoisted(() => ({
  checks: [] as Pending<{ data: unknown; error: unknown }>[],
  inserts: [] as Pending<{ error: unknown }>[],
  toast: { success: vi.fn(), error: vi.fn() },
}))

// visits 조회·인증 응답을 테스트가 정한 순서로 돌려준다
vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => {
      const filters: Record<string, string> = {}
      const q = {
        select: () => q,
        eq: (col: string, val: string) => {
          filters[col] = val
          return q
        },
        maybeSingle: () =>
          new Promise((resolve) => h.checks.push({ userId: filters.user_id, cityId: filters.city_id, resolve })),
        insert: (row: { city_id: string }) => new Promise((resolve) => h.inserts.push({ cityId: row.city_id, resolve })),
      }
      return q
    },
  },
}))
vi.mock('sonner', () => ({ toast: h.toast }))
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => true }))
vi.mock('@/hooks/useGlobalPresence', () => ({ useGlobalPresence: () => 0 }))
vi.mock('@/components/community/NotificationCenter', () => ({ default: () => null }))
vi.mock('./WeatherWidget', () => ({ default: () => null }))
vi.mock('./ExchangeRateWidget', () => ({ default: () => null }))
vi.mock('./ClockWidget', () => ({ default: () => null }))

const city = (name: string, countryCode: string): City => ({ name, lat: 0, lng: 0, timezone: 'UTC', countryCode, currencyCode: 'USD' })
const SEOUL = city('Seoul', 'KR')
const TOKYO = city('Tokyo', 'JP')

const signIn = (id: string) =>
  act(() => useAuth.setState({ user: { id } as User, profile: { id, country_code: 'KR' } as Profile, fetchProfile: vi.fn() }))
const select = (c: City) => act(() => useStore.setState({ selectedCity: c }))
// 그 도시(와 사용자)의 마지막 방문 조회에 답한다
const answer = async (cityId: string, visited: boolean, userId = 'u1') => {
  const check = h.checks.filter((c) => c.cityId === cityId && c.userId === userId).at(-1)!
  await act(async () => check.resolve({ data: visited ? { id: 'v1' } : null, error: null }))
}
const verified = () => screen.queryByText('Verified')

beforeEach(() => {
  h.checks = []
  h.inserts = []
  h.toast.success.mockClear()
  h.toast.error.mockClear()
  useStore.setState({ selectedCity: SEOUL, cities: [] })
  useAuth.setState({ user: null, profile: null })
})

describe('DashboardOverlay 방문 인증', () => {
  it('방문한 도시는 Verified, 안 간 도시는 인증 버튼', async () => {
    signIn('u1')
    render(<DashboardOverlay />)
    await answer('seoul', true)
    expect(verified()).toBeInTheDocument()

    select(TOKYO)
    await answer('tokyo', false)
    expect(verified()).not.toBeInTheDocument()
    expect(screen.getByText('Locked')).toBeInTheDocument()
  })

  it('방문한 서울에서 도쿄로 바꾸면 도쿄 응답 전에도 서울의 Verified가 남지 않는다', async () => {
    signIn('u1')
    render(<DashboardOverlay />)
    await answer('seoul', true)

    select(TOKYO)

    expect(verified()).not.toBeInTheDocument()
  })

  it('서울 응답이 도쿄 응답보다 늦게 와도 도쿄에 Verified가 붙지 않는다', async () => {
    signIn('u1')
    render(<DashboardOverlay />)
    select(TOKYO)

    await answer('tokyo', false)
    await answer('seoul', true)

    expect(verified()).not.toBeInTheDocument()
  })

  it('늦게 온 서울 응답(미방문)이 방문한 도쿄의 Verified를 지우지 않는다', async () => {
    signIn('u1')
    render(<DashboardOverlay />)
    select(TOKYO)

    await answer('tokyo', true)
    await answer('seoul', false)

    expect(verified()).toBeInTheDocument()
  })

  it('다른 계정으로 바뀌면 응답 전에도 앞사람의 Verified가 보이지 않는다', async () => {
    signIn('u1')
    render(<DashboardOverlay />)
    await answer('seoul', true)

    signIn('u2')
    expect(verified()).not.toBeInTheDocument()

    await answer('seoul', true, 'u2')
    expect(verified()).toBeInTheDocument()
  })

  it('인증을 누르고 응답 전에 다른 도시로 옮기면 그 도시에는 Verified가 붙지 않는다', async () => {
    signIn('u1')
    render(<DashboardOverlay />)
    await answer('seoul', false)
    fireEvent.click(screen.getByText('Verify'))

    select(TOKYO)
    await answer('tokyo', false)
    await act(async () => h.inserts[0].resolve({ error: null }))

    expect(h.inserts[0].cityId).toBe('seoul')
    expect(h.toast.success).toHaveBeenCalledWith('Seoul 방문 인증 완료! (+50 XP)')
    expect(verified()).not.toBeInTheDocument()

    select(SEOUL)
    expect(verified()).toBeInTheDocument()
  })

  it('이미 인증된 도시(중복)라는 응답이면 Verified로 바뀐다', async () => {
    signIn('u1')
    render(<DashboardOverlay />)
    await answer('seoul', false)
    fireEvent.click(screen.getByText('Verify'))

    await act(async () => h.inserts[0].resolve({ error: { code: '23505', message: 'duplicate' } }))

    expect(h.toast.error).toHaveBeenCalledWith('이미 방문 인증된 도시입니다.')
    expect(verified()).toBeInTheDocument()
  })

  it('조회가 실패하면 Verified를 띄우지 않는다', async () => {
    signIn('u1')
    render(<DashboardOverlay />)
    const check = h.checks.at(-1)!
    await act(async () => check.resolve({ data: { id: 'v1' }, error: { message: 'boom' } }))

    expect(verified()).not.toBeInTheDocument()
  })

  it('로그인 안 했으면 방문 조회를 보내지 않고 배지도 없다', () => {
    render(<DashboardOverlay />)

    expect(h.checks).toHaveLength(0)
    expect(verified()).not.toBeInTheDocument()
    expect(screen.queryByText('Verify')).not.toBeInTheDocument()
  })
})
