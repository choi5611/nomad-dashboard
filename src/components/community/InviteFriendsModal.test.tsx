import { render, screen, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { toast } from 'sonner'
import type { User } from '@supabase/supabase-js'
import type { Friend } from '@/types/friend'
import { useAuth } from '@/store/useAuth'
import InviteFriendsModal from './InviteFriendsModal'

// room_members upsert 호출(행, 옵션)을 기록하고, 서버 오류는 테스트가 정한다
const h = vi.hoisted(() => ({
  upserts: [] as { table: string; rows: unknown; opts: unknown }[],
  error: null as { code?: string; message: string } | null,
  // 있으면 서버 응답이 이 약속이 풀릴 때까지 늦게 온다 (요청 중 로그아웃 재현)
  gate: null as null | Promise<void>,
}))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) => ({
      upsert: async (rows: unknown, opts: unknown) => {
        h.upserts.push({ table, rows, opts })
        if (h.gate) await h.gate
        return { error: h.error }
      },
    }),
  },
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

const friend = (id: string): Friend => ({ id, friendship_id: `f-${id}`, username: id, avatar_url: null, status: 'accepted', isRequester: false })
const props = { isOpen: true, roomId: 'r1', currentMemberIds: ['me', 'dave'] }
const me = { id: 'me' } as User

beforeEach(() => {
  useAuth.setState({ user: me })
})

describe('InviteFriendsModal', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    h.upserts = []
    h.error = null
  })

  it('이미 방에 있는 친구는 목록에 없다', () => {
    render(<InviteFriendsModal {...props} friends={[friend('bob'), friend('dave')]} onClose={vi.fn()} onSuccess={vi.fn()} />)
    expect(screen.getByText('bob')).toBeInTheDocument()
    expect(screen.queryByText('dave')).not.toBeInTheDocument()
  })

  it('BUG-34: 사진 없는 친구의 기본 아바타는 다른 화면처럼 사용자 id로 (닉네임을 바꿔도 같은 얼굴)', () => {
    const renamed = { ...friend('bob'), username: '새이름' }
    render(<InviteFriendsModal {...props} friends={[renamed]} onClose={vi.fn()} onSuccess={vi.fn()} />)
    expect(screen.getByText('새이름').previousElementSibling).toHaveAttribute('src', 'https://api.dicebear.com/7.x/avataaars/svg?seed=bob')
  })

  it('기존 동작: 고른 친구를 한 번에 초대하고(이미 멤버는 무시) 창을 닫는다', async () => {
    const onClose = vi.fn()
    const onSuccess = vi.fn()
    render(<InviteFriendsModal {...props} friends={[friend('bob'), friend('carol')]} onClose={onClose} onSuccess={onSuccess} />)
    await userEvent.click(screen.getByText('bob'))
    await userEvent.click(screen.getByText('carol'))
    await userEvent.click(screen.getByRole('button', { name: 'Send Invitations (2)' }))

    expect(h.upserts).toEqual([{
      table: 'room_members',
      rows: [{ room_id: 'r1', user_id: 'bob' }, { room_id: 'r1', user_id: 'carol' }],
      opts: { onConflict: 'room_id,user_id', ignoreDuplicates: true },
    }])
    expect(toast.success).toHaveBeenCalledWith('2명의 친구를 초대했습니다!')
    expect(onSuccess).toHaveBeenCalled()
    expect(onClose).toHaveBeenCalled()
  })

  it('고른 뒤 목록에서 빠진 친구(친구 끊김·다른 사람이 먼저 초대)는 보내지 않는다', async () => {
    const { rerender } = render(<InviteFriendsModal {...props} friends={[friend('bob'), friend('carol')]} onClose={vi.fn()} onSuccess={vi.fn()} />)
    await userEvent.click(screen.getByText('bob'))
    await userEvent.click(screen.getByText('carol'))
    rerender(<InviteFriendsModal {...props} friends={[friend('carol')]} onClose={vi.fn()} onSuccess={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: 'Send Invitations (1)' }))

    expect(h.upserts[0].rows).toEqual([{ room_id: 'r1', user_id: 'carol' }])
    expect(toast.success).toHaveBeenCalledWith('1명의 친구를 초대했습니다!')
  })

  it('막혀야 함: 고른 친구가 모두 목록에서 빠지면 보낼 수 없다', async () => {
    const { rerender } = render(<InviteFriendsModal {...props} friends={[friend('bob')]} onClose={vi.fn()} onSuccess={vi.fn()} />)
    await userEvent.click(screen.getByText('bob'))
    rerender(<InviteFriendsModal {...props} friends={[]} onClose={vi.fn()} onSuccess={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Send Invitations (0)' })).toBeDisabled()
  })

  it('막혀야 함: 서버가 거부하면 오류 토스트, 창은 닫지 않는다', async () => {
    h.error = { code: '42501', message: 'new row violates row-level security policy for table "room_members"' }
    const onClose = vi.fn()
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<InviteFriendsModal {...props} friends={[friend('bob')]} onClose={onClose} onSuccess={vi.fn()} />)
    await userEvent.click(screen.getByText('bob'))
    await userEvent.click(screen.getByRole('button', { name: 'Send Invitations (1)' }))

    expect(toast.error).toHaveBeenCalledWith('초대 실패: 이 작업을 할 권한이 없어요')
    expect(onClose).not.toHaveBeenCalled()
    quiet.mockRestore()
  })
})

