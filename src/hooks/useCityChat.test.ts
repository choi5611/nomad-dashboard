import { renderHook, act } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { User } from '@supabase/supabase-js'
import type { CityMessage } from '@/types/city-chat'
import type { Profile } from '@/types/profile'
import { supabase } from '@/lib/supabase'
import { toast } from 'sonner'
import { useStore } from '@/store/useStore'
import { useCityChat } from './useCityChat'

type Handler = (payload: unknown) => Promise<void> | void
// 방(도시·채널) Broadcast 콜백이 받는 모양: payload가 messages 행
type BroadcastHandler = (msg: { type: 'broadcast'; event: string; payload: Record<string, unknown> }) => Promise<void> | void
type Status = (status: string) => Promise<void> | void
type Room = { topic: string; opts: unknown; handlers: Record<string, BroadcastHandler>; status: Status; api: object }
type InsertResult = { data: Record<string, unknown> | null; error: { code?: string; message: string } | null }
const h = vi.hoisted(() => ({
  history: undefined as undefined | { pages: unknown[][] },
  // 프레즌스 채널(chat:<도시>) 콜백 (sync)
  handlers: {} as Record<string, Handler>,
  // 방 토픽(city:<도시>:<채널>) 채널, 만든 순서대로
  rooms: [] as Room[],
  // 테스트가 insert 응답 시점을 정할 때 채운다 (없으면 바로 성공)
  insertResult: null as null | Promise<InsertResult>,
  topics: [] as string[],
  // 채널 나가기(removeChannel)가 끝나는 시점 (없으면 바로)
  removeResult: undefined as undefined | Promise<void>,
  channel: null as null | { subscribe: ReturnType<typeof vi.fn>; on: ReturnType<typeof vi.fn> },
  // 프레즌스 채널을 구독할 때 넘긴 상태 콜백 (구독 순서대로)
  subscribeCbs: [] as Status[],
  invalidate: vi.fn(),
  // useQueryClient는 실제처럼 늘 같은 객체 (effect 의존성)
  client: {} as Record<string, unknown>,
  queryOptions: {} as Record<string, unknown>,
  // 실시간 메시지 보낸 사람 프로필 응답 (없으면 바로)
  profile: null as null | Promise<{ data: unknown; error: null }>,
  profileCalls: 0,
  hasNextPage: false,
  // 떠날 때 캐시 페이지 정리 ({ queryKey }, updater) — 그 도시의 모든 채널
  setQueriesData: vi.fn(),
}))

vi.mock('@/lib/supabase', () => {
  // 프레즌스 채널 (도시마다 같은 이름이라 하나로)
  const channel = {
    on: vi.fn((_type: string, filter: { event: string }, cb: Handler) => {
      h.handlers[filter.event] = cb
      return channel
    }),
    subscribe: vi.fn((cb: (status: string) => Promise<void> | void) => {
      h.subscribeCbs.push(cb)
      return channel
    }),
    presenceState: vi.fn(() => ({})),
    track: vi.fn(),
    untrack: vi.fn(),
  }
  h.channel = channel
  return {
    supabase: {
      channel: vi.fn((topic: string, opts?: unknown) => {
        h.topics.push(topic)
        if (!topic.startsWith('city:')) return channel
        // 방 토픽은 부를 때마다 새 채널 (어느 방을 정리했는지 보려고)
        const room = { topic, opts, handlers: {} } as Room
        room.api = {
          on: (_type: string, filter: { event: string }, cb: BroadcastHandler) => ((room.handlers[filter.event] = cb), room.api),
          subscribe: (cb: Status) => ((room.status = cb), room.api),
        }
        h.rooms.push(room)
        return room.api
      }),
      removeChannel: vi.fn(() => h.removeResult),
      rpc: vi.fn(async () => ({ error: null })),
      from: vi.fn(() => ({
        insert: (row: Record<string, unknown>) => ({
          select: () => ({
            single: async () => h.insertResult ?? { data: { ...row, id: 'real-1', created_at: new Date().toISOString() }, error: null },
          }),
        }),
        // 실시간 메시지의 작성자 프로필 조회
        select: () => ({ eq: () => ({ maybeSingle: async () => (h.profileCalls++, h.profile ?? { data: { username: 'someone' }, error: null }) }) }),
      })),
    },
  }
})

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

vi.mock('@tanstack/react-query', () => ({
  // fetchQuery는 캐시 없이 바로 queryFn (캐시 동작은 messageSenders.test.ts)
  useQueryClient: () =>
    Object.assign(h.client, { invalidateQueries: h.invalidate, setQueriesData: h.setQueriesData, fetchQuery: (o: { queryFn: () => unknown }) => Promise.resolve(o.queryFn()) }),
  useInfiniteQuery: (options: Record<string, unknown>) => (h.queryOptions = options, {
    data: h.history,
    fetchNextPage: vi.fn(),
    hasNextPage: h.hasNextPage,
    isFetchingNextPage: false,
    isLoading: false,
  }),
}))

const me = { id: 'me', email: 'me@test.dev' } as User
// 지금 구독 중인 방 (가장 최근에 만든 방 채널)
const room = () => h.rooms.at(-1)!
// DB 트리거(realtime.send)가 그 방 토픽으로 보낸 새 메시지·삭제
const deliver = (row: Record<string, unknown>, r = room()) => r.handlers.insert({ type: 'broadcast', event: 'insert', payload: row })
const deliverUpdate = (row: Record<string, unknown>, r = room()) => r.handlers.update({ type: 'broadcast', event: 'update', payload: row })
const presenceTopics = () => h.topics.filter((t) => t.startsWith('chat:'))

