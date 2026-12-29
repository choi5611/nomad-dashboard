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
// Cloudflare 위젯 대신: 누르면 통과/실패를 흉내 내는 버튼 두 개
const { captchaReset } = vi.hoisted(() => ({ captchaReset: vi.fn() }))
vi.mock('@marsidev/react-turnstile', async () => {
  const { forwardRef, useImperativeHandle } = await import('react')
  type Props = { onSuccess: (token: string) => void; onError: () => void }
  return {
    Turnstile: forwardRef<unknown, Props>(function Turnstile({ onSuccess, onError }, ref) {
      useImperativeHandle(ref, () => ({ reset: captchaReset }))
      return (
        <>
          <button type="button" onClick={() => onSuccess('captcha-token')}>captcha-pass</button>
          <button type="button" onClick={() => onError()}>captcha-fail</button>
        </>
      )
    }),
  }
})

const auth = vi.mocked(supabase.auth)

beforeEach(() => {
  vi.clearAllMocks()
  // 기본은 위젯 없는 빌드. 환경 변수(CI 등)에 기대지 않게 (D-88 묶음에서만 키를 넣음)
  vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '')
})

afterEach(() => vi.unstubAllEnvs())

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
    // 맨 끝은 창 아래 고지의 개인정보 처리방침 링크 (D-58)
    const last = screen.getByRole('link', { name: '개인정보 처리방침' })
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
    // 가입 인증 메일을 화면 언어로 (메일 템플릿이 user_metadata.locale을 봄 — supabase/templates/)
    expect(auth.signUp).toHaveBeenCalledWith({ email: 'a@b.co', password: 'secret12', options: { captchaToken: undefined, data: { locale: 'ko' } } })
    // 구글·깃허브로 이미 가입한 이메일이면 서버가 메일을 안 보내고 성공만 줌 → 가입 여부는 숨기고 다른 길을 알림 (todo2 D-18)
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('확인 메일을 보냈어요!', expect.objectContaining({ description: expect.stringContaining('메일이 안 오면 구글·깃허브 로그인이나 비밀번호 찾기') })))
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
    expect(auth.resetPasswordForEmail).toHaveBeenCalledWith('a@b.co', { redirectTo: window.location.origin, captchaToken: undefined })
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

  it('영어 화면에서 가입하면 인증 메일도 영어로 오게 locale=en을 함께 보낸다', async () => {
    await act(() => useLocale.getState().setLocale('en'))
    const { user } = renderOpen()
    await user.click(screen.getByRole('button', { name: 'Sign up' }))
    await user.type(screen.getByLabelText('Email address'), 'a@b.co')
    await user.type(screen.getByLabelText('Password'), 'secret12')
    await user.type(screen.getByLabelText('Confirm password'), 'secret12')
    await user.click(screen.getByRole('button', { name: 'Sign up' }))
    expect(auth.signUp).toHaveBeenCalledWith({ email: 'a@b.co', password: 'secret12', options: { captchaToken: undefined, data: { locale: 'en' } } })
  })
})

