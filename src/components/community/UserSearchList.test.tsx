import { render, screen, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { useStore } from '@/store/useStore'
import UserSearchList from './UserSearchList'
import { defaultAvatar } from '@/utils/media'

// 사용자 검색 결과를 테스트가 정한다. 누를 때 서버를 부르지 않는지 from을 본다
const h = vi.hoisted(() => ({
  search: { data: [] as unknown[], isLoading: false, isError: false, refetch: vi.fn() },
  from: vi.fn(),
}))
vi.mock('@/hooks/useUserSearch', () => ({ useUserSearch: () => h.search }))
vi.mock('@/lib/supabase', () => ({ supabase: { from: h.from } }))
vi.mock('./UserProfileModal', () => ({ default: ({ userId }: { userId: string }) => <div data-testid="profile">{userId}</div> }))

const city = (name: string) => ({ name, lat: 0, lng: 0, timezone: 'UTC', countryCode: 'KR', currencyCode: 'KRW' })

beforeEach(() => {
  h.search = { data: [{ id: 'u1', username: '노마드킴', avatar_url: null, xp: 0 }], isLoading: false, isError: false, refetch: vi.fn() }
  h.from.mockClear()
  useStore.setState({ selectedCity: city('Seoul'), cities: [city('Seoul'), city('Tokyo')] })
})

describe('UserSearchList', () => {
  it('D-12: 누르면 프로필만 열고 보던 지구본·피드 도시는 그대로 (최근 글 조회도 안 함)', async () => {
    render(<UserSearchList searchQuery="노마" />)
    fireEvent.click(screen.getByText('노마드킴'))

    expect(await screen.findByTestId('profile')).toHaveTextContent('u1')
    expect(useStore.getState().selectedCity?.name).toBe('Seoul')
    expect(h.from).not.toHaveBeenCalled()
  })

  it('D-12 후속: 줄 끝 아이콘은 지도 핀이 아니라 화살표 (누르면 도시 이동이 아니라 프로필)', () => {
    h.search = { ...h.search, data: [{ id: 'u1', username: '노마드킴', avatar_url: null, xp: 0 }] }
    const { container } = render(<UserSearchList searchQuery="노마" />)
    expect(container.querySelector('.lucide-map-pin')).toBeNull()
    expect(container.querySelector('.lucide-chevron-right')).not.toBeNull()
  })

  it('BUG-17: 등급은 프로필·리더보드와 같은 이름 (XP 1,200 → 그랜드 노마드) — 예전엔 레벨 숫자(XP/1000+1)', () => {
    h.search = { ...h.search, data: [{ id: 'u1', username: '노마드킴', avatar_url: null, xp: 1200 }] }
    render(<UserSearchList searchQuery="노마" />)
    expect(screen.getByText(/XP 1,200 • 그랜드 노마드/)).toBeInTheDocument()
    expect(screen.queryByText(/레벨/)).toBeNull()
  })

  it('BUG-03 막혀야 함: 검색이 실패하면 "일치하는 노마드가 없습니다" 대신 오류 카드, 다시 시도', () => {
    h.search = { data: [], isLoading: false, isError: true, refetch: vi.fn() }
    render(<UserSearchList searchQuery="노마" />)

    expect(screen.getByText('노마드를 검색하지 못했어요.')).toBeInTheDocument()
    expect(screen.queryByText('일치하는 노마드가 없습니다.')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }))
    expect(h.search.refetch).toHaveBeenCalledTimes(1)
  })

  it('BUG-34: 사진 없는 사람의 기본 아바타는 다른 화면(글·댓글·친구)처럼 사용자 id로 — 닉네임을 바꿔도 같은 얼굴', () => {
    const { container } = render(<UserSearchList searchQuery="노마" />)
    expect(container.querySelector('img')).toHaveAttribute('src', defaultAvatar('u1'))
  })

  it('A11Y-02: 결과 줄은 이름이 붙은 버튼 — 키보드(Enter·Space)로 프로필을 연다', async () => {
    const user = userEvent.setup()
    render(<UserSearchList searchQuery="노마" />)
    const row = screen.getByRole('button', { name: /노마드킴/ })
    expect(row).toHaveAttribute('type', 'button')
    // 사진 alt를 비워 이름이 두 번 읽히지 않는다
    expect(row.textContent!.match(/노마드킴/g)).toHaveLength(1)
    expect(row.querySelector('img')).toHaveAttribute('alt', '')

    row.focus()
    await user.keyboard('{Enter}')
    expect(await screen.findByTestId('profile')).toHaveTextContent('u1')
  })

  it('접속 국가: 나라 코드에 "접속 국가: <나라>" 설명, 모르면 🌐만', () => {
    h.search = { ...h.search, data: [{ id: 'u1', username: '노마드킴', avatar_url: null, xp: 0, country_code: 'TH' }, { id: 'u2', username: '노마드리', avatar_url: null, xp: 0, country_code: null }] }
    render(<UserSearchList searchQuery="노마" />)
    const code = screen.getByRole('img', { name: '접속 국가: 태국' })
    expect(code).toHaveTextContent('TH')
    expect(code).toHaveAttribute('title', '접속 국가: 태국')
    expect(screen.getAllByRole('img', { name: /접속 국가/ })).toHaveLength(1)
    expect(screen.getByText('🌐')).toBeInTheDocument()
  })

  it('A11Y-02 엣지: Space로도 열린다', async () => {
    const user = userEvent.setup()
    render(<UserSearchList searchQuery="노마" />)
    screen.getByRole('button', { name: /노마드킴/ }).focus()
    await user.keyboard(' ')
    expect(await screen.findByTestId('profile')).toHaveTextContent('u1')
  })

  it('처음엔 세 명만, "모두 보기"를 누르면 나머지도. 없거나 찾는 중이면 자리를 차지하지 않음', () => {
    h.search.data = [1, 2, 3, 4, 5].map((n) => ({ id: `u${n}`, username: `킴${n}`, avatar_url: null, xp: 0 }))
    const { container, rerender } = render(<UserSearchList searchQuery="킴" />)
    expect(screen.getAllByText(/^킴/).map((el) => el.textContent)).toEqual(['킴1', '킴2', '킴3'])
    fireEvent.click(screen.getByRole('button', { name: '5명 모두 보기' }))
    expect(screen.getAllByText(/^킴/)).toHaveLength(5)
    expect(screen.queryByRole('button', { name: /모두 보기/ })).toBeNull()
    h.search = { ...h.search, data: [] }
    rerender(<UserSearchList searchQuery="없음" />)
    expect(container).toBeEmptyDOMElement()
  })
})