const registerCity = vi.fn(async () => {})
beforeEach(() => {
  registerCity.mockReset().mockResolvedValue(undefined)
  useStore.setState({ registerCity })
})

describe('useCityChat 낙관적 메시지 key', () => {
  it('실제 id로 바뀌고 히스토리가 다시 불러와져도 처음 key(임시 id)를 유지한다', async () => {
    h.history = { pages: [] }
    const { result, rerender } = renderHook(() => useCityChat('Seoul', me, null))

    await act(async () => {
      await result.current.handleSendMessage('hello')
    })
    const [sent] = result.current.messages
    expect(sent.id).toBe('real-1')
    expect(sent.clientKey).toBeTruthy()
    expect(sent.clientKey).not.toBe('real-1')

    // 히스토리 재조회로 같은 메시지가 들어와도 중복 없이 key 유지
    h.history = { pages: [[{ ...sent, clientKey: undefined } as CityMessage]] }
    rerender()
    expect(result.current.messages).toHaveLength(1)
    expect(result.current.messages[0].clientKey).toBe(sent.clientKey)
  })
})

describe('useCityChat 보내는 중인 메시지 (BUG-33)', () => {
  beforeEach(() => {
    h.insertResult = null
  })
  afterEach(() => {
    h.insertResult = null
  })

  it('기기 시계가 늦어도 보내는 중인 내 메시지는 맨 아래, 저장되면 서버 시각순', async () => {
    let respond!: (r: InsertResult) => void
    h.insertResult = new Promise((r) => { respond = r })
    // 기기 시계보다 1시간 뒤(서버 시각)의 남의 메시지
    const later = new Date(Date.now() + 3600_000).toISOString()
    h.history = { pages: [[{ id: 'o1', author_id: 'other', city_id: 'seoul', content: '남', created_at: later }]] }
    const { result } = renderHook(() => useCityChat('Seoul', me, null))
    let sending!: Promise<boolean>
    act(() => {
      sending = result.current.handleSendMessage('내 것')
    })
    expect(result.current.messages.map((m) => m.content)).toEqual(['남', '내 것'])
    expect(result.current.messages[1].pending).toBe(true)

    await act(async () => {
      respond({ data: { id: 'real-1', author_id: 'me', city_id: 'seoul', content: '내 것', created_at: new Date(Date.now() + 7200_000).toISOString() }, error: null })
      expect(await sending).toBe(true)
    })
    expect(result.current.messages.map((m) => m.content)).toEqual(['남', '내 것'])
    expect(result.current.messages[1].pending).toBeFalsy()
  })

  it("막혀야 함: 내 국가를 모르면 임시 메시지에 'KR'을 넣지 않는다", async () => {
    h.history = { pages: [] }
    h.insertResult = new Promise(() => {})
    const { result } = renderHook(() => useCityChat('Seoul', me, null))
    act(() => {
      void result.current.handleSendMessage('hi')
    })
    expect(result.current.messages[0].profiles?.country_code).toBeNull()
  })
})

describe('useCityChat 메시지 삭제', () => {
  const t = '2026-12-22T00:00:00.000Z'
  const row = (id: string, content: string) => ({ id, content, author_id: 'other', city_id: 'seoul', created_at: t, profiles: { username: 'other' } })

  it('방 토픽의 삭제 update는 그 메시지만 반영하고, deleted_at이 없는 update는 무시', () => {
    h.history = { pages: [[row('c2', '둘'), row('c1', '하나')]] }
    const { result } = renderHook(() => useCityChat('Seoul', me, null))
    act(() => {
      void deliverUpdate({ id: 'c2', city_id: 'seoul', content: '고침', deleted_at: null })
    })
    expect(result.current.messages.every(m => !m.deleted_at)).toBe(true)

    act(() => {
      void deliverUpdate({ id: 'c1', city_id: 'seoul', author_id: 'other', content: '삭제된 메시지입니다', deleted_at: t })
    })
    const [c1, c2] = result.current.messages
    expect(c1).toMatchObject({ id: 'c1', deleted_at: t, content: '삭제된 메시지입니다', profiles: { username: 'other' } })
    expect(c2).toMatchObject({ id: 'c2', content: '둘' })
    expect(c2.deleted_at).toBeUndefined()
  })

  it('내 메시지 삭제는 서버 함수에 id를 넘긴다', async () => {
    h.history = { pages: [[row('c1', '하나')]] }
    const { result } = renderHook(() => useCityChat('Seoul', me, null))
    await act(() => result.current.handleDeleteMessage('c1'))
    expect(supabase.rpc).toHaveBeenCalledWith('delete_own_message', { p_id: 'c1' })
    expect(result.current.messages[0]).toMatchObject({ id: 'c1', content: '삭제된 메시지입니다' })
  })
})

