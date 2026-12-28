import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { User } from '@supabase/supabase-js'
import { toast } from 'sonner'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/store/useAuth'
import { useLocale } from '@/store/useLocale'
import type { Profile } from '@/types/profile'
import OnboardingDialog from './OnboardingDialog'

vi.mock('@/lib/supabase', () => ({ supabase: { rpc: vi.fn() } }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const rpc = vi.mocked(supabase.rpc)
const fetchProfile = vi.fn()
const signOut = vi.fn()
const TERMS = '이용약관과 개인정보 처리방침에 동의합니다 (필수)'
const AGE = '만 14세 이상입니다 (필수)'

function signedIn(profile: Partial<Profile> | null) {
  act(() =>
    useAuth.setState({
      user: { id: 'u1' } as User,
      profile: profile && ({ id: 'u1', username: 'nomad_kim', avatar_url: null, ...profile } as Profile),
      loading: false,
      fetchProfile,
      signOut,
    }),
  )
}

function renderDialog() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <OnboardingDialog />
    </QueryClientProvider>,
  )
  return userEvent.setup()
}

const dialog = () => screen.queryByRole('dialog', { name: '환영해요, 여행자님!' })
const nickname = () => screen.getByLabelText('닉네임') as HTMLInputElement
const start = () => screen.getByRole('button', { name: '시작하기' })
async function checkBoth(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('checkbox', { name: TERMS }))
  await user.click(screen.getByRole('checkbox', { name: AGE }))
}
async function typeNickname(user: ReturnType<typeof userEvent.setup>, text: string) {
  await user.clear(nickname())
  await user.click(nickname())
  await user.paste(text)
}

beforeEach(() => {
  vi.clearAllMocks()
  rpc.mockResolvedValue({ data: null, error: null } as never)
  fetchProfile.mockResolvedValue(undefined)
  signOut.mockResolvedValue(undefined)
})

afterEach(() => {
  act(() => useAuth.setState({ user: null, profile: null }))
})

