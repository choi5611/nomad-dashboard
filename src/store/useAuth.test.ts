import { act } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { User } from '@supabase/supabase-js'
import { useAuth } from './useAuth'

// 프로필 조회 응답을 테스트가 정한 때에 돌려준다. 내 프로필은 get_my_profile 함수로만 (설정 칸은 남이 못 읽게 될 예정, D-27)
const h = vi.hoisted(() => ({ resolve: null as null | ((v: unknown) => void), rpc: [] as unknown[][], from: [] as unknown[] }))
vi.mock('../lib/supabase', () => ({
  supabase: {
    rpc: (...args: unknown[]) => {
      h.rpc.push(args)
      return { maybeSingle: () => new Promise((r) => { h.resolve = r }) }
    },
    from: (table: unknown) => {
      h.from.push(table)
      throw new Error('profiles 테이블을 직접 읽으면 안 됨')
    },
  },
}))

const signedIn = (id: string) => useAuth.setState({ user: { id } as User, profile: null, loading: false })

describe('useAuth.fetchProfile', () => {
  beforeEach(() => {
    signedIn('u1')
    h.rpc = []
    h.from = []
  })

  it('되어야 함: get_my_profile 함수로 읽고 테이블을 직접 읽지 않는다', async () => {
    const done = useAuth.getState().fetchProfile('u1', true)
    await act(async () => h.resolve!({ data: { id: 'u1', username: 'a', is_private_log: true }, error: null }))
    await done
    expect(h.rpc).toEqual([['get_my_profile']])
    expect(h.from).toEqual([])
    expect(useAuth.getState().profile).toMatchObject({ is_private_log: true })
  })

  it('엣지: 프로필 줄이 없으면(가입 처리 전) null, 로딩 끝', async () => {
    useAuth.setState({ loading: true })
    const done = useAuth.getState().fetchProfile('u1', true)
    await act(async () => h.resolve!({ data: null, error: null }))
    await done
    expect(useAuth.getState()).toMatchObject({ profile: null, loading: false })
  })

  it('막혀야 함: 함수가 실패하면 있던 프로필을 지우지 않고 로딩만 끝낸다', async () => {
    useAuth.setState({ profile: { id: 'u1', username: 'old' } as never, loading: true })
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const done = useAuth.getState().fetchProfile('u1', true)
    await act(async () => h.resolve!({ data: null, error: { code: 'PGRST202', message: 'x' } }))
    await done
    expect(useAuth.getState()).toMatchObject({ profile: { username: 'old' }, loading: false })
    err.mockRestore()
  })

  it('되어야 함: 지금 사용자의 프로필을 넣는다', async () => {
    const done = useAuth.getState().fetchProfile('u1', true)
    await act(async () => h.resolve!({ data: { id: 'u1', username: 'a' }, error: null }))
    await done
    expect(useAuth.getState().profile).toEqual({ id: 'u1', username: 'a' })
  })

  it('막혀야 함: 응답 전에 로그아웃하면 앞사람 프로필을 다시 넣지 않는다', async () => {
    const done = useAuth.getState().fetchProfile('u1', true)
    useAuth.setState({ user: null, profile: null })
    await act(async () => h.resolve!({ data: { id: 'u1', username: 'a' }, error: null }))
    await done
    expect(useAuth.getState().profile).toBeNull()
  })

  it('막혀야 함: 응답 전에 다른 계정으로 바뀌면 그 사람 화면에 앞사람 프로필을 넣지 않는다', async () => {
    const done = useAuth.getState().fetchProfile('u1', true)
    signedIn('u2')
    await act(async () => h.resolve!({ data: { id: 'u1', username: 'a' }, error: null }))
    await done
    expect(useAuth.getState().profile).toBeNull()
  })
})