describe('LoginModal 봇 방지 CAPTCHA (D-88)', () => {
  async function fillSignin(user: ReturnType<typeof userEvent.setup>) {
    await user.type(screen.getByLabelText('이메일 주소'), 'a@b.co')
    await user.type(screen.getByLabelText('비밀번호'), 'secret12')
  }

  it('키가 없는 빌드(개발·로컬)에선 위젯 없이 바로 보낸다', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '')
    const { user } = renderOpen()
    expect(screen.queryByRole('button', { name: 'captcha-pass' })).toBeNull()
    await fillSignin(user)
    await user.click(screen.getByRole('button', { name: '로그인' }))
    expect(auth.signInWithPassword).toHaveBeenCalledWith({ email: 'a@b.co', password: 'secret12', options: { captchaToken: undefined } })
  })

  it('키가 있으면 확인 전에는 보낼 수 없고, 확인하면 토큰을 같이 보낸다', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'site-key')
    const { user } = renderOpen()
    await fillSignin(user)
    expect(screen.getByRole('button', { name: '로그인' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'captcha-pass' }))
    expect(screen.getByRole('button', { name: '로그인' })).toBeEnabled()
    await user.click(screen.getByRole('button', { name: '로그인' }))
    expect(auth.signInWithPassword).toHaveBeenCalledWith({ email: 'a@b.co', password: 'secret12', options: { captchaToken: 'captcha-token' } })
  })

  it('토큰은 한 번만 쓰여서, 실패한 시도 뒤 위젯을 새로 받고 버튼이 다시 잠긴다', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'site-key')
    auth.signInWithPassword.mockResolvedValueOnce({ data: { user: null, session: null }, error: { code: 'invalid_credentials', message: 'Invalid login credentials', status: 400 } } as never)
    const { user } = renderOpen()
    await fillSignin(user)
    await user.click(screen.getByRole('button', { name: 'captcha-pass' }))
    await user.click(screen.getByRole('button', { name: '로그인' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalled())
    expect(captchaReset).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: '로그인' })).toBeDisabled()
  })

  it('막혀야 함: 비밀번호 확인이 달라 요청을 안 보냈으면 토큰을 버리지 않는다', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'site-key')
    const { user } = renderOpen()
    await user.click(screen.getByRole('button', { name: '회원가입하기' }))
    await user.type(screen.getByLabelText('이메일 주소'), 'a@b.co')
    await user.type(screen.getByLabelText('비밀번호'), 'secret12')
    await user.type(screen.getByLabelText('비밀번호 확인'), 'secret13')
    await user.click(screen.getByRole('button', { name: 'captcha-pass' }))
    await user.click(screen.getByRole('button', { name: '가입하기' }))
    expect(auth.signUp).not.toHaveBeenCalled()
    expect(captchaReset).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: '가입하기' })).toBeEnabled()
  })

  it('가입과 비밀번호 찾기에도 토큰을 보낸다', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'site-key')
    const { user } = renderOpen()
    await user.click(screen.getByRole('button', { name: '회원가입하기' }))
    await user.type(screen.getByLabelText('이메일 주소'), 'a@b.co')
    await user.type(screen.getByLabelText('비밀번호'), 'secret12')
    await user.type(screen.getByLabelText('비밀번호 확인'), 'secret12')
    await user.click(screen.getByRole('button', { name: 'captcha-pass' }))
    await user.click(screen.getByRole('button', { name: '가입하기' }))
    expect(auth.signUp).toHaveBeenCalledWith({ email: 'a@b.co', password: 'secret12', options: { captchaToken: 'captcha-token', data: { locale: 'ko' } } })

    await user.click(screen.getByRole('button', { name: '로그인하기' }))
    await user.click(screen.getByRole('button', { name: '비밀번호를 잊으셨나요?' }))
    await user.click(screen.getByRole('button', { name: 'captcha-pass' }))
    await user.click(screen.getByRole('button', { name: '재설정 링크 보내기' }))
    expect(auth.resetPasswordForEmail).toHaveBeenCalledWith('a@b.co', { redirectTo: window.location.origin, captchaToken: 'captcha-token' })
  })

  it('위젯을 못 불러오면 이유를 보여 주고, 버튼은 잠그지 않고 서버에 맡긴다 (도메인 설정이 어긋나도 이메일 로그인이 막히지 않게)', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'site-key')
    const { user } = renderOpen()
    await fillSignin(user)
    await user.click(screen.getByRole('button', { name: 'captcha-fail' }))
    expect(screen.getByRole('alert')).toHaveTextContent('보안 확인을 불러오지 못했어요')
    expect(screen.getByRole('button', { name: '로그인' })).toBeEnabled()
    await user.click(screen.getByRole('button', { name: '로그인' }))
    expect(auth.signInWithPassword).toHaveBeenCalledWith({ email: 'a@b.co', password: 'secret12', options: { captchaToken: undefined } })
  })
})

describe('LoginModal 이용약관·개인정보 처리방침 고지 (D-58)', () => {
  afterEach(async () => {
    await act(() => useLocale.getState().setLocale('ko'))
  })

  it('로그인·가입 화면에 두 문서 링크가 새 탭으로, 비밀번호 찾기에는 없음', async () => {
    const { user } = renderOpen()
    const terms = screen.getByRole('link', { name: '이용약관' })
    expect(terms).toHaveAttribute('href', '/terms.html')
    expect(terms).toHaveAttribute('target', '_blank')
    expect(screen.getByRole('link', { name: '개인정보 처리방침' })).toHaveAttribute('href', '/privacy.html')
    expect(terms.closest('p')).toHaveTextContent('계속하면 이용약관과 개인정보 처리방침에 동의하는 것으로 봐요.')

    await user.click(screen.getByRole('button', { name: '회원가입하기' }))
    expect(screen.getByRole('link', { name: '이용약관' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '로그인하기' }))
    await user.click(screen.getByRole('button', { name: '비밀번호를 잊으셨나요?' }))
    expect(screen.queryByRole('link', { name: '이용약관' })).toBeNull()
  })

  it('영어 화면은 문서의 영어 부분(#en)으로', async () => {
    await act(() => useLocale.getState().setLocale('en'))
    renderOpen()
    expect(screen.getByRole('link', { name: 'Terms' })).toHaveAttribute('href', '/terms.html#en')
    expect(screen.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/privacy.html#en')
  })
})
