import { render, screen, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { User } from '@supabase/supabase-js'
import { useStore } from '@/store/useStore'
import { useAuth } from '@/store/useAuth'
import type { Profile } from '@/types/profile'
import { renderCountingUpdates, rotateGlobe } from '@/test/renderCount'
import { toast } from 'sonner'
import SettingsSidebar from './SettingsSidebar'
import { useLocale } from '@/store/useLocale'

const h = vi.hoisted(() => ({ handleUpdatePrivacy: vi.fn(async () => true) }))
vi.mock('@/hooks/useProfileUpdate', () => ({
  useProfileUpdate: () => ({ username: '', setUsername: vi.fn(), loading: false, handleUpdateProfile: vi.fn(), handleUpdatePrivacy: h.handleUpdatePrivacy }),
}))
vi.mock('@/hooks/useAvatarCrop', () => ({ useAvatarCrop: () => ({ imageSrc: null }) }))
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => false }))
vi.mock('./ProfileImageSection', () => ({ default: () => null }))
vi.mock('./ProfileEditForm', () => ({
  default: ({ onSignOut }: { onSignOut: () => void }) => <button onClick={onSignOut}>로그아웃</button>,
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('@/components/community/TravelLog', () => ({ default: () => null }))
vi.mock('@/components/community/MyActivityList', () => ({ default: () => null }))
vi.mock('@/components/community/BlockedUsersList', () => ({ default: () => null }))
vi.mock('./SuspensionNotice', async (original) => ({ ...(await original<typeof import('./SuspensionNotice')>()), default: () => null }))
vi.mock('./ReportQueueModal', () => ({ default: () => <div>신고 처리 창</div> }))
vi.mock('./CitySuggestionsModal', () => ({ default: () => <div>도시 건의 창</div> }))
vi.mock('./OpenReportBadge', () => ({ default: ({ of }: { of: string }) => <span data-testid={`badge-${of}`} /> }))

const signInWith = (over: Partial<Profile>) =>
  act(() => useAuth.setState({ user: { id: 'u1' } as User, loading: false, profile: { id: 'u1', is_stealth_mode: false, is_private_log: false, ...over } as Profile }))

beforeEach(() => {
  h.handleUpdatePrivacy.mockClear()
  useStore.setState({ isSettingsOpen: true })
})

describe('SettingsSidebar 공개 설정 토글 (A11Y-09)', () => {
  it('되어야 함: 보조기기가 이름·켜짐 상태·설명을 읽을 수 있다', () => {
    signInWith({ is_stealth_mode: true })
    render(<SettingsSidebar />)

    const stealth = screen.getByRole('switch', { name: '접속 숨기기' })
    expect(stealth).toHaveAttribute('aria-checked', 'true')
    expect(stealth).toHaveAccessibleDescription('도시 채팅의 접속자 수에서 나를 빼요.')
    const hideLog = screen.getByRole('switch', { name: '여행 기록 숨기기' })
    expect(hideLog).toHaveAttribute('aria-checked', 'false')
    expect(hideLog).toHaveAccessibleDescription('방문한 도시 목록과 방문 칭호(트래블러 등)를 숨겨요. 켜 둔 동안은 나에게도 칭호가 안 보여요. 접속 국가와 XP는 그대로 보여요.')
  })

  it('되어야 함: 누르면 그 설정만 반대 값으로 바꾼다 (키보드 Space 포함)', async () => {
    signInWith({ is_private_log: true })
    render(<SettingsSidebar />)

    await userEvent.click(screen.getByRole('switch', { name: '접속 숨기기' }))
    expect(h.handleUpdatePrivacy).toHaveBeenLastCalledWith('is_stealth_mode', true)

    screen.getByRole('switch', { name: '여행 기록 숨기기' }).focus()
    await userEvent.keyboard(' ')
    expect(h.handleUpdatePrivacy).toHaveBeenLastCalledWith('is_private_log', false)
    expect(h.handleUpdatePrivacy).toHaveBeenCalledTimes(2)
  })

  it('엣지: 서버에서 바뀐 값이 오면 켜짐 상태도 따라 바뀐다', () => {
    signInWith({})
    render(<SettingsSidebar />)
    expect(screen.getByRole('switch', { name: '접속 숨기기' })).toHaveAttribute('aria-checked', 'false')

    signInWith({ is_stealth_mode: true })
    expect(screen.getByRole('switch', { name: '접속 숨기기' })).toHaveAttribute('aria-checked', 'true')
  })

  it('막혀야 함: 로그인 안 했으면 토글이 없다', () => {
    act(() => useAuth.setState({ user: null, profile: null, loading: false }))
    render(<SettingsSidebar />)
    expect(screen.queryByRole('switch')).toBeNull()
  })
})

describe('SettingsSidebar 다시 그리기 (PERF-11)', () => {
  it('막혀야 함: 지구본을 돌리거나 토큰이 갱신돼도(같은 사용자) 다시 그리지 않는다', () => {
    signInWith({})
    const counted = renderCountingUpdates(<SettingsSidebar />)
    rotateGlobe(10)
    act(() => useAuth.setState({ session: {} as never }))
    expect(counted.updates).toBe(0)
  })

  it('되어야 함: 프로필이 바뀌면 다시 그린다', () => {
    signInWith({})
    const counted = renderCountingUpdates(<SettingsSidebar />)
    signInWith({ is_stealth_mode: true })
    expect(counted.updates).toBe(1)
  })
})

describe('SettingsSidebar 로그아웃', () => {
  const realSignOut = useAuth.getState().signOut
  beforeEach(() => {
    vi.mocked(toast.success).mockClear()
    vi.mocked(toast.error).mockClear()
  })
  afterEach(() => useAuth.setState({ signOut: realSignOut }))

  it('되어야 함: 로그아웃되면 알리고 설정을 닫는다', async () => {
    signInWith({})
    useAuth.setState({ signOut: vi.fn(async () => {}) })
    render(<SettingsSidebar />)
    await userEvent.click(screen.getByRole('button', { name: '로그아웃' }))
    expect(toast.success).toHaveBeenCalledWith('로그아웃했어요.')
    expect(useStore.getState().isSettingsOpen).toBe(false)
  })

  it('막혀야 함: 로그아웃이 실패하면(서버 호출 실패) 실패를 알리고 설정을 그대로 둔다', async () => {
    signInWith({})
    useAuth.setState({ signOut: vi.fn(async () => { throw new Error('Failed to fetch') }) })
    render(<SettingsSidebar />)
    await userEvent.click(screen.getByRole('button', { name: '로그아웃' }))
    expect(toast.error).toHaveBeenCalledWith('로그아웃하지 못했어요.')
    expect(toast.success).not.toHaveBeenCalled()
    expect(useStore.getState().isSettingsOpen).toBe(true)
  })
})

describe('SettingsSidebar 화면 언어 (D-56)', () => {
  afterEach(async () => {
    await act(() => useLocale.getState().setLocale('ko'))
    localStorage.clear()
  })

  it('되어야 함: 로그인 전에도 언어를 고를 수 있고, 각 언어는 자기 말로 적힘', () => {
    act(() => useAuth.setState({ user: null, profile: null, loading: false }))
    render(<SettingsSidebar />)
    const select = screen.getByRole('combobox', { name: '언어' })
    expect(select).toHaveValue('ko')
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['한국어', 'English'])
    expect(select).toHaveAccessibleDescription(/메뉴·버튼의 언어/)
  })

  it('되어야 함: English를 고르면 화면 글자가 영어로 바뀜', async () => {
    act(() => useAuth.setState({ user: null, profile: null, loading: false }))
    render(<SettingsSidebar />)
    await userEvent.selectOptions(screen.getByRole('combobox', { name: '언어' }), 'en')
    expect(await screen.findByRole('combobox', { name: 'Language' })).toHaveValue('en')
    expect(document.documentElement.lang).toBe('en')
    expect(screen.getByRole('heading', { name: 'Settings' })).toBeInTheDocument()
    expect(screen.getByText('Log in required')).toBeInTheDocument()
    expect(screen.queryAllByText(/[가-힣]/).filter((el) => el.tagName !== 'OPTION')).toEqual([]) // 언어 이름 '한국어'만 한글
  })

  it('되어야 함: 로그인했으면 공개 설정 토글 이름·설명도 영어', async () => {
    signInWith({})
    render(<SettingsSidebar />)
    await act(() => useLocale.getState().setLocale('en'))
    expect(screen.getByRole('switch', { name: 'Stealth mode' })).toHaveAccessibleDescription("Don't count me in city chat online counts.")
    expect(screen.getByRole('switch', { name: 'Hide travel log' })).toBeInTheDocument()
  })
})

describe('SettingsSidebar 이용약관·개인정보 처리방침 링크 (D-58)', () => {
  afterEach(async () => {
    await act(() => useLocale.getState().setLocale('ko'))
  })

  it('되어야 함: 로그인 안 해도 두 문서 링크가 새 탭으로 열린다', () => {
    act(() => useAuth.setState({ user: null, profile: null, loading: false }))
    render(<SettingsSidebar />)
    expect(screen.getByRole('link', { name: '이용약관' })).toHaveAttribute('href', '/terms.html')
    expect(screen.getByRole('link', { name: '157350@naver.com' })).toHaveAttribute('href', 'mailto:157350@naver.com') // 로그인 전에도
    expect(screen.getByRole('link', { name: '개인정보 처리방침' })).toHaveAttribute('target', '_blank')
  })

  it('엣지: 영어 화면은 영어 부분(#en)으로', async () => {
    await act(() => useLocale.getState().setLocale('en'))
    signInWith({})
    render(<SettingsSidebar />)
    expect(screen.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/privacy.html#en')
  })
})

describe('SettingsSidebar 신고 처리 단추 (운영자만)', () => {
  const signInAs = (user: Partial<User>) =>
    act(() => useAuth.setState({ user: { id: 'u1', app_metadata: {}, user_metadata: {}, ...user } as User, loading: false, profile: { id: 'u1' } as Profile }))

  it('되어야 함: app_metadata.admin이면 단추가 보이고 누르면 신고 처리 창', async () => {
    signInAs({ app_metadata: { admin: true } })
    render(<SettingsSidebar />)
    expect(screen.queryByText('신고 처리 창')).toBeNull()
    expect(screen.getByRole('button', { name: '신고 처리' })).toContainElement(screen.getByTestId('badge-reports'))
    await userEvent.click(screen.getByRole('button', { name: '신고 처리' }))
    expect(screen.getByText('신고 처리 창')).toBeInTheDocument()
  })

  it('되어야 함: 운영자는 도시 건의 단추도 보이고 누르면 건의 창', async () => {
    signInAs({ app_metadata: { admin: true } })
    render(<SettingsSidebar />)
    expect(screen.getByRole('button', { name: '도시 건의' })).toContainElement(screen.getByTestId('badge-cities'))
    await userEvent.click(screen.getByRole('button', { name: '도시 건의' }))
    expect(screen.getByText('도시 건의 창')).toBeInTheDocument()
  })

  it('막혀야 함: 일반 사용자·user_metadata.admin(본인이 바꿀 수 있는 칸)이면 단추가 없다', () => {
    signInAs({ user_metadata: { admin: true } })
    render(<SettingsSidebar />)
    expect(screen.queryByRole('button', { name: '신고 처리' })).toBeNull()
    expect(screen.queryByRole('button', { name: '도시 건의' })).toBeNull()
  })
})

describe('SettingsSidebar Esc', () => {
  const esc = () => act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })))
  it('Esc로 닫히고, 안에서 연 창이 있으면 그 창 몫이라 설정은 그대로', () => {
    render(<SettingsSidebar />)
    useStore.setState({ coveringDialogs: 1 })
    esc()
    expect(useStore.getState().isSettingsOpen).toBe(true)
    useStore.setState({ coveringDialogs: 0 })
    esc()
    expect(useStore.getState().isSettingsOpen).toBe(false)
  })
})

describe('SettingsSidebar 포커스 (8.10)', () => {
  const open = (v: boolean) => act(() => useStore.setState({ isSettingsOpen: v }))
  const setup = () => {
    open(false)
    render(<><button>연 버튼</button><button>다른 버튼</button><SettingsSidebar /></>)
    screen.getByText('연 버튼').focus()
    open(true)
  }

  it('되어야 함: 열면 포커스가 설정 안으로(가려진 뒤 화면 버튼을 지나지 않게), 닫으면 연 버튼으로', () => {
    setup()
    const close = screen.getByRole('button', { name: '설정 닫기' })
    expect(document.activeElement).not.toBe(document.body)
    expect(document.activeElement).toContainElement(close)
    close.focus()
    open(false)
    expect(screen.getByText('연 버튼')).toHaveFocus()
  })

  it('엣지: 다른 곳으로 포커스를 옮긴 뒤 닫히면 뺏지 않음', () => {
    setup()
    screen.getByText('다른 버튼').focus()
    open(false)
    expect(screen.getByText('다른 버튼')).toHaveFocus()
  })
})
