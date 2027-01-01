import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { User } from '@supabase/supabase-js'
import { useAuth } from '@/store/useAuth'
import { isAdmin, useModerationActions, useMySuspension, useOpenReportCount, useReportQueue, type OpenReport } from './useModeration'

const h = vi.hoisted(() => ({
  calls: [] as string[],
  rpcError: null as null | { code?: string; message: string },
  rows: [] as unknown[],
  files: [] as { id: string | null; name: string }[],
  listError: null as null | { message: string },
}))

vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: async (fn: string, args?: unknown) => {
      h.calls.push(`rpc ${fn} ${JSON.stringify(args ?? {})}`)
      return h.rpcError ? { data: null, error: h.rpcError } : { data: h.rows, error: null }
    },
    storage: {
      from: (bucket: string) => ({
        list: async (prefix: string) => {
          h.calls.push(`list ${bucket} ${prefix}`)
          return h.listError ? { data: null, error: h.listError } : { data: prefix.endsWith('/sub') ? [{ id: 'f3', name: 'in.webp' }] : h.files, error: null }
        },
        remove: async (paths: string[]) => {
          h.calls.push(`remove ${bucket} ${paths.join(',')}`)
          return { data: paths.map((name) => ({ name })), error: null }
        },
      }),
    },
  },
}))

const STORAGE = 'https://proj.supabase.co/storage/v1/object/public'

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

const report = (over: Partial<OpenReport>): OpenReport => ({
  target_type: 'post',
  target_id: 'p1',
  target_user_id: 'bad',
  target_username: 'bad_user',
  report_count: 2,
  reasons: ['sexual'],
  details: [],
  snapshot: null,
  first_at: '2026-12-30T00:00:00Z',
  last_at: '2026-12-30T01:00:00Z',
  target_suspended: false,
  ...over,
})

beforeEach(() => {
  h.calls = []
  h.rpcError = null
  h.rows = []
  h.files = []
  h.listError = null
  vi.stubEnv('VITE_SUPABASE_URL', 'https://proj.supabase.co')
  useAuth.setState({ user: { id: 'op' } as User })
})

describe('isAdmin', () => {
  it('되어야 함: app_metadata.admin이 true일 때만 (사용자가 바꿀 수 있는 user_metadata·글자 "true"는 아님)', () => {
    expect(isAdmin({ app_metadata: { admin: true }, user_metadata: {} } as unknown as User)).toBe(true)
    expect(isAdmin({ app_metadata: {}, user_metadata: { admin: true } } as unknown as User)).toBe(false)
    expect(isAdmin({ app_metadata: { admin: 'true' }, user_metadata: {} } as unknown as User)).toBe(false)
    expect(isAdmin(null)).toBe(false)
  })
})

describe('useMySuspension', () => {
  it('되어야 함: 정지 중이면 첫 줄, 아니면 null', async () => {
    h.rows = [{ reason: 'spam', ends_at: '2027-01-06T00:00:00Z' }]
    const { result } = renderHook(() => useMySuspension(), { wrapper })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data).toEqual({ reason: 'spam', ends_at: '2027-01-06T00:00:00Z' })

    h.rows = []
    const empty = renderHook(() => useMySuspension(), { wrapper })
    await waitFor(() => expect(empty.result.current.isSuccess).toBe(true))
    expect(empty.result.current.data).toBeNull()
  })

  it('되면 안 됨: 로그아웃이면 부르지 않음', async () => {
    useAuth.setState({ user: null })
    const { result } = renderHook(() => useMySuspension(), { wrapper })
    await new Promise((r) => setTimeout(r, 20))
    expect(result.current.fetchStatus).toBe('idle')
    expect(h.calls).toEqual([])
  })
})

