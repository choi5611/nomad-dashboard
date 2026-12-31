import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useLocale } from '@/store/useLocale'
import { useStore, type City } from '@/store/useStore'
import MedalCollection from './MedalCollection'

const h = vi.hoisted(() => ({ visits: [] as unknown[] }))
vi.mock('@/hooks/useVisits', () => ({ useVisits: () => ({ data: h.visits, isPending: false, isError: false }) }))

const city = (name: string, ko: string, countryCode: string): City => ({ name, names: { ko }, lat: 0, lng: 0, timezone: 'UTC', countryCode, currencyCode: 'USD' })
const visit = (city_id: string, created_at: string | null = '2026-12-01T03:00:00Z') => ({ id: city_id, user_id: 'u1', city_id, created_at })
const country = (name: RegExp) => screen.getByRole('button', { name })

const scrollIntoView = vi.fn()
Element.prototype.scrollIntoView = scrollIntoView // jsdom에 없음

beforeEach(() => {
  scrollIntoView.mockClear()
  useLocale.setState({ locale: 'ko', explicit: true })
  useStore.setState({ cities: [city('Tokyo', '도쿄', 'JP'), city('Sapporo', '삿포로', 'JP'), city('Seoul', '서울', 'KR')] })
  h.visits = [visit('tokyo'), visit('seoul'), visit('sapporo')]
})

describe('MedalCollection 국가 > 도시', () => {
  it('떨어져 있던 같은 나라 도시도 한 나라로 묶고, 처음에는 모두 닫힘', () => {
    render(<MedalCollection userId="u1" />)
    expect(screen.getAllByRole('button')).toEqual([country(/일본.*도시 2곳/), country(/대한민국.*도시 1곳/)])
    expect(screen.queryByText('도쿄')).toBeNull()
  })

  it('나라를 누르면 도시가 내려오고 다시 누르면 닫힘', async () => {
    render(<MedalCollection userId="u1" />)
    fireEvent.click(country(/일본/))
    expect(country(/일본/)).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('도쿄')).toBeInTheDocument()
    expect(screen.getByText('삿포로')).toBeInTheDocument()
    fireEvent.click(country(/일본/))
    await waitFor(() => expect(screen.queryByText('도쿄')).toBeNull())
  })

  it('다른 나라를 누르면 앞의 나라는 닫힘 (겹쳐 열리지 않게)', async () => {
    render(<MedalCollection userId="u1" />)
    fireEvent.click(country(/일본/))
    fireEvent.click(country(/대한민국/))
    expect(screen.getByText('서울')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText('도쿄')).toBeNull())
  })

  it('다 펼쳐지면 목록이 보이는 데까지 스크롤, 닫힐 때는 안 함', async () => {
    render(<MedalCollection userId="u1" />)
    fireEvent.click(country(/일본/))
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalledTimes(1))
    fireEvent.click(country(/일본/))
    await waitFor(() => expect(screen.queryByText('도쿄')).toBeNull())
    expect(scrollIntoView).toHaveBeenCalledTimes(1)
  })

  it('메달을 누르면 그 메달만 뒤집혀 날짜를 알려 줌', () => {
    render(<MedalCollection userId="u1" />)
    fireEvent.click(country(/일본/))
    const tokyo = screen.getByRole('button', { name: '도쿄' })
    fireEvent.click(tokyo)
    expect(tokyo).toHaveAttribute('aria-pressed', 'true')
    expect(tokyo).toHaveAccessibleName(/2026\. 12\. 1\./)
    expect(screen.getByRole('button', { name: '삿포로' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('엣지: 목록에 없는 도시와 날짜 없는 기록도 사라지지 않음', () => {
    h.visits = [visit('atlantis', null)]
    render(<MedalCollection userId="u1" />)
    fireEvent.click(country(/그 밖의 나라/))
    const item = country(/그 밖의 나라.*도시 1곳/).closest('li')!
    expect(within(item).getByText('atlantis')).toBeInTheDocument()
    expect(within(item).getByText('날짜 모름')).toBeInTheDocument()
  })
})