describe('useCityChat 실시간으로 받은 내 메시지', () => {
  const t = '2026-12-22T00:00:00.000Z'
  const row = (id: string, author_id: string, city_id = 'seoul') => ({ id, author_id, city_id, content: id, created_at: t })
  const keyOf = (m: CityMessage) => m.clientKey ?? m.id

  async function receive(r: Record<string, unknown>) {
    await act(async () => {
      await deliver(r)
    })
    act(() => {
      vi.advanceTimersByTime(200) // 실시간 버퍼 flush
    })
  }

  // insert 응답을 테스트가 원할 때 돌려준다
  function holdInsert() {
    let respond!: (r: InsertResult) => void
    h.insertResult = new Promise((r) => { respond = r })
    return respond
  }

  beforeEach(() => {
    vi.useFakeTimers()
    h.history = { pages: [] }
    h.insertResult = null
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('다른 기기(폰)에서 보낸 내 메시지가 다시 불러오지 않아도 한 번 보인다', async () => {
    const { result, rerender } = renderHook(() => useCityChat('Seoul', me, null))
    await receive(row('phone-1', 'me'))
    expect(result.current.messages.map((m) => m.id)).toEqual(['phone-1'])

    // 히스토리 재조회에 같은 메시지가 와도 하나
    h.history = { pages: [[{ ...row('phone-1', 'me'), profiles: null }]] }
    rerender()
    expect(result.current.messages).toHaveLength(1)
  })

  it('같은 기기: insert 응답 뒤에 실시간이 와도 한 번만, key는 처음(임시 id) 그대로', async () => {
    const { result } = renderHook(() => useCityChat('Seoul', me, null))
    await act(async () => {
      await result.current.handleSendMessage('hello')
    })
    const key = keyOf(result.current.messages[0])

    await receive(row('real-1', 'me'))
    expect(result.current.messages).toHaveLength(1)
    expect(result.current.messages[0].id).toBe('real-1')
    expect(keyOf(result.current.messages[0])).toBe(key)
  })

  it('같은 기기: 실시간이 insert 응답보다 먼저 와도 한 번만, key는 처음(임시 id) 그대로', async () => {
    const respond = holdInsert()
    const { result } = renderHook(() => useCityChat('Seoul', me, null))
    let sending!: Promise<boolean>
    act(() => {
      sending = result.current.handleSendMessage('hello')
    })
    const key = keyOf(result.current.messages[0])

    await receive(row('real-1', 'me'))
    expect(result.current.messages).toHaveLength(1)
    expect(keyOf(result.current.messages[0])).toBe(key)

    await act(async () => {
      respond({ data: { ...row('real-1', 'me'), content: 'hello' }, error: null })
      await sending
    })
    act(() => {
      vi.advanceTimersByTime(200)
    })
    expect(result.current.messages).toHaveLength(1)
    expect(result.current.messages[0].id).toBe('real-1')
    expect(keyOf(result.current.messages[0])).toBe(key)
  })

  it('엣지: 내가 보내는 중에도 남의 메시지는 바로 보인다', async () => {
    holdInsert()
    const { result } = renderHook(() => useCityChat('Seoul', me, null))
    act(() => {
      void result.current.handleSendMessage('hello')
    })
    await receive(row('other-1', 'other'))
    expect(result.current.messages.map((m) => m.id)).toContain('other-1')
    expect(result.current.messages).toHaveLength(2)
  })

  it('엣지: 전송이 실패하면 잡아 두었던 (다른 기기의) 내 메시지가 풀려 보인다', async () => {
    const respond = holdInsert()
    const { result } = renderHook(() => useCityChat('Seoul', me, null))
    let sending!: Promise<boolean>
    act(() => {
      sending = result.current.handleSendMessage('hello')
    })
    await receive(row('phone-1', 'me'))
    expect(result.current.messages.map((m) => m.content)).toEqual(['hello'])

    await act(async () => {
      respond({ data: null, error: { message: 'fail' } })
      await sending
    })
    act(() => {
      vi.advanceTimersByTime(200)
    })
    expect(result.current.messages.map((m) => m.id)).toEqual(['phone-1'])
  })

  it('막혀야 함: 보낸 사람 프로필을 기다리는 사이 다른 도시로 옮기면 옛 도시 메시지가 새 도시에 섞이지 않는다', async () => {
    let resolveProfile!: (r: { data: unknown; error: null }) => void
    h.profile = new Promise((r) => { resolveProfile = r })
    const { result, rerender } = renderHook(({ city }) => useCityChat(city, me, null), { initialProps: { city: 'Seoul' } })
    const seoul = room()
    let pending!: Promise<void> | void
    act(() => {
      pending = deliver(row('seoul-1', 'other'), seoul)
    })
    rerender({ city: 'Busan' })
    await act(async () => {
      resolveProfile({ data: { username: 'x' }, error: null })
      await pending
    })
    act(() => {
      vi.advanceTimersByTime(200)
    })
    h.profile = null
    expect(result.current.messages).toHaveLength(0)
  })

  it('실시간 메시지에 보낸 사람 프로필을 붙인다', async () => {
    const { result } = renderHook(() => useCityChat('Seoul', me, null))
    await receive(row('o-1', 'other'))
    expect(result.current.messages[0].profiles).toEqual({ username: 'someone' })
  })

  it('막혀야 함: 도시를 옮긴 뒤 옛 도시 방 토픽에 늦게 온 메시지는 보이지 않는다', async () => {
    const { result, rerender } = renderHook(({ city }) => useCityChat(city, me, null), { initialProps: { city: 'Seoul' } })
    const seoul = room()
    rerender({ city: 'Busan' })
    expect(room().topic).toBe('city:busan:1')
    await act(async () => {
      await deliver(row('seoul-1', 'other'), seoul)
    })
    await receive(row('busan-1', 'other', 'busan')) // 새 방으로 온 것은 보임
    expect(result.current.messages.map((m) => m.id)).toEqual(['busan-1'])
  })
})

describe('useCityChat 보내기 실패 문구', () => {
  beforeEach(() => {
    h.history = { pages: [] }
    vi.mocked(toast.error).mockClear()
  })
  afterEach(() => {
    h.insertResult = null
  })

  it.each([
    [{ code: 'P0001', message: 'rate_limited:messages' }, '전송 실패: 메시지를 너무 빨리 보내고 있어요. 잠시 후 다시 보내 주세요'],
    // 붐비는 방 느린 모드 (20261228230000)
    [{ code: 'P0001', message: 'slow_mode' }, '전송 실패: 지금 방이 붐벼서 10초에 한 번만 보낼 수 있어요'],
    [{ code: '23514', message: 'new row for relation "messages" violates check constraint "messages_len"' }, '전송 실패: 메시지는 1000자까지 보낼 수 있어요'],
    [{ code: '', message: 'TypeError: Failed to fetch' }, '전송 실패: 인터넷 연결을 확인해 주세요'],
    [{ message: 'fail' }, '전송 실패: 잠시 후 다시 시도해 주세요'],
  ])('"전송 실패"만이 아니라 이유를: %o', async (error, expected) => {
    h.insertResult = Promise.resolve({ data: null, error })
    const { result } = renderHook(() => useCityChat('Seoul', me, null))
    let ok: boolean | undefined
    await act(async () => { ok = await result.current.handleSendMessage('hello') })

    expect(ok).toBe(false) // 입력칸이 쓰던 글을 되돌리게 (BUG-01)
    expect(toast.error).toHaveBeenCalledWith(expected)
    expect(result.current.messages).toHaveLength(0) // 낙관적 메시지는 빠진다
  })
})

describe('useCityChat 핀이 없는 도시', () => {
  beforeEach(() => {
    h.history = { pages: [] }
    vi.mocked(toast.error).mockClear()
  })
  const SOKCHO = { name: 'Sokcho (Gangwon-do, South Korea)', lat: 38.2, lng: 128.59, timezone: 'Asia/Seoul', countryCode: 'KR', currencyCode: 'KRW' }

  it('막혀야 함: 첫 채팅 때 등록이 실패하면 메시지를 보내지 않고 이유를 알린다', async () => {
    const before = useStore.getState().selectedCity
    useStore.setState({ selectedCity: SOKCHO })
    registerCity.mockRejectedValue({ code: 'P0001', message: 'city_limit' })
    vi.mocked(supabase.from).mockClear()
    const { result } = renderHook(() => useCityChat(SOKCHO.name, me, null))
    let ok: boolean | undefined
    await act(async () => { ok = await result.current.handleSendMessage('hello') })
    expect(registerCity).toHaveBeenCalledExactlyOnceWith(SOKCHO)
    expect(ok).toBe(false)
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('새 도시는 하루에 3곳까지'))
    expect(supabase.from).not.toHaveBeenCalledWith('messages')
    useStore.setState({ selectedCity: before })
  })
})

describe('useCityChat 도시를 빨리 오가도 구독이 살아 있다 (RT-04)', () => {
  beforeEach(() => {
    h.history = { pages: [] }
    h.topics = []
    h.rooms = []
    h.channel!.subscribe.mockClear()
  })
  afterEach(() => {
    h.removeResult = undefined
  })
  const roomTopics = () => h.rooms.map((r) => r.topic)

  it('A→B→A: A 채널이 아직 나가는 중이면 나간 뒤에 같은 이름(프레즌스 공유)으로 다시 만든다', async () => {
    let finishLeave!: () => void
    h.removeResult = new Promise<void>((r) => { finishLeave = r })
    const { rerender } = renderHook(({ city }) => useCityChat(city, me, null), { initialProps: { city: 'Seoul' } })
    rerender({ city: 'Busan' })
    rerender({ city: 'Seoul' })
    // 나가는 중인 seoul 채널을 돌려받아 죽은 구독이 되지 않게, 아직 만들지 않는다 (방 토픽도 같게)
    expect(presenceTopics()).toEqual(['chat:seoul', 'chat:busan'])
    expect(roomTopics()).toEqual(['city:seoul:1', 'city:busan:1'])

    await act(async () => finishLeave())
    expect(presenceTopics()).toEqual(['chat:seoul', 'chat:busan', 'chat:seoul'])
    expect(h.channel!.subscribe).toHaveBeenCalledTimes(3)
    expect(roomTopics()).toEqual(['city:seoul:1', 'city:busan:1', 'city:seoul:1'])
    expect(room().status).toBeTypeOf('function') // 다시 만든 방도 구독함
  })

  it('채널 A→B→A: 옛 방 채널이 아직 나가는 중이면 나간 뒤에 다시 만든다', async () => {
    let finishLeave!: () => void
    h.removeResult = new Promise<void>((r) => { finishLeave = r })
    const { result } = renderHook(() => useCityChat('Seoul', me, null))
    const ch = h.channel as unknown as { presenceState: () => object }
    const original = ch.presenceState
    ch.presenceState = () => Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`p${i}`, [{ channel: 1 }]]))
    act(() => (h.handlers.sync as unknown as () => void)())
    ch.presenceState = original
    expect(result.current.channel).toBe(2)
    act(() => result.current.switchChannel(3))
    act(() => result.current.switchChannel(2))
    expect(roomTopics()).toEqual(['city:seoul:1', 'city:seoul:2', 'city:seoul:3'])

    await act(async () => finishLeave())
    expect(roomTopics()).toEqual(['city:seoul:1', 'city:seoul:2', 'city:seoul:3', 'city:seoul:2'])
    expect(room()).not.toBe(h.rooms[1])
  })

  it('엣지: 기다리는 사이 또 다른 도시로 옮기면 옛 도시 채널은 만들지 않는다', async () => {
    let finishLeave!: () => void
    h.removeResult = new Promise<void>((r) => { finishLeave = r })
    const { rerender } = renderHook(({ city }) => useCityChat(city, me, null), { initialProps: { city: 'Seoul' } })
    rerender({ city: 'Busan' })
    rerender({ city: 'Seoul' })
    rerender({ city: 'Tokyo' })
    await act(async () => finishLeave())
    expect(presenceTopics()).toEqual(['chat:seoul', 'chat:busan', 'chat:tokyo'])
    expect(roomTopics()).toEqual(['city:seoul:1', 'city:busan:1', 'city:tokyo:1'])
  })

  it('나가는 중인 채널이 없으면 바로 만든다', () => {
    renderHook(() => useCityChat('Seoul', me, null))
    expect(h.topics).toEqual(['chat:seoul', 'city:seoul:1'])
  })
})

