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
    useStore.setState({ cities: [SEOUL], discoveredCity: at('Old', 1, 1) })
    useStore.getState().selectFoundCity(at('Jung-gu (Seoul, South Korea)', 37.56, 126.99))
    expect(useStore.getState().selectedCity).toBe(SEOUL)
    expect(useStore.getState().discoveredCity).toBeNull()
    expect(useStore.getState().isSidebarOpen).toBe(true)
  })

  it('없으면 그 장소를 탐사 도시로 고른다', () => {
    useStore.setState({ cities: [SEOUL], discoveredCity: null })
    const incheon = at('Incheon (South Korea)', 37.4563, 126.7052)
    useStore.getState().selectFoundCity(incheon)
    expect(useStore.getState().selectedCity).toBe(incheon)
    expect(useStore.getState().discoveredCity).toBe(incheon)
  })

  it('엣지: 경계(정확히 0.15도)는 다른 도시, 경도만 가까워도 다른 도시', () => {
    useStore.setState({ cities: [at('A', 0, 0)], discoveredCity: null })
    useStore.getState().selectFoundCity(at('B', 0.15, 0))
    expect(useStore.getState().selectedCity?.name).toBe('B')
    useStore.getState().selectFoundCity(at('C', 5, 0.01))
    expect(useStore.getState().selectedCity?.name).toBe('C')
  })
})

describe('registerCity (새 도시 등록)', () => {
  const NEW: City = { ...city('Gyeongju (South Korea)'), lat: 35.84, lng: 129.21, countryCode: 'KR' }
  const insertWith = (error: unknown) => {
    const inserted: unknown[] = []
    Object.assign(supabase, {
      from: (table: string) => ({
        insert: async (row: unknown) => (inserted.push([table, row]), { error }),
        select: () => ({ order: async () => ({ data: [], error: null }) }), // fetchCities
      }),
    })
    return inserted
  }

  it('등록되면 ok, 탐사 핀을 지우고 URL에 맞는 이름으로 넣는다', async () => {
    useStore.setState({ discoveredCity: NEW })
    const inserted = insertWith(null)
    expect(await useStore.getState().registerCity(NEW)).toBe('ok')
    expect(inserted).toEqual([['cities', expect.objectContaining({ name: 'gyeongju-(south-korea)', display_name: 'Gyeongju (South Korea)', priority: 3 })]])
    expect(useStore.getState().discoveredCity).toBeNull()
  })

  it('24시간 3곳 한도(서버 guard_city_discovery)는 daily_limit, 그 밖의 실패는 failed (탐사 핀은 그대로)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    useStore.setState({ discoveredCity: NEW })
    insertWith({ code: 'P0001', message: 'daily city discovery limit reached' })
    expect(await useStore.getState().registerCity(NEW)).toBe('daily_limit')
    insertWith({ code: '23505', message: 'duplicate key value violates unique constraint "cities_pkey"' })
    expect(await useStore.getState().registerCity(NEW)).toBe('failed')
    insertWith({ code: 'P0001', message: 'rate_limited:cities' }) // 다른 서버 오류는 한도 문구로 보이지 않음
    expect(await useStore.getState().registerCity(NEW)).toBe('failed')
    expect(useStore.getState().discoveredCity).toBe(NEW)
  })
})

describe('fetchJoinedRooms 방장', () => {
  // room_members → 내 방(room_id만), chat_rooms → 방 정보(created_by는 못 읽음), rpc('my_room_owners') → 방장, rpc('my_room_custom_names') → 내 방 이름
  const selects: [string, unknown][] = []
  function mockSupabase(owners: { data: unknown; error: unknown }, names: { data: unknown; error: unknown } = { data: [{ room_id: 'l', custom_name: '내 라운지' }], error: null }) {
    selects.length = 0
    // 받는 사이 계정이 바뀌지 않은 경우 (바뀐 경우는 useStoreFetch.test.ts)
    useAuth.setState({ user: { id: 'me' } as never })
    const data: Record<string, unknown> = {
      room_members: [{ room_id: 'g' }, { room_id: 'mine' }, { room_id: 'l' }],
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
    expect(selects.find(([t]) => t === 'room_members')).toEqual(['room_members', 'room_id'])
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
