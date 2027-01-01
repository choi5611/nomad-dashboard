import { describe, it, expect, vi } from 'vitest'
import { supabase } from '@/lib/supabase'
import { useStore, selectUnreadCounts } from './useStore'
import { useAuth } from './useAuth'
import type { City } from './useStore'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))

const city = (name: string): City => ({ name, lat: 0, lng: 0, timezone: 'UTC', countryCode: 'XX', currencyCode: 'USD' })

describe('setSelectedCity', () => {
  it('도시를 바꿔도 1:1·방 안 읽음은 그대로', () => {
    useStore.setState({ selectedCity: city('Seoul'), unreadState: { dms: { a: 1 }, rooms: { r1: 4 } } })
    useStore.getState().setSelectedCity(city('Tokyo'), false)
    expect(useStore.getState().unreadState).toEqual({ dms: { a: 1 }, rooms: { r1: 4 } })
  })
})

describe('setSelectedCity 지도 확대 여부 (zoomToSelected)', () => {
  it('사용자가 고르면 가까이 가고, 처음 위치 잡기(멈추지 않음)는 확대하지 않는다 (피드를 여는지와 상관없이)', () => {
    useStore.getState().setSelectedCity(city('Tokyo'))
    expect(useStore.getState().zoomToSelected).toBe(true)
    useStore.getState().setSelectedCity(city('Osaka'), false, false)
    expect(useStore.getState()).toMatchObject({ zoomToSelected: false })
    useStore.getState().setSelectedCity(city('Kyoto'), false, true)
    expect(useStore.getState().zoomToSelected).toBe(false)
  })
})

describe('selectFoundCity (검색·지도에서 새로 찾은 장소)', () => {
  const at = (name: string, lat: number, lng: number): City => ({ ...city(name), lat, lng })
  const SEOUL = at('Seoul', 37.5665, 126.978)

  it('약 15km(0.15도) 안에 등록된 도시가 있으면 그 도시를 고르고 탐사 핀은 지운다 (같은 곳에 방이 두 개 생기지 않게)', () => {
    useStore.setState({ cities: [SEOUL] })
    useStore.getState().selectFoundCity(at('Jung-gu (Seoul, South Korea)', 37.56, 126.99))
    expect(useStore.getState().selectedCity).toBe(SEOUL)
    expect(useStore.getState().isSidebarOpen).toBe(true)
  })

  it('없으면 그 장소를 탐사 도시로 고른다', () => {
    useStore.setState({ cities: [SEOUL] })
    const incheon = at('Incheon (South Korea)', 37.4563, 126.7052)
    useStore.getState().selectFoundCity(incheon)
    expect(useStore.getState().selectedCity).toBe(incheon)
  })

  it('엣지: 경계(정확히 0.15도)는 다른 도시, 경도만 가까워도 다른 도시', () => {
    useStore.setState({ cities: [at('A', 0, 0)] })
    useStore.getState().selectFoundCity(at('B', 0.15, 0))
    expect(useStore.getState().selectedCity?.name).toBe('B')
    useStore.getState().selectFoundCity(at('C', 5, 0.01))
    expect(useStore.getState().selectedCity?.name).toBe('C')
  })
})

describe('fetchCities: 목록보다 먼저 고른 도시', () => {
  const row = (name: string, lat: number, lng: number, country: string) => ({ id: name, display_name: name, lat, lng, timezone: 'UTC', country_code: country, currency_code: 'USD', priority: 2 })
  const load = async (rows: unknown[], selectedCity: City) => {
    useStore.setState({ cities: [], selectedCity })
    Object.assign(supabase, { from: () => ({ select: () => ({ order: async () => ({ data: rows, error: null }) }) }) })
    await useStore.getState().fetchCities()
    return useStore.getState().selectedCity
  }

  it('15km 안에 등록된 도시가 있으면 그 도시로 잇는다 (교토가 핀 없는 곳으로 남지 않게)', async () => {
    const picked: City = { ...city('Kyoto (Japan)'), lat: 35.02107, lng: 135.75385, countryCode: 'JP' }
    expect(await load([row('Kyoto', 35.0116, 135.7681, 'JP')], picked)).toMatchObject({ id: 'Kyoto', name: 'Kyoto' })
  })

  it('막혀야 함: 먼 곳과 이름만 같은 다른 나라 도시로는 바뀌지 않는다', async () => {
    const picked: City = { ...city('San Jose'), lat: 9.93, lng: -84.08, countryCode: 'CR' }
    expect(await load([row('San Jose', 37.34, -121.89, 'US')], picked)).toBe(picked)
  })
})

