import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { useStore } from '@/store/useStore'
import UserSearchList from './UserSearchList'

// 사용자 검색 결과와, 누른 사용자의 최근 글 조회(posts ... maybeSingle) 결과를 테스트가 정한다
const h = vi.hoisted(() => ({
  search: { data: [] as unknown[], isLoading: false, isError: false, refetch: vi.fn() },
  latestPost: null as { city_id: string } | null,
  maybeSingle: vi.fn(),
}))
vi.mock('@/hooks/useUserSearch', () => ({ useUserSearch: () => h.search }))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    // .single()은 두지 않는다: 부르면 TypeError (0건이면 406이 나던 N13)
    from: () => {
      const q: Record<string, unknown> = { select: () => q, eq: () => q, order: () => q, limit: () => q }
      q.maybeSingle = () => {
        h.maybeSingle()
        return Promise.resolve({ data: h.latestPost, error: null })
      }
      return q
    },
  },
}))
vi.mock('./UserProfileModal', () => ({ default: ({ userId }: { userId: string }) => <div data-testid="profile">{userId}</div> }))

const city = (name: string) => ({ name, lat: 0, lng: 0, timezone: 'UTC', countryCode: 'KR', currencyCode: 'KRW' })

beforeEach(() => {
  h.search = { data: [{ id: 'u1', username: '노마드킴', avatar_url: null, xp: 0 }], isLoading: false, isError: false, refetch: vi.fn() }
  h.latestPost = null
  h.maybeSingle.mockClear()
  useStore.setState({ selectedCity: city('Seoul'), cities: [city('Seoul'), city('Tokyo')] })
})

describe('UserSearchList', () => {
  it('N13 엣지: 글이 하나도 없는 사용자를 눌러도 오류 없이 프로필만 열고 도시는 그대로', async () => {
    render(<UserSearchList searchQuery="노마" />)
    fireEvent.click(screen.getByText('노마드킴'))

    expect(await screen.findByTestId('profile')).toHaveTextContent('u1')
    await waitFor(() => expect(h.maybeSingle).toHaveBeenCalledTimes(1))
    expect(useStore.getState().selectedCity?.name).toBe('Seoul')
  })

  it('되어야 함: 최근 글이 있으면 그 도시로 이동', async () => {
    h.latestPost = { city_id: 'tokyo' }
    render(<UserSearchList searchQuery="노마" />)
    fireEvent.click(screen.getByText('노마드킴'))

    await waitFor(() => expect(useStore.getState().selectedCity?.name).toBe('Tokyo'))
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
    expect(container.querySelector('img')).toHaveAttribute('src', 'https://api.dicebear.com/7.x/avataaars/svg?seed=u1')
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
})