describe('InviteFriendsModal dialog (A11Y-01)', () => {
  it('이름이 붙은 dialog, Esc로 닫으면 고른 친구를 비워 다음에 다시 열 때 남지 않는다', async () => {
    const onClose = vi.fn()
    const { rerender } = render(<InviteFriendsModal {...props} friends={[friend('bob')]} onClose={onClose} onSuccess={vi.fn()} />)
    expect(screen.getByRole('dialog', { name: 'Invite Nomads' })).toBeInTheDocument()
    await userEvent.click(screen.getByText('bob'))
    await userEvent.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)

    rerender(<InviteFriendsModal {...props} isOpen={false} friends={[friend('bob')]} onClose={onClose} onSuccess={vi.fn()} />)
    rerender(<InviteFriendsModal {...props} friends={[friend('bob')]} onClose={onClose} onSuccess={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Send Invitations (0)' })).toBeDisabled()
  })
})

describe('InviteFriendsModal 창이 열린 채 로그아웃 (다른 탭·세션 만료 포함)', () => {
  let release!: () => void
  beforeEach(() => {
    vi.clearAllMocks()
    h.upserts = []
    h.error = null
    h.gate = null
  })
  const holdResponse = () => {
    h.gate = new Promise((r) => { release = r })
  }
  function setup() {
    const onClose = vi.fn()
    const onSuccess = vi.fn()
    const view = render(<InviteFriendsModal {...props} friends={[friend('bob')]} onClose={onClose} onSuccess={onSuccess} />)
    return { ...view, onClose, onSuccess }
  }

  it('로그아웃되면 창을 닫고 이유를 알리며, 고른 친구도 비운다', async () => {
    const { onClose, rerender, onSuccess } = setup()
    await userEvent.click(screen.getByText('bob'))
    act(() => useAuth.setState({ user: null }))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(toast.info).toHaveBeenCalledWith('로그아웃되어 창을 닫았어요')

    // 다시 로그인해 다시 열면 앞서 고른 친구가 남아 있지 않다
    act(() => useAuth.setState({ user: me }))
    rerender(<InviteFriendsModal {...props} isOpen={false} friends={[friend('bob')]} onClose={onClose} onSuccess={onSuccess} />)
    rerender(<InviteFriendsModal {...props} friends={[friend('bob')]} onClose={onClose} onSuccess={onSuccess} />)
    expect(screen.getByRole('button', { name: 'Send Invitations (0)' })).toBeDisabled()
  })

  it('막혀야 함: 로그인이 유지되면(다른 상태 변화) 닫지 않는다', () => {
    const { onClose } = setup()
    act(() => useAuth.setState({ user: me, profile: null }))
    expect(onClose).not.toHaveBeenCalled()
    expect(toast.info).not.toHaveBeenCalled()
  })

  it('막혀야 함: 닫혀 있는 창은 로그아웃돼도 아무것도 하지 않는다', () => {
    const onClose = vi.fn()
    render(<InviteFriendsModal {...props} isOpen={false} friends={[friend('bob')]} onClose={onClose} onSuccess={vi.fn()} />)
    act(() => useAuth.setState({ user: null }))
    expect(onClose).not.toHaveBeenCalled()
    expect(toast.info).not.toHaveBeenCalled()
  })

  it('엣지: 초대 요청 중 로그아웃 → 뒤늦게 성공 응답이 와도 성공 알림·후속 처리(onSuccess)를 하지 않는다', async () => {
    holdResponse()
    const { onClose, onSuccess } = setup()
    await userEvent.click(screen.getByText('bob'))
    await userEvent.click(screen.getByRole('button', { name: 'Send Invitations (1)' }))
    expect(h.upserts).toHaveLength(1)

    act(() => useAuth.setState({ user: null }))
    await act(async () => release())
    expect(toast.success).not.toHaveBeenCalled()
    expect(toast.error).not.toHaveBeenCalled()
    expect(onSuccess).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalledTimes(1) // 로그아웃으로 닫은 한 번뿐
  })

  it('엣지: 초대 요청 중 로그아웃 → 실패 응답이 와도 "초대 실패"를 덧붙이지 않는다', async () => {
    holdResponse()
    h.error = { code: '42501', message: 'new row violates row-level security policy for table "room_members"' }
    setup()
    await userEvent.click(screen.getByText('bob'))
    await userEvent.click(screen.getByRole('button', { name: 'Send Invitations (1)' }))
    act(() => useAuth.setState({ user: null }))
    await act(async () => release())
    expect(toast.error).not.toHaveBeenCalled()
    expect(toast.info).toHaveBeenCalledTimes(1)
  })

  it('엣지: 초대 요청 중 다른 계정으로 바뀌면 결과를 버린다', async () => {
    holdResponse()
    const { onSuccess } = setup()
    await userEvent.click(screen.getByText('bob'))
    await userEvent.click(screen.getByRole('button', { name: 'Send Invitations (1)' }))
    act(() => useAuth.setState({ user: { id: 'other' } as User }))
    await act(async () => release())
    expect(toast.success).not.toHaveBeenCalled()
    expect(onSuccess).not.toHaveBeenCalled()
  })

  it('회귀: 로그인이 그대로면 응답이 늦어도 평소처럼 성공 처리', async () => {
    holdResponse()
    const { onClose, onSuccess } = setup()
    await userEvent.click(screen.getByText('bob'))
    await userEvent.click(screen.getByRole('button', { name: 'Send Invitations (1)' }))
    await act(async () => release())
    expect(toast.success).toHaveBeenCalledWith('1명의 친구를 초대했습니다!')
    expect(onSuccess).toHaveBeenCalled()
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
