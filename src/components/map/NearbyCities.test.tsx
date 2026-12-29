import { render, screen, act, fireEvent, waitFor } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { Map as MapLibreMap } from 'maplibre-gl'
import { parsePlaces } from '@/utils/places'
import { useStore, type City } from '@/store/useStore'
import NearbyCities from './NearbyCities'

const h = vi.hoisted(() => ({
  loadPlaces: vi.fn(),
  placeById: vi.fn(),
}))
vi.mock('@/utils/places', async (importActual) => ({ ...(await importActual<typeof import('@/utils/places')>()), loadPlaces: h.loadPlaces }))
vi.mock('@/hooks/useGeocoding', () => ({ useGeocoding: () => ({ placeById: h.placeById }) }))
vi.mock('@/components/common/CountryFlag', () => ({ default: () => null }))

// 서울 근처 사전: 서울(37.6, 127.0)·인천(37.5, 126.7)·수원(37.3, 127.0)·부산(35.1, 129.0, 약 320km)
const PLACES = parsePlaces({
  regions: [['KR', '']],
  id: [1835848, 1843564, 1835553, 1838524],
  name: ['Seoul', 'Incheon', 'Suwon', 'Busan'],
  region: [0, 0, 0, 0],
  lat: [376, 375, 373, 351],
  lng: [1270, 1267, 1270, 1290],
  terms: [[], [], [], []],
})

type Handler = (e: unknown) => void
function fakeMap() {
  const handlers = new Map<string, Set<Handler>>()
  return {
    on: (type: string, f: Handler) => { if (!handlers.has(type)) handlers.set(type, new Set()); handlers.get(type)!.add(f) },
    off: (type: string, f: Handler) => { handlers.get(type)?.delete(f) },
    fire: (type: string, e: unknown = {}) => { [...(handlers.get(type) ?? [])].forEach((f) => f(e)) },
    count: () => [...handlers.values()].reduce((n, s) => n + s.size, 0),
  }
}
// 길게 누르기·오른쪽 클릭 (MapLibre가 contextmenu로 알려 줌)
const press = (map: ReturnType<typeof fakeMap>, lat = 37.55, lng = 126.95, x = 200, y = 150) =>
  act(() => map.fire('contextmenu', { lngLat: { lat, lng }, point: { x, y }, originalEvent: { clientX: x, clientY: y } }))
const dialog = () => screen.queryByRole('dialog', { name: '근처 도시' })
const names = () => screen.getAllByRole('button').map((b) => b.textContent).filter((t) => t && !t.includes('닫기'))

let selectFoundCity = vi.fn()
beforeEach(() => {
  h.loadPlaces.mockReset().mockResolvedValue(PLACES)
  h.placeById.mockReset()
  selectFoundCity = vi.fn()
  useStore.setState({ isAutoRotating: true, selectFoundCity })
})
afterEach(() => vi.restoreAllMocks())

function setup() {
  const map = fakeMap()
  const view = render(<NearbyCities map={map as unknown as MapLibreMap} />)
  return { map, ...view }
}

