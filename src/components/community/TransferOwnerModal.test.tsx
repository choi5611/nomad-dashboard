import { render, screen, fireEvent, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Mock } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { toast } from 'sonner'
import type { User } from '@supabase/supabase-js'
import { useAuth } from '@/store/useAuth'
import TransferOwnerModal from './TransferOwnerModal'
import { defaultAvatar } from '@/utils/media'

// profiles 조회(select().in())는 멤버 프로필, rpc는 기록
const h = vi.hoisted(() => ({
  inIds: [] as string[],
  rpc: null as unknown as Mock<(...args: unknown[]) => Promise<unknown>>,
}))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => ({
      select: () => ({
        in: async (_col: string, ids: string[]) => {
          h.inIds = ids
          return { data: ids.map((id) => ({ id, username: `name-${id}`, avatar_url: null })), error: null }
        },
      }),
    }),
    rpc: (...args: unknown[]) => h.rpc(...args),
  },
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

const me = { id: 'me' } as User
beforeEach(() => {
  useAuth.setState({ user: me })
})

function renderModal() {
  const onTransferred = vi.fn()
  const onClose = vi.fn()
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const ui = (isOpen: boolean) => (
    <QueryClientProvider client={client}>
      <TransferOwnerModal isOpen={isOpen} onClose={onClose} roomId="r1" memberIds={['b', 'c']} onTransferred={onTransferred} />
    </QueryClientProvider>
  )
  const { rerender } = render(ui(true))
  return { onTransferred, onClose, setOpen: (isOpen: boolean) => rerender(ui(isOpen)) }
}

describe('TransferOwnerModal (실명 그룹 방장 넘기기)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    h.rpc = vi.fn(async () => ({ data: null, error: null }))
  })

  it('멤버를 고르고 확인하면 transfer_room_owner(방, 고른 멤버)', async () => {
    const { onTransferred, onClose } = renderModal()
    await userEvent.click(await screen.findByText('name-c'))
    expect(screen.getByText("'name-c'님에게 방장을 넘길까요? 넘기면 방 설정과 삭제는 새 방장만 할 수 있어요.")).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '넘기기' }))

    expect(h.inIds).toEqual(['b', 'c'])
    expect(h.rpc).toHaveBeenCalledWith('transfer_room_owner', { p_room_id: 'r1', p_new_owner: 'c' })
    expect(toast.success).toHaveBeenCalledWith("'name-c'님에게 방장을 넘겼어요")
    expect(onTransferred).toHaveBeenCalled()
    expect(onClose).toHaveBeenCalled()
  })

  it('BUG-34: 사진 없는 멤버의 기본 아바타는 다른 화면처럼 사용자 id로 (닉네임을 바꿔도 같은 얼굴)', async () => {
    renderModal()
    const img = (await screen.findByText('name-c')).previousElementSibling
    expect(img).toHaveAttribute('src', defaultAvatar('c'))
  })

  it('막혀야 함: 확인창에서 취소하면 요청하지 않는다', async () => {
    renderModal()
    await userEvent.click(await screen.findByText('name-b'))
    await userEvent.click(screen.getByRole('button', { name: '취소' }))
    expect(h.rpc).not.toHaveBeenCalled()
  })

  it('막혀야 함: 서버가 거부하면 오류 토스트, 창은 그대로', async () => {
    h.rpc = vi.fn(async () => ({ data: null, error: { message: 'new owner must be another member of the room' } }))
    const { onTransferred, onClose } = renderModal()
    await userEvent.click(await screen.findByText('name-b'))
    await userEvent.click(screen.getByRole('button', { name: '넘기기' }))
    expect(toast.error).toHaveBeenCalledWith('방장을 넘기지 못했어요: 방에 있는 다른 멤버에게만 넘길 수 있어요')
    expect(onTransferred).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('dialog: 방장 넘기기 창 위 확인창에서 Esc는 확인창만 닫는다 (A11Y-01)', async () => {
    const { onClose } = renderModal()
    expect(screen.getByRole('dialog', { name: '방장 넘기기' })).toBeInTheDocument()
    await userEvent.click(await screen.findByText('name-b'))
    expect(screen.getAllByRole('dialog', { name: '방장 넘기기' })).toHaveLength(2)

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    expect(onClose).not.toHaveBeenCalled()
    expect(h.rpc).not.toHaveBeenCalled()
  })

  it('UX-18: 넘기는 동안 확인창은 열린 채 버튼이 잠기고, 끝나면 닫힌다', async () => {
    let finish!: (v: unknown) => void
    h.rpc = vi.fn(() => new Promise((r) => { finish = r }))
    const { onClose } = renderModal()
    await userEvent.click(await screen.findByText('name-b'))
    await userEvent.click(screen.getByRole('button', { name: '넘기기' }))
    expect(screen.getByRole('button', { name: '넘기기' })).toBeDisabled()
    expect(screen.getAllByRole('dialog')).toHaveLength(2)

    await act(async () => finish({ data: null, error: null }))
    expect(onClose).toHaveBeenCalled()
  })
})

