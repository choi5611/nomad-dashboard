import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, act, waitFor, fireEvent } from '@testing-library/react'
import type { StyleSpecification } from 'maplibre-gl'
import { toast } from 'sonner'
import { useStore, type City } from '@/store/useStore'
import { useLocale, getT } from '@/store/useLocale'
import { findPlace } from '@/hooks/useGeocoding'
import WorldMap from './WorldMap'
import { angularDistance } from './visibility'
import { FALLBACK_STYLE, OPEN_METEO_ATTRIBUTION, fitZoom, labelField, placeName, withoutOurCities } from './mapStyle'

// MapLibre 대신: 지도가 받은 값과 부른 메서드를 기록하고, 이벤트는 테스트가 직접 일으킴 (jsdom에는 WebGL이 없음)
type Handler = (e?: unknown) => void
const h = vi.hoisted(() => ({ maps: [] as FakeMapLike[], markers: [] as { el: HTMLElement; removed: boolean }[] }))
interface FakeMapLike {
  opts: { container: HTMLElement; style: StyleSpecification; center: [number, number]; zoom: number; attributionControl: unknown }
  zoom: number
  center: { lng: number; lat: number }
  fire: (type: string, e?: unknown) => void
  setZoom: (z: number) => void
  handlerCount: (type: string) => number
  canvas: HTMLCanvasElement
  flyTo: ReturnType<typeof vi.fn>
  jumpTo: ReturnType<typeof vi.fn>
  easeTo: ReturnType<typeof vi.fn>
  setLayoutProperty: ReturnType<typeof vi.fn>
  setFilter: ReturnType<typeof vi.fn>
  queryRenderedFeatures: ReturnType<typeof vi.fn>
  remove: ReturnType<typeof vi.fn>
}
vi.mock('maplibre-gl', () => {
  class FakeMap {
    handlers = new Map<string, Set<Handler>>()
    canvas = document.createElement('canvas')
    zoom: number
    center: { lng: number; lat: number }
    flyTo = vi.fn()
    jumpTo = vi.fn()
    easeTo = vi.fn()
    setLayoutProperty = vi.fn()
    setFilter = vi.fn()
    queryRenderedFeatures = vi.fn(() => [] as unknown[])
    remove = vi.fn()
    opts: FakeMapLike['opts']
    constructor(opts: FakeMapLike['opts']) {
      this.opts = opts
      this.zoom = opts.zoom
      this.center = { lng: opts.center[0], lat: opts.center[1] }
      h.maps.push(this as unknown as FakeMapLike)
    }
    on(type: string, f: Handler) {
      if (!this.handlers.has(type)) this.handlers.set(type, new Set())
      this.handlers.get(type)!.add(f)
      return this
    }
    off(type: string, f: Handler) {
      this.handlers.get(type)?.delete(f)
      return this
    }
    once(type: string, f: Handler) {
      const w: Handler = (e) => { this.off(type, w); f(e) }
      return this.on(type, w)
    }
    fire(type: string, e: unknown = {}) { [...(this.handlers.get(type) ?? [])].forEach((f) => f(e)) }
    handlerCount(type: string) { return this.handlers.get(type)?.size ?? 0 }
    setZoom(z: number) { this.zoom = z; this.fire('zoom') }
    getZoom() { return this.zoom }
    getCenter() { return this.center }
    setCenter([lng, lat]: [number, number]) { this.center = { lng, lat } }
    isMoving() { return false }
    isStyleLoaded() { return false } // 타일을 받는 중 (실제 지도는 이 동안 false)
    getLayer(id: string) { return this.opts.style.layers.find((l) => l.id === id) }
    getCanvas() { return this.canvas }
    getContainer() { return this.opts.container }
    project({ 0: x, 1: y, lng = x, lat = y }: { 0: number; 1: number; lng?: number; lat?: number }) { return { x: lng * 100, y: -lat * 100 } }
    style = {}
    addLayer = vi.fn((l: { id: string }) => { this.opts.style.layers.push(l as never) })
    removeLayer = vi.fn((id: string) => { this.opts.style.layers = this.opts.style.layers.filter((l) => l.id !== id) })
  }
  class Marker {
    el: HTMLElement
    removed = false
    lngLat?: { lng: number; lat: number }
    constructor({ element }: { element: HTMLElement }) {
      this.el = element
      h.markers.push(this)
    }
    setLngLat([lng, lat]: [number, number]) { this.lngLat = { lng, lat }; return this }
    getLngLat() { return this.lngLat! }
    // 실제 MapLibre처럼: 좌표 없이 붙이면 자리를 계산하다 던짐
    addTo(map: FakeMapLike) {
      if (!this.lngLat) throw new Error('`LngLatLike` argument must be specified')
      map.opts.container.append(this.el)
      return this
    }
    getElement() { return this.el }
    offset = { x: 0, y: 0 }
    getOffset() { return this.offset }
    setOffset([x, y]: [number, number]) { this.offset = { x, y }; return this }
    remove() { this.el.remove(); this.removed = true; return this }
  }
  return { Map: FakeMap, Marker, setWorkerUrl: vi.fn() }
})
vi.mock('maplibre-gl/dist/maplibre-gl.css', () => ({}))
vi.mock('maplibre-gl/dist/maplibre-gl-worker.mjs?url', () => ({ default: '/maplibre-gl-worker.mjs' }))
vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { error: vi.fn() }) }))
vi.mock('@/hooks/useGeocoding', () => ({ findPlace: vi.fn() }))
// 3D 랜드마크 층 대신: 무엇을 보일지는 테스트가 정함 (그리기는 WebGL이라 jsdom에 없음, 고르는 규칙은 landmarks3d.test에서)
const lm = vi.hoisted(() => ({ shown: new Set<string>(), known: new Set<string>(), hit: null as string | null, onChange: () => {}, setCities: vi.fn(), setSelected: vi.fn(), setLight: vi.fn(), spin: vi.fn() }))
const slow = vi.hoisted(() => ({ now: () => {} }))
vi.mock('./lightMode', async (original) => {
  const real = await original<typeof import('./lightMode')>()
  return { ...real, watchSlowFrames: (map: Parameters<typeof real.watchSlowFrames>[0], onSlow: () => void) => { slow.now = onSlow; return real.watchSlowFrames(map, onSlow) } }
})
vi.mock('./landmarks3d', () => ({
  landmarkPx: () => 100,
  createLandmarkLayer: (_reduced: boolean, onChange: () => void) => {
    lm.onChange = onChange
    return { id: 'landmarks-3d', type: 'custom', setCities: lm.setCities, setSelected: lm.setSelected, setLight: lm.setLight, spin: lm.spin, has: (n: string) => lm.known.has(n), isShown: (n: string) => lm.shown.has(n), at: () => lm.hit }
  },
}))
vi.mock('@/components/dashboard/SuggestCityDialog', () => ({ default: ({ city }: { city: { name: string } }) => <div role="dialog" aria-label="핀 건의하기">{city.name}</div> }))
vi.mock('./NearbyCities', () => ({ default: () => null })) // 길게 누르기 목록은 NearbyCities.test에서
let visitedSpots = new Set<string>()
vi.mock('@/hooks/useVisitedSpots', () => ({ useVisitedSpots: () => visitedSpots }))
let mobile = false
let reduced = false
vi.mock('@/hooks/useMediaQuery', () => ({
  useMediaQuery: (q: string) => (q.includes('prefers-reduced-motion') ? reduced : mobile),
}))

