import { createElement, type ReactNode } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { ChatInfo } from '@/types/message'
import { useInfiniteMessages } from './useInfiniteMessages'

// supabase.from() 체인을 기록한다. chat_rooms는 select한 컬럼만 돌려준다 (없는 컬럼을 읽으면 undefined)
// 방장 여부는 rpc('is_room_owner')만 안다 (chat_rooms.created_by는 못 읽음)
type Op = [string, ...unknown[]]
const h = vi.hoisted(() => ({
  queries: [] as { table: string; ops: [string, ...unknown[]][] }[],
  room: {} as Record<string, unknown>,
  member: null as null | Record<string, unknown>,
  owner: false,
  rpcs: [] as unknown[][],
  // 실패시킬 조회 (테이블·함수 이름)
  fail: null as null | string,
}))

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) => {
      const q = { table, ops: [] as Op[] }
      h.queries.push(q)
      const builder: Record<string, unknown> = {}
      for (const m of ['select', 'eq', 'gte', 'or', 'order']) {
        builder[m] = (...args: unknown[]) => {
          q.ops.push([m, ...args])
          return builder
        }
      }
      builder.maybeSingle = async () => {
        if (h.fail === table) return { data: null, error: { message: 'down' } }
        if (table === 'room_members') return { data: h.member, error: null }
        const cols = String(q.ops[0][1]).split(',').map((c) => c.trim())
        return { data: Object.fromEntries(cols.map((c) => [c, h.room[c]])), error: null }
      }
      builder.range = async (...args: unknown[]) => {
        q.ops.push(['range', ...args])
        return h.fail === table ? { data: null, error: { message: 'down' } } : { data: [], error: null }
      }
      return builder
    },
    rpc: async (...args: unknown[]) => {
      h.rpcs.push(args)
      if (h.fail === args[0]) return { data: null, error: { message: 'down' } }
      return { data: args[0] === 'is_room_owner' ? h.owner : null, error: null }
    },
  },
}))

const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } })
function wrapper({ children }: { children: ReactNode }) {
  return createElement(QueryClientProvider, { client: newClient() }, children)
}

// 다시 그려도 같은 캐시를 쓰는 wrapper
function sharedWrapper() {
  const client = newClient()
  return ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children)
}

const room: ChatInfo = { type: 'group', id: 'r1', name: 'Room' }
const EPOCH = new Date(0).toISOString()
const JOINED = '2026-12-01T10:00:00.000Z'
const JOINED_MINUS_1H = '2026-12-01T09:00:00.000Z'

// 메시지 조회(direct_messages)가 끝날 때까지 기다린 뒤 그 쿼리를 돌려준다
async function messagesQuery(chat: ChatInfo) {
  const { result } = renderHook(() => useInfiniteMessages(chat, 'me'), { wrapper })
  await waitFor(() => expect(result.current.isSuccess).toBe(true))
  return h.queries.find((q) => q.table === 'direct_messages')!
}
const gteOf = (q: { ops: Op[] }) => q.ops.find(([m]) => m === 'gte')?.[2]

describe('useInfiniteMessages 기록 범위 (익명 여부 기준)', () => {
  beforeEach(() => {
    h.queries = []
    h.rpcs = []
    h.owner = false
    h.member = { room_id: 'r1', user_id: 'me', created_at: JOINED }
  })

  it.each([
    ['목록에 보이는 라운지', true],
    ['목록에서 숨긴 라운지', false],
  ])('%s는 입장 시점(1시간 여유)부터만 보인다', async (_label, isOpen) => {
    h.room = { is_open: isOpen, is_anonymous: true }
    expect(gteOf(await messagesQuery({ ...room, type: 'open' }))).toBe(JOINED_MINUS_1H)
  })

  it('막혀야 함: 숨긴 라운지에 멤버십이 없으면 과거 기록을 받지 않는다 (지금 이후만)', async () => {
    h.room = { is_open: false, is_anonymous: true }
    h.member = null
    const before = Date.now()
    const since = gteOf(await messagesQuery({ ...room, type: 'open' })) as string
    expect(new Date(since).getTime()).toBeGreaterThanOrEqual(before)
  })

  it('실명 그룹은 늦게 들어와도 기록 전체가 보인다', async () => {
    h.room = { is_open: false, is_anonymous: false }
    expect(gteOf(await messagesQuery(room))).toBe(EPOCH)
  })

  it('엣지: 라운지 방장(넘겨받은 방장 포함)은 기록 전체가 보인다 (서버에 방장인지 묻는다)', async () => {
    h.room = { is_open: false, is_anonymous: true }
    h.owner = true
    expect(gteOf(await messagesQuery({ ...room, type: 'open' }))).toBe(EPOCH)
    expect(h.rpcs).toContainEqual(['is_room_owner', { rid: 'r1' }])
  })

  it("내 멤버십은 입장 시각만 읽는다 (custom_name은 읽을 권한이 없어 '*'면 권한 오류로 라운지 기록이 잠김)", async () => {
    h.room = { is_open: true, is_anonymous: true }
    await messagesQuery({ ...room, type: 'open' })
    expect(h.queries.find((q) => q.table === 'room_members')?.ops[0]).toEqual(['select', 'created_at'])
  })
})

