import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useStore, type City } from '@/store/useStore'
import { useLocale } from '@/store/useLocale'
import { cityLabel } from '@/utils/cityNames'
import { useCityLocalName } from './useCityLocalName'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))

const city = (over: Partial<City> = {}): City => ({ name: 'Seongnam-si (Gyeonggi-do, South Korea)', lat: 37.43, lng: 127.13, timezone: 'Asia/Seoul', countryCode: 'KR', currencyCode: 'KRW', ...over })
const SEOUL = city({ name: 'Seoul', lat: 37.57, lng: 126.9, names: { ko: '서울', ja: 'ソウル' } })
const hit = (name: string, over = {}) => ({ id: 1, name, latitude: 37.42, longitude: 127.13, feature_code: 'PPLA2', ...over })
const fetchMock = vi.fn()
const respond = (...results: unknown[]) => fetchMock.mockResolvedValue({ ok: true, json: async () => ({ results }) })
const browser = (...langs: string[]) => vi.spyOn(navigator, 'languages', 'get').mockReturnValue(langs)
const select = (c: City) => act(async () => useStore.getState().selectFoundCity(c))
const title = () => cityLabel(useStore.getState().selectedCity!)

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  browser('ko-KR')
  useStore.setState({ selectedCity: SEOUL, cities: [SEOUL], discoveredCity: null })
})
afterEach(async () => {
  await act(() => useLocale.getState().setLocale('ko'))
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('useCityLocalName (연 도시의 제목을 화면 언어로)', () => {
  it('이름이 없는 도시를 열면 화면 언어 이름을 받아 제목이 바뀌고, 저장용 이름(영어)은 그대로', async () => {
    respond(hit('성남시'))
    renderHook(() => useCityLocalName())
    await select(city())
    expect(title()).toBe('성남시')
    expect(useStore.getState().selectedCity?.name).toBe('Seongnam-si (Gyeonggi-do, South Korea)')
    expect(useStore.getState().discoveredCity?.names).toEqual({ ko: '성남시' })
    const url = new URL(fetchMock.mock.calls[0][0])
    expect([url.searchParams.get('name'), url.searchParams.get('language')]).toEqual(['Seongnam-si', 'ko'])
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('엣지: 같은 도시를 다시 열어도 화면 언어로', async () => {
    respond(hit('성남시'))
    renderHook(() => useCityLocalName())
    await select(city())
    await select(city())
    expect(title()).toBe('성남시')
  })

  it('화면 언어를 바꾸면 그 언어 이름으로, 영어면 묻지 않음', async () => {
    browser('ja-JP')
    respond(hit('城南市'))
    renderHook(() => useCityLocalName())
    await select(city())
    expect(title()).toBe('城南市')
    fetchMock.mockClear()
    await act(() => useLocale.getState().setLocale('en', true))
    expect(fetchMock).not.toHaveBeenCalled()
    respond(hit('성남시'))
    await act(() => useLocale.getState().setLocale('ko', true))
    expect(title()).toBe('성남시')
  })

  it('막혀야 함: 이름이 이미 있거나 도시 목록을 받기 전이면 묻지 않음', async () => {
    renderHook(() => useCityLocalName())
    await select(city({ names: { ko: '성남시' } }))
    useStore.setState({ cities: [] })
    await select(city({ name: 'Seoul' }))
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each([
    ['로마자로 온 이름(파주 → P’aju)', [hit('P’aju')]],
    ['멀리 있는 같은 이름', [hit('성남', { latitude: 35 })]],
    ['공항 같은 장소', [hit('성남공항', { feature_code: 'AIRP' })]],
    ['결과 없음', []],
  ])('막혀야 함: %s은 쓰지 않고 영어 이름 그대로', async (_, results) => {
    respond(...results)
    renderHook(() => useCityLocalName())
    await select(city())
    expect(title()).toBe('Seongnam-si (Gyeonggi-do, South Korea)')
  })

  it('로마자를 쓰는 언어(스페인어)는 로마자 이름을 씀', async () => {
    browser('es-ES')
    respond(hit('Seúl'))
    renderHook(() => useCityLocalName())
    await select(city())
    expect(title()).toBe('Seúl')
  })

  it('연결 실패는 영어 이름 그대로 두고 기록, 그사이 다른 도시로 옮기면 늦게 온 이름이 그 도시에 붙지 않음', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    fetchMock.mockResolvedValueOnce({ ok: false, status: 503 })
    renderHook(() => useCityLocalName())
    await select(city())
    expect(title()).toContain('Seongnam-si')
    expect(error).toHaveBeenCalled()

    let late!: (r: unknown) => void
    fetchMock.mockReturnValueOnce(new Promise((r) => (late = r)))
    await select(city())
    await act(async () => useStore.getState().setSelectedCity(SEOUL, false))
    await act(async () => late({ ok: true, json: async () => ({ results: [hit('성남시')] }) }))
    expect(title()).toBe('서울')
  })

  it('언마운트한 뒤에는 묻지 않음 (구독 정리)', async () => {
    renderHook(() => useCityLocalName()).unmount()
    await select(city())
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
