import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { useStore, type City } from '@/store/useStore'
import { BASE_TITLE, useCityDocumentTitle } from './useCityDocumentTitle'

const city = (name: string): City => ({ name, lat: 0, lng: 0, timezone: 'UTC', countryCode: 'XX', currencyCode: 'USD' })

beforeEach(() => {
  document.title = BASE_TITLE
  useStore.setState({ selectedCity: city('Seoul') })
})

describe('useCityDocumentTitle', () => {
  it('처음 고른 도시가 제목에 들어간다', () => {
    renderHook(() => useCityDocumentTitle())
    expect(document.title).toBe('Seoul · Nomad Dashboard')
  })

  it('도시를 바꾸면 제목도 바뀐다', () => {
    renderHook(() => useCityDocumentTitle())
    act(() => useStore.getState().setSelectedCity(city('Tokyo'), false))
    expect(document.title).toBe('Tokyo · Nomad Dashboard')
  })

  it('고른 도시가 없으면 기본 제목', () => {
    useStore.setState({ selectedCity: null })
    renderHook(() => useCityDocumentTitle())
    expect(document.title).toBe(BASE_TITLE)
  })
})
