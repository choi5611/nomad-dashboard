import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useStore, type City } from '@/store/useStore'
import { useLocale } from '@/store/useLocale'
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

describe('useCityDocumentTitle 화면 언어 (D-56)', () => {
  afterEach(async () => {
    await act(() => useLocale.getState().setLocale('ko'))
    vi.restoreAllMocks()
  })

  it('도시 이름은 화면 언어 이름이고, 언어를 고르면 바로 바뀐다', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['ko-KR'])
    useStore.setState({ selectedCity: { ...city('Seoul'), names: { ko: '서울', en: 'Seoul' } } })
    renderHook(() => useCityDocumentTitle())
    expect(document.title).toBe('서울 · Nomad Dashboard')
    await act(() => useLocale.getState().setLocale('en', true))
    expect(document.title).toBe('Seoul · Nomad Dashboard')
  })

  it('막혀야 함: 언마운트한 뒤에는 도시·언어가 바뀌어도 제목을 건드리지 않는다 (구독 정리)', async () => {
    const { unmount } = renderHook(() => useCityDocumentTitle())
    unmount()
    act(() => useStore.getState().setSelectedCity(city('Tokyo'), false))
    await act(() => useLocale.getState().setLocale('en', true))
    expect(document.title).toBe('Seoul · Nomad Dashboard')
  })
})