describe('NearbyCities (지구본 길게 누르기·오른쪽 클릭 → 근처 도시)', () => {
  it('되어야 함: 누른 곳에서 가까운 순으로 300km 안 도시와 거리를 보여 준다', async () => {
    const { map } = setup()
    expect(dialog()).toBeNull()
    await press(map)
    await waitFor(() => expect(names()).toHaveLength(3))
    expect(names()).toEqual(['Seoul약 7km', 'Incheon약 23km', 'Suwon약 28km']) // 부산(약 300km 밖)은 없음
  })

  it('되어야 함: 고르면 도시 검색의 사전 후보처럼 받아서(placeById) 그 도시로, 목록은 닫힘', async () => {
    const seoul = { name: 'Seoul', lat: 37.57, lng: 126.98 } as City
    h.placeById.mockResolvedValueOnce(seoul)
    const { map } = setup()
    await press(map)
    fireEvent.click(await screen.findByRole('button', { name: /Seoul/ }))
    expect(dialog()).toBeNull()
    await waitFor(() => expect(selectFoundCity).toHaveBeenCalledWith(seoul))
    expect(h.placeById).toHaveBeenCalledWith(1835848)
  })

  it('실패: 도시를 못 받으면(placeById → null, 알림은 훅이) 도시를 바꾸지 않음', async () => {
    h.placeById.mockResolvedValueOnce(null)
    const { map } = setup()
    await press(map)
    fireEvent.click(await screen.findByRole('button', { name: /Seoul/ }))
    await waitFor(() => expect(h.placeById).toHaveBeenCalled())
    expect(selectFoundCity).not.toHaveBeenCalled()
  })

  it('실패: 사전을 못 받으면 안내, 근처에 없으면(바다 한가운데) 없다고', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    h.loadPlaces.mockRejectedValueOnce(new Error('offline'))
    const { map } = setup()
    await press(map)
    expect(await screen.findByText('도시 목록을 불러오지 못했어요')).toBeInTheDocument()
    expect(err).toHaveBeenCalled()
    await press(map, 0, -150)
    expect(await screen.findByText('300km 안에 도시가 없어요')).toBeInTheDocument()
  })

  it('닫기: X 단추, Esc, 목록 밖 누르기(지도·아래 메뉴 등), 휠 확대처럼 사용자가 지도를 움직이기', async () => {
    const { map } = setup()
    await press(map)
    fireEvent.click(screen.getByRole('button', { name: '닫기' }))
    expect(dialog()).toBeNull()

    await press(map)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(dialog()).toBeNull()

    await press(map)
    const nav = document.body.appendChild(document.createElement('nav'))
    fireEvent.pointerDown(nav)
    expect(dialog()).toBeNull()
    nav.remove()

    await press(map)
    act(() => map.fire('movestart', { originalEvent: {} }))
    expect(dialog()).toBeNull()
  })

  it('막혀야 함: 길게 누른 손가락을 뗄 때 오는 click, 목록 안 누르기, 코드로 움직인 지도(자동 회전 등)로는 닫히지 않음', async () => {
    const { map } = setup()
    await press(map)
    act(() => map.fire('click'))
    act(() => map.fire('movestart', {}))
    fireEvent.pointerDown(await screen.findByRole('button', { name: /Seoul/ }))
    expect(dialog()).not.toBeNull()
  })

  it('막혀야 함: 도시 핀 위를 길게 누르면 열지 않음 (손을 떼면 핀이 눌려 그 도시가 열리므로)', async () => {
    const marker = document.body.appendChild(document.createElement('div'))
    marker.className = 'maplibregl-marker'
    const pill = marker.appendChild(document.createElement('button'))
    const elementFromPoint = vi.fn(() => pill)
    Object.defineProperty(document, 'elementFromPoint', { value: elementFromPoint, configurable: true })
    try {
      const { map } = setup()
      await press(map, 37.55, 126.95, 50, 60)
      expect(elementFromPoint).toHaveBeenCalledWith(50, 60)
      expect(dialog()).toBeNull()
      expect(h.loadPlaces).not.toHaveBeenCalled()
      elementFromPoint.mockReturnValue(document.body as never) // 핀이 아닌 곳은 열림
      await press(map)
      expect(dialog()).not.toBeNull()
    } finally {
      Reflect.deleteProperty(document, 'elementFromPoint')
      marker.remove()
    }
  })

  it('경쟁: 빨리 두 번 누르면 마지막 곳의 목록만 (먼저 받은 사전이 늦게 와도 덮지 않음)', async () => {
    let resolveFirst!: (p: typeof PLACES) => void
    h.loadPlaces.mockImplementationOnce(() => new Promise((r) => { resolveFirst = r }))
    const { map } = setup()
    await press(map) // 서울 근처 (늦게 옴)
    await press(map, 35.1, 129.05) // 부산 근처
    await waitFor(() => expect(names()).toEqual(['Busan약 5km']))
    await act(async () => resolveFirst(PLACES))
    expect(names()).toEqual(['Busan약 5km'])
  })

  it('여는 동안 지구본 자동 회전이 다시 켜지지 않음, 닫으면 다시 켜질 수 있음', async () => {
    const { map } = setup()
    await press(map)
    expect(useStore.getState().isAutoRotating).toBe(false)
    act(() => useStore.setState({ isAutoRotating: true })) // 5초 뒤 다시 켜짐
    expect(useStore.getState().isAutoRotating).toBe(false)
    fireEvent.keyDown(document, { key: 'Escape' })
    act(() => useStore.setState({ isAutoRotating: true }))
    expect(useStore.getState().isAutoRotating).toBe(true)
  })

  it('정리: 사라지면 지도 이벤트를 모두 뗀다', () => {
    const { map, unmount } = setup()
    expect(map.count()).toBe(2)
    unmount()
    expect(map.count()).toBe(0)
  })
})
