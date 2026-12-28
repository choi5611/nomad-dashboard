import { renderHook, act } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { User } from '@supabase/supabase-js'
import { toast } from 'sonner'
import type { Profile } from '@/types/profile'
import { useProfileUpdate } from './useProfileUpdate'

// profiles 업데이트: 보낸 값을 기록하고 응답은 테스트가 정한다
const h = vi.hoisted(() => ({ updates: [] as unknown[], error: null as unknown }))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => ({
      update: (values: unknown) => ({
        eq: async () => {
          h.updates.push(values)
          return { error: h.error }
        },
      }),
    }),
  },
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const DAY = 24 * 60 * 60 * 1000
const me = { id: 'u1' } as User
const profileOf = (over: Partial<Profile> = {}) =>
  ({ id: 'u1', username: 'old_name', username_updated_at: null, country_code: 'KR', xp: 0, ...over }) as Profile
const fetchProfile = vi.fn(async () => {})

function mount(profile: Profile) {
  const client = new QueryClient()
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
  return renderHook(({ p }) => useProfileUpdate(me, p, fetchProfile), { wrapper, initialProps: { p: profile } })
}

async function save(r: ReturnType<typeof mount>, name: string) {
  act(() => r.result.current.setUsername(name))
  let ok!: boolean
  await act(async () => {
    ok = await r.result.current.handleUpdateProfile()
  })
  return ok
}

beforeEach(() => {
  vi.clearAllMocks()
  h.updates = []
  h.error = null
})

describe('useProfileUpdate 닉네임 변경', () => {
  it('되어야 함: 규칙에 맞는 새 닉네임을 앞뒤 공백 없이 저장', async () => {
    const r = mount(profileOf())
    expect(await save(r, '  new_name ')).toBe(true)
    expect(h.updates).toEqual([expect.objectContaining({ username: 'new_name' })])
    expect(fetchProfile).toHaveBeenCalledWith('u1')
  })

  it('막혀야 함: 29.5일 전에 바꿨으면 서버에 보내지 않고 1일 남음 (예전엔 30일로 올림해 보내고 서버가 거절)', async () => {
    const r = mount(profileOf({ username_updated_at: new Date(Date.now() - 29.5 * DAY).toISOString() }))
    expect(await save(r, 'new_name')).toBe(false)
    expect(h.updates).toEqual([])
    expect(toast.error).toHaveBeenCalledWith('닉네임은 30일에 한 번만 바꿀 수 있어요. (1일 남음)')
  })

  it('엣지: 30일이 막 지났으면 보낸다', async () => {
    const r = mount(profileOf({ username_updated_at: new Date(Date.now() - 30 * DAY - 60_000).toISOString() }))
    expect(await save(r, 'new_name')).toBe(true)
    expect(h.updates).toHaveLength(1)
  })

  it('막혀야 함: 형식에 안 맞으면 보내지 않는다', async () => {
    const r = mount(profileOf())
    expect(await save(r, '공백 있음')).toBe(false)
    expect(h.updates).toEqual([])
  })

  it.each([
    [{ code: 'P0001', message: 'username can be changed once every 30 days' }, '저장하지 못했어요: 닉네임은 30일에 한 번만 바꿀 수 있어요'],
    [{ code: '23514', message: 'new row for relation "profiles" violates check constraint "profiles_username_format"' }, '저장하지 못했어요: 닉네임은 2~15자의 글자(어느 나라 글자든), 숫자, _ 만 쓸 수 있어요'],
    [{ code: '23505', message: 'duplicate key' }, '이미 쓰고 있는 닉네임이에요.'],
  ])('막혀야 함: 서버가 거절하면 원문 대신 이유 (%o)', async (error, expected) => {
    h.error = error
    const r = mount(profileOf())
    expect(await save(r, 'new_name')).toBe(false)
    expect(toast.error).toHaveBeenCalledWith(expected)
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('엣지: 자모가 분리된(NFD) 한글을 붙여 넣어도 NFC로 저장 (서버 CHECK 가-힣에 맞게)', async () => {
    const r = mount(profileOf())
    expect(await save(r, '노마드'.normalize('NFD'))).toBe(true)
    expect(h.updates).toEqual([expect.objectContaining({ username: '노마드' })])
    expect((h.updates[0] as { username: string }).username).toHaveLength(3)
  })

  it.each([['やまだ', 'やまだ'], ['  Иван ', 'Иван'], ['ｔａｒｏ１２', 'taro12']])('되어야 함: 모든 나라 글자 닉네임 저장 (전각은 보통 글자로) %s', async (typed, saved) => {
    const r = mount(profileOf())
    expect(await save(r, typed)).toBe(true)
    expect(h.updates).toEqual([expect.objectContaining({ username: saved })])
  })

  it.each(['\u0430dmin', 'a\u200Bb', 'ㅋㅋ'])('막혀야 함: 키릴·라틴 섞기·안 보이는 글자·자모만은 보내지 않는다 (%j)', async (name) => {
    const r = mount(profileOf())
    expect(await save(r, name)).toBe(false)
    expect(h.updates).toEqual([])
  })

  it('막혀야 함: 16자는 보내지 않는다 (서버 CHECK 2~15자와 같은 범위)', async () => {
    const r = mount(profileOf())
    expect(await save(r, 'abcdefghijklmnop')).toBe(false)
    expect(h.updates).toEqual([])
  })

  it('회귀: 다른 이유로 프로필을 다시 불러와도(국가·XP 갱신) 입력 중인 닉네임은 지워지지 않는다', () => {
    const r = mount(profileOf())
    expect(r.result.current.username).toBe('old_name')
    act(() => r.result.current.setUsername('typing'))

    r.rerender({ p: profileOf({ country_code: 'JP' }) })
    expect(r.result.current.username).toBe('typing')

    r.rerender({ p: profileOf({ username: 'renamed' }) })
    expect(r.result.current.username).toBe('renamed')
  })
})

describe('useProfileUpdate 공개 설정', () => {
  it('되어야 함: 켜면 그 칸만 보내고 조용히 다시 불러온다', async () => {
    const r = mount(profileOf())
    await act(async () => {
      expect(await r.result.current.handleUpdatePrivacy('is_stealth_mode', true)).toBe(true)
    })
    expect(h.updates).toEqual([{ is_stealth_mode: true }])
    expect(fetchProfile).toHaveBeenCalledWith('u1', true)
  })

  it('막혀야 함: 실패하면 서버 원문 대신 한국어 이유', async () => {
    h.error = { code: '42501', message: 'permission denied for table profiles' }
    const r = mount(profileOf())
    await act(async () => {
      expect(await r.result.current.handleUpdatePrivacy('is_private_log', true)).toBe(false)
    })
    expect(toast.error).toHaveBeenCalledWith('설정을 바꾸지 못했어요: 이 작업을 할 권한이 없어요')
    expect(fetchProfile).not.toHaveBeenCalled()
  })
})