const city = (name: string, lat: number, lng: number, priority?: number): City => ({
  name, lat, lng, priority, timezone: 'Asia/Seoul', countryCode: 'KR', currencyCode: 'KRW',
})
const SEOUL = city('Seoul', 37.57, 126.98, 1)
const TOKYO = city('Tokyo', 35.68, 139.65, 1)
const SEATTLE = city('Seattle', 47.61, -122.33, 1)
const BUSAN = city('Busan', 35.18, 129.08, 2)
const UBUD = city('Ubud', -8.51, 115.26, 3)
const NO_PRIORITY = city('Nowhere', 10, 120)

// 바탕 지도 스타일 (OpenFreeMap dark의 지명 층 이름 그대로)
const placeFilter = ['==', ['get', 'class'], 'city']
const baseStyle = (): StyleSpecification => ({
  version: 8,
  sources: { openmaptiles: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } },
  layers: [
    { id: 'background', type: 'background' },
    { id: 'water', type: 'fill', source: 'openmaptiles', 'source-layer': 'water' },
    { id: 'highway_name_motorway', type: 'symbol', source: 'openmaptiles', 'source-layer': 'transportation_name', layout: { 'text-field': '{ref}' } },
    { id: 'place_city', type: 'symbol', source: 'openmaptiles', 'source-layer': 'place', filter: placeFilter as never, layout: { 'text-field': '{name}' } },
    { id: 'place_town', type: 'symbol', source: 'openmaptiles', 'source-layer': 'place', layout: { 'text-field': '{name}' } },
    { id: 'place_village', type: 'symbol', source: 'openmaptiles', 'source-layer': 'place', layout: { 'text-field': '{name}' } },
    { id: 'water_name', type: 'symbol', source: 'openmaptiles', 'source-layer': 'water_name', layout: { 'text-field': '{name}' } },
  ],
})
const fetchMock = vi.fn()

// requestAnimationFrame을 손으로 돌림 (자동 회전·첫 겹침 계산)
let frames = new Map<number, FrameRequestCallback>()
let frameId = 0
const flushFrames = (now = performance.now()) => act(() => {
  const due = [...frames.values()]
  frames = new Map()
  due.forEach((f) => f(now))
})

// 이름표 상자의 화면 위치 (라벨별). 없으면 크기 0
const boxes: Record<string, { left: number; top: number; right: number; bottom: number }> = {}
const box = (left: number, top = 0) => ({ left, top, right: left + 60, bottom: top + 16 })
const pill = (label: string) => document.querySelector<HTMLElement>(`[data-label="${label}"]`)
// 핀(Marker 요소). getByRole은 visibility: hidden인 핀을 못 찾으므로 이름표로 찾음
const pin = (label: string) => pill(label)!.closest('button')!.parentElement!
const pinLabels = () => [...document.querySelectorAll<HTMLElement>('[data-label]')].map((el) => el.dataset.label).sort()

let webgl2: object | null
const loseContext = vi.fn()
let hidden = false

