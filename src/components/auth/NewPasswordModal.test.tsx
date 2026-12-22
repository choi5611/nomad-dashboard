import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { toast } from 'sonner'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/store/useAuth'
import NewPasswordModal from './NewPasswordModal'

vi.mock('@/lib/supabase', () => ({
  supabase: { auth: { updateUser: vi.fn(async () => ({ data: {}, error: null })) } },
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const updateUser = vi.mocked(supabase.auth.updateUser)

beforeEach(() => {
  vi.clearAllMocks()
  useAuth.setState({ user: { id: 'u1', email: 'me@b.co' } as never })
})

async function fill(a: string, b: string) {
  const onClose = vi.fn()
  const user = userEvent.setup()
  render(<NewPasswordModal onClose={onClose} />)
  await user.type(screen.getByLabelText('새 비밀번호'), a)
  await user.type(screen.getByLabelText('새 비밀번호 확인'), b)
  await user.click(screen.getByRole('button', { name: '비밀번호 바꾸기' }))
  return onClose
}

describe('NewPasswordModal (UX-02)', () => {
  it('어느 계정인지 보여 주고 비밀번호 관리자용 username·new-password 자동완성을 단다', () => {
    render(<NewPasswordModal onClose={vi.fn()} />)
    expect(screen.getByRole('dialog', { name: '새 비밀번호 설정' })).toBeInTheDocument()
    expect(screen.getByLabelText('계정 이메일')).toHaveValue('me@b.co')
    expect(screen.getByLabelText('계정 이메일')).toHaveAttribute('autocomplete', 'username')
    expect(screen.getByLabelText('새 비밀번호')).toHaveAttribute('autocomplete', 'new-password')
  })

  it('두 칸이 같으면 새 비밀번호를 저장하고 닫는다', async () => {
    const onClose = await fill('newpass1', 'newpass1')
    expect(updateUser).toHaveBeenCalledWith({ password: 'newpass1' })
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(toast.success).toHaveBeenCalled()
  })

  it('막혀야 함: 두 칸이 다르면 저장하지 않는다', async () => {
    const onClose = await fill('newpass1', 'newpass2')
    expect(updateUser).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('서로 달라요'))
  })

  it('6자 미만은 브라우저가 막도록 minLength (jsdom은 minLength 검증을 안 해서 속성으로 확인, 서버도 weak_password로 거절)', () => {
    render(<NewPasswordModal onClose={vi.fn()} />)
    expect(screen.getByLabelText('새 비밀번호')).toHaveAttribute('minlength', '6')
  })

  it('서버가 거절하면(이전과 같은 비밀번호) 이유를 보여 주고 창을 유지한다', async () => {
    updateUser.mockResolvedValueOnce({ data: { user: null }, error: { code: 'same_password', status: 422, message: 'New password should be different from the old password.' } } as never)
    const onClose = await fill('samepass', 'samepass')
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('다른 비밀번호')))
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: '비밀번호 바꾸기' })).toBeEnabled()
  })
})
