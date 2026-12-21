import { describe, it, expect, vi } from 'vitest'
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
