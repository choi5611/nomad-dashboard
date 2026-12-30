import { describe, it, expect, vi, beforeEach } from 'vitest'
import { toast } from 'sonner'
import { useStore } from './useStore'
import { useAuth } from './useAuth'

type Result = { data: unknown; error: unknown }
// 테이블·rpc별 응답 (await하는 시점에 읽음)
const h = vi.hoisted(() => ({
  tables: {} as Record<string, Result | (() => Promise<Result>)>,
  rpcs: {} as Record<string, Result>,
}))

vi.mock('@/lib/supabase', () => {
  const query = (table: string) => {
    const q = {
      select: () => q,
      eq: () => q,
      in: () => q,
      order: () => q,
      then: (resolve: (r: Result) => unknown, reject: (e: unknown) => unknown) => {
        const r = h.tables[table]
        return Promise.resolve(typeof r === 'function' ? r() : r).then(resolve, reject)
      },
    }
    return q
  }
  return {
    supabase: {
      from: (table: string) => query(table),
      rpc: async (name: string) => h.rpcs[name] ?? { data: [], error: null },
    },
  }
})
vi.mock('sonner', () => ({ toast: { error: vi.fn(), dismiss: vi.fn() } }))
vi.spyOn(console, 'error').mockImplementation(() => {})

const row = { display_name: 'Seoul', lat: 1, lng: 2, timezone: 'Asia/Seoul', country_code: 'KR', currency_code: 'KRW', priority: 1 }
const seoul = { name: 'Seoul', lat: 1, lng: 2, timezone: 'Asia/Seoul', countryCode: 'KR', currencyCode: 'KRW', priority: 1, names: {}, aliases: [] }
const netError = { message: 'TypeError: Failed to fetch' }

beforeEach(() => {
  vi.clearAllMocks()
  h.tables = {}
  h.rpcs = {}
  useStore.setState({ cities: [], citiesError: false, joinedRooms: [] })
  useAuth.setState({ user: { id: 'me' } as never })
})

describe('fetchCities 여러 언어 이름 (D-19)', () => {
  it('names·aliases를 옮기고, 모양이 이상하면 글자만 남긴다', async () => {
    h.tables.cities = { data: [
      { ...row, names: { ko: '서울', ja: 'ソウル' }, aliases: ['서울특별시'] },
      { ...row, display_name: 'Spot', names: ['서울'], aliases: ['ok', 3, null] },
      { ...row, display_name: 'Old', names: null, aliases: null },
    ], error: null }
    await useStore.getState().fetchCities()
    expect(useStore.getState().cities.map((c) => [c.name, c.names, c.aliases])).toEqual([
      ['Seoul', { ko: '서울', ja: 'ソウル' }, ['서울특별시']],
      ['Spot', {}, ['ok']],
      ['Old', {}, []],
    ])
  })
})

describe('fetchCities 고른 도시 새로 고침', () => {
  it('회귀: 처음 기본값(이름 칸 없는 서울)을 받은 서울로 바꿔 여러 언어 이름이 보이게', async () => {
    const initial = { name: 'Seoul', lat: 1, lng: 2, timezone: 'Asia/Seoul', countryCode: 'KR', currencyCode: 'KRW', priority: 1 }
    useStore.setState({ selectedCity: initial })
    h.tables.cities = { data: [{ ...row, names: { ko: '서울' } }], error: null }
    await useStore.getState().fetchCities()
    expect(useStore.getState().selectedCity?.names).toEqual({ ko: '서울' })
  })
  it('내용이 같으면 같은 객체 그대로 (다시 받아도 카메라·구독이 다시 돌지 않게)', async () => {
    h.tables.cities = { data: [row], error: null }
    await useStore.getState().fetchCities()
    const first = useStore.getState().cities[0]
    useStore.setState({ selectedCity: first })
    await useStore.getState().fetchCities()
    expect(useStore.getState().selectedCity).toBe(first)
  })
  it('방금 등록한 도시(DB에 이름 없음)는 보고 있던 이름을 이어 쓰고, DB에 있는 이름이 먼저', async () => {
    const spot = { name: 'Seoul', lat: 1, lng: 2, timezone: 'Asia/Seoul', countryCode: 'KR', currencyCode: 'KRW', names: { ko: '서울특별시', ja: 'ソウル' } }
    useStore.setState({ selectedCity: spot })
    h.tables.cities = { data: [{ ...row, names: { ko: '서울' } }, { ...row, display_name: 'Other', names: {} }], error: null }
    await useStore.getState().fetchCities()
    expect(useStore.getState().selectedCity?.names).toEqual({ ko: '서울', ja: 'ソウル' })
    expect(useStore.getState().cities[1].names).toEqual({})
  })
  it('목록에 없는 도시(탐사로 고른 곳)는 그대로', async () => {
    const spot = { name: 'Somewhere (X)', lat: 5, lng: 5, timezone: 'UTC', countryCode: 'KR', currencyCode: 'KRW', priority: 3 }
    useStore.setState({ selectedCity: spot })
    h.tables.cities = { data: [row], error: null }
    await useStore.getState().fetchCities()
    expect(useStore.getState().selectedCity).toBe(spot)
  })
})