describe('useCityChat 끊겼다 다시 붙으면 (RT-01)', () => {
  const status = async (cb: (s: string) => Promise<void> | void, s: string) => {
    await act(async () => {
      await cb(s)
    })
  }
  beforeEach(() => {
    h.history = { pages: [] }
    h.subscribeCbs = []
    h.invalidate.mockClear()
  })

  it('방 토픽에 붙을 때마다(처음·다시) 이 도시 기록을 다시 받고, 끊긴 동안은 isReconnecting', async () => {
    const { result } = renderHook(() => useCityChat('Seoul', me, null))
    const cb = room().status
    expect(result.current.isReconnecting).toBe(false)

    await status(cb, 'SUBSCRIBED')
    expect(h.invalidate).toHaveBeenCalledWith({ queryKey: ['cityMessages', 'seoul'] })

    await status(cb, 'CHANNEL_ERROR')
    expect(result.current.isReconnecting).toBe(true)

    h.invalidate.mockClear()
    await status(cb, 'SUBSCRIBED')
    expect(result.current.isReconnecting).toBe(false)
    expect(h.invalidate).toHaveBeenCalledTimes(1)
  })

  it.each(['TIMED_OUT', 'CLOSED'])('%s도 끊김으로 보인다', async (s) => {
    const { result } = renderHook(() => useCityChat('Seoul', me, null))
    await status(room().status, s)
    expect(result.current.isReconnecting).toBe(true)
    expect(h.invalidate).not.toHaveBeenCalled()
  })

  it('막혀야 함: 다른 도시로 옮기면 옛 도시의 끊김 표시가 남지 않고, 정리된 옛 채널의 상태 알림은 무시', async () => {
    const { result, rerender } = renderHook(({ city }) => useCityChat(city, me, null), { initialProps: { city: 'Seoul' } })
    const seoulCb = room().status
    await status(seoulCb, 'CHANNEL_ERROR')
    expect(result.current.isReconnecting).toBe(true)

    rerender({ city: 'Busan' })
    expect(result.current.isReconnecting).toBe(false)
    // 정리될 때 supabase-js가 CLOSED를 알리고, 늦게 온 SUBSCRIBED도 옛 도시 기록을 건드리지 않는다
    await status(seoulCb, 'CLOSED')
    await status(seoulCb, 'SUBSCRIBED')
    expect(result.current.isReconnecting).toBe(false)
    expect(h.invalidate).not.toHaveBeenCalled()
  })

  it('프레즌스 채널의 상태는 끊김 표시·기록 다시 받기와 상관없다 (메시지는 방 토픽으로 옴)', async () => {
    const { result } = renderHook(() => useCityChat('Seoul', me, null))
    const [presenceCb] = h.subscribeCbs
    await status(presenceCb, 'CHANNEL_ERROR')
    expect(result.current.isReconnecting).toBe(false)
    await status(presenceCb, 'SUBSCRIBED')
    expect(h.invalidate).not.toHaveBeenCalled()
  })

  it('엣지: 같은 도시에서 채널을 옮기면 새 방 토픽에 붙을 때 기록을 다시 받는다', async () => {
    const { result } = renderHook(() => useCityChat('Seoul', me, null))
    await status(room().status, 'SUBSCRIBED')
    act(() => result.current.switchChannel(3))
    h.invalidate.mockClear()
    expect(room().topic).toBe('city:seoul:3')
    await status(room().status, 'SUBSCRIBED')
    expect(h.invalidate).toHaveBeenCalledWith({ queryKey: ['cityMessages', 'seoul'] })
  })

  it('다시 열 때 불러온 페이지를 전부 재요청하지 않게 staleTime이 0이 아니고, 화면으로 돌아오면 다시 받는다 (PERF-18)', () => {
    renderHook(() => useCityChat('Seoul', me, null))
    expect(h.queryOptions.staleTime).toBeGreaterThan(0)
    expect(h.queryOptions.refetchOnWindowFocus).toBe(true)
  })
})

