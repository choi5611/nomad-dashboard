import { act, renderHook } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { useStore, type City } from '@/store/useStore'
import { useUnpinnedCity } from './useCitySuggestions'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))

const SAN_JOSE: City = { name: 'San Jose', lat: 9.93, lng: -84.08, timezone: 'UTC', countryCode: 'CR', currencyCode: 'CRC' }

it('찾은 곳은 핀이 없는 장소: 이름만 같은 다른 나라 도시는 핀으로 안 보고, 같은 나라면 핀이 있는 것 (R5)', () => {
  const us = { ...SAN_JOSE, countryCode: 'US', lat: 37.34, lng: -121.89 }
  act(() => useStore.setState({ selectedCity: SAN_JOSE, discoveredCity: SAN_JOSE, cities: [us] }))
  const { result } = renderHook(() => useUnpinnedCity())
  expect(result.current).toBe(SAN_JOSE)
  act(() => useStore.setState({ cities: [us, { ...SAN_JOSE }] }))
  expect(result.current).toBeNull()
  act(() => useStore.setState({ cities: [us], discoveredCity: null }))
  expect(result.current).toBeNull()
})
