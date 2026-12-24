import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { toast } from 'sonner'
import type { BlockedUser } from '@/hooks/useBlocks'
import BlockedUsersList from './BlockedUsersList'

const h = vi.hoisted(() => ({
  state: { blocks: [] as BlockedUser[], isLoading: false, isError: false },
  unblock: vi.fn(async (_id: string) => {}),
  refetch: vi.fn(),
}))
vi.mock('@/hooks/useBlocks', () => ({ useBlocks: () => ({ ...h.state, unblock: h.unblock, refetch: h.refetch }) }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const blocked = (id: string, username: string | null = `user-${id}`): BlockedUser => ({
  blocked_id: id, created_at: '2026-12-20T03:00:00Z', blocked: username ? { username, avatar_url: null } : null,
})

beforeEach(() => {
  vi.clearAllMocks()
  h.state = { blocks: [], isLoading: false, isError: false }
})

describe('BlockedUsersList (설정 → 차단한 사용자)', () => {
  it('엣지: 아무도 차단하지 않았으면 빈 안내', () => {
    render(<BlockedUsersList />)
    expect(screen.getByText('차단한 사용자가 없어요.')).toBeInTheDocument()
  })

  it('막혀야 함: 조회 실패는 "없음"이 아니라 실패 안내 + 다시 시도', async () => {
    h.state.isError = true
    render(<BlockedUsersList />)
    expect(screen.queryByText('차단한 사용자가 없어요.')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: '다시 시도' }))
    expect(h.refetch).toHaveBeenCalled()
  })

  it('되어야 함: 이름·차단한 날짜, 해제는 확인 창(친구는 안 돌아옴)을 거쳐 그 사람만', async () => {
    h.state.blocks = [blocked('a'), blocked('b', null)]
    render(<BlockedUsersList />)
    expect(screen.getByText('user-a')).toBeInTheDocument()
    expect(screen.getByText('알 수 없는 사용자')).toBeInTheDocument() // 프로필을 못 읽어도 해제는 할 수 있게
    expect(screen.getAllByText(/차단$/)).toHaveLength(2)

    await userEvent.click(screen.getByRole('button', { name: 'user-a 차단 해제' }))
    const confirm = screen.getByRole('dialog', { name: 'user-a님 차단을 해제할까요?' })
    expect(confirm).toHaveTextContent('친구는 자동으로 돌아오지 않아요')
    await userEvent.click(within(confirm).getByRole('button', { name: '해제하기' }))

    expect(h.unblock).toHaveBeenCalledWith('a')
    expect(h.unblock).toHaveBeenCalledTimes(1)
    expect(toast.success).toHaveBeenCalledWith('user-a님 차단을 해제했어요')
  })

  it('막혀야 함: 취소하면 해제하지 않는다 / 실패하면 알린다', async () => {
    h.state.blocks = [blocked('a')]
    render(<BlockedUsersList />)
    await userEvent.click(screen.getByRole('button', { name: 'user-a 차단 해제' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '취소' }))
    expect(h.unblock).not.toHaveBeenCalled()

    h.unblock.mockRejectedValueOnce({ message: 'Failed to fetch' })
    await userEvent.click(screen.getByRole('button', { name: 'user-a 차단 해제' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '해제하기' }))
    expect(toast.error).toHaveBeenCalledWith('차단을 해제하지 못했어요: 인터넷 연결을 확인해 주세요')
  })

  it('엣지: 10명까지는 찾기 칸이 없고, 넘으면 이름으로 찾는다', async () => {
    h.state.blocks = Array.from({ length: 10 }, (_, i) => blocked(`${i}`))
    const { rerender } = render(<BlockedUsersList />)
    expect(screen.queryByRole('searchbox')).toBeNull()

    h.state.blocks = [...h.state.blocks, blocked('x', 'Minho')]
    rerender(<BlockedUsersList />)
    await userEvent.type(screen.getByRole('searchbox', { name: '차단한 사용자 이름으로 찾기' }), 'minho')
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
    expect(screen.getByText('Minho')).toBeInTheDocument()
    await userEvent.clear(screen.getByRole('searchbox'))
    await userEvent.type(screen.getByRole('searchbox'), '없는이름')
    expect(screen.getByText('찾는 이름이 없어요.')).toBeInTheDocument()
  })
})
