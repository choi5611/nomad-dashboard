import { describe, it, expect, vi } from 'vitest'
import { supabase } from '@/lib/supabase'
import { useStore } from './useStore'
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
  // room_members → 내 방, chat_rooms → 방 정보(created_by는 못 읽음), rpc('my_room_owners') → 방장
  function mockSupabase(owners: { data: unknown; error: unknown }) {
    const data: Record<string, unknown> = {
      room_members: [{ room_id: 'g', custom_name: null }, { room_id: 'mine', custom_name: null }, { room_id: 'l', custom_name: '내 라운지' }],
      chat_rooms: [
        { id: 'g', name: 'G', is_open: false, is_anonymous: false },
        { id: 'mine', name: 'Mine', is_open: true, is_anonymous: true },
        { id: 'l', name: 'L', is_open: true, is_anonymous: true },
      ],
    }
    Object.assign(supabase, {
      from: (table: string) => {
        const builder: Record<string, unknown> = {}
        for (const m of ['select', 'eq', 'in', 'order']) builder[m] = () => builder
        builder.then = (resolve: (v: unknown) => void) => resolve({ data: data[table], error: null })
        return builder
      },
      rpc: async (fn: string) => (fn === 'my_room_owners' ? owners : { data: null, error: null }),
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
})