beforeEach(() => {
  h.maps.length = 0
  h.markers.length = 0
  for (const k of Object.keys(boxes)) delete boxes[k]
  visitedSpots = new Set()
  mobile = false
  reduced = false
  hidden = false
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
  webgl2 = { getExtension: (name: string) => (name === 'WEBGL_lose_context' ? { loseContext } : null) }
  loseContext.mockClear()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((type: string) => (type === 'webgl2' ? webgl2 : null)) as never)
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return (boxes[this.dataset.label ?? ''] ?? { left: 0, top: 0, right: 0, bottom: 0 }) as DOMRect
  })
  frames = new Map()
  vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => (frames.set(++frameId, f), frameId))
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id))
  fetchMock.mockReset()
  fetchMock.mockResolvedValue({ ok: true, json: async () => baseStyle() } as Response)
  vi.stubGlobal('fetch', fetchMock)
  vi.mocked(findPlace).mockReset()
  lm.shown.clear()
  lm.known.clear()
  lm.hit = null
  for (const f of [lm.setCities, lm.setSelected, lm.spin]) f.mockClear()
  vi.mocked(toast).mockClear()
  vi.mocked(toast.error).mockClear()
  useLocale.setState({ locale: 'ko', explicit: false })
  useStore.setState({
    cities: [SEOUL, TOKYO, SEATTLE, BUSAN, UBUD, NO_PRIORITY],
    selectedCity: SEOUL, zoomToSelected: false, isAutoRotating: true,
    isSidebarOpen: false, isChatOpen: false, isSettingsOpen: false, isLoginModalOpen: false, coveringDialogs: 0,
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function setup({ styleLoaded = true } = {}) {
  const r = render(<WorldMap />)
  await waitFor(() => expect(h.maps).toHaveLength(1))
  const map = h.maps[0]
  if (styleLoaded) await act(async () => map.fire('style.load'))
  // 처음 위치(서울)로 날아가며 회전을 잠깐 멈추므로(예전 지구본과 같음) 테스트는 도는 상태에서 시작
  useStore.setState({ isAutoRotating: true })
  const zoomTo = (z: number) => act(() => map.setZoom(z))
  const settle = () => act(() => map.fire('moveend')) // 지도가 멈춤 → 이름표 겹침·가장자리 다시 계산
  return { ...r, map, zoomTo, settle }
}
const set = (s: Partial<ReturnType<typeof useStore.getState>>) => act(() => { useStore.setState(s) })

describe('WorldMap WebGL2가 없는 기기 (UX-20)', () => {
  it('WebGL2가 없으면 그릴 때 던져 App의 ErrorBoundary가 안내를 보이게 한다 (지도는 만들지 않음)', () => {
    webgl2 = null
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(() => render(<WorldMap />)).toThrow('WebGL2 unavailable')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('그래픽카드 없이 그리는 기기면 처음부터 가벼운 지도로 만든다', async () => {
    webgl2 = {
      getExtension: (name: string) => (name === 'WEBGL_debug_renderer_info' ? { UNMASKED_RENDERER_WEBGL: 1 } : name === 'WEBGL_lose_context' ? { loseContext } : null),
      getParameter: () => 'ANGLE (Google, SwiftShader driver)',
    }
    const { map } = await setup()
    expect(map.opts.style.layers.map((l) => l.id)).not.toContain('hills')
    expect(map.opts).toMatchObject({ pixelRatio: 1 })
    expect(map.handlerCount('render')).toBe(1) // 이름표 겹침 계산만, 느린지 보는 것은 필요 없음
  })

  it('보통 기기는 산 그림자를 그대로 두고 느려지는지 지켜보다가, 화면에서 사라지면 그만 본다', async () => {
    const { map, unmount } = await setup()
    expect(map.opts.style.layers.map((l) => l.id)).toContain('hills')
    expect(map.handlerCount('render')).toBe(2)
    unmount()
    expect(map.handlerCount('render')).toBe(0)
  })

  it('있으면 그대로 그리고, 확인용 컨텍스트는 바로 놓는다', async () => {
    await setup()
    expect(loseContext).toHaveBeenCalledTimes(1)
  })
})

describe('WorldMap 지도 만들기', () => {
  it('바탕 지도를 앱 색·지구본으로 바꿔 만들고, 출처는 접힌 단추로 (Open-Meteo 포함)', async () => {
    const { map } = await setup()
    expect(fetchMock.mock.calls[0][0]).toBe('https://tiles.openfreemap.org/styles/dark')
    expect(map.opts.style.projection).toEqual({ type: 'globe' })
    expect(map.opts.style.layers.map((l) => l.id)).toContain('photo')
    expect(map.opts.attributionControl).toEqual({ compact: true, customAttribution: OPEN_METEO_ATTRIBUTION })
    expect(OPEN_METEO_ATTRIBUTION).toMatch(/Open-Meteo.*GeoNames.*CC BY 4\.0/) // 도시 사전 출처도 같은 줄에
    expect(map.opts.zoom).toBeCloseTo(fitZoom(window.innerWidth, window.innerHeight)) // jsdom은 요소 크기가 0이라 창 크기로
  })

  it('바탕 지도 서버가 막히거나(연결 실패) 오류를 주면 위성 사진만 있는 스타일로 그린다 (빈 화면 아님)', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    const { map, unmount } = await setup()
    expect(map.opts.style).toBe(FALLBACK_STYLE)
    expect(error).toHaveBeenCalled()
    unmount()

    h.maps.length = 0
    fetchMock.mockResolvedValueOnce({ ok: false, status: 503, json: async () => ({}) } as Response)
    const second = await setup()
    expect(second.map.opts.style).toBe(FALLBACK_STYLE)
    expect(screen.getByRole('button', { name: 'Seoul' })).toBeInTheDocument() // 핀은 그대로
  })

  it('엣지: 스타일을 받기 전에 화면을 떠나면 지도를 만들지 않는다', async () => {
    let respond!: (r: Response) => void
    fetchMock.mockReturnValueOnce(new Promise<Response>((r) => (respond = r)))
    const { unmount } = render(<WorldMap />)
    unmount()
    await act(async () => respond({ ok: true, json: async () => baseStyle() } as Response))
    expect(h.maps).toHaveLength(0)
  })

  it('화면을 떠나면 지도와 핀을 지운다', async () => {
    const { map, unmount } = await setup()
    expect(h.markers.length).toBeGreaterThan(0)
    unmount()
    expect(map.remove).toHaveBeenCalledTimes(1)
    expect(h.markers.every((m) => m.removed)).toBe(true)
  })
})

describe('WorldMap 출처 표시', () => {
  it('처음엔 펼쳐 보여 주고 5초 뒤 (i) 단추로 접는다', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      await setup()
      const attrib = document.createElement('details')
      attrib.className = 'maplibregl-ctrl-attrib maplibregl-compact maplibregl-compact-show'
      h.maps[0].opts.container.append(attrib)
      act(() => vi.advanceTimersByTime(4000))
      expect(attrib).toHaveClass('maplibregl-compact-show')
      act(() => vi.advanceTimersByTime(1100))
      expect(attrib).not.toHaveClass('maplibregl-compact-show')
      expect(attrib).toHaveClass('maplibregl-compact')
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('WorldMap 확대 단계별 핀', () => {
  it('멀리서는 priority 1만, 1.6부터 priority 2까지, 4부터 방문한 발견 도시까지 (방문 안 한 도시·priority 없는 도시는 안 보임)', async () => {
    visitedSpots = new Set(['Ubud', 'Nowhere'])
    const { zoomTo } = await setup()
    await zoomTo(1)
    expect(pinLabels()).toEqual(['Seattle', 'Seoul', 'Tokyo'])
    await zoomTo(1.6)
    expect(pinLabels()).toEqual(['Busan', 'Seattle', 'Seoul', 'Tokyo'])
    await zoomTo(4)
    expect(pinLabels()).toEqual(['Busan', 'Nowhere', 'Seattle', 'Seoul', 'Tokyo', 'Ubud']) // priority 없는 도시도 3으로 봄
    await zoomTo(1)
    expect(pinLabels()).toEqual(['Seattle', 'Seoul', 'Tokyo'])
  })

  it('막혀야 함: 방문 기록이 없으면 가까이서도 발견 도시는 안 보인다', async () => {
    const { zoomTo } = await setup()
    await zoomTo(8)
    expect(pinLabels()).not.toContain('Ubud')
  })

  it('회귀: 고른 도시는 방문 기록이 없어도, 멀리서도 핀이 있고, 다른 도시를 고르면 다시 숨는다', async () => {
    const { zoomTo } = await setup()
    const choose = (name: string) => act(() => useStore.setState({ selectedCity: useStore.getState().cities.find((c) => c.name === name)! }))
    choose('Ubud')
    await zoomTo(1)
    expect(pinLabels()).toEqual(['Seattle', 'Seoul', 'Tokyo', 'Ubud'])
    choose('Tokyo')
    await zoomTo(1)
    expect(pinLabels()).toEqual(['Seattle', 'Seoul', 'Tokyo'])
  })

  it('발견 도시 핀은 작게, 공식 도시는 보통 크기', async () => {
    visitedSpots = new Set(['Ubud'])
    const { zoomTo } = await setup()
    await zoomTo(5)
    expect(pill('Ubud')).toHaveClass('text-[11px]')
    expect(pill('Seoul')).toHaveClass('text-xs')
  })

  it('회귀: 핀을 지도에 붙일 때 좌표가 이미 있다 (없으면 MapLibre가 던져 지도 전체가 오류 화면이 됐음)', async () => {
    await setup() // 가짜 Marker도 좌표 없이 붙이면 던짐
    expect(pin('Seoul').parentElement).toBe(h.maps[0].opts.container)
  })

  it('같은 단계 안에서 확대해도 핀을 다시 만들지 않는다', async () => {
    const { zoomTo } = await setup()
    const before = h.markers.length
    await zoomTo(2.5)
    await zoomTo(3.5)
    expect(h.markers.length).toBe(before)
  })

  it('핀을 누르면 그 도시를 고르고 피드를 연다', async () => {
    await setup()
    fireEvent.click(screen.getByRole('button', { name: 'Tokyo' }))
    expect(useStore.getState().selectedCity?.name).toBe('Tokyo')
    expect(useStore.getState().isSidebarOpen).toBe(true)
  })

})

describe('WorldMap 도시로 이동', () => {
  const last = (fn: ReturnType<typeof vi.fn>) => fn.mock.calls.at(-1)?.[0]

  it('사용자가 고르면 그 지역이 보이게 확대해 날아가고, 데스크톱에서는 피드 패널(384px)만큼 비켜 둔다', async () => {
    const { map } = await setup()
    await act(() => useStore.getState().setSelectedCity(TOKYO))
    expect(last(map.flyTo)).toMatchObject({ center: [139.65, 35.68], zoom: 6.5, padding: { right: 384 }, essential: true })
  })

  it('이미 더 가까이 보고 있으면(지도에서 옆 동네를 누름) 멀어지지 않는다', async () => {
    const { map, zoomTo } = await setup()
    act(() => map.fire('moveend')) // 처음 위치에 도착
    await zoomTo(9)
    await act(() => useStore.getState().setSelectedCity(TOKYO))
    expect(last(map.flyTo).zoom).toBe(9)
  })

  it('처음 위치 잡기(사용자가 고른 게 아님)는 확대하지 않고 지구본만 돌린다', async () => {
    const { map, zoomTo } = await setup()
    act(() => map.fire('moveend'))
    await zoomTo(1.2)
    await act(() => useStore.getState().setSelectedCity(TOKYO, false, false))
    expect(last(map.flyTo)).toMatchObject({ center: [139.65, 35.68], zoom: 1.2, padding: { right: 0 } })
  })

  it('동작 줄이기면 날아가지 않고 바로 옮긴다', async () => {
    reduced = true
    const { map } = await setup()
    map.flyTo.mockClear()
    await act(() => useStore.getState().setSelectedCity(TOKYO))
    expect(map.flyTo).not.toHaveBeenCalled()
    expect(last(map.jumpTo)).toMatchObject({ center: [139.65, 35.68], zoom: 6.5 })
  })

  it('휴대폰은 패널이 화면 전체라 비키지 않고, 데스크톱 채팅은 400px', async () => {
    mobile = true
    const phone = await setup()
    await act(() => useStore.getState().setSelectedCity(TOKYO))
    expect(last(phone.map.flyTo).padding).toEqual({ top: 0, bottom: 0, left: 0, right: 0 })
    phone.unmount()

    mobile = false
    h.maps.length = 0
    await set({ isChatOpen: true, selectedCity: SEOUL })
    const desk = await setup()
    await act(() => useStore.getState().setSelectedCity(TOKYO))
    expect(last(desk.map.flyTo).padding.right).toBe(400)
  })

  it('도착한 뒤 같은 도시에서 패널만 닫히면 다시 날아가지 않고 가운데만 맞춘다 (사용자가 바꾼 확대 값은 그대로)', async () => {
    const { map } = await setup()
    await act(() => useStore.getState().setSelectedCity(TOKYO))
    act(() => map.fire('moveend')) // 도착
    const flights = map.flyTo.mock.calls.length
    await set({ isSidebarOpen: false })
    expect(map.flyTo.mock.calls.length).toBe(flights)
    expect(last(map.easeTo)).toMatchObject({ center: [139.65, 35.68], padding: { right: 0 } })
    expect(last(map.easeTo).zoom).toBeUndefined()
  })

  it('회귀: 날아가는 도중에 패널을 닫아도 목표 확대 값으로 간다 (중간의 멀어진 확대 값에서 멈추던 것)', async () => {
    const { map } = await setup()
    act(() => map.fire('moveend')) // 처음 위치(서울)로 가는 이동은 끝남
    await act(() => useStore.getState().setSelectedCity(TOKYO))
    map.zoom = 1.8 // 곡선 중간: 멀어진 상태
    await set({ isSidebarOpen: false })
    expect(last(map.flyTo)).toMatchObject({ center: [139.65, 35.68], zoom: 6.5, padding: { right: 0 } })
    expect(map.easeTo).not.toHaveBeenCalled()
  })

  it('회귀: 처음 위치로 가는 도중에 다른 도시(처음 위치 잡기)를 고르면 중간 확대 값이 아니라 원래 목표 확대 값으로', async () => {
    const { map, zoomTo } = await setup()
    act(() => map.fire('moveend'))
    await zoomTo(1.2)
    await act(() => useStore.getState().setSelectedCity(TOKYO, false, false))
    map.zoom = 0.6
    await act(() => useStore.getState().setSelectedCity(SEATTLE, false, false))
    expect(last(map.flyTo)).toMatchObject({ center: [-122.33, 47.61], zoom: 1.2 })
  })
})

describe('WorldMap 자동 회전', () => {
  const spin = async (map: FakeMapLike) => {
    const before = map.center.lng
    await flushFrames(performance.now() + 100)
    return map.center.lng - before
  }

  it('멀리서 보고 있으면 동쪽으로 천천히 돈다 (초당 3도)', async () => {
    const { map, zoomTo } = await setup()
    await zoomTo(1.5)
    await flushFrames() // 첫 프레임 (시간 기준)
    expect(await spin(map)).toBeCloseTo(0.3, 1)
  })

  it('막혀야 함: 동작 줄이기, 확대해 있음(3 이상), 사용자가 손댄 직후에는 돌지 않는다', async () => {
    reduced = true
    const a = await setup()
    expect(await spin(a.map)).toBe(0)
    a.unmount()

    reduced = false
    h.maps.length = 0
    const b = await setup()
    await b.zoomTo(3)
    expect(await spin(b.map)).toBe(0)
    await b.zoomTo(1.5)
    await set({ isAutoRotating: false })
    expect(await spin(b.map)).toBe(0)
  })

  it('사용자가 지도를 움직이면 회전을 멈추고(몇 초 뒤 다시 켜짐), 코드가 움직인 것(날아가기)은 아니다', async () => {
    const { map } = await setup()
    act(() => map.fire('movestart', {}))
    expect(useStore.getState().isAutoRotating).toBe(true)
    act(() => map.fire('movestart', { originalEvent: new MouseEvent('mousedown') }))
    expect(useStore.getState().isAutoRotating).toBe(false)
    useStore.setState({ isAutoRotating: true })
    act(() => map.fire('touchstart'))
    expect(useStore.getState().isAutoRotating).toBe(false)
  })

  it('휴대폰에서 피드가 덮으면 1초 뒤 멈추고, 닫으면 바로 다시 돈다 (데스크톱 피드는 옆에 붙어 계속 돎)', async () => {
    mobile = true
    const { map, zoomTo } = await setup()
    await zoomTo(1.5)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await set({ isSidebarOpen: true })
    act(() => { vi.advanceTimersByTime(999) })
    expect(await spin(map)).toBeGreaterThan(0) // 패널이 밀려 들어오는 동안은 그대로
    act(() => { vi.advanceTimersByTime(1) })
    expect(frames.size).toBe(0)
    expect(await spin(map)).toBe(0)
    await set({ isSidebarOpen: false })
    await flushFrames()
    expect(await spin(map)).toBeGreaterThan(0)
  })

  it('데스크톱에서도 로그인 창·창(Dialog)이 화면 전체를 덮으면 1초 뒤 멈춘다', async () => {
    const { map, zoomTo } = await setup()
    await zoomTo(1.5)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await set({ isSidebarOpen: true })
    act(() => { vi.advanceTimersByTime(2000) })
    expect(await spin(map)).toBeGreaterThan(0)
    await set({ coveringDialogs: 1 })
    act(() => { vi.advanceTimersByTime(1000) })
    expect(await spin(map)).toBe(0)
  })

  it('탭이 숨겨지면 바로 멈추고, 돌아오면 다시 돈다', async () => {
    const { map, zoomTo } = await setup()
    await zoomTo(1.5)
    act(() => { hidden = true; document.dispatchEvent(new Event('visibilitychange')) })
    expect(await spin(map)).toBe(0)
    act(() => { hidden = false; document.dispatchEvent(new Event('visibilitychange')) })
    await flushFrames()
    expect(await spin(map)).toBeGreaterThan(0)
  })
})

describe('WorldMap 이름표 겹침', () => {
  it('겹치면 priority가 높은 이름표만 남고(목록 순서와 상관없이), 떨어지면 다시 보인다', async () => {
    await set({ cities: [BUSAN, SEOUL, TOKYO] })
    boxes.Busan = box(0)
    boxes.Seoul = box(30)
    boxes.Tokyo = box(300)
    const { settle } = await setup()
    await settle()
    expect([pill('Seoul')?.style.opacity, pill('Busan')?.style.opacity, pill('Tokyo')?.style.opacity]).toEqual(['1', '0', '1'])
    boxes.Busan = box(150)
    await settle()
    expect(pill('Busan')?.style.opacity).toBe('1')
  })

  it('핀이 새로 붙으면 지도가 멈춰 있어도 바로 계산한다 (render 이벤트가 안 와도)', async () => {
    boxes.Seoul = box(0)
    await setup()
    expect(pill('Seoul')?.style.opacity).toBe('0') // 붙은 직후엔 숨김 (깜빡이지 않게)
    await flushFrames()
    expect(pill('Seoul')?.style.opacity).toBe('1')
  })

  it('회귀: 지도가 다시 렌더링돼도 보이던 이름표를 다시 숨기지 않는다 (도시마다 같은 ref 함수 → 깜빡이지 않음)', async () => {
    boxes.Seoul = box(0)
    const { settle } = await setup()
    await settle()
    expect(pill('Seoul')?.style.opacity).toBe('1')
    await set({ isChatOpen: true }) // WorldMap만 다시 렌더링
    expect(pill('Seoul')?.style.opacity).toBe('1')
  })

  it('지구 뒤편에 가려진 핀(MapLibre가 투명하게 함)은 다른 이름표를 숨기지 않는다', async () => {
    boxes.Seoul = box(0)
    boxes.Tokyo = box(30)
    const { settle } = await setup()
    pin('Seoul').classList.add('maplibregl-marker-covered')
    await settle()
    expect(pill('Tokyo')?.style.opacity).toBe('1')
  })
})

describe('WorldMap 지구본 가장자리 핀', () => {
  it('멀리서 볼 때 가장자리(중심에서 72도 넘게) 핀은 숨기고 겹침에서도 빼며, 확대하면 다시 따지지 않는다', async () => {
    boxes.Seattle = box(0)
    boxes.Tokyo = box(30)
    const { map, zoomTo, settle } = await setup()
    await zoomTo(2)
    map.center = { lng: 127, lat: 25 }
    await settle()
    expect(pin('Seattle').style.visibility).toBe('hidden')
    expect(pin('Seoul').style.visibility).toBe('')
    expect(pill('Tokyo')?.style.opacity).toBe('1') // 숨긴 시애틀이 도쿄를 가리지 않음
    await zoomTo(4.5)
    await settle()
    expect(pin('Seattle').style.visibility).toBe('')
  })

  it('중심각: 같은 곳 0, 적도 위 90도 떨어진 곳 90, 정반대 180, 반올림 오차에도 NaN 아님', () => {
    expect(angularDistance({ lng: 10, lat: 20 }, { lng: 10, lat: 20 })).toBeCloseTo(0)
    expect(angularDistance({ lng: 0, lat: 0 }, { lng: 90, lat: 0 })).toBeCloseTo(90)
    expect(angularDistance({ lng: 0, lat: 0 }, { lng: 180, lat: 0 })).toBeCloseTo(180)
    expect(angularDistance({ lng: 0, lat: 90 }, { lng: 0, lat: -90 })).toBeCloseTo(180)
    expect(Number.isNaN(angularDistance({ lng: 126.98, lat: 37.57 }, { lng: 126.98, lat: 37.57 }))).toBe(false)
  })
})

describe('WorldMap 바탕 지도의 도시 이름을 누르면 그 도시 커뮤니티', () => {
  const GYEONGJU: City = { ...city('Gyeongju', 35.84, 129.21), countryCode: 'KR' }
  const feature = (properties: Record<string, string>, type = 'Point', layer = 'place_city') => ({ layer: { id: layer }, geometry: { type, coordinates: [129.21, 35.84] }, properties })
  const click = (map: FakeMapLike) => act(async () => { map.fire('click', { point: { x: 100, y: 50 } }) })

  it('누른 곳 주변 8px의 이름을 (바다·나라 층은 안 찾음) 영어 이름과 좌표로 찾아 그 도시를 연다 (핀이 없는 도시도, 건의 창이 아님)', async () => {
    const { map } = await setup()
    map.queryRenderedFeatures.mockReturnValue([feature({ 'name:en': 'Gyeongju', name_en: 'Gyeongju-si', name: '경주시', 'name:ko': '경주시', 'name:ja': '慶州市' })])
    vi.mocked(findPlace).mockResolvedValue(GYEONGJU)
    await click(map)
    expect(map.queryRenderedFeatures).toHaveBeenCalledWith([[92, 42], [108, 58]], { layers: ['place_city', 'place_town', 'place_village'] })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(findPlace).toHaveBeenCalledWith('Gyeongju', 35.84, 129.21)
    expect(useStore.getState().selectedCity?.name).toBe('Gyeongju')
    expect(useStore.getState().selectedCity?.names).toMatchObject({ ko: '경주시', ja: '慶州市' }) // 제목이 화면 언어로
    expect(useStore.getState().isSidebarOpen).toBe(true)
  })

  it('막혀야 함: 길게 누른(근처 도시) 손가락을 뗄 때 0.7초 안에 오는 click은 지명 누르기로 치지 않음', async () => {
    let now = 5_000_000
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    const { map } = await setup()
    map.queryRenderedFeatures.mockReturnValue([feature({ 'name:en': 'Gyeongju' })])
    vi.mocked(findPlace).mockResolvedValue(GYEONGJU)
    act(() => map.fire('contextmenu', { point: { x: 100, y: 50 } }))
    now += 300
    await click(map)
    expect(findPlace).not.toHaveBeenCalled()
    now += 1000
    await click(map)
    expect(findPlace).toHaveBeenCalledWith('Gyeongju', 35.84, 129.21)
  })

  it.each([['읍', '가평읍', 'place_town'], ['마을', '장터마을', 'place_village']])('회색 작은 이름(%s)은 커뮤니티 대신 핀 건의 창', async (_kind, name, layer) => {
    const { map } = await setup()
    vi.mocked(findPlace).mockResolvedValue({ ...GYEONGJU, name: 'Gapyeong (South Korea)' })
    map.queryRenderedFeatures.mockReturnValue([feature({ 'name:en': 'Gapyeong', name }, 'Point', layer)])
    await click(map)
    expect(screen.getByRole('dialog', { name: '핀 건의하기' })).toHaveTextContent('Gapyeong (South Korea)')
    expect(useStore.getState().selectedCity?.name).toBe('Seoul')
    expect(useStore.getState().isSidebarOpen).toBe(false)
  })

  it('회색 작은 이름 15km 안에 등록된 도시가 있으면 건의(서버가 거절함) 대신 그 도시', async () => {
    const { map } = await setup()
    vi.mocked(findPlace).mockResolvedValue({ ...BUSAN, name: 'Gijang', lat: 35.24, lng: 129.1 })
    map.queryRenderedFeatures.mockReturnValue([feature({ name: '기장읍' }, 'Point', 'place_town')])
    await click(map)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(useStore.getState().selectedCity).toBe(BUSAN)
  })

  it('작은 이름과 도시가 같이 걸리면 도시를 연다', async () => {
    const { map } = await setup()
    vi.mocked(findPlace).mockResolvedValue(GYEONGJU)
    map.queryRenderedFeatures.mockReturnValue([feature({ name: '진위면' }), feature({ name: '어느 마을' }, 'Point', 'place_village'), feature({ 'name:en': 'Osan', name: '오산시' })])
    await click(map)
    expect(findPlace).toHaveBeenCalledWith('Osan', 35.84, 129.21)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('영어 이름이 없으면 name_en → 로마자 → 현지 이름 순서로 찾는다', async () => {
    const { map } = await setup()
    vi.mocked(findPlace).mockResolvedValue(GYEONGJU)
    for (const [props, expected] of [
      [{ name_en: 'Gyeongju', name: '경주시' }, 'Gyeongju'],
      [{ 'name:latin': 'Gyeongju-si', name: '경주시' }, 'Gyeongju-si'],
      [{ name: '경주시' }, '경주시'],
    ] as const) {
      map.queryRenderedFeatures.mockReturnValue([feature(props)])
      await click(map)
      expect(vi.mocked(findPlace).mock.calls.at(-1)?.[0]).toBe(expected)
    }
  })

  it('이미 있는 도시 근처(0.15도 안)면 그 도시를 연다 (같은 곳에 두 번째 방이 생기지 않게)', async () => {
    const { map } = await setup()
    map.queryRenderedFeatures.mockReturnValue([feature({ 'name:en': 'Busan' })])
    vi.mocked(findPlace).mockResolvedValue({ ...BUSAN, name: 'Busan-si', lat: 35.2, lng: 129.1 })
    await click(map)
    expect(useStore.getState().selectedCity).toBe(BUSAN)
  })

  it('찾지 못하면 그 이름(화면 언어)으로 알리고, 검색이 실패하면 실패를 알린다 (조용히 아무 일도 안 일어나지 않게)', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['ko-KR'])
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { map } = await setup()
    map.queryRenderedFeatures.mockReturnValue([feature({ 'name:en': 'Gyeongju', 'name:ko': '경주시', name: '경주시' })])
    vi.mocked(findPlace).mockResolvedValue(null)
    await click(map)
    expect(toast).toHaveBeenCalledWith(getT().dashboard.placeNotFound('경주시'))
    expect(useStore.getState().selectedCity?.name).toBe('Seoul')

    vi.mocked(findPlace).mockRejectedValue(new Error('geocoding 503'))
    await click(map)
    expect(toast.error).toHaveBeenCalledWith(getT().dashboard.searchFailed)
    expect(error).toHaveBeenCalled()
  })

  it('빨리 두 번 누르면 마지막 것만 연다 (먼저 누른 검색이 늦게 와도 덮지 않음)', async () => {
    const { map } = await setup()
    let first!: (c: City) => void
    vi.mocked(findPlace).mockReturnValueOnce(new Promise((r) => (first = r))).mockResolvedValueOnce(GYEONGJU)
    map.queryRenderedFeatures.mockReturnValue([feature({ 'name:en': 'Somewhere' })])
    await click(map)
    await click(map)
    await act(async () => first({ ...city('Somewhere', 0, 0), countryCode: 'KR' }))
    expect(useStore.getState().selectedCity?.name).toBe('Gyeongju')
  })

  it('막혀야 함: 지명이 없는 곳, 점이 아닌 지형, 이름이 빈 지명은 찾지 않는다', async () => {
    const { map } = await setup()
    await click(map)
    map.queryRenderedFeatures.mockReturnValue([feature({ name: 'Somewhere' }, 'LineString')])
    await click(map)
    map.queryRenderedFeatures.mockReturnValue([feature({ name: '' })])
    await click(map)
    expect(findPlace).not.toHaveBeenCalled()
  })

  it('엣지: 바탕 지도를 못 받아 지명 층이 없으면 누를 곳을 찾지 않는다 (없는 층을 물으면 MapLibre가 던짐)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    const { map } = await setup()
    await click(map)
    expect(map.queryRenderedFeatures).not.toHaveBeenCalled()
  })

  it('지명 위에서만 손가락 모양 커서', async () => {
    const { map } = await setup()
    map.queryRenderedFeatures.mockReturnValue([feature({ name: 'Gyeongju' })])
    act(() => map.fire('mousemove', { point: { x: 1, y: 1 } }))
    expect(map.canvas.style.cursor).toBe('pointer')
    map.queryRenderedFeatures.mockReturnValue([])
    act(() => map.fire('mousemove', { point: { x: 1, y: 1 } }))
    expect(map.canvas.style.cursor).toBe('')
  })
})

describe('WorldMap 지도 지명 언어와 겹치는 이름', () => {
  const names = () => [SEOUL, TOKYO, SEATTLE, BUSAN].map((c) => c.name)

  it('스타일을 읽으면 지명 층을 화면 언어로 바꾸고, 앱 핀이 있는 도시의 지도 쪽 이름은 숨긴다', async () => {
    const { map } = await setup({ styleLoaded: false })
    expect(map.setLayoutProperty).not.toHaveBeenCalled() // 스타일을 읽기 전에는 층이 없음
    await act(async () => map.fire('style.load'))
    expect(map.setLayoutProperty).toHaveBeenCalledWith('place_city', 'text-field', labelField('place_city', 'en'))
    expect(map.setLayoutProperty).toHaveBeenCalledWith('water_name', 'text-field', placeName('en'))
    expect(map.setLayoutProperty).not.toHaveBeenCalledWith('highway_name_motorway', expect.anything(), expect.anything())
    expect(map.setFilter).toHaveBeenCalledWith('place_city', withoutOurCities(placeFilter as never, names()))
    expect(map.setFilter).toHaveBeenCalledWith('place_town', withoutOurCities(undefined, names()))
    expect(map.setFilter).toHaveBeenCalledWith('place_village', expect.anything()) // 안 눌리는 마을도 핀과 이름이 겹치면 숨김 (창구)
  })

  it('회귀: 타일을 받는 중(isStyleLoaded가 false)에 도시 목록이 바뀌어도 새 목록으로 숨긴다', async () => {
    const { map } = await setup()
    map.setFilter.mockClear()
    const kyoto = { ...city('Kyoto', 35.01, 135.77, 2), names: { ko: '교토' } }
    await set({ cities: [...useStore.getState().cities, kyoto] })
    expect(map.setFilter).toHaveBeenCalledWith('place_city', withoutOurCities(placeFilter as never, [...names(), 'Kyoto', '교토']))
  })

  it('핀이 안 보이는 작은 도시(priority 3)는 지도 이름을 남겨 누를 수 있게, 방문 기록이 생기거나 고르면 숨긴다', async () => {
    visitedSpots = new Set()
    const { map } = await setup()
    expect(map.setFilter).toHaveBeenLastCalledWith('place_village', withoutOurCities(undefined, names()))
    await set({ selectedCity: UBUD })
    expect(map.setFilter).toHaveBeenLastCalledWith('place_village', withoutOurCities(undefined, [SEOUL, TOKYO, SEATTLE, BUSAN, UBUD].map((c) => c.name)))
  })

  it('화면 언어를 직접 바꾸면 지도 지명도 그 언어로', async () => {
    const { map } = await setup()
    await act(async () => useLocale.setState({ locale: 'ko', explicit: true }))
    expect(map.setLayoutProperty).toHaveBeenLastCalledWith('water_name', 'text-field', placeName('ko'))
  })
})

describe('WorldMap 3D 랜드마크', () => {
  // three.js 조각을 받은 뒤
  const ready = async () => {
    const r = await setup()
    await waitFor(() => expect(lm.setCities).toHaveBeenCalled())
    return r
  }

  it('핀이 보이는 도시와 고른 도시를 층에 알려 준다', async () => {
    const { map } = await ready()
    await act(async () => map.setZoom(1))
    expect(lm.setCities.mock.lastCall![0].map((c: City) => c.name)).toEqual(['Seoul', 'Tokyo', 'Seattle'])
    await act(async () => map.setZoom(3))
    expect(lm.setCities.mock.lastCall![0].map((c: City) => c.name)).toContain('Busan')
    await act(async () => useStore.getState().setSelectedCity(TOKYO))
    expect(lm.setSelected).toHaveBeenLastCalledWith('Tokyo')
    act(() => useStore.setState({ selectedCity: useStore.getState().cities.find((c) => c.name === 'Ubud')! }))
    expect(lm.setCities.mock.lastCall![0].map((c: City) => c.name)).toContain('Ubud') // 방문 안 한 도시도 고르면 랜드마크
  })

  it('랜드마크가 보이는 도시만 핀을 받침 아래로 내리고, 사라지면 제자리로', async () => {
    const { map } = await ready()
    await act(async () => map.setZoom(1))
    const offsets = () => (h.markers.filter((m) => !m.removed) as unknown as { offset: { y: number } }[]).map((m) => m.offset.y > 0)
    lm.shown.add('Tokyo')
    act(() => lm.onChange())
    expect(offsets()).toEqual([false, true, false])
    lm.shown.clear()
    act(() => map.fire('zoom'))
    expect(offsets()).toEqual([false, false, false])
  })

  it('고른 도시의 랜드마크에 겹치는 이웃 핀만 받침 옆으로 비키고, 고르지 않으면 제자리 (수원을 고르면 서울 핀이 겹치던 것)', async () => {
    const near = { ...TOKYO, name: 'Near', lng: TOKYO.lng + 0.1, lat: TOKYO.lat + 0.3 } // 가짜 화면: 1도 = 100px → 오른쪽 10px, 위 30px
    const { map } = await ready()
    await act(async () => { useStore.setState({ cities: [...useStore.getState().cities, near], selectedCity: TOKYO }); map.setZoom(3) })
    const pin = (lng: number) => (h.markers as unknown as { removed: boolean; lngLat: { lng: number }; offset: { x: number; y: number } }[]).find((m) => !m.removed && m.lngLat.lng === lng)!.offset
    lm.shown.add('Tokyo')
    act(() => lm.onChange())
    expect(pin(near.lng)).toEqual({ x: 64, y: 0 }) // 받침 옆 74px 자리
    expect(pin(TOKYO.lng)).toEqual({ x: 0, y: 46 })
    expect(pin(SEOUL.lng).x).toBe(0) // 먼 도시는 그대로
    act(() => useStore.setState({ selectedCity: null }))
    act(() => map.fire('moveend'))
    expect(pin(near.lng)).toEqual({ x: 0, y: 0 })
  })

  it('랜드마크를 누르면 돌면서 그 도시가 열리고, 뒤에 있는 지명은 찾지 않는다', async () => {
    const { map } = await ready()
    lm.hit = 'Tokyo'
    map.queryRenderedFeatures.mockReturnValue([{ geometry: { type: 'Point', coordinates: [139, 35] }, properties: { name: 'Chiba' } }])
    await act(async () => map.fire('click', { point: { x: 1, y: 1 } }))
    expect(lm.spin).toHaveBeenCalledWith('Tokyo')
    expect(useStore.getState().selectedCity?.name).toBe('Tokyo')
    expect(findPlace).not.toHaveBeenCalled()
  })

  it('랜드마크가 있는 도시로는 비스듬히, 없는 도시로는 바로 위에서 보며 날아간다', async () => {
    const { map } = await ready()
    lm.known.add('Tokyo')
    await act(async () => useStore.getState().setSelectedCity(TOKYO))
    expect(map.flyTo.mock.lastCall![0]).toMatchObject({ pitch: 58 })
    await act(async () => useStore.getState().setSelectedCity(SEATTLE))
    expect(map.flyTo.mock.lastCall![0]).toMatchObject({ pitch: 0, bearing: 0 })
  })

  it('쓰다가 느려지면 랜드마크를 덜 그리고, 그 뒤로는 눕히지 않는다 (지도를 갑자기 움직이지는 않음)', async () => {
    const { map } = await ready()
    lm.known.add('Tokyo')
    expect(lm.setLight).toHaveBeenLastCalledWith(false)
    map.flyTo.mockClear()
    act(() => slow.now())
    expect(lm.setLight).toHaveBeenLastCalledWith(true)
    expect(map.flyTo).not.toHaveBeenCalled()
    await act(async () => useStore.getState().setSelectedCity(TOKYO))
    expect(map.flyTo.mock.lastCall![0]).toMatchObject({ pitch: 0, bearing: 0 })
  })

  it('메모리가 적은 기기면 처음부터 덜 그리고 눕히지 않는다', async () => {
    Object.defineProperty(navigator, 'deviceMemory', { configurable: true, value: 4 })
    try {
      const { map } = await ready()
      lm.known.add('Tokyo')
      expect(lm.setLight).toHaveBeenLastCalledWith(true)
      await act(async () => useStore.getState().setSelectedCity(TOKYO))
      expect(map.flyTo.mock.lastCall![0]).toMatchObject({ pitch: 0 })
    } finally {
      Reflect.deleteProperty(navigator, 'deviceMemory')
    }
  })

  it('막혀야 함: 그래픽카드 없이 그리는 기기면 3D를 받지 않고, 도시로 날아가는 것은 그대로', async () => {
    webgl2 = {
      getExtension: (name: string) => (name === 'WEBGL_debug_renderer_info' ? { UNMASKED_RENDERER_WEBGL: 1 } : name === 'WEBGL_lose_context' ? { loseContext } : null),
      getParameter: () => 'SwiftShader',
    }
    const { map } = await setup()
    await act(async () => { await new Promise((r) => setTimeout(r, 50)) })
    expect(lm.setCities).not.toHaveBeenCalled()
    await act(async () => useStore.getState().setSelectedCity(TOKYO))
    expect(map.flyTo.mock.lastCall![0]).toMatchObject({ zoom: 6.5, pitch: 0 })
  })

  it('회귀: 처음 위치로 골라진 도시를 직접 누르면 그때 날아간다', async () => {
    const { map } = await ready()
    await act(async () => useStore.getState().setSelectedCity(SEOUL, false))
    map.flyTo.mockClear()
    await act(async () => useStore.getState().setSelectedCity(SEOUL))
    expect(map.flyTo.mock.lastCall![0]).toMatchObject({ center: [126.98, 37.57], zoom: 6.5 })
  })

  it('회귀: 그래픽 메모리를 잃었다 되찾으면(스타일을 다시 읽음) 랜드마크를 다시 넣고 도시·고른 도시를 알려 준다', async () => {
    const { map } = await ready()
    const added = () => (map as unknown as { addLayer: ReturnType<typeof vi.fn> }).addLayer.mock.calls.length
    expect(added()).toBe(1)
    lm.setCities.mockClear()
    lm.setSelected.mockClear()
    map.opts.style.layers = map.opts.style.layers.filter((l) => l.id !== 'landmarks-3d') // MapLibre는 직접 만든 층만 안 돌려줌
    await act(async () => map.fire('style.load'))
    await waitFor(() => expect(added()).toBe(2))
    await waitFor(() => expect(lm.setCities).toHaveBeenCalled())
    expect(lm.setSelected).toHaveBeenLastCalledWith('Seoul')
  })

  it('엣지: 그래픽 메모리를 잃은 사이(map.style 없음) 마우스를 움직이거나 눌러도 오류가 없다', async () => {
    const { map } = await ready()
    const getLayer = vi.spyOn(map as unknown as { getLayer: () => unknown }, 'getLayer').mockImplementation(() => { throw new TypeError('style is null') })
    ;(map as unknown as { style: unknown }).style = null
    expect(() => act(() => map.fire('mousemove', { point: { x: 1, y: 1 } }))).not.toThrow()
    await act(async () => map.fire('click', { point: { x: 1, y: 1 } }))
    expect(getLayer).not.toHaveBeenCalled()
  })

  it('화면에서 사라지면 층의 이벤트를 남기지 않는다', async () => {
    const { map, unmount } = await ready()
    unmount()
    expect(map.handlerCount('zoom')).toBe(0)
  })
})
