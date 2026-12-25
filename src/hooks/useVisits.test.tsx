import { render, screen } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useStore, type City } from '@/store/useStore'
import MedalCollection from '@/components/dashboard/MedalCollection'
import TravelLog from '@/components/community/TravelLog'

// 어떤 테이블을 몇 번 조회했는지 기록. visits 응답은 테스트가 정한다
const h = vi.hoisted(() => ({
  tables: [] as string[],
  visits: { data: [] as unknown[] | null, error: null as unknown },
}))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) => {
      h.tables.push(table)
      const query = { select: () => query, eq: () => query, order: async () => h.visits }
      return query
    },
  },
}))

const CHIANG_MAI: City = { name: 'Chiang Mai', lat: 0, lng: 0, timezone: 'Asia/Bangkok', countryCode: 'TH', currencyCode: 'THB' }

function renderBoth(userId = 'u1') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MedalCollection userId={userId} />
      <TravelLog userId={userId} />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  h.tables = []
  h.visits = { data: [{ id: 'v1', user_id: 'u1', city_id: 'chiang mai', created_at: '2026-12-01T00:00:00Z' }], error: null }
  useStore.setState({ cities: [CHIANG_MAI] })
})

describe('메달·여행 기록의 방문 조회 (PERF-16)', () => {
  it('되어야 함: 한 화면에 둘이 함께 떠도 visits 요청은 하나, 도시 목록은 다시 받지 않는다', async () => {
    renderBoth()

    expect(await screen.findByText('Chiang Mai')).toBeInTheDocument() // 여행 기록: 스토어 도시의 표시 이름
    expect(screen.getByText('TH • 방문')).toBeInTheDocument()
    expect(screen.getByText('chiang mai')).toBeInTheDocument() // 메달
    expect(h.tables).toEqual(['visits'])
  })

  it('엣지: 스토어에 없는 도시는 Unknown City', async () => {
    useStore.setState({ cities: [] })
    renderBoth()
    expect(await screen.findByText('알 수 없는 도시')).toBeInTheDocument()
  })

  it('막혀야 함: 조회가 실패하면 "방문 없음" 대신 실패 안내', async () => {
    h.visits = { data: null, error: { message: 'boom' } }
    renderBoth()

    expect(await screen.findAllByText(/^방문 기록을 불러오지 못했/)).toHaveLength(2)
    expect(screen.queryByText('아직 인증한 방문이 없어요')).toBeNull() // 메달 빈 문구
    expect(screen.queryByText('아직 방문 기록이 없어요.')).toBeNull() // 여행 기록 빈 문구
  })

  it('엣지: userId가 없으면 조회하지 않고 빈 상태', async () => {
    renderBoth('')
    expect(await screen.findByText('아직 인증한 방문이 없어요')).toBeInTheDocument()
    expect(h.tables).toEqual([])
  })
})
