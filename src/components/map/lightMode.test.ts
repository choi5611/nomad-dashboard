import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Map as MapLibreMap } from 'maplibre-gl'
import { isWeakDevice, lightStyle, mapPixelRatio, watchSlowFrames } from './lightMode'
import { buildStyle, FALLBACK_STYLE } from './mapStyle'

const GPU = 'ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)'
const device = (d: { deviceMemory?: number; hardwareConcurrency?: number; saveData?: boolean }) =>
  vi.stubGlobal('navigator', { deviceMemory: d.deviceMemory, hardwareConcurrency: d.hardwareConcurrency ?? 8, connection: { saveData: d.saveData } })
afterEach(() => vi.unstubAllGlobals())

describe('isWeakDevice', () => {
  it.each([
    ['보통 컴퓨터', { deviceMemory: 8 }, GPU, false],
    ['메모리 4GB', { deviceMemory: 4 }, GPU, true],
    ['코어 4개', { deviceMemory: 8, hardwareConcurrency: 4 }, GPU, true],
    ['데이터 절약', { deviceMemory: 8, saveData: true }, GPU, true],
    ['그래픽카드 없음', { deviceMemory: 8 }, 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device), SwiftShader driver)', true],
    ['윈도우 기본 그래픽', { deviceMemory: 8 }, 'ANGLE (Microsoft, Microsoft Basic Render Driver)', true],
    ['아이폰: 메모리를 안 알려 주면 코어 수로 단정하지 않음', { hardwareConcurrency: 2 }, 'Apple GPU', false],
    ['그래픽카드 이름을 안 알려 줌', { deviceMemory: 8 }, '', false],
  ])('%s', (_, d, renderer, weak) => {
    device(d)
    expect(isWeakDevice(renderer)).toBe(weak)
  })
})

describe('mapPixelRatio', () => {
  it.each([[1, false, 1], [2, false, 2], [3, false, 2], [1.5, false, 1.5], [3, true, 1.5], [2, true, 1.5], [1.5, true, 1], [0.8, true, 0.8], [0, false, 1]])('배율 %s, 가볍게 %s → %s', (dpr, light, want) => {
    vi.stubGlobal('devicePixelRatio', dpr)
    expect(mapPixelRatio(light)).toBe(want)
  })
})

describe('lightStyle', () => {
  const full = buildStyle({ version: 8, sources: {}, layers: [{ id: 'background', type: 'background' }, { id: 'water', type: 'fill', source: 's', 'source-layer': 'water' }] }, 'en')
  it('고도 색·산 그림자만 빼고 위성 사진은 큰 조각으로, 받은 스타일은 그대로 둔다', () => {
    const before = structuredClone(full)
    const light = lightStyle(full)
    expect(full.layers.filter((l) => !light.layers.includes(l)).map((l) => l.id)).toEqual(['relief', 'hills'])
    expect(light.sources.nasa).toEqual({ ...full.sources.nasa, tileSize: 512 })
    expect(full).toEqual(before)
  })
  it('바탕 지도를 못 받았을 때의 스타일에도 된다', () => {
    expect(lightStyle(FALLBACK_STYLE).layers).toEqual(FALLBACK_STYLE.layers)
  })
})

describe('watchSlowFrames', () => {
  let now = 0
  let render: (() => void) | null = null
  let moving = true
  const onSlow = vi.fn()
  const map = {
    on: vi.fn((_: string, f: () => void) => { render = f }), off: vi.fn(() => { render = null }), isMoving: () => moving,
    getLayer: vi.fn((id: string) => id === 'hills' || id === 'relief'), removeLayer: vi.fn(), setPixelRatio: vi.fn(),
  }
  const draw = (gap: number, times: number) => { for (let i = 0; i < times; i++) { now += gap; render?.() } }
  beforeEach(() => {
    now = 5000
    moving = true
    vi.clearAllMocks()
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    vi.stubGlobal('devicePixelRatio', 2)
    onSlow.mockClear()
    watchSlowFrames(map as unknown as MapLibreMap, onSlow)
  })

  it('움직이는 동안 계속 느리면 한 번만 가볍게 바꾸고 그만 본다', () => {
    draw(120, 80)
    expect(map.removeLayer.mock.calls).toEqual([['relief'], ['hills']])
    expect(map.setPixelRatio).toHaveBeenCalledExactlyOnceWith(1.5)
    expect(map.off).toHaveBeenCalledTimes(1)
    expect(onSlow).toHaveBeenCalledTimes(1)
  })
  it('부드러우면 그대로 둔다', () => {
    draw(17, 500)
    expect(map.removeLayer).not.toHaveBeenCalled()
    expect(onSlow).not.toHaveBeenCalled()
  })
  it('회귀: 가끔 크게 멈추는 것으로는 바꾸지 않는다 (평균으로 보면 50ms를 넘음)', () => {
    for (let i = 0; i < 30; i++) { draw(17, 24); draw(990, 1) } // 25장마다 한 번 — 24장 묶음의 어느 자리에든 옴
    expect(map.removeLayer).not.toHaveBeenCalled()
  })
  it('지도가 멈춰 있을 때의 느린 간격과 탭을 숨긴 시간은 세지 않는다', () => {
    moving = false
    draw(500, 100)
    moving = true
    draw(5000, 100)
    expect(map.removeLayer).not.toHaveBeenCalled()
  })
  it('절반 넘게 느려야 바꾼다 (딱 절반이면 그대로)', () => {
    draw(17, 1) // 첫 장은 앞 장이 없어 세지 않음
    draw(17, 12); draw(60, 12)
    expect(map.setPixelRatio).not.toHaveBeenCalled()
    draw(17, 11); draw(60, 13)
    expect(map.setPixelRatio).toHaveBeenCalledTimes(1)
  })
  it('이미 없는 층은 건드리지 않는다', () => {
    map.getLayer.mockReturnValue(false)
    draw(120, 30)
    expect(map.removeLayer).not.toHaveBeenCalled()
    expect(map.setPixelRatio).toHaveBeenCalledTimes(1)
  })
})