describe('registerCity (첫 글·채팅 직전 등록)', () => {
  const NEW: City = { ...city('Gangneung (Gangwon-do, South Korea)'), lat: 37.75, lng: 128.9, countryCode: 'KR' }
  const rows = [{ display_name: NEW.name, lat: 37.75, lng: 128.9, timezone: 'UTC', country_code: 'KR', currency_code: 'KRW', priority: 3, discoverer_id: 'me' }]
  const mock = (error: unknown) => {
    const rpc = vi.fn(async () => ({ data: null, error }))
    const from = vi.fn(() => ({ select: () => ({ order: async () => ({ data: rows, error: null }) }) }))
    Object.assign(supabase, { rpc, from })
    return { rpc, from }
  }

  it('없는 도시면 서버에 등록하고 목록을 다시 받는다', async () => {
    useStore.setState({ cities: [] })
    const { rpc } = mock(null)
    await useStore.getState().registerCity(NEW)
    expect(rpc).toHaveBeenCalledExactlyOnceWith('register_city', expect.objectContaining({ p_name: NEW.name, p_lat: 37.75, p_country_code: 'KR' }))
    expect(useStore.getState().cities).toMatchObject([{ name: NEW.name, discovererId: 'me' }])
  })

  it('이미 있는 도시면 묻지 않고, 이름만 같은 다른 나라 도시는 있는 것으로 보지 않는다', async () => {
    const { rpc } = mock(null)
    useStore.setState({ cities: [NEW] })
    await useStore.getState().registerCity(NEW)
    expect(rpc).not.toHaveBeenCalled()
    useStore.setState({ cities: [{ ...NEW, countryCode: 'US' }] })
    await useStore.getState().registerCity(NEW)
    expect(rpc).toHaveBeenCalledOnce()
  })

  it('그사이 남이 15km 안을 등록해 거절되면 목록을 다시 받아 그 도시로 이어 준다 (다시 누르면 써지게)', async () => {
    const picked = { ...NEW, name: 'Gangneung-si (South Korea)', lat: 37.76 }
    useStore.setState({ cities: [], selectedCity: picked })
    mock({ code: 'P0001', message: 'city_exists' })
    await expect(useStore.getState().registerCity(picked)).rejects.toMatchObject({ message: 'city_exists' })
    expect(useStore.getState().selectedCity?.name).toBe(NEW.name)
  })

  it('서버가 거절하면 던져서 글·채팅이 멈춘다', async () => {
    useStore.setState({ cities: [] })
    const { from } = mock({ code: 'P0001', message: 'city_limit' })
    await expect(useStore.getState().registerCity(NEW)).rejects.toMatchObject({ message: 'city_limit' })
    expect(from).not.toHaveBeenCalled()
  })
})

