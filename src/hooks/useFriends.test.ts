import { createElement, type ReactNode } from 'react'
import { renderHook, act, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { User } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase'
import { useFriends } from './useFriends'
import { useStore } from '@/store/useStore'
import { useLocale } from '@/store/useLocale'
import { toast } from 'sonner'
import type { Profile } from '@/types/profile'

type Sub = { event: string; table: string; filter?: string }
type Payload = { old?: Record<string, unknown> }

// 채널을 호출마다 새 객체로 만들어, 어떤 이름의 채널이 정리됐는지 추적한다
// 친구 목록 행(rows)·조회 오류(error)는 테스트가 정하고, 구독 조건과 콜백(subs)으로 실시간 갱신을 흉내 낸다
const h = vi.hoisted(() => ({
  channels: [] as { name: string }[],
  rows: [] as unknown[],
  error: null as null | { message: string },
  reads: 0,
  writes: [] as unknown[][],
  writeResult: async (): Promise<{ error: null | { message: string } }> => ({ error: null }),
  subs: [] as { opts: Sub; cb: (p: Payload) => void }[],
  tables: [] as string[],
  rpc: vi.fn(async (..._args: unknown[]): Promise<unknown> => ({ data: null, error: null })),
}))

vi.mock('@/lib/supabase', () => {
  // 친구 목록 조회: from().select().or() → { data: rows, error: null }
  const query: Record<string, unknown> = {}
  for (const m of ['select', 'or']) query[m] = () => query
  query.then = (resolve: (v: unknown) => void) => {
    h.reads++
    resolve(h.error ? { data: null, error: h.error } : { data: h.rows, error: null })
  }
  // 수락·거절·끊기: from().update(값)|delete().eq('id', 관계 id) → writes에 [무엇, 값, 칸, id]
  const write = (op: string) => (value?: unknown) => ({
    eq: (col: string, id: string) => {
      h.writes.push([op, value, col, id])
      return h.writeResult()
    },
  })
  query.update = write('update')
  query.delete = write('delete')
  return {
    supabase: {
      from: vi.fn((table: string) => {
        h.tables.push(table)
        return query
      }),
      rpc: (...args: unknown[]) => h.rpc(...args),
      channel: vi.fn((name: string) => {
        const ch = {
          name,
          on: vi.fn((_type: string, opts: Sub, cb: (p: Payload) => void) => {
            h.subs.push({ opts, cb })
            return ch
          }),
          subscribe: vi.fn(() => ch),
        }
        h.channels.push(ch)
        return ch
      }),
      removeChannel: vi.fn(),
    },
  }
})

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const me = { id: 'u1' } as User

// 테스트마다 새 캐시. 같은 테스트 안에서 두 번 마운트하면(친구 목록 + DM 화면) 캐시를 같이 쓴다
let client: QueryClient
const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children)
beforeEach(() => {
  // main.tsx와 같은 staleTime(1분)
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } })
  h.subs = []
  h.error = null
  h.reads = 0
  h.writes = []
  h.writeResult = async () => ({ error: null })
})

// 첫 친구 목록 조회가 끝날 때까지 기다린다
async function mount(user: User | null = me, profile: Profile | null = null) {
  let r!: ReturnType<typeof renderHook<ReturnType<typeof useFriends>, unknown>>
  await act(async () => {
    r = renderHook(() => useFriends(user, profile), { wrapper })
  })
  if (user) await waitFor(() => expect(r.result.current.loading).toBe(false))
  return r
}

// 실시간 이벤트를 흉내 내고 다시 받은 목록이 반영될 때까지 기다린다
const fire = (event: string, payload: Payload = {}) =>
  act(async () => {
    h.subs.filter((s) => s.opts.event === event).forEach((s) => s.cb(payload))
    await new Promise((r) => setTimeout(r, 0))
  })

