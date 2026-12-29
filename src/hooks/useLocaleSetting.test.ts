import { renderHook, act } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { User } from '@supabase/supabase-js'
import { toast } from 'sonner'
import { useAuth } from '@/store/useAuth'
import { useLocale, getLocale, LOCALE_STORAGE_KEY } from '@/store/useLocale'
import type { Profile } from '@/types/profile'
import { useApplyProfileLocale, useLocaleSetting } from './useLocaleSetting'

const h = vi.hoisted(() => ({
  updates: [] as { values: unknown; id: unknown }[],
  error: null as unknown,
  updateUser: vi.fn(async (_attrs: unknown) => ({ data: {}, error: null as unknown })),
}))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: { updateUser: h.updateUser },
    from: (table: string) => ({
      update: (values: unknown) => ({
        eq: async (_col: string, id: unknown) => {
          if (table === 'profiles') h.updates.push({ values, id })
          return { error: h.error }
        },
      }),
    }),
  },
}))
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))

const profile = (over: Partial<Profile> = {}) => ({ id: 'u1', username: 'alice', locale: null, ...over }) as Profile
const signIn = (p: Profile = profile()) => act(() => useAuth.setState({ user: { id: p.id } as User, profile: p, loading: false }))

beforeEach(() => {
  h.updates = []
  h.error = null
  localStorage.clear()
  vi.mocked(toast.error).mockClear()
  h.updateUser.mockClear()
  useAuth.setState({ user: null, profile: null, loading: false })
})
afterEach(async () => {
  vi.restoreAllMocks()
  await useLocale.getState().setLocale('ko')
})

