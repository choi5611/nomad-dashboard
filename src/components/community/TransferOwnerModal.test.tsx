import { render, screen, fireEvent, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Mock } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { toast } from 'sonner'
import TransferOwnerModal from './TransferOwnerModal'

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
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

function renderModal() {
  const onTransferred = vi.fn()
  const onClose = vi.fn()
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TransferOwnerModal isOpen onClose={onClose} roomId="r1" memberIds={['b', 'c']} onTransferred={onTransferred} />
    </QueryClientProvider>,
  )
  return { onTransferred, onClose }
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
    expect(img).toHaveAttribute('src', 'https://api.dicebear.com/7.x/avataaars/svg?seed=c')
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
