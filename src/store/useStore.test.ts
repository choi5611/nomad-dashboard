import { describe, it, expect, vi } from 'vitest'
import { supabase } from '@/lib/supabase'
import { useStore, selectUnreadCounts } from './useStore'
import { useAuth } from './useAuth'
import type { City } from './useStore'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))

const city = (name: string): City => ({ name, lat: 0, lng: 0, timezone: 'UTC', countryCode: 'XX', currencyCode: 'USD' })

describe('setSelectedCity', () => {
  it('도시를 바꾸면 이전 도시 채팅의 안 읽음은 0, 같은 도시를 다시 고르면 유지', () => {
    useStore.setState({ selectedCity: city('Seoul'), unreadState: { city: 3, dms: { a: 1 }, rooms: {} } })

    useStore.getState().setSelectedCity(city('Seoul'), false)
    expect(useStore.getState().unreadState.city).toBe(3)

    useStore.getState().setSelectedCity(city('Tokyo'), false)
    expect(useStore.getState().unreadState).toEqual({ city: 0, dms: { a: 1 }, rooms: {} })
  })

  it('도시를 바꿔도 방 안 읽음은 그대로, 고른 도시가 없던 상태에서 고르면 도시 안 읽음은 0', () => {
    useStore.setState({ selectedCity: null, unreadState: { city: 2, dms: {}, rooms: { r1: 4 } } })

    useStore.getState().setSelectedCity(city('Seoul'), false)
    expect(useStore.getState().unreadState).toEqual({ city: 0, dms: {}, rooms: { r1: 4 } })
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

  it('도시·DM·그룹·라운지를 탭별로 나누고 합계는 그 셋의 합', () => {
    const counts = selectUnreadCounts({
      unreadState: { city: 2, dms: { a: 3, b: 0 }, rooms: { g: 4, l: 5 } },
      joinedRooms: [room('g', false), room('l', true)],
    })
    expect(counts).toEqual({ city: 2, friends: 7, open: 5, total: 14 })
  })

  it('막혀야 함: 들어가 있지 않은 방(다른 기기에서 나감)은 어느 탭에도 합계에도 안 들어간다', () => {
    const counts = selectUnreadCounts({
      unreadState: { city: 0, dms: { a: 1 }, rooms: { left: 9, g: 2 } },
      joinedRooms: [room('g', false)],
    })
    expect(counts).toEqual({ city: 0, friends: 3, open: 0, total: 3 })
  })

  it('엣지: 비어 있으면 모두 0, 들어간 방에 안 읽음 기록이 없어도 0', () => {
    expect(selectUnreadCounts({ unreadState: { city: 0, dms: {}, rooms: {} }, joinedRooms: [room('g', false)] })).toEqual({
      city: 0, friends: 0, open: 0, total: 0,
    })
  })
})
