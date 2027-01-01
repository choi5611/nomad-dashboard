import { renderHook, act } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Session, User } from '@supabase/supabase-js'
import { toast } from 'sonner'
import { useAuth } from '@/store/useAuth'
import { useStore } from '@/store/useStore'
import type { Profile } from '@/types/profile'
import { removeMyFiles, useDeleteAccount } from './useDeleteAccount'

type Entry = { id: string | null; name: string }
const h = vi.hoisted(() => ({
  files: {} as Record<string, { id: string | null; name: string }[]>, // 버킷(또는 '버킷/폴더 경로') → 바로 아래 항목
  removed: [] as string[],
  listError: null as null | { message: string },
  // 권한이 없을 때처럼 지운 목록을 비워서 돌려줄 버킷
  denyRemove: new Set<string>(),
  rpcError: null as null | { code?: string; message: string },
  calls: [] as string[],
  signOutScope: [] as unknown[],
}))

vi.mock('@/lib/supabase', () => ({
  supabase: {
    storage: {
      from: (bucket: string) => ({
        list: async (prefix: string, opts: { limit: number; offset: number }) => {
          h.calls.push(`list ${bucket} ${prefix} ${opts.offset}`)
          if (h.listError) return { data: null, error: h.listError }
          return { data: (h.files[prefix === 'me' ? bucket : `${bucket}/${prefix}`] ?? []).slice(opts.offset, opts.offset + opts.limit), error: null }
        },
        remove: async (paths: string[]) => {
          h.calls.push(`remove ${bucket} ${paths.length}`)
          if (h.denyRemove.has(bucket)) return { data: [], error: null }
          h.removed.push(...paths)
          return { data: paths.map((name) => ({ name })), error: null }
        },
      }),
    },
    rpc: async (fn: string, args: unknown) => {
      h.calls.push(`rpc ${fn} ${JSON.stringify(args)}`)
      return { data: null, error: h.rpcError }
    },
    auth: {
      signOut: async (opts: unknown) => {
        h.calls.push('signOut')
        h.signOutScope.push(opts)
        return { error: null }
      },
    },
  },
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const files = (n: number, from = 0): Entry[] => Array.from({ length: n }, (_, i) => ({ id: `f${from + i}`, name: `${from + i}.webp` }))

describe('removeMyFiles', () => {
  beforeEach(() => {
    h.files = {}
    h.listError = null
    h.denyRemove = new Set()
    h.calls = []
  })

  it('세 버킷의 내 폴더를 지운다 (100개가 넘으면 끝까지 읽고 100개씩 지움)', async () => {
    h.files = { avatars: files(1), 'post-images': files(105), 'post-videos': [] }
    await removeMyFiles('me')
    expect(h.calls).toEqual([
      'list avatars me 0',
      'remove avatars 1',
      'list post-images me 0',
      'list post-images me 100',
      'remove post-images 100',
      'remove post-images 5',
      'list post-videos me 0',
    ])
  })

  it('엣지: 폴더 안(그 안의 폴더까지)의 파일도 지운다 — 남으면 서버가 files_remain으로 탈퇴를 거절함', async () => {
    h.removed = []
    h.files = {
      avatars: [{ id: null, name: 'sub' }, { id: 'a', name: 'a.webp' }],
      'avatars/me/sub': [{ id: 'b', name: 'b.webp' }, { id: null, name: 'deep' }],
      'avatars/me/sub/deep': [{ id: 'c', name: 'c.webp' }],
    }
    await removeMyFiles('me')
    expect(h.removed).toEqual(['me/a.webp', 'me/sub/b.webp', 'me/sub/deep/c.webp']) // 폴더 자체는 목록에 없음
  })

  it('엣지: 파일이 하나도 없으면 remove를 부르지 않는다', async () => {
    await removeMyFiles('me')
    expect(h.calls.filter((c) => c.startsWith('remove'))).toEqual([])
  })

  it('막혀야 함: 권한이 없어 덜 지워지면(오류 없이 빈 목록) 멈추고 다음 버킷으로 가지 않는다', async () => {
    h.files = { avatars: files(2), 'post-images': files(1) }
    h.denyRemove.add('avatars')
    await expect(removeMyFiles('me')).rejects.toThrow(/incomplete/)
    expect(h.calls).not.toContain('list post-images me 0')
  })

  it('막혀야 함: 목록을 못 읽으면 멈춘다', async () => {
    h.listError = { message: 'Failed to fetch' }
    await expect(removeMyFiles('me')).rejects.toEqual(h.listError)
    expect(h.calls).toEqual(['list avatars me 0'])
  })
})

describe('useDeleteAccount', () => {
  beforeEach(() => {
    h.files = { avatars: files(1) }
    h.listError = null
    h.denyRemove = new Set()
    h.rpcError = null
    h.calls = []
    h.signOutScope = []
    vi.mocked(toast.success).mockClear()
    vi.mocked(toast.error).mockClear()
    useAuth.setState({ user: { id: 'me' } as User, session: {} as Session, profile: { id: 'me', username: 'nomad_kim' } as Profile })
    useStore.setState({ isSettingsOpen: true })
  })

  const run = async (typed: string) => {
    const { result } = renderHook(() => useDeleteAccount())
    await act(() => result.current.deleteAccount(typed))
  }

  it('파일을 먼저 지우고 계정을 지운 뒤 이 기기에서 로그아웃한다', async () => {
    await run('nomad_kim')
    expect(h.calls).toEqual(['list avatars me 0', 'remove avatars 1', 'list post-images me 0', 'list post-videos me 0',
      'rpc delete_my_account {"p_username":"nomad_kim"}', 'signOut'])
    expect(h.signOutScope).toEqual([{ scope: 'local' }])
    expect(useAuth.getState().user).toBeNull()
    expect(useAuth.getState().profile).toBeNull()
    expect(useStore.getState().isSettingsOpen).toBe(false)
    expect(toast.success).toHaveBeenCalledWith('계정을 삭제했어요. 그동안 고마웠어요.')
  })

  it('막혀야 함: 닉네임이 다르면 파일도 계정도 건드리지 않는다', async () => {
    await run('nomad_kim ')
    expect(h.calls).toEqual([])
    expect(toast.error).toHaveBeenCalledWith('계정을 삭제하지 못했어요: 닉네임이 맞지 않아요')
    expect(useAuth.getState().user).not.toBeNull()
  })

  it('막혀야 함: 파일을 다 못 지우면 계정 삭제를 부르지 않는다 (다시 시도할 수 있게 계정을 남김)', async () => {
    h.denyRemove.add('avatars')
    await run('nomad_kim')
    expect(h.calls.some((c) => c.startsWith('rpc'))).toBe(false)
    expect(h.calls).not.toContain('signOut')
    expect(toast.error).toHaveBeenCalledTimes(1)
    expect(useAuth.getState().user).not.toBeNull()
  })

  it('막혀야 함: 서버가 거절하면 로그아웃하지 않고 이유를 알려 준다', async () => {
    h.rpcError = { code: 'P0001', message: 'username_mismatch' }
    await run('nomad_kim')
    expect(h.calls).not.toContain('signOut')
    expect(toast.error).toHaveBeenCalledWith('계정을 삭제하지 못했어요: 닉네임이 맞지 않아요')
    expect(useStore.getState().isSettingsOpen).toBe(true)
  })

  it('엣지: 로그인하지 않았으면 아무것도 하지 않는다', async () => {
    useAuth.setState({ user: null, session: null, profile: null })
    await run('nomad_kim')
    expect(h.calls).toEqual([])
    expect(toast.error).not.toHaveBeenCalled()
  })
})