describe('useCityChat 오래 켜 둔 채팅 (PERF-10)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    h.handlers = {}
    h.hasNextPage = true
    h.setQueriesData.mockClear()
  })
  afterEach(() => {
    vi.useRealTimers()
    h.hasNextPage = false
  })

  it('실시간으로 500개를 넘게 받으면 최근 500개만, 그 전 기록은 숨기고 위로 더 불러오지 않는다', async () => {
    h.history = { pages: [[{ id: 'old', author_id: 'other', city_id: 'seoul', content: '옛', created_at: '2026-01-01T00:00:00.000Z' }]] }
    const { result } = renderHook(() => useCityChat('Seoul', me, null))
    const base = Date.parse('2026-12-22T00:00:00.000Z')
    await act(async () => {
      for (let i = 0; i < 500; i++) await deliver({ id: `m${i}`, author_id: 'other', city_id: 'seoul', content: `${i}`, created_at: new Date(base + i * 1000).toISOString() })
    })
    act(() => {
      vi.advanceTimersByTime(200)
    })
    // 딱 500개까지는 기록도 그대로
    expect(result.current.messages).toHaveLength(501)
    expect(result.current.hasNextPage).toBe(true)

    await act(async () => {
      await deliver({ id: 'm500', author_id: 'other', city_id: 'seoul', content: '500', created_at: new Date(base + 500_000).toISOString() })
    })
    act(() => {
      vi.advanceTimersByTime(200)
    })
    const ids = result.current.messages.map((m) => m.id)
    expect(ids).toHaveLength(500)
    expect(ids[0]).toBe('m1')
    expect(ids.at(-1)).toBe('m500')
    expect(result.current.hasNextPage).toBe(false)
  })

  it('엣지: 잘린 뒤에도 그보다 새 기록(끊긴 동안 놓쳐 다시 받은 메시지)은 보인다', async () => {
    const base = Date.parse('2026-12-22T00:00:00.000Z')
    h.history = { pages: [[]] }
    const { result, rerender } = renderHook(() => useCityChat('Seoul', me, null))
    await act(async () => {
      for (let i = 0; i <= 500; i++) await deliver({ id: `m${i}`, author_id: 'other', city_id: 'seoul', content: `${i}`, created_at: new Date(base + i * 1000).toISOString() })
    })
    act(() => {
      vi.advanceTimersByTime(200)
    })
    h.history = { pages: [[{ id: 'missed', author_id: 'other', city_id: 'seoul', content: '놓친', created_at: new Date(base + 600_000).toISOString() }, { id: 'm0', author_id: 'other', city_id: 'seoul', content: '0', created_at: new Date(base).toISOString() }]] }
    rerender()
    const ids = result.current.messages.map((m) => m.id)
    expect(ids.at(-1)).toBe('missed')
    expect(ids).not.toContain('m0')
  })

  it('도시를 떠나면 위로 불러온 옛 페이지는 버리고 최신 한 페이지만 캐시에 남긴다', () => {
    h.history = { pages: [[]] }
    const { rerender } = renderHook(({ city }) => useCityChat(city, me, null), { initialProps: { city: 'Seoul' } })
    rerender({ city: 'Busan' })
    expect(h.setQueriesData).toHaveBeenCalledWith({ queryKey: ['cityMessages', 'seoul'] }, expect.any(Function))
    const trim = h.setQueriesData.mock.calls[0][1]
    expect(trim({ pages: [['a'], ['b'], ['c']], pageParams: [0, 1, 2] })).toEqual({ pages: [['a']], pageParams: [0] })
    const one = { pages: [['a']], pageParams: [0] }
    expect(trim(one)).toBe(one)
    expect(trim(undefined)).toBeUndefined()
  })
})