describe('useInfiniteMessages 보낸 사람 정보', () => {
  beforeEach(() => {
    h.queries = []
    h.member = { room_id: 'r1', user_id: 'me', created_at: JOINED }
    h.room = { is_open: false, is_anonymous: false }
  })

  it('그룹방 기록에도 보낸 사람 국가 코드를 함께 받는다', async () => {
    const select = (await messagesQuery(room)).ops.find(([m]) => m === 'select')?.[1]
    expect(select).toMatch(/sender:profiles!sender_id\([^)]*country_code/)
  })

  it('DM 기록에도 국가 코드를 받는다', async () => {
    const select = (await messagesQuery({ type: 'dm', id: 'friend', name: 'Friend' })).ops.find(([m]) => m === 'select')?.[1]
    expect(select).toMatch(/sender:profiles!sender_id\([^)]*country_code/)
  })
})

describe('useInfiniteMessages 다시 열기 (PERF-18)', () => {
  beforeEach(() => {
    h.queries = []
    h.member = { room_id: 'r1', user_id: 'me', created_at: JOINED }
    h.room = { is_open: false, is_anonymous: false }
  })

  it('방금 본 대화를 닫았다 다시 열면 캐시를 쓰고 다시 요청하지 않는다 (최신은 실시간 구독이 붙을 때 받음)', async () => {
    const client = newClient()
    const shared = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children)
    const first = renderHook(() => useInfiniteMessages(room, 'me'), { wrapper: shared })
    await waitFor(() => expect(first.result.current.isSuccess).toBe(true))
    first.unmount()

    const second = renderHook(() => useInfiniteMessages(room, 'me'), { wrapper: shared })
    expect(second.result.current.isSuccess).toBe(true)
    await new Promise((r) => setTimeout(r, 20))
    expect(h.queries.filter((q) => q.table === 'direct_messages')).toHaveLength(1)
  })
})

describe('useInfiniteMessages 캐시 키 (C23)', () => {
  beforeEach(() => {
    h.queries = []
    h.member = { room_id: 'r1', user_id: 'me', created_at: JOINED }
    h.room = { is_open: false, is_anonymous: false }
  })

  it('막혀야 함: 같은 기기에서 다른 계정이 같은 대화를 열면 앞사람 캐시를 쓰지 않고 새로 받는다', async () => {
    const client = newClient()
    const shared = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children)
    const a = renderHook(() => useInfiniteMessages(room, 'user-a'), { wrapper: shared })
    await waitFor(() => expect(a.result.current.isSuccess).toBe(true))
    a.unmount()

    const b = renderHook(() => useInfiniteMessages(room, 'user-b'), { wrapper: shared })
    await waitFor(() => expect(b.result.current.isSuccess).toBe(true))
    expect(h.queries.filter((q) => q.table === 'direct_messages')).toHaveLength(2)
    const owners = client.getQueryCache().findAll({ queryKey: ['messages', 'group', 'r1'] }).map((q) => q.queryKey[3])
    expect([...new Set(owners)].sort()).toEqual(['user-a', 'user-b'])
  })
})

describe('useInfiniteMessages 못 받았을 때', () => {
  beforeEach(() => {
    h.queries = []
    h.rpcs = []
    h.owner = false
    h.member = { created_at: JOINED }
    h.room = { is_open: true, is_anonymous: true }
  })
  afterEach(() => {
    h.fail = null
  })
  const open: ChatInfo = { ...room, type: 'open' }
  const gtes = () => h.queries.filter((q) => q.table === 'direct_messages').map(gteOf)

  // 예전엔 '멤버 아님'으로 보고 지금 이후만 조회해, 기록이 있는 라운지가 1분 동안 빈 대화로 보였다
  it.each(['room_members', 'chat_rooms', 'is_room_owner'])('막혀야 함: %s 조회가 실패하면 기록을 잠그지 않고 실패로 알리고, 다시 시도하면 제 범위로 받는다', async (what) => {
    h.fail = what
    const { result } = renderHook(() => useInfiniteMessages(open, 'me'), { wrapper: sharedWrapper() })
    await waitFor(() => expect(result.current.loadError).toBe(true))
    expect(result.current.isLoading).toBe(false)
    expect(gtes()).toEqual([])

    h.fail = null
    act(() => result.current.reload())
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.loadError).toBe(false)
    expect(gtes()).toEqual([JOINED_MINUS_1H])
  })

  it('메시지 조회만 실패해도 알리고, 다시 시도하면 받는다', async () => {
    h.fail = 'direct_messages'
    const { result } = renderHook(() => useInfiniteMessages(open, 'me'), { wrapper: sharedWrapper() })
    await waitFor(() => expect(result.current.loadError).toBe(true))
    h.fail = null
    act(() => result.current.reload())
    await waitFor(() => expect(result.current.loadError).toBe(false))
  })

  it('엣지: 멤버십을 받는 동안은 빈 대화가 아니라 불러오는 중이다', async () => {
    const { result } = renderHook(() => useInfiniteMessages(open, 'me'), { wrapper: sharedWrapper() })
    expect(result.current.isLoading).toBe(true)
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
  })
})