describe('fetchJoinedRooms 방장', () => {
  // room_members → 내 방(멤버십 id·room_id만), chat_rooms → 방 정보(created_by는 못 읽음), rpc('my_room_owners') → 방장, rpc('my_room_custom_names') → 내 방 이름
  const selects: [string, unknown][] = []
  function mockSupabase(owners: { data: unknown; error: unknown }, names: { data: unknown; error: unknown } = { data: [{ room_id: 'l', custom_name: '내 라운지' }], error: null }) {
    selects.length = 0
    // 받는 사이 계정이 바뀌지 않은 경우 (바뀐 경우는 useStoreFetch.test.ts)
    useAuth.setState({ user: { id: 'me' } as never })
    const data: Record<string, unknown> = {
      room_members: [{ id: 'm-g', room_id: 'g' }, { id: 'm-mine', room_id: 'mine' }, { id: 'm-l', room_id: 'l' }],
      chat_rooms: [
        { id: 'g', name: 'G', is_open: false, is_anonymous: false },
        { id: 'mine', name: 'Mine', is_open: true, is_anonymous: true },
        { id: 'l', name: 'L', is_open: true, is_anonymous: true },
      ],
    }
    Object.assign(supabase, {
      from: (table: string) => {
        const builder: Record<string, unknown> = {}
        for (const m of ['eq', 'in', 'order']) builder[m] = () => builder
        builder.select = (cols: unknown) => {
          selects.push([table, cols])
          return builder
        }
        builder.then = (resolve: (v: unknown) => void) => resolve({ data: data[table], error: null })
        return builder
      },
      rpc: async (fn: string) => (fn === 'my_room_owners' ? owners : fn === 'my_room_custom_names' ? names : { data: null, error: null }),
    })
  }

  it('실명 그룹은 방장, 라운지는 내가 방장일 때만 채운다 (my_room_owners)', async () => {
    mockSupabase({ data: [{ room_id: 'g', owner_id: 'alice' }, { room_id: 'mine', owner_id: 'me' }, { room_id: 'l', owner_id: null }], error: null })
    await useStore.getState().fetchJoinedRooms('me')
    expect(useStore.getState().joinedRooms.map((r) => [r.id, r.created_by, r.custom_name])).toEqual([
      ['g', 'alice', null],
      ['mine', 'me', null],
      ['l', null, '내 라운지'],
    ])
  })

  it('방마다 내 멤버십 행 id를 같이 둔다 (실시간 DELETE가 내가 나간 것인지 가리는 데 씀, 방 정보의 순서와 상관없이)', async () => {
    mockSupabase({ data: [], error: null })
    await useStore.getState().fetchJoinedRooms('me')
    expect(Object.fromEntries(useStore.getState().joinedRooms.map((r) => [r.id, r.member_id]))).toEqual({ l: 'm-l', g: 'm-g', mine: 'm-mine' })
  })

  it('엣지: 방장 조회가 실패해도(마이그레이션 전 등) 방 목록은 채우고 방장은 비운다', async () => {
    mockSupabase({ data: null, error: { message: 'Could not find the function' } })
    await useStore.getState().fetchJoinedRooms('me')
    expect(useStore.getState().joinedRooms.map((r) => [r.id, r.created_by])).toEqual([
      ['g', null],
      ['mine', null],
      ['l', null],
    ])
  })

  it('나에게만 보이는 이름은 my_room_custom_names에서 받고, room_members에서는 custom_name을 읽지 않는다 (권한 오류로 목록 전체가 비지 않게)', async () => {
    mockSupabase({ data: [], error: null })
    await useStore.getState().fetchJoinedRooms('me')
    expect(selects.find(([t]) => t === 'room_members')).toEqual(['room_members', 'id, room_id'])
    expect(useStore.getState().joinedRooms.find((r) => r.id === 'l')?.custom_name).toBe('내 라운지')
  })

  it('엣지: 이름 조회가 실패해도(마이그레이션 전 등) 방 목록은 채우고 원래 이름을 쓴다', async () => {
    mockSupabase({ data: [], error: null }, { data: null, error: { message: 'Could not find the function' } })
    await useStore.getState().fetchJoinedRooms('me')
    expect(useStore.getState().joinedRooms.map((r) => [r.id, r.custom_name])).toEqual([
      ['g', null],
      ['mine', null],
      ['l', null],
    ])
  })
})

describe('selectUnreadCounts', () => {
  const room = (id: string, is_anonymous: boolean) => ({ id, name: id, is_open: is_anonymous, is_anonymous })

  it('DM·그룹은 친구 탭, 라운지는 라운지 탭, 합계는 둘의 합', () => {
    const counts = selectUnreadCounts({
      unreadState: { dms: { a: 3, b: 0 }, rooms: { g: 4, l: 5 } },
      joinedRooms: [room('g', false), room('l', true)],
    })
    expect(counts).toEqual({ friends: 7, open: 5, total: 12 })
  })

  it('막혀야 함: 들어가 있지 않은 방(다른 기기에서 나감)은 어느 탭에도 합계에도 안 들어간다', () => {
    const counts = selectUnreadCounts({
      unreadState: { dms: { a: 1 }, rooms: { left: 9, g: 2 } },
      joinedRooms: [room('g', false)],
    })
    expect(counts).toEqual({ friends: 3, open: 0, total: 3 })
  })

  it('엣지: 비어 있으면 모두 0, 들어간 방에 안 읽음 기록이 없어도 0', () => {
    expect(selectUnreadCounts({ unreadState: { dms: {}, rooms: {} }, joinedRooms: [room('g', false)] })).toEqual({
      friends: 0, open: 0, total: 0,
    })
  })
})
