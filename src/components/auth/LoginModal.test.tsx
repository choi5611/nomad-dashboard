import { act, render, screen, fireEvent, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { useState } from 'react'
import { toast } from 'sonner'
import { supabase } from '@/lib/supabase'
import LoginModal from './LoginModal'
import { useLocale } from '@/store/useLocale'

vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      signUp: vi.fn(async () => ({ error: null })),
      signInWithPassword: vi.fn(async () => ({ error: null })),
      signInWithOAuth: vi.fn(async () => ({ error: null })),
      resetPasswordForEmail: vi.fn(async () => ({ data: {}, error: null })),
    },
  },
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const auth = vi.mocked(supabase.auth)

beforeEach(() => {
  vi.clearAllMocks()
})

function renderOpen() {
  const onClose = vi.fn()
  render(<LoginModal isOpen onClose={onClose} />)
  return { onClose, user: userEvent.setup() }
}

// 여는 버튼 → 모달 → 닫기까지 (포커스 복귀 확인용)
function Opener() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button onClick={() => setOpen(true)}>Login</button>
      <LoginModal isOpen={open} onClose={() => setOpen(false)} />
    </>
  )
}

describe('LoginModal 닫기·포커스 (UX-17)', () => {
  it('이름이 붙은 모달 dialog로 열리고 창에 포커스가 간다', () => {
    renderOpen()
    const dialog = screen.getByRole('dialog', { name: '반가워요, 여행자님!' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog).toHaveFocus()
  })

  it('Esc로 닫힌다', async () => {
    const { onClose, user } = renderOpen()
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('바깥(흐린 배경)을 누르면 닫힌다', () => {
    const { onClose } = renderOpen()
    const backdrop = screen.getByTestId('dialog-backdrop')
    fireEvent.pointerDown(backdrop)
    fireEvent.click(backdrop)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('막혀야 함: 창 안을 누르거나 입력칸에서 시작해 배경에서 뗀 드래그는 닫지 않는다', () => {
    const { onClose } = renderOpen()
    const backdrop = screen.getByTestId('dialog-backdrop')
    fireEvent.pointerDown(screen.getByRole('dialog'))
    fireEvent.click(screen.getByRole('dialog'))
    fireEvent.pointerDown(screen.getByLabelText('이메일 주소'))
    fireEvent.click(backdrop)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('Tab은 창 안에서 돈다 (마지막 → 첫 번째, Shift+Tab 첫 번째 → 마지막)', async () => {
    const { user } = renderOpen()
    const close = screen.getByRole('button', { name: '닫기' })
    const last = screen.getByRole('button', { name: '회원가입하기' })
    last.focus()
    await user.tab()
    expect(close).toHaveFocus()
    await user.tab({ shift: true })
    expect(last).toHaveFocus()
  })

  it('닫으면 열었던 버튼으로 포커스가 돌아간다', async () => {
    const user = userEvent.setup()
    render(<Opener />)
    const opener = screen.getByRole('button', { name: 'Login' })
    await user.click(opener)
    expect(screen.getByRole('dialog')).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(opener).toHaveFocus()
  })

  it('닫혀 있으면 아무것도 그리지 않는다', () => {
    render(<LoginModal isOpen={false} onClose={vi.fn()} />)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('LoginModal 자동완성·가입 비밀번호 확인 (UX-17)', () => {
  it('로그인은 username + current-password', () => {
    renderOpen()
    expect(screen.getByLabelText('이메일 주소')).toHaveAttribute('autocomplete', 'username')
    expect(screen.getByLabelText('비밀번호')).toHaveAttribute('autocomplete', 'current-password')
    expect(screen.queryByLabelText('비밀번호 확인')).toBeNull()
  })

  it('가입은 new-password 두 칸', async () => {
    const { user } = renderOpen()
    expect(screen.queryByText(/접속 국가/)).toBeNull() // 로그인 화면에는 고지 없음
    await user.click(screen.getByRole('button', { name: '회원가입하기' }))
    expect(screen.getByRole('dialog', { name: '계정 만들기' })).toBeInTheDocument()
    expect(screen.getByText('가입하면 다른 사용자에게 접속 국가(나라 단위)가 국기로, 가입 국가와 나라가 바뀐 횟수가 프로필에 보여요.')).toBeInTheDocument()
    expect(screen.getByLabelText('비밀번호')).toHaveAttribute('autocomplete', 'new-password')
    expect(screen.getByLabelText('비밀번호 확인')).toHaveAttribute('autocomplete', 'new-password')
  })

  it('두 비밀번호가 같으면 가입 요청을 보낸다', async () => {
    const { user } = renderOpen()
    await user.click(screen.getByRole('button', { name: '회원가입하기' }))
    await user.type(screen.getByLabelText('이메일 주소'), 'a@b.co')
    await user.type(screen.getByLabelText('비밀번호'), 'secret12')
    await user.type(screen.getByLabelText('비밀번호 확인'), 'secret12')
    await user.click(screen.getByRole('button', { name: '가입하기' }))
    expect(auth.signUp).toHaveBeenCalledWith({ email: 'a@b.co', password: 'secret12' })
  })

  it('막혀야 함: 두 비밀번호가 다르면 가입 요청을 보내지 않고 알린다', async () => {
    const { user } = renderOpen()
    await user.click(screen.getByRole('button', { name: '회원가입하기' }))
    await user.type(screen.getByLabelText('이메일 주소'), 'a@b.co')
    await user.type(screen.getByLabelText('비밀번호'), 'secret12')
    await user.type(screen.getByLabelText('비밀번호 확인'), 'secret13')
    await user.click(screen.getByRole('button', { name: '가입하기' }))
    expect(auth.signUp).not.toHaveBeenCalled()
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('서로 달라요'))
  })

  it('로그인 실패는 한국어 안내로, 창은 닫지 않는다', async () => {
    auth.signInWithPassword.mockResolvedValueOnce({ data: { user: null, session: null }, error: { code: 'invalid_credentials', message: 'Invalid login credentials', status: 400 } } as never)
    const { onClose, user } = renderOpen()
    await user.type(screen.getByLabelText('이메일 주소'), 'a@b.co')
    await user.type(screen.getByLabelText('비밀번호'), 'wrong')
    await user.click(screen.getByRole('button', { name: '로그인' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('이메일 또는 비밀번호가 맞지 않아요.'))
    expect(onClose).not.toHaveBeenCalled()
  })

  it('로그인 성공이면 닫는다', async () => {
    const { onClose, user } = renderOpen()
    await user.type(screen.getByLabelText('이메일 주소'), 'a@b.co')
    await user.type(screen.getByLabelText('비밀번호'), 'right')
    await user.click(screen.getByRole('button', { name: '로그인' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
  })
})

describe('LoginModal 비밀번호 찾기 (UX-02)', () => {
  async function openForgot() {
    const r = renderOpen()
    await r.user.click(screen.getByRole('button', { name: '비밀번호를 잊으셨나요?' }))
    return r
  }

  it('비밀번호 찾기 화면은 이메일 칸만 있고 소셜 로그인은 없다', async () => {
    await openForgot()
    expect(screen.getByRole('dialog', { name: '비밀번호 찾기' })).toBeInTheDocument()
    expect(screen.getByLabelText('이메일 주소')).toBeInTheDocument()
    expect(screen.queryByLabelText('비밀번호')).toBeNull()
    expect(screen.queryByRole('button', { name: /Google/ })).toBeNull()
  })

  it('이 앱 주소로 돌아오는 재설정 메일을 요청하고, 가입 여부를 드러내지 않는 안내 뒤 로그인 화면으로', async () => {
    const { user, onClose } = await openForgot()
    await user.type(screen.getByLabelText('이메일 주소'), 'a@b.co')
    await user.click(screen.getByRole('button', { name: '재설정 링크 보내기' }))
    expect(auth.resetPasswordForEmail).toHaveBeenCalledWith('a@b.co', { redirectTo: window.location.origin })
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('재설정 메일을 보냈어요.', expect.objectContaining({ description: expect.stringContaining('가입한 이메일이면') })))
    expect(screen.getByRole('dialog', { name: '반가워요, 여행자님!' })).toBeInTheDocument()
    expect(screen.getByLabelText('이메일 주소')).toHaveValue('a@b.co') // 입력한 이메일은 그대로
    expect(onClose).not.toHaveBeenCalled()
    expect(auth.signInWithPassword).not.toHaveBeenCalled()
  })

  it('막혀야 함: 메일 발송 한도에 걸리면 한국어 이유를 보여 주고 화면에 남는다', async () => {
    auth.resetPasswordForEmail.mockResolvedValueOnce({ data: null, error: { code: 'over_email_send_rate_limit', status: 429, message: 'email rate limit exceeded' } } as never)
    const { user } = await openForgot()
    await user.type(screen.getByLabelText('이메일 주소'), 'a@b.co')
    await user.click(screen.getByRole('button', { name: '재설정 링크 보내기' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('메일을 너무 자주')))
    expect(toast.success).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: '비밀번호 찾기' })).toBeInTheDocument()
  })

  it('막혀야 함: 이메일이 비어 있으면 요청하지 않는다', async () => {
    const { user } = await openForgot()
    await user.click(screen.getByRole('button', { name: '재설정 링크 보내기' }))
    expect(auth.resetPasswordForEmail).not.toHaveBeenCalled()
  })

  it('화면을 바꾸면(누른 버튼이 사라져도) 포커스가 창에 남아 Esc·Tab이 계속 동작한다', async () => {
    const { user, onClose } = await openForgot()
    expect(screen.getByRole('dialog')).toHaveFocus()
    await user.tab()
    expect(screen.getByRole('button', { name: '닫기' })).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('엣지: 포커스가 창 밖(body)으로 빠져도 Tab은 창 안 첫 버튼으로, Esc는 닫기', async () => {
    const { user, onClose } = renderOpen()
    ;(document.activeElement as HTMLElement).blur()
    expect(document.body).toHaveFocus()
    await user.tab()
    expect(screen.getByRole('button', { name: '닫기' })).toHaveFocus()
    ;(document.activeElement as HTMLElement).blur()
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('로그인하기로 돌아갈 수 있다', async () => {
    const { user } = await openForgot()
    await user.click(screen.getByRole('button', { name: '로그인하기' }))
    expect(screen.getByRole('dialog', { name: '반가워요, 여행자님!' })).toBeInTheDocument()
  })
})

describe('LoginModal 화면 언어 (D-56)', () => {
  afterEach(async () => {
    await act(() => useLocale.getState().setLocale('ko'))
  })

  it('영어를 고르면 제목·입력칸·버튼·오류 안내가 영어로', async () => {
    await act(() => useLocale.getState().setLocale('en'))
    auth.signInWithPassword.mockResolvedValueOnce({ data: { user: null, session: null }, error: { message: 'Invalid login credentials' } } as never)
    const { user } = renderOpen()
    expect(screen.getByRole('dialog', { name: 'Hello, traveler!' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument()
    await user.type(screen.getByLabelText('Email address'), 'a@b.co')
    await user.type(screen.getByLabelText('Password'), 'wrong')
    await user.click(screen.getByRole('button', { name: 'Log in' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Wrong email or password.'))
    await user.click(screen.getByRole('button', { name: 'Sign up' }))
    expect(screen.getByRole('dialog', { name: 'Create account' })).toBeInTheDocument()
  })
})