describe('useLocaleSetting (설정에서 언어 바꾸기)', () => {
  it('되어야 함: 비로그인은 이 기기에만 기억 (계정 저장 없음)', async () => {
    const { result } = renderHook(() => useLocaleSetting())
    await act(() => result.current.changeLocale('en'))
    expect(getLocale()).toBe('en')
    expect(result.current.locale).toBe('en')
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('en')
    expect(h.updates).toEqual([])
    expect(useLocale.getState().explicit).toBe(true) // 고른 언어 → 도시 이름도 이 언어 먼저
  })

  it('되어야 함: 로그인이면 계정에도 저장하고 스토어의 내 프로필도 맞춤', async () => {
    signIn()
    const { result } = renderHook(() => useLocaleSetting())
    await act(() => result.current.changeLocale('en'))
    expect(h.updates).toEqual([{ values: { locale: 'en' }, id: 'u1' }])
    expect(useAuth.getState().profile?.locale).toBe('en')
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('실패: 계정 저장이 실패하면 알리고(바꾼 언어로), 이 기기에는 바뀐 채, 스토어 프로필은 그대로', async () => {
    signIn()
    h.error = { message: 'boom' }
    const { result } = renderHook(() => useLocaleSetting())
    await act(() => result.current.changeLocale('en'))
    expect(toast.error).toHaveBeenCalledWith("Changed on this device, but couldn't save it to your account.")
    expect(getLocale()).toBe('en')
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('en')
    expect(useAuth.getState().profile?.locale).toBeNull()
  })

  it('실패: 사전을 못 받으면 알리고 아무것도 바꾸지 않음 (기기·계정 저장 없음)', async () => {
    signIn()
    vi.spyOn(useLocale.getState(), 'setLocale').mockRejectedValueOnce(new Error('chunk'))
    const { result } = renderHook(() => useLocaleSetting())
    await act(() => result.current.changeLocale('en'))
    expect(toast.error).toHaveBeenCalledWith('언어를 바꾸지 못했어요. 잠시 뒤 다시 해 주세요.')
    expect(getLocale()).toBe('ko')
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBeNull()
    expect(h.updates).toEqual([])
  })

  it('경쟁: 저장을 기다리는 사이 로그아웃·계정 전환이면 다른 사람 프로필을 고치지 않음', async () => {
    signIn()
    const { result } = renderHook(() => useLocaleSetting())
    const pending = result.current.changeLocale('en')
    act(() => useAuth.setState({ user: { id: 'u2' } as User, profile: profile({ id: 'u2' }) }))
    await act(() => pending)
    expect(h.updates).toEqual([{ values: { locale: 'en' }, id: 'u1' }]) // 고른 사람 계정에
    expect(useAuth.getState().profile).toMatchObject({ id: 'u2', locale: null })
  })
})

describe('useApplyProfileLocale (로그인하면 계정의 언어로)', () => {
  it('되어야 함: 계정에 저장된 언어로 바꾸고 이 기기에도 기억', async () => {
    renderHook(() => useApplyProfileLocale())
    signIn(profile({ locale: 'en' }))
    await vi.waitFor(() => expect(getLocale()).toBe('en'))
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('en')
    expect(useLocale.getState().explicit).toBe(true)
  })

  it('되어야 함: 사용자마다 한 번만 — 그 뒤 설정에서 바꾼 언어를 프로필 다시 받기(같은 사람)가 되돌리지 않음', async () => {
    renderHook(() => useApplyProfileLocale())
    signIn(profile({ locale: 'en' }))
    await vi.waitFor(() => expect(getLocale()).toBe('en'))
    await act(() => useLocale.getState().setLocale('ko'))
    act(() => useAuth.setState({ profile: profile({ locale: 'en', username: 'renamed' }) })) // 조용한 다시 받기: 새 객체, 같은 id
    await new Promise((r) => setTimeout(r, 0))
    expect(getLocale()).toBe('ko')
  })

  it('엣지: 저장된 값이 없거나(null) 지원하지 않으면 지금 언어 그대로', async () => {
    renderHook(() => useApplyProfileLocale())
    signIn(profile({ locale: null }))
    act(() => useAuth.setState({ user: { id: 'u3' } as User, profile: profile({ id: 'u3', locale: 'fr' }) }))
    await new Promise((r) => setTimeout(r, 0))
    expect(getLocale()).toBe('ko')
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBeNull()
  })

  it('되어야 함: 다른 사용자로 바뀌면 그 사람 언어로', async () => {
    renderHook(() => useApplyProfileLocale())
    signIn(profile({ locale: 'en' }))
    await vi.waitFor(() => expect(getLocale()).toBe('en'))
    act(() => useAuth.setState({ user: { id: 'u2' } as User, profile: profile({ id: 'u2', locale: 'ko' }) }))
    await vi.waitFor(() => expect(getLocale()).toBe('ko'))
  })
})

// 인증·비밀번호 찾기 메일 언어 = user_metadata.locale (supabase/templates/). 서버에 보낸 값을 모듈이 기억하므로 테스트마다 다른 계정 id
describe('메일 언어(user_metadata.locale)를 화면 언어에 맞춤', () => {
  const signInAs = (id: string, over: Partial<Profile> = {}, metaLocale?: string) =>
    act(() => useAuth.setState({ user: { id, user_metadata: metaLocale ? { locale: metaLocale } : {} } as unknown as User, profile: profile({ id, ...over }), loading: false }))

  it('되어야 함: 설정에서 바꾸면 메일 언어도 바꿈', async () => {
    await signInAs('m1', {}, 'ko')
    const { result } = renderHook(() => useLocaleSetting())
    await act(() => result.current.changeLocale('en'))
    expect(h.updateUser).toHaveBeenCalledWith({ data: { locale: 'en' } })
  })

  it('회귀: 한 번 바꾼 뒤 원래 언어로 되돌려도 다시 보냄 (스토어의 user_metadata는 새로고침 전까지 예전 값)', async () => {
    await signInAs('m2', {}, 'ko')
    const { result } = renderHook(() => useLocaleSetting())
    await act(() => result.current.changeLocale('en'))
    await act(() => result.current.changeLocale('ko'))
    expect(h.updateUser.mock.calls.map((c) => c[0])).toEqual([{ data: { locale: 'en' } }, { data: { locale: 'ko' } }])
  })

  it('엣지: 이미 같은 언어면 보내지 않음, 비로그인도 보내지 않음', async () => {
    const { result } = renderHook(() => useLocaleSetting())
    await act(() => result.current.changeLocale('en'))
    await signInAs('m3', {}, 'ko')
    await act(() => result.current.changeLocale('ko'))
    expect(h.updateUser).not.toHaveBeenCalled()
  })

  it('경쟁: 저장을 기다리는 사이 계정이 바뀌면 지금 계정의 메일 언어를 바꾸지 않음', async () => {
    await signInAs('m4', {}, 'ko')
    const { result } = renderHook(() => useLocaleSetting())
    const pending = result.current.changeLocale('en')
    await signInAs('m5', {}, 'ko')
    await act(() => pending)
    expect(h.updateUser).not.toHaveBeenCalled()
  })

  it('실패: 메일 언어 저장이 실패해도 알림 없이 기록만, 다음에 다시 시도', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    h.updateUser.mockResolvedValueOnce({ data: {}, error: { message: 'boom' } })
    await signInAs('m6', {}, 'ko')
    const { result } = renderHook(() => useLocaleSetting())
    await act(() => result.current.changeLocale('en'))
    await vi.waitFor(() => expect(err).toHaveBeenCalled())
    expect(toast.error).not.toHaveBeenCalled()
    await act(() => result.current.changeLocale('en')) // 같은 언어를 다시 골라도 실패한 값은 보낸 걸로 치지 않음
    expect(h.updateUser.mock.calls.map((c) => c[0])).toEqual([{ data: { locale: 'en' } }, { data: { locale: 'en' } }])
  })

  it('되어야 함: 로그인하면 계정에 고른 언어로, 고른 적 없으면 지금 화면 언어로 맞춤 (예전 가입자도 다음 방문 때)', async () => {
    renderHook(() => useApplyProfileLocale())
    await signInAs('m7', { locale: 'en' })
    expect(h.updateUser).toHaveBeenLastCalledWith({ data: { locale: 'en' } })
    await vi.waitFor(() => expect(getLocale()).toBe('en'))
    await signInAs('m8', { locale: null })
    expect(h.updateUser).toHaveBeenLastCalledWith({ data: { locale: 'en' } })
    await signInAs('m9', { locale: null }, 'en')
    expect(h.updateUser).toHaveBeenCalledTimes(2)
  })
})