describe('useFriends 실시간 채널', () => {
  beforeEach(() => {
    h.channels = []
    h.rows = []
    vi.mocked(supabase.channel).mockClear()
    vi.mocked(supabase.removeChannel).mockClear()
  })

  it('언마운트하면 만든 채널을 정리하고, 다시 마운트하면 다른 이름의 채널을 만든다', async () => {
    const first = await mount()
    first.unmount()
    expect(supabase.removeChannel).toHaveBeenCalledWith(h.channels[0])

    await mount()
    expect(h.channels).toHaveLength(2)
    expect(h.channels[0].name).toMatch(/^friendships_changes/)
    // 닫히는 중인 같은 이름 채널을 돌려받지 않게 이름이 달라야 한다
    expect(h.channels[1].name).not.toBe(h.channels[0].name)
  })

  it('친구 목록과 DM 화면이 동시에 쓰여도 채널 이름이 겹치지 않고, 한쪽만 정리된다', async () => {
    const a = await mount()
    await mount()
    expect(new Set(h.channels.map((c) => c.name)).size).toBe(2)

    a.unmount()
    expect(supabase.removeChannel).toHaveBeenCalledTimes(1)
    expect(supabase.removeChannel).toHaveBeenCalledWith(h.channels[0])
  })

  it('로그인 안 했으면 채널을 만들지 않고 로딩을 끝낸다', async () => {
    const { result } = await mount(null)
    expect(supabase.channel).not.toHaveBeenCalled()
    expect(result.current.loading).toBe(false)
  })
})

// 나(u1)와의 친구 관계 행 (내가 보낸 요청 기준)
const row = (id: string, status = 'accepted') => ({
  id: `f-${id}`,
  status,
  user_id: 'u1',
  friend_id: id,
  requester: { id: 'u1', username: 'me', avatar_url: null },
  recipient: { id, username: id, avatar_url: null },
})

describe('useFriends 실시간: 내가 낀 친구 관계만 (RT-02)', () => {
  beforeEach(() => {
    h.rows = [row('bob'), row('carol', 'pending')]
  })

  it('INSERT·UPDATE는 user_id·friend_id가 나인 행만 받고, DELETE는 필터가 안 먹어 전부 받는다', async () => {
    await mount()
    expect(h.subs.map((s) => s.opts)).toEqual([
      { event: 'INSERT', schema: 'public', table: 'friendships', filter: 'user_id=eq.u1' },
      { event: 'INSERT', schema: 'public', table: 'friendships', filter: 'friend_id=eq.u1' },
      { event: 'UPDATE', schema: 'public', table: 'friendships', filter: 'user_id=eq.u1' },
      { event: 'UPDATE', schema: 'public', table: 'friendships', filter: 'friend_id=eq.u1' },
      { event: 'DELETE', schema: 'public', table: 'friendships' },
    ])
  })

  it('남의 친구 관계 삭제는 무시하고(다시 받지 않음), 내 관계가 지워지면 다시 받는다', async () => {
    const { result } = await mount()
    const reads = h.reads

    await fire('DELETE', { old: { id: 'f-someone-else' } })
    expect(h.reads).toBe(reads)

    h.rows = [row('carol', 'pending')]
    await fire('DELETE', { old: { id: 'f-bob' } })
    await waitFor(() => expect(result.current.acceptedFriends).toEqual([]))
    expect(h.reads).toBe(reads + 1)
  })

  it('받은 요청이 수락되면(UPDATE) 다시 받아 친구로 옮긴다', async () => {
    const { result } = await mount()
    h.rows = [row('bob'), row('carol')]
    await fire('UPDATE')
    await waitFor(() => expect(result.current.acceptedFriends.map((f) => f.id)).toEqual(['bob', 'carol']))
  })
})

describe('useFriends 조회 실패·캐시', () => {
  it('막혀야 함: 조회가 실패하면 빈 목록이 아니라 isError, 다시 시도하면 목록', async () => {
    h.error = { message: 'Failed to fetch' }
    h.rows = [row('bob')]
    const { result } = await mount()
    expect(result.current.isError).toBe(true)
    expect(result.current.loading).toBe(false)

    h.error = null
    await act(async () => {
      await result.current.refetch()
    })
    await waitFor(() => expect(result.current.acceptedFriends.map((f) => f.id)).toEqual(['bob']))
    expect(result.current.isError).toBe(false)
  })

  it('친구 목록 화면과 DM 화면이 같이 써도 한 번만 받는다 (같은 캐시)', async () => {
    h.rows = [row('bob')]
    await mount()
    const second = await mount()
    expect(h.reads).toBe(1)
    expect(second.result.current.acceptedFriends.map((f) => f.id)).toEqual(['bob'])
  })
})