describe('useCityChat 접속자 수', () => {
  it('막혀야 함: 도시를 옮긴 뒤 나가는 중인 옛 도시 채널의 접속자 수가 새 도시 수를 덮지 않는다', () => {
    h.history = { pages: [] }
    const { result, rerender } = renderHook(({ city }) => useCityChat(city, me, null), { initialProps: { city: 'Seoul' } })
    const seoulSync = h.handlers.sync as unknown as () => void
    rerender({ city: 'Busan' })
    const ch = h.channel as unknown as { presenceState: () => object }
    const original = ch.presenceState
    ch.presenceState = () => ({ a: [], b: [], c: [] })
    act(() => seoulSync())
    expect(result.current.onlineCount).toBeNull()
    act(() => (h.handlers.sync as unknown as () => void)())
    expect(result.current.onlineCount).toBe(3)
    ch.presenceState = original
  })

  it('회귀(RT-05): 첫 sync 전에는 가짜 1명 대신 모름(null), 도시를 옮기면 옛 도시 수 대신 다시 모름', () => {
    h.history = { pages: [] }
    const { result, rerender } = renderHook(({ city }) => useCityChat(city, me, null), { initialProps: { city: 'Seoul' } })
    expect(result.current.onlineCount).toBeNull()
    const ch = h.channel as unknown as { presenceState: () => object }
    const original = ch.presenceState
    ch.presenceState = () => ({ a: [], b: [] })
    act(() => (h.handlers.sync as unknown as () => void)())
    expect(result.current.onlineCount).toBe(2)
    rerender({ city: 'Busan' })
    expect(result.current.onlineCount).toBeNull()
    ch.presenceState = original
  })
})

