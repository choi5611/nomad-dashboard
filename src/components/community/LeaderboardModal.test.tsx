import type { ReactNode } from 'react'
import { render, screen, act, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { User } from '@supabase/supabase-js'
import { useAuth } from '@/store/useAuth'
import LeaderboardModal from './LeaderboardModal'

// 프로필 목록 조회를 기록하고, 응답은 테스트가 정한다
const h = vi.hoisted(() => ({
  calls: [] as string[],
  blocked: new Set<string>(),
  result: { data: [] as unknown[] | null, error: null as unknown },
}))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: async (name: string) => {
      h.calls.push(name)
      return h.result
    },
  },
}))
vi.mock('@/hooks/useBlocks', () => ({ useBlocks: () => ({ blockedIds: h.blocked }) }))

const row = (id: string, xp: number) => ({ id, username: `name-${id}`, avatar_url: null, country_code: 'KR', xp })

let client: QueryClient
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
const settle = () => act(() => new Promise((r) => setTimeout(r, 10)))

beforeEach(() => {
  h.calls = []
  h.blocked = new Set()
  h.result = { data: [row('a', 300), row('me', 120)], error: null }
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  useAuth.setState({ user: { id: 'me' } as User, profile: null })
})

describe('LeaderboardModal (PERF-12)', () => {
  it('막혀야 함: 닫혀 있으면 순위를 받지 않는다 (앱 시작 때 프로필 100개를 받지 않게)', async () => {
    render(<LeaderboardModal isOpen={false} onClose={vi.fn()} />, { wrapper })
    await settle()

    expect(h.calls).toHaveLength(0)
  })

  it('되어야 함: 열면 화면에 쓰는 칸만 받아 순위와 내 순위를 보여 준다', async () => {
    const { rerender } = render(<LeaderboardModal isOpen={false} onClose={vi.fn()} />, { wrapper })
    rerender(<LeaderboardModal isOpen onClose={vi.fn()} />)

    expect(await screen.findByText('name-a')).toBeInTheDocument()
    expect(screen.getByText('나의 순위')).toBeInTheDocument()
    // QA 테스트 계정(D-82)·이용 정지 중인 사람은 서버 함수가 뺀다 (표를 직접 읽으면 순위에 보임)
    expect(h.calls).toEqual(['get_leaderboard'])
    // 나라 코드는 서버가 정한 접속 국가라고 밝힌다
    expect(screen.getAllByRole('img', { name: '접속 국가: 대한민국' })[0]).toHaveAttribute('title', '접속 국가: 대한민국')
    expect(screen.getAllByRole('img', { name: '접속 국가: 대한민국' })[0]).toHaveTextContent('🇰🇷') // 글자 KR이 아니라 국기
  })

  it('BUG-18: 내 칸은 100명 안 순위 — 예전엔 받은 100명 중 비율이라 2명이면 "상위 100%"', async () => {
    render(<LeaderboardModal isOpen onClose={vi.fn()} />, { wrapper })
    expect(await screen.findByText('TOP 100 중 2위')).toBeInTheDocument()
    expect(screen.queryByText(/%/)).toBeNull()
  })

  it('BUG-18 엣지: 100위 밖이면(목록에 없음) 내 칸이 사라지지 않고 "TOP 100 밖"과 내 XP', async () => {
    h.result = { data: [row('a', 300)], error: null }
    useAuth.setState({ profile: { id: 'me', username: 'me', avatar_url: null, xp: 5 } as never })
    render(<LeaderboardModal isOpen onClose={vi.fn()} />, { wrapper })
    expect(await screen.findByText('TOP 100 밖')).toBeInTheDocument()
    expect(screen.getByText('—')).toBeInTheDocument()
    expect(screen.getByText('5 XP')).toBeInTheDocument()
  })

  it('막혀야 함: 로그아웃 상태면 내 칸 없음', async () => {
    useAuth.setState({ user: null, profile: null })
    render(<LeaderboardModal isOpen onClose={vi.fn()} />, { wrapper })
    expect(await screen.findByText('name-a')).toBeInTheDocument()
    expect(screen.queryByText('나의 순위')).toBeNull()
  })

  it('BUG-17: 등급은 프로필과 같은 이름 (XP 300 → 꾸준한 여행자, 120 → 활발한 항해자) — 예전엔 화면마다 다른 레벨 숫자(XP/100+1)', async () => {
    render(<LeaderboardModal isOpen onClose={vi.fn()} />, { wrapper })
    expect(await screen.findByText('꾸준한 여행자')).toBeInTheDocument()
    expect(screen.getAllByText('활발한 항해자').length).toBeGreaterThan(0)
    expect(screen.queryByText(/레벨/)).toBeNull()
  })

  it('막혀야 함: 조회가 실패하면 빈 목록 대신 안내, 다시 시도하면 보인다', async () => {
    h.result = { data: null, error: { message: 'boom' } }
    render(<LeaderboardModal isOpen onClose={vi.fn()} />, { wrapper })

    expect(await screen.findByText('순위를 불러오지 못했어요.')).toBeInTheDocument()
    h.result = { data: [row('a', 300)], error: null }
    await userEvent.click(screen.getByRole('button', { name: '다시 시도' }))
    expect(await screen.findByText('name-a')).toBeInTheDocument()
  })

  it('엣지: 닫혀 있을 때 누른 Esc에는 반응하지 않고, 열려 있으면 닫는다', () => {
    const onClose = vi.fn()
    const { rerender } = render(<LeaderboardModal isOpen={false} onClose={onClose} />, { wrapper })
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).not.toHaveBeenCalled()

    rerender(<LeaderboardModal isOpen onClose={onClose} />)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

describe('LeaderboardModal dialog (A11Y-01, UX-19)', () => {
  it('이름이 붙은 dialog가 body로 떠서(사이드바 transform에 갇히지 않음) 배경을 누르면 닫힌다', () => {
    const onClose = vi.fn()
    const { container } = render(<LeaderboardModal isOpen onClose={onClose} />, { wrapper })
    const dialog = screen.getByRole('dialog', { name: '노마드 랭킹' })
    expect(container.contains(dialog)).toBe(false)

    const backdrop = screen.getByTestId('dialog-backdrop')
    fireEvent.pointerDown(backdrop)
    fireEvent.click(backdrop)
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

describe('LeaderboardModal 차단한 사람 (R8)', () => {
  it('되어야 함: 내가 차단한 사람은 안 보이고, 내 순위와 다른 사람 순위 숫자는 그대로', async () => {
    h.result = { data: [row('a', 300), row('bad', 250), row('b', 200), row('c', 150), row('me', 120)], error: null }
    h.blocked = new Set(['bad'])
    render(<LeaderboardModal isOpen onClose={vi.fn()} />, { wrapper })
    expect(await screen.findByText('name-a')).toBeInTheDocument()
    expect(screen.queryByText('name-bad')).toBeNull()
    expect(screen.getByText('name-c').closest('.rounded-xl')).toHaveTextContent(/^4/)
    expect(screen.getByText('TOP 100 중 5위')).toBeInTheDocument()
  })
})