describe('TransferOwnerModal 창이 열린 채 로그아웃 (다른 탭·세션 만료 포함)', () => {
  let finish!: (v: unknown) => void
  beforeEach(() => {
    vi.clearAllMocks()
    h.rpc = vi.fn(async () => ({ data: null, error: null }))
  })
  const holdResponse = () => {
    h.rpc = vi.fn(() => new Promise((r) => { finish = r }))
  }
  async function startTransfer() {
    await userEvent.click(await screen.findByText('name-b'))
    await userEvent.click(screen.getByRole('button', { name: '넘기기' }))
  }

  it('로그아웃되면 창을 닫고 이유를 알린다', async () => {
    const { onClose } = renderModal()
    await screen.findByText('name-b')
    act(() => useAuth.setState({ user: null }))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(toast.info).toHaveBeenCalledWith('로그아웃되어 창을 닫았어요')
  })

  it('엣지: 확인창이 열린 채 로그아웃되면, 다시 열 때 앞서 고른 확인창이 바로 뜨지 않는다', async () => {
    const { setOpen } = renderModal()
    await userEvent.click(await screen.findByText('name-c'))
    expect(screen.getAllByRole('dialog')).toHaveLength(2)

    act(() => useAuth.setState({ user: null }))
    setOpen(false)
    act(() => useAuth.setState({ user: me }))
    setOpen(true)
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    expect(screen.queryByRole('button', { name: '넘기기' })).not.toBeInTheDocument()
  })

  it('막혀야 함: 로그인이 유지되면 닫지 않는다', async () => {
    const { onClose } = renderModal()
    await screen.findByText('name-b')
    act(() => useAuth.setState({ user: me, profile: null }))
    expect(onClose).not.toHaveBeenCalled()
    expect(toast.info).not.toHaveBeenCalled()
  })

  it('엣지: 넘기는 중 로그아웃 → 뒤늦게 성공 응답이 와도 성공 알림·내 방 목록 다시 받기(onTransferred)를 하지 않는다', async () => {
    holdResponse()
    const { onTransferred, onClose } = renderModal()
    await startTransfer()
    expect(h.rpc).toHaveBeenCalledTimes(1)

    act(() => useAuth.setState({ user: null }))
    await act(async () => finish({ data: null, error: null }))
    expect(toast.success).not.toHaveBeenCalled()
    expect(toast.error).not.toHaveBeenCalled()
    expect(onTransferred).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalledTimes(1) // 로그아웃으로 닫은 한 번뿐
  })

  it('엣지: 넘기는 중 로그아웃 → 실패 응답이 와도 오류 알림을 덧붙이지 않는다', async () => {
    holdResponse()
    renderModal()
    await startTransfer()
    act(() => useAuth.setState({ user: null }))
    await act(async () => finish({ data: null, error: { message: 'JWT expired' } }))
    expect(toast.error).not.toHaveBeenCalled()
    expect(toast.info).toHaveBeenCalledTimes(1)
  })

  it('엣지: 넘기는 중 다른 계정으로 바뀌면 결과를 버린다', async () => {
    holdResponse()
    const { onTransferred } = renderModal()
    await startTransfer()
    act(() => useAuth.setState({ user: { id: 'other' } as User }))
    await act(async () => finish({ data: null, error: null }))
    expect(toast.success).not.toHaveBeenCalled()
    expect(onTransferred).not.toHaveBeenCalled()
  })

  it('회귀: 로그인이 그대로면 응답이 늦어도 평소처럼 넘기고 닫는다', async () => {
    holdResponse()
    const { onTransferred, onClose } = renderModal()
    await startTransfer()
    await act(async () => finish({ data: null, error: null }))
    expect(toast.success).toHaveBeenCalledWith("'name-b'님에게 방장을 넘겼어요")
    expect(onTransferred).toHaveBeenCalled()
    expect(onClose).toHaveBeenCalled()
  })
})