describe('useCityChat 채널 (붐비는 도시, todo C29 3단계)', () => {
  type Ch = { presenceState: () => object; track: ReturnType<typeof vi.fn> }
  const ch = () => h.channel as unknown as Ch
  let original: () => object
  // n명이 그 채널에 있는 프레즌스 (channel 없는 앱·옛 웹은 1번)
  const people = (n: number, channel?: unknown, tag = `c${String(channel)}`) =>
    Object.fromEntries(Array.from({ length: n }, (_, i) => [`${tag}-${i}`, channel === undefined ? [{}] : [{ channel }]]))
  const sync = (state: object) => {
    ch().presenceState = () => state
    act(() => (h.handlers.sync as unknown as () => void)())
  }
  const status = async (s: string) => {
    await act(async () => {
      await h.subscribeCbs.at(-1)!(s)
    })
  }
  const trackedChannels = () => ch().track.mock.calls.map((c) => (c[0] as { channel: number }).channel)

  beforeEach(() => {
    h.history = { pages: [] }
    h.handlers = {}
    h.subscribeCbs = []
    h.insertResult = null
    original = ch().presenceState
    ch().track.mockClear()
  })
  afterEach(() => {
    ch().presenceState = original
    vi.useRealTimers()
  })

  it('평소(정원 미만)에는 1번 채널 하나: 채널을 보이지 않고, 1번 기록을 받고, 1번으로 접속을 알린다', async () => {
    const { result } = renderHook(() => useCityChat('Seoul', me, null))
    expect(result.current.channel).toBe(1)
    await status('SUBSCRIBED')
    expect(ch().track).not.toHaveBeenCalled() // 첫 sync에서 채널을 정한 뒤에 알린다
    sync({ ...people(30, 1), ...people(19) })
    expect(result.current.channel).toBe(1)
    expect(result.current.channels).toEqual([{ n: 1, count: 49, full: false }])
    expect(result.current.onlineCount).toBe(49)
    expect(trackedChannels()).toEqual([1])
    expect(h.queryOptions.queryKey).toEqual(['cityMessages', 'seoul', 1])
  })

  it('1번이 정원(50명)이면 2번, 1·2번이 차면 3번으로 들어가고 그 채널 기록을 받는다 (앱처럼 채널 없는 접속자도 1번으로 셈)', () => {
    const { result } = renderHook(() => useCityChat('Seoul', me, null))
    sync({ ...people(30, 1), ...people(20) })
    expect(result.current.channel).toBe(2)
    expect(trackedChannels()).toEqual([2])
    expect(h.queryOptions.queryKey).toEqual(['cityMessages', 'seoul', 2])
    expect(result.current.channels).toEqual([
      { n: 1, count: 50, full: true },
      { n: 2, count: 0, full: false },
    ])
    expect(result.current.onlineCount).toBe(0)

    const { result: next } = renderHook(() => useCityChat('Busan', me, null))
    sync({ ...people(50, 1), ...people(50, 2), ...people(3, 4) })
    expect(next.current.channel).toBe(3)
    expect(next.current.channels.map((c) => c.n)).toEqual([1, 2, 3, 4])
  })

  it('엣지: 정원보다 한 명 적으면 그 채널로 (경계 49)', () => {
    const { result } = renderHook(() => useCityChat('Seoul', me, null))
    sync(people(49, 1))
    expect(result.current.channel).toBe(1)
  })

  it('막혀야 함: 프레즌스의 이상한 채널 값(문자·범위 밖·소수)은 1번으로 센다', () => {
    const { result } = renderHook(() => useCityChat('Seoul', me, null))
    sync({ ...people(1, 'x'), ...people(1, 999), ...people(1, 2.5), ...people(1, 0), ...people(1, 3) })
    expect(result.current.channels).toEqual([
      { n: 1, count: 4, full: false },
      { n: 3, count: 1, full: false },
    ])
  })

  it('들어온 뒤의 sync는 채널을 다시 정하지 않고, 다시 붙으면 정한 채널로 다시 알린다', async () => {
    const { result } = renderHook(() => useCityChat('Seoul', me, null))
    sync(people(3, 1))
    sync(people(80, 1)) // 내가 들어온 뒤 1번이 붐벼도 그대로
    expect(result.current.channel).toBe(1)
    ch().track.mockClear()
    await status('SUBSCRIBED') // 끊겼다 다시 붙음
    expect(trackedChannels()).toEqual([1])
  })

  it('스텔스면 채널은 정하지만 접속을 알리지 않는다', () => {
    const { result } = renderHook(() => useCityChat('Seoul', me, { is_stealth_mode: true } as Profile))
    sync(people(50, 1))
    expect(result.current.channel).toBe(2)
    expect(ch().track).not.toHaveBeenCalled()
  })

  it('실시간은 내 채널 방 토픽으로만 (1번 방에 늦게 온 것은 버림), 보내는 메시지는 내 채널로', async () => {
    vi.useFakeTimers()
    const { result } = renderHook(() => useCityChat('Seoul', me, null))
    const first = room()
    sync(people(50, 1))
    expect(room().topic).toBe('city:seoul:2')
    const row = (id: string, channel: number) => ({ id, author_id: 'other', city_id: 'seoul', content: id, created_at: '2026-12-28T00:00:00.000Z', channel })
    await act(async () => {
      await deliver(row('one', 1), first)
      await deliver(row('two', 2))
    })
    act(() => {
      vi.advanceTimersByTime(200)
    })
    expect(result.current.messages.map((m) => m.id)).toEqual(['two'])

    await act(async () => {
      await result.current.handleSendMessage('안녕')
    })
    expect(result.current.messages.at(-1)).toMatchObject({ content: '안녕', channel: 2 })
  })

  it('막혀야 함: 보낸 사람 프로필을 기다리는 사이 채널을 옮기면 옛 채널 메시지가 섞이지 않는다', async () => {
    vi.useFakeTimers()
    const { result } = renderHook(() => useCityChat('Seoul', me, null))
    sync({ ...people(50, 1), ...people(1, 2) })
    let respond!: (v: { data: unknown; error: null }) => void
    h.profile = new Promise((r) => { respond = r })
    let pending!: Promise<void>
    act(() => {
      pending = deliver({ id: 'late', author_id: 'other', city_id: 'seoul', content: 'x', created_at: '2026-12-28T00:00:00.000Z', channel: 2 }) as Promise<void>
    })
    act(() => result.current.switchChannel(1))
    await act(async () => {
      respond({ data: { username: 'someone' }, error: null })
      await pending
    })
    act(() => {
      vi.advanceTimersByTime(200)
    })
    h.profile = null
    expect(result.current.messages).toEqual([])
  })

  it('다른 채널로 옮기면 그 채널 기록을 받고, 그 채널로 다시 알리고, 옛 채널 실시간 메시지를 비운다', async () => {
    vi.useFakeTimers()
    const { result } = renderHook(() => useCityChat('Seoul', me, null))
    await status('SUBSCRIBED')
    sync({ ...people(50, 1), ...people(5, 3) })
    expect(result.current.channel).toBe(2)
    await act(async () => {
      await deliver({ id: 'in-2', author_id: 'other', city_id: 'seoul', content: 'x', created_at: '2026-12-28T00:00:00.000Z', channel: 2 })
    })
    act(() => {
      vi.advanceTimersByTime(200)
    })
    expect(result.current.messages).toHaveLength(1)

    act(() => result.current.switchChannel(3))
    expect(result.current.channel).toBe(3)
    expect(h.queryOptions.queryKey).toEqual(['cityMessages', 'seoul', 3])
    expect(trackedChannels()).toEqual([2, 3])
    expect(result.current.messages).toEqual([])
  })

  it('방 토픽은 비공개 city:<도시>:<채널>, 프레즌스는 공개 chat:<도시> 그대로 (공백 있는 도시도)', () => {
    vi.mocked(supabase.channel).mockClear()
    renderHook(() => useCityChat('New York', me, null))
    expect(vi.mocked(supabase.channel).mock.calls).toEqual([
      ['chat:new york'],
      ['city:new york:1', { config: { private: true } }],
    ])
  })

  it('프레즌스 채널은 프레즌스만 듣는다 (모든 도시 메시지를 받던 postgres_changes 없음)', () => {
    const on = h.channel!.on
    on.mockClear()
    renderHook(() => useCityChat('Seoul', me, null))
    expect(on.mock.calls.map((c) => c[0])).toEqual(['presence'])
    expect(Object.keys(room().handlers).sort()).toEqual(['insert', 'update'])
  })

  it('채널을 옮기면 새 방 토픽을 구독하고 옛 방 채널은 정리한다', () => {
    const remove = vi.mocked(supabase.removeChannel)
    const { result } = renderHook(() => useCityChat('Seoul', me, null))
    const first = room()
    remove.mockClear()
    sync(people(50, 1))
    expect(room().topic).toBe('city:seoul:2')
    expect(room().opts).toEqual({ config: { private: true } })
    expect(remove.mock.calls).toEqual([[first.api]])

    const second = room()
    const presenceJoins = presenceTopics().length
    act(() => result.current.switchChannel(5))
    expect(room().topic).toBe('city:seoul:5')
    expect(remove.mock.calls).toEqual([[first.api], [second.api]])
    expect(presenceTopics()).toHaveLength(presenceJoins) // 프레즌스 채널은 그대로 (다시 만들지 않음)
  })

  it('기록은 이 도시·내 채널 것만 최신순으로 받는다', async () => {
    const calls: unknown[][] = []
    const q: Record<string, (...a: unknown[]) => unknown> = {}
    for (const m of ['select', 'eq', 'order']) q[m] = (...a: unknown[]) => (calls.push([m, ...a]), q)
    q.range = async (...a: unknown[]) => (calls.push(['range', ...a]), { data: [], error: null })
    renderHook(() => useCityChat('New York', me, null))
    sync(people(50, 1))
    vi.mocked(supabase.from).mockReturnValueOnce(q as never)
    await (h.queryOptions.queryFn as (o: { pageParam: number }) => Promise<unknown>)({ pageParam: 1 })
    expect(calls).toEqual([
      ['select', '*, profiles(username, avatar_url, country_code, country_uncertain)'],
      ['eq', 'city_id', 'new york'],
      ['eq', 'channel', 2],
      ['order', 'created_at', { ascending: false }],
      ['range', 30, 59],
    ])
  })

  it('엣지: 같은 채널·범위 밖으로는 옮기지 않는다', () => {
    const { result } = renderHook(() => useCityChat('Seoul', me, null))
    sync(people(1, 1))
    for (const n of [1, 0, 51]) act(() => result.current.switchChannel(n))
    expect(result.current.channel).toBe(1)
    expect(trackedChannels()).toEqual([1])
  })

  it('도시를 옮기면 그 도시에서 다시 정한다 (정하기 전에는 1번)', () => {
    const { result, rerender } = renderHook(({ city }) => useCityChat(city, me, null), { initialProps: { city: 'Seoul' } })
    sync(people(50, 1))
    expect(result.current.channel).toBe(2)
    rerender({ city: 'Busan' })
    expect(result.current.channel).toBe(1)
    expect(h.queryOptions.queryKey).toEqual(['cityMessages', 'busan', 1])
    sync(people(2, 1))
    expect(result.current.channel).toBe(1)
  })
})