describe('useModerationActions.handle', () => {
  const media = [
    `${STORAGE}/post-images/bad/a.webp`,
    `${STORAGE}/post-videos/bad/b.mp4`,
    `${STORAGE}/post-images/someone/x.webp`, // 다른 사람 폴더: 지우지 않음
    'https://tracker.example/storage/v1/object/public/post-images/bad/y.webp', // 다른 서버: 지우지 않음
  ]

  it('되어야 함: 글 지우기 → 서버 함수(기간 없음) 뒤 그 작성자 폴더의 글 사진·영상만 지움', async () => {
    const { result } = renderHook(() => useModerationActions(), { wrapper })
    await result.current.handle.mutateAsync({ report: report({ snapshot: { image_urls: media } }), action: 'remove' })
    expect(h.calls).toEqual([
      'rpc admin_handle_report {"p_target_type":"post","p_target_id":"p1","p_action":"remove"}',
      'remove post-images bad/a.webp',
      'remove post-videos bad/b.mp4',
    ])
  })

  it('되어야 함: 7일 정지는 p_days 7, 영구 정지는 p_days 없이 (서버 기본값 null = 영구)', async () => {
    const { result } = renderHook(() => useModerationActions(), { wrapper })
    await result.current.handle.mutateAsync({ report: report({ target_type: 'comment' }), action: 'suspend', days: 7 })
    await result.current.handle.mutateAsync({ report: report({ target_type: 'user', target_id: 'bad' }), action: 'suspend' })
    expect(h.calls).toEqual([
      'rpc admin_handle_report {"p_target_type":"comment","p_target_id":"p1","p_action":"suspend","p_days":7}',
      'rpc admin_handle_report {"p_target_type":"user","p_target_id":"bad","p_action":"suspend"}',
    ])
  })

  it('되면 안 됨: 기각이면 글 파일을 지우지 않음', async () => {
    const { result } = renderHook(() => useModerationActions(), { wrapper })
    await result.current.handle.mutateAsync({ report: report({ snapshot: { image_urls: media } }), action: 'dismiss' })
    expect(h.calls).toEqual(['rpc admin_handle_report {"p_target_type":"post","p_target_id":"p1","p_action":"dismiss"}'])
  })

  it('되면 안 됨: 서버가 거절하면 (운영자 아님 등) 오류를 던지고 파일은 그대로', async () => {
    h.rpcError = { code: '42501', message: 'not_admin' }
    const { result } = renderHook(() => useModerationActions(), { wrapper })
    await expect(
      result.current.handle.mutateAsync({ report: report({ snapshot: { image_urls: media } }), action: 'remove' }),
    ).rejects.toMatchObject({ message: 'not_admin' })
    expect(h.calls.filter((c) => c.startsWith('remove'))).toEqual([])
  })

  it('되어야 함: 프로필 지우기 → 그 사람 프로필 사진 폴더를 통째로 (신고 뒤 바꾼 사진까지, 폴더 항목은 뺌)', async () => {
    h.files = [{ id: 'f1', name: 'old.webp' }, { id: 'f2', name: 'new.webp' }, { id: null, name: 'sub' }]
    const { result } = renderHook(() => useModerationActions(), { wrapper })
    await result.current.handle.mutateAsync({ report: report({ target_type: 'user', target_id: 'bad', snapshot: { avatar_url: `${STORAGE}/avatars/bad/old.webp` } }), action: 'remove' })
    expect(h.calls).toEqual([
      'rpc admin_handle_report {"p_target_type":"user","p_target_id":"bad","p_action":"remove"}',
      'list avatars bad',
      'list avatars bad/sub',
      'remove avatars bad/old.webp,bad/new.webp,bad/sub/in.webp',
    ])
  })

  it.each(['remove_all', 'suspend_remove', 'suspend_remove_all'] as const)('되어야 함: 사진·소개를 같이 지우는 %s도 프로필 사진 폴더를 통째로', async (action) => {
    h.files = [{ id: 'f1', name: 'a.webp' }]
    const { result } = renderHook(() => useModerationActions(), { wrapper })
    await result.current.handle.mutateAsync({ report: report({ target_type: 'user', target_id: 'bad' }), action })
    expect(h.calls).toEqual([
      `rpc admin_handle_report {"p_target_type":"user","p_target_id":"bad","p_action":"${action}"}`,
      'list avatars bad',
      'remove avatars bad/a.webp',
    ])
  })

  it.each(['remove_name', 'suspend_remove_name'] as const)('되면 안 됨: 닉네임만(%s)이면 프로필 사진을 안 지움 (서버도 사진을 안 비움)', async (action) => {
    h.files = [{ id: 'f1', name: 'a.webp' }]
    const { result } = renderHook(() => useModerationActions(), { wrapper })
    await result.current.handle.mutateAsync({ report: report({ target_type: 'user', target_id: 'bad' }), action })
    expect(h.calls).toEqual([`rpc admin_handle_report {"p_target_type":"user","p_target_id":"bad","p_action":"${action}"}`])
  })

  it('되면 안 됨: 사용자 정지는 프로필 사진을 안 지움 (서버도 프로필을 안 비움)', async () => {
    h.files = [{ id: 'f1', name: 'a.webp' }]
    const { result } = renderHook(() => useModerationActions(), { wrapper })
    await result.current.handle.mutateAsync({ report: report({ target_type: 'user', target_id: 'bad' }), action: 'suspend', days: 30 })
    expect(h.calls).toEqual(['rpc admin_handle_report {"p_target_type":"user","p_target_id":"bad","p_action":"suspend","p_days":30}'])
  })

  it('엣지: 폴더 목록을 못 읽어도 처리는 성공으로 (프로필은 이미 비워짐), 기록만', async () => {
    h.listError = { message: 'boom' }
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { result } = renderHook(() => useModerationActions(), { wrapper })
    await expect(result.current.handle.mutateAsync({ report: report({ target_type: 'user', target_id: 'bad' }), action: 'remove' })).resolves.toBeUndefined()
    expect(spy).toHaveBeenCalled()
    expect(h.calls.filter((c) => c.startsWith('remove'))).toEqual([])
    spy.mockRestore()
  })
})