describe('OnboardingDialog 띄우는 조건', () => {
  it('되어야 함: 로그인했고 onboarded_at이 null이면 닫을 수 없는 이름 붙은 창, 포커스는 창 안, 닉네임은 지금 이름', () => {
    signedIn({ onboarded_at: null })
    renderDialog()
    expect(dialog()).toHaveAttribute('aria-modal', 'true')
    expect(dialog()).toHaveAccessibleDescription('시작하기 전에 닉네임을 정하고 두 가지만 확인해 주세요.')
    expect(dialog()!.contains(document.activeElement)).toBe(true)
    expect(nickname().value).toBe('nomad_kim')
  })

  it('막혀야 함: 로그인 안 함 (로그아웃 상태 둘러보기는 그대로)', () => {
    renderDialog()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('막혀야 함: 이미 마침', () => {
    signedIn({ onboarded_at: '2026-12-28T00:00:00Z' })
    renderDialog()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('막혀야 함: 프로필을 아직 못 읽음(null)·칸이 없는 예전 DB(undefined)', () => {
    signedIn(null)
    renderDialog()
    expect(screen.queryByRole('dialog')).toBeNull()
    signedIn({})
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('막혀야 함: Esc·바깥 누르기로 닫히지 않음', async () => {
    signedIn({ onboarded_at: null })
    const user = renderDialog()
    await user.keyboard('{Escape}')
    fireEvent.pointerDown(screen.getByTestId('dialog-backdrop'))
    fireEvent.click(screen.getByTestId('dialog-backdrop'))
    expect(dialog()).toBeInTheDocument()
    expect(signOut).not.toHaveBeenCalled() // 닫기 대신 몰래 로그아웃하지도 않음
  })
})

describe('OnboardingDialog 프로필 사진 (선택)', () => {
  it('사진을 고르면 설정과 같은 자르기 창이 위에 뜨고, Esc는 자르기만 닫음 (온보딩 창·입력은 그대로)', async () => {
    signedIn({ onboarded_at: null })
    URL.createObjectURL = vi.fn(() => 'blob:crop')
    URL.revokeObjectURL = vi.fn()
    const user = renderDialog()
    await checkBoth(user)
    await user.upload(screen.getByLabelText(/프로필 사진 바꾸기/), new File(['x'], 'me.png', { type: 'image/png' }))
    expect(screen.getByRole('dialog', { name: '프로필 사진 자르기' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: '프로필 사진 자르기' })).toBeNull()
    expect(dialog()).toBeInTheDocument()
    expect(start()).toBeEnabled()
  })
})

describe('OnboardingDialog 시작하기 버튼', () => {
  it('막혀야 함: 두 칸을 모두 체크하기 전까지 눌리지 않음 (하나만·체크 후 해제)', async () => {
    signedIn({ onboarded_at: null })
    const user = renderDialog()
    expect(start()).toBeDisabled()
    await user.click(screen.getByRole('checkbox', { name: TERMS }))
    expect(start()).toBeDisabled()
    await user.click(screen.getByRole('checkbox', { name: AGE }))
    expect(start()).toBeEnabled()
    await user.click(screen.getByRole('checkbox', { name: TERMS }))
    expect(start()).toBeDisabled()
  })

  it.each(['a', 'nomad kim', '노마드!', 'abcdefghijklmnop', ''])('막혀야 함: 규칙에 안 맞는 닉네임 "%s"는 체크해도 못 보내고 Enter로도 안 보냄', async (text) => {
    signedIn({ onboarded_at: null })
    const user = renderDialog()
    await checkBoth(user)
    await typeNickname(user, text)
    expect(start()).toBeDisabled()
    if (text) expect(nickname()).toHaveAttribute('aria-invalid', 'true')
    await user.type(nickname(), '{Enter}')
    expect(rpc).not.toHaveBeenCalled()
  })

  it('되어야 함: 앞뒤 공백을 빼고 NFC로 맞춘 닉네임으로 RPC를 부르고, 프로필을 다시 읽으면 창이 닫힘', async () => {
    signedIn({ onboarded_at: null })
    fetchProfile.mockImplementation(async () => signedIn({ onboarded_at: '2026-12-28T00:00:00Z', username: '노마드' }))
    const user = renderDialog()
    await typeNickname(user, `  ${'노마드'.normalize('NFD')} `)
    await checkBoth(user)
    await user.click(start())
    expect(rpc).toHaveBeenCalledWith('complete_onboarding', { p_username: '노마드' })
    expect(fetchProfile).toHaveBeenCalledWith('u1', true)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('되어야 함: 닉네임을 그대로 두고도 마칠 수 있음, 처리 중에 다시 눌러도 한 번만 보냄', async () => {
    signedIn({ onboarded_at: null })
    let resolve!: (v: unknown) => void
    rpc.mockReturnValueOnce(new Promise((r) => (resolve = r)) as never)
    const user = renderDialog()
    await checkBoth(user)
    await user.click(start())
    expect(start()).toBeDisabled()
    await user.click(start())
    expect(rpc).toHaveBeenCalledTimes(1)
    expect(rpc).toHaveBeenCalledWith('complete_onboarding', { p_username: 'nomad_kim' })
    await act(async () => resolve({ data: null, error: null }))
    expect(fetchProfile).toHaveBeenCalledTimes(1)
  })

  it.each([
    [{ code: '23505', message: 'duplicate key value violates unique constraint "profiles_username_lower_uq"' }, '이미 쓰고 있는 닉네임이에요.'],
    [{ code: '23514', message: 'new row for relation "profiles" violates check constraint "profiles_username_format"' }, '닉네임은 2~15자의 글자(어느 나라 글자든), 숫자, _ 만 쓸 수 있어요'],
    [{ code: 'P0001', message: 'username can be changed once every 30 days' }, '닉네임은 30일에 한 번만 바꿀 수 있어요'],
  ])('막혀야 함: 서버 오류 %o는 안내 문구로 알리고 창을 남겨 다시 시도할 수 있게', async (error, shown) => {
    signedIn({ onboarded_at: null })
    rpc.mockResolvedValueOnce({ data: null, error } as never)
    const user = renderDialog()
    await checkBoth(user)
    await user.click(start())
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(shown))
    expect(fetchProfile).not.toHaveBeenCalled()
    expect(dialog()).toBeInTheDocument()
    expect(start()).toBeEnabled()
  })
})

describe('OnboardingDialog 링크·로그아웃', () => {
  afterEach(async () => {
    await act(() => useLocale.getState().setLocale('ko'))
  })

  it('약관·처리방침은 새 탭 링크, 영어 화면은 #en', async () => {
    signedIn({ onboarded_at: null })
    renderDialog()
    expect(screen.getByRole('link', { name: '이용약관' })).toHaveAttribute('href', '/terms.html')
    expect(screen.getByRole('link', { name: '개인정보 처리방침' })).toHaveAttribute('target', '_blank')
    await act(() => useLocale.getState().setLocale('en'))
    expect(screen.getByRole('checkbox', { name: 'I agree to the Terms and Privacy Policy (required)' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/privacy.html#en')
  })

  it('되어야 함: 로그아웃을 누르면 로그아웃', async () => {
    signedIn({ onboarded_at: null })
    const user = renderDialog()
    await user.click(screen.getByRole('button', { name: '로그아웃' }))
    expect(signOut).toHaveBeenCalledTimes(1)
    expect(toast.success).toHaveBeenCalledWith('로그아웃했어요.')
  })

  it('막혀야 함: 로그아웃이 실패하면 알리고 창은 그대로', async () => {
    signedIn({ onboarded_at: null })
    signOut.mockRejectedValueOnce(new Error('network'))
    const user = renderDialog()
    await user.click(screen.getByRole('button', { name: '로그아웃' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('로그아웃하지 못했어요.'))
    expect(dialog()).toBeInTheDocument()
  })
})