describe('useFriends 그룹 만들기 선택', () => {
  beforeEach(() => {
    h.rows = [row('bob'), row('carol')]
  })

  it('고른 친구가 목록에서 빠지면(친구 끊김) 선택에서도 빠지고, 남은 친구는 그대로', async () => {
    const { result } = await mount()
    act(() => {
      result.current.toggleSelection('bob')
      result.current.toggleSelection('carol')
    })
    expect(result.current.selectedIds).toEqual(['bob', 'carol'])

    h.rows = [row('carol')]
    await fire('UPDATE')
    await waitFor(() => expect(result.current.selectedIds).toEqual(['carol']))
  })

  it('막혀야 함: 수락 대기로 남은 관계도 선택에서 빠진다', async () => {
    const { result } = await mount()
    act(() => result.current.toggleSelection('bob'))

    h.rows = [row('bob', 'pending'), row('carol')]
    await fire('UPDATE')
    await waitFor(() => expect(result.current.acceptedFriends.map((f) => f.id)).toEqual(['carol']))
    expect(result.current.selectedIds).toEqual([])
  })
})

describe('useFriends 그룹 만들기', () => {
  const profile = { id: 'u1', username: 'me' } as Profile
  const refresh = vi.fn(async () => {})

  beforeEach(() => {
    vi.clearAllMocks()
    h.rows = [row('bob'), row('carol')]
    h.tables = []
    useStore.setState({ activeChat: null })
  })

  async function createWith(ids: string[]) {
    const { result } = await mount(me, profile)
    act(() => ids.forEach((id) => result.current.toggleSelection(id)))
    h.tables = []
    await act(async () => result.current.handleCreateGroup(refresh))
    return result
  }

  it('방과 멤버를 create_group_room 한 번으로 만들고(직접 insert 없음), 만든 방을 연다', async () => {
    h.rpc.mockResolvedValueOnce({ data: 'room-1', error: null })
    const result = await createWith(['bob', 'carol'])

    expect(h.rpc).toHaveBeenCalledTimes(1)
    expect(h.rpc).toHaveBeenCalledWith('create_group_room', { p_name: 'me, bob, carol', p_member_ids: ['bob', 'carol'] })
    expect(h.tables).not.toContain('chat_rooms')
    expect(h.tables).not.toContain('room_members')
    expect(useStore.getState().activeChat).toEqual({ type: 'group', id: 'room-1', name: 'me, bob, carol' })
    expect(toast.success).toHaveBeenCalledWith('그룹 채팅방을 만들었어요!')
    expect(refresh).toHaveBeenCalled()
    expect(result.current.selectedIds).toEqual([])
    expect(result.current.isCreating).toBe(false)
  })

  it('막혀야 함: 서버가 거부하면(친구 아님·하루 한도) 오류 토스트, 방을 열지 않고 선택은 그대로', async () => {
    h.rpc.mockResolvedValueOnce({ data: null, error: { message: 'rate_limited:group_rooms' } })
    const result = await createWith(['bob'])

    // 서버 원문(rate_limited:group_rooms) 대신 이유를 한국어로
    expect(toast.error).toHaveBeenCalledWith('그룹을 만들지 못했어요. 그룹은 하루에 20개까지 만들 수 있어요. 내일 다시 만들어 주세요')
    expect(useStore.getState().activeChat).toBeNull()
    expect(refresh).not.toHaveBeenCalled()
    expect(result.current.selectedIds).toEqual(['bob'])
    expect(result.current.isCreating).toBe(false)
  })

  it('기본 이름은 화면 언어와 상관없이 멤버 이름 목록 (영어 화면에서 만들어도 같은 이름)', async () => {
    await act(() => useLocale.getState().setLocale('en'))
    try {
      h.rpc.mockResolvedValueOnce({ data: 'room-1', error: null })
      await createWith(['carol'])
      expect(h.rpc).toHaveBeenCalledWith('create_group_room', { p_name: 'me, carol', p_member_ids: ['carol'] })
    } finally {
      await act(() => useLocale.getState().setLocale('ko'))
    }
  })

  it('엣지: 이름을 다 붙이면 50자(방 이름 한도)를 넘을 때 들어가는 만큼만 쓰고 나머지는 +N', async () => {
    const long = Array.from({ length: 6 }, (_, i) => `friend${i}`.padEnd(15, 'x')) // 닉네임 최대 15자
    h.rows = long.map((id) => row(id))
    h.rpc.mockResolvedValueOnce({ data: 'room-1', error: null })
    await createWith(long)
    const name = (h.rpc.mock.calls[0][1] as { p_name: string }).p_name
    // me(2) + ", "(2) + 15 + ", " + 15 = 36, 하나 더 붙이면 53 > 50
    expect(name).toBe(`me, ${long[0]}, ${long[1]} +4`)
    expect(name.length).toBeLessThanOrEqual(50)
  })

  it('엣지: 아무도 안 고르면 서버에 요청하지 않는다', async () => {
    await createWith([])
    expect(h.rpc).not.toHaveBeenCalled()
  })
})

