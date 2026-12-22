import { act } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { User } from '@supabase/supabase-js'
import { useAuth } from './useAuth'

// 프로필 조회 응답을 테스트가 정한 때에 돌려준다
const h = vi.hoisted(() => ({ resolve: null as null | ((v: unknown) => void) }))
vi.mock('../lib/supabase', () => {
  const query = {
    select: () => query,
    eq: () => query,
    maybeSingle: () => new Promise((r) => { h.resolve = r }),
  }
  return { supabase: { from: () => query } }
})

const signedIn = (id: string) => useAuth.setState({ user: { id } as User, profile: null, loading: false })

describe('useAuth.fetchProfile', () => {
  beforeEach(() => signedIn('u1'))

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