describe('fetchCities 실패 표시 (BUG-03)', () => {
  it('받으면 도시로 바꿔 넣고 실패 표시를 끈다', async () => {
    useStore.setState({ citiesError: true })
    h.tables.cities = { data: [row], error: null }
    await useStore.getState().fetchCities()
    expect(useStore.getState().cities).toEqual([seoul])
    expect(useStore.getState().citiesError).toBe(false)
  })

  it('실패하면 빈 목록과 구분되게 citiesError, 이미 받은 목록은 그대로', async () => {
    useStore.setState({ cities: [seoul] })
    h.tables.cities = { data: null, error: netError }
    await useStore.getState().fetchCities()
    expect(useStore.getState().citiesError).toBe(true)
    expect(useStore.getState().cities).toEqual([seoul])
  })

  it('엣지: 실제로 도시가 0개면 실패가 아니다', async () => {
    h.tables.cities = { data: [], error: null }
    await useStore.getState().fetchCities()
    expect(useStore.getState().citiesError).toBe(false)
  })

  it('다시 시도하는 동안은 실패 표시를 내린다 (누른 게 보이게)', async () => {
    useStore.setState({ citiesError: true })
    let finish!: (r: Result) => void
    const pending = new Promise<Result>((r) => { finish = r })
    h.tables.cities = () => pending
    const p = useStore.getState().fetchCities()
    expect(useStore.getState().citiesError).toBe(false)
    finish({ data: null, error: netError })
    await p
    expect(useStore.getState().citiesError).toBe(true)
  })
})

describe('fetchJoinedRooms 실패 표시·계정 전환 (BUG-03)', () => {
  const room = { id: 'r1', name: 'R', description: null, is_open: false, is_anonymous: false, tags: [] }

  it('받으면 방장·내 방 이름을 붙여 넣고, 떠 있던 실패 알림을 닫는다', async () => {
    h.tables.room_members = { data: [{ room_id: 'r1' }], error: null }
    h.tables.chat_rooms = { data: [room], error: null }
    h.rpcs.my_room_owners = { data: [{ room_id: 'r1', owner_id: 'me' }], error: null }
    h.rpcs.my_room_custom_names = { data: [{ room_id: 'r1', custom_name: '우리 방' }], error: null }
    await useStore.getState().fetchJoinedRooms('me')
    expect(useStore.getState().joinedRooms).toEqual([{ ...room, created_by: 'me', custom_name: '우리 방' }])
    expect(toast.dismiss).toHaveBeenCalledWith('joined-rooms-error')
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('멤버십 조회가 실패하면 다시 시도 버튼이 있는 알림, 목록은 건드리지 않는다', async () => {
    useStore.setState({ joinedRooms: [{ id: 'old', name: 'Old' }] })
    h.tables.room_members = { data: null, error: netError }
    await useStore.getState().fetchJoinedRooms('me')
    expect(useStore.getState().joinedRooms).toEqual([{ id: 'old', name: 'Old' }])
    expect(toast.error).toHaveBeenCalledWith('채팅방 목록을 불러오지 못했어요', expect.objectContaining({ id: 'joined-rooms-error' }))

    // 다시 시도 → 이번엔 성공
    h.tables.room_members = { data: [], error: null }
    const { action } = vi.mocked(toast.error).mock.calls[0][1] as unknown as { action: { onClick: () => Promise<void> } }
    await action.onClick()
    expect(useStore.getState().joinedRooms).toEqual([])
    expect(toast.dismiss).toHaveBeenCalledWith('joined-rooms-error')
  })

  it('방 정보(chat_rooms) 조회가 실패해도 조용히 넘기지 않는다', async () => {
    h.tables.room_members = { data: [{ room_id: 'r1' }], error: null }
    h.tables.chat_rooms = { data: null, error: netError }
    await useStore.getState().fetchJoinedRooms('me')
    expect(toast.error).toHaveBeenCalledTimes(1)
    expect(useStore.getState().joinedRooms).toEqual([])
  })

  it('막혀야 함: 방장·방 이름 rpc 실패는 방 목록을 막지 않는다 (원래 이름·방장 비움)', async () => {
    h.tables.room_members = { data: [{ room_id: 'r1' }], error: null }
    h.tables.chat_rooms = { data: [room], error: null }
    h.rpcs.my_room_owners = { data: null, error: netError }
    h.rpcs.my_room_custom_names = { data: null, error: netError }
    await useStore.getState().fetchJoinedRooms('me')
    expect(useStore.getState().joinedRooms).toEqual([{ ...room, created_by: null, custom_name: null }])
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('막혀야 함: 기다리는 사이 로그아웃·다른 계정이면 앞사람 방 목록을 넣지도, 실패를 알리지도 않는다', async () => {
    let finish!: (r: Result) => void
    const pending = new Promise<Result>((r) => { finish = r })
    h.tables.room_members = () => pending
    h.tables.chat_rooms = { data: [room], error: null }
    const p = useStore.getState().fetchJoinedRooms('me')
    useAuth.setState({ user: { id: 'other' } as never })
    finish({ data: [{ room_id: 'r1' }], error: null })
    await p
    expect(useStore.getState().joinedRooms).toEqual([])

    h.tables.room_members = { data: null, error: netError }
    await useStore.getState().fetchJoinedRooms('me')
    expect(toast.error).not.toHaveBeenCalled()
  })
})