describe('useOpenReportCount (운영자 배지)', () => {
  const reportCalls = () => h.calls.filter((c) => c.startsWith('rpc admin_open_reports')).length

  it('되어야 함: 운영자면 열린 신고(대상별) 수', async () => {
    useAuth.setState({ user: { id: 'op', app_metadata: { admin: true }, user_metadata: {} } as unknown as User })
    h.rows = [report({ target_id: 'p1' }), report({ target_id: 'p2' })]
    const { result } = renderHook(() => useOpenReportCount(), { wrapper })
    await waitFor(() => expect(result.current).toBe(2))
  })

  it('막혀야 함: 일반 사용자·user_metadata.admin이면 부르지 않고 0', async () => {
    for (const user of [{ id: 'u', app_metadata: {}, user_metadata: {} }, { id: 'u', app_metadata: {}, user_metadata: { admin: true } }]) {
      useAuth.setState({ user: user as unknown as User })
      h.rows = [report({})]
      const { result } = renderHook(() => useOpenReportCount(), { wrapper })
      await new Promise((r) => setTimeout(r, 20))
      expect(result.current).toBe(0)
    }
    expect(h.calls).toEqual([])
  })

  it('되어야 함: 신고 처리 창과 같은 목록을 나눠 씀 (함께 떠도 한 번만 읽음)', async () => {
    useAuth.setState({ user: { id: 'op', app_metadata: { admin: true }, user_metadata: {} } as unknown as User })
    h.rows = [report({})]
    const { result } = renderHook(() => ({ n: useOpenReportCount(), q: useReportQueue(true) }), { wrapper })
    await waitFor(() => expect(result.current.q.isSuccess).toBe(true))
    expect(result.current.n).toBe(1)
    expect(reportCalls()).toBe(1)
  })

  it('되어야 함: 알림이 없으니 5분마다 다시 읽음', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      useAuth.setState({ user: { id: 'op', app_metadata: { admin: true }, user_metadata: {} } as unknown as User })
      h.rows = [report({})]
      const { result } = renderHook(() => useOpenReportCount(), { wrapper })
      await waitFor(() => expect(result.current).toBe(1))
      h.rows = [report({ target_id: 'p1' }), report({ target_id: 'p2' }), report({ target_id: 'p3' })]
      await act(() => vi.advanceTimersByTimeAsync(4 * 60_000))
      expect(result.current).toBe(1)
      await act(() => vi.advanceTimersByTimeAsync(60_000 + 100))
      await waitFor(() => expect(result.current).toBe(3))
      expect(reportCalls()).toBe(2)
    } finally {
      vi.useRealTimers()
    }
  })
})