describe('useFriends 수락·거절·친구 끊기', () => {
  const bob = { id: 'u2', username: 'bob', avatar_url: null }
  const row = (status: string) => ({ id: 'f1', status, user_id: 'u2', friend_id: 'u1', requester: bob, recipient: { id: 'u1', username: 'me', avatar_url: null } })
  beforeEach(() => {
    vi.clearAllMocks()
    h.rows = [row('pending')]
  })

  it('되어야 함: 수락하면 그 관계만 accepted로 바꾸고 목록을 다시 받아 친구로 옮긴다', async () => {
    const { result } = await mount()
    expect(result.current.pendingRequests).toHaveLength(1)
    h.rows = [row('accepted')]
    await act(() => result.current.handleAction('f1', 'accepted'))
    expect(h.writes).toEqual([['update', { status: 'accepted' }, 'id', 'f1']])
    await waitFor(() => expect(result.current.acceptedFriends.map((f) => f.id)).toEqual(['u2']))
    expect(result.current.pendingRequests).toHaveLength(0)
    expect(toast.success).toHaveBeenCalledTimes(1)
    expect(result.current.processingId).toBeNull()
  })

  it.each([
    ['거절', (r: ReturnType<typeof useFriends>) => r.handleAction('f1', 'rejected')],
    ['친구 끊기', (r: ReturnType<typeof useFriends>) => r.handleDeleteFriend('f1', 'bob')],
  ])('되어야 함: %s는 그 관계만 지우고 목록을 다시 받는다', async (_name, run) => {
    const { result } = await mount()
    h.rows = []
    await act(() => run(result.current))
    expect(h.writes).toEqual([['delete', undefined, 'id', 'f1']])
    await waitFor(() => expect(result.current.friends).toEqual([]))
    expect(toast.success).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['수락', (r: ReturnType<typeof useFriends>) => r.handleAction('f1', 'accepted')],
    ['거절', (r: ReturnType<typeof useFriends>) => r.handleAction('f1', 'rejected')],
    ['친구 끊기', (r: ReturnType<typeof useFriends>) => r.handleDeleteFriend('f1', 'bob')],
  ])('막혀야 함: %s가 서버에서 실패하면 성공이라 하지 않고, 목록은 그대로, 다시 누를 수 있다', async (_name, run) => {
    const { result } = await mount()
    h.writeResult = async () => ({ error: { message: 'boom' } })
    await act(() => run(result.current))
    expect(toast.success).not.toHaveBeenCalled()
    expect(toast.error).toHaveBeenCalledTimes(1)
    expect(result.current.pendingRequests).toHaveLength(1)
    expect(h.reads).toBe(1)
    await act(() => run(result.current))
    expect(h.writes).toHaveLength(2)
  })

  it('엣지: 처리하는 동안 또 누르면(수락 연타, 끊기) 서버에 한 번만 보낸다', async () => {
    const { result } = await mount()
    let done!: () => void
    h.writeResult = () => new Promise((resolve) => { done = () => resolve({ error: null }) })
    act(() => { void result.current.handleAction('f1', 'accepted') })
    expect(result.current.processingId).toBe('f1')
    await act(async () => {
      await result.current.handleAction('f1', 'accepted')
      await result.current.handleDeleteFriend('f1', 'bob')
    })
    expect(h.writes).toHaveLength(1)
    await act(async () => done())
    await waitFor(() => expect(result.current.processingId).toBeNull())
  })
})
