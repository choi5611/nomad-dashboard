import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as THREE from 'three'
import { renderR3F } from '@/test/r3f'
import { getPositionFromLatLon, labelDistanceFactor } from './math'
import Pin from './Pin'

vi.mock('./math', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./math')>()
  return { ...actual, getPositionFromLatLon: vi.fn(actual.getPositionFromLatLon) }
})

type R3FInstance = { handlers: Record<string, (() => void) | undefined> }

// 위도 0·경도 -90 → (0, 0, 5.05): 카메라 (0,0,20)에서 정면, (0,0,-20)에서 지구 뒤편
const FRONT = { lat: 0, lng: -90 }

const pinGroups = (scene: THREE.Scene) => scene.children.filter((o): o is THREE.Group => o.type === 'Group')
const meshesOf = (group: THREE.Object3D) => group.children.filter((o): o is THREE.Mesh => o.type === 'Mesh')
const hitboxOf = (group: THREE.Object3D) => meshesOf(group).find((m) => !m.visible)!
const handlers = (o: THREE.Object3D) => (o as unknown as { __r3f: R3FInstance }).__r3f.handlers
const hover = (group: THREE.Object3D, on: boolean) => handlers(hitboxOf(group))[on ? 'onPointerOver' : 'onPointerOut']!()
const click = (group: THREE.Object3D) => handlers(group).onClick!()

beforeEach(() => {
  document.body.style.cursor = 'auto'
  vi.mocked(getPositionFromLatLon).mockClear()
})
afterEach(() => {
  document.body.innerHTML = ''
})

describe('Pin 지오메트리 공유 (PERF-04)', () => {
  it('여러 핀이 글로우·히트박스 지오메트리를 같은 객체로 쓴다', async () => {
    const r = await renderR3F(
      <>
        <Pin {...FRONT} label="A" activityCount={3} />
        <Pin lat={10} lng={20} label="B" activityCount={3} />
      </>,
    )
    const [a, b] = pinGroups(r.state().scene)
    const glow = (g: THREE.Object3D) => meshesOf(g).find((m) => m.visible)!.geometry
    expect(glow(a)).toBe(glow(b))
    expect(hitboxOf(a).geometry).toBe(hitboxOf(b).geometry)
    await r.unmount()
  })

  it('활동 없는 핀은 화면에 그리는 메시가 없다 (투명도 0 마커 구를 그리지 않음)', async () => {
    const r = await renderR3F(<Pin {...FRONT} label="A" />)
    const [g] = pinGroups(r.state().scene)
    expect(meshesOf(g).filter((m) => m.visible)).toHaveLength(0)
    // 클릭·커서용 히트박스는 그대로 (보이지 않지만 레이캐스트 대상)
    expect(hitboxOf(g)).toBeDefined()
    await r.unmount()
  })

  it('라벨만 바뀌어 다시 렌더링되면 위치를 다시 계산하지 않고, 좌표가 바뀌면 다시 계산한다', async () => {
    const r = await renderR3F(<Pin {...FRONT} label="A" />)
    expect(getPositionFromLatLon).toHaveBeenCalledTimes(1)
    await r.rerender(<Pin {...FRONT} label="A2" />)
    await r.rerender(<Pin {...FRONT} label="A3" activityCount={1} />)
    expect(getPositionFromLatLon).toHaveBeenCalledTimes(1)

    await r.rerender(<Pin lat={0} lng={90} label="A3" />)
    expect(getPositionFromLatLon).toHaveBeenCalledTimes(2)
    expect(pinGroups(r.state().scene)[0].position.z).toBeCloseTo(-5.05)
    await r.unmount()
  })
})

describe('Pin 라벨 표시 (PERF-03)', () => {
  it('보임 여부가 그대로면 매 프레임 style을 쓰지 않고, 바뀔 때만 쓴다', async () => {
    const r = await renderR3F(<Pin {...FRONT} label="Seoul" />)
    await r.step()
    const label = document.body.querySelector<HTMLDivElement>('.select-none')!
    expect(label.style.visibility).toBe('visible')

    const writes: string[] = []
    const real = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(label.style), 'visibility')!
    Object.defineProperty(label.style, 'visibility', {
      configurable: true,
      get: () => real.get!.call(label.style),
      set: (v: string) => { writes.push(v); real.set!.call(label.style, v) },
    })

    await r.step(5)
    expect(writes).toEqual([])

    // 지구 반대편으로 돌아가면 한 번만 숨김
    r.state().camera.position.set(0, 0, -20)
    await r.step(5)
    expect(writes).toEqual(['hidden'])
    expect(label.style.opacity).toBe('0')

    r.state().camera.position.set(0, 0, 20)
    await r.step(3)
    expect(writes).toEqual(['hidden', 'visible'])
    expect(label.style.opacity).toBe('1')
    await r.unmount()
  })
})

describe('Pin 커서 (BUG-37)', () => {
  it('가리키던 핀이 사라지면 커서가 원래대로 돌아온다', async () => {
    const r = await renderR3F(<Pin {...FRONT} label="A" />)
    await r.step()
    hover(pinGroups(r.state().scene)[0], true)
    expect(document.body.style.cursor).toBe('pointer')

    await r.rerender(null)
    expect(document.body.style.cursor).toBe('auto')
    await r.unmount()
  })

  it('가리키지 않던 핀이 사라질 때는 다른 핀을 가리키는 커서를 건드리지 않는다', async () => {
    const r = await renderR3F(
      <>
        <Pin key="a" {...FRONT} label="A" />
        <Pin key="b" lat={10} lng={20} label="B" />
      </>,
    )
    await r.step()
    hover(pinGroups(r.state().scene)[0], true)

    await r.rerender(<Pin key="a" {...FRONT} label="A" />)
    expect(document.body.style.cursor).toBe('pointer')
    await r.unmount()
  })

  it('마우스가 나간 뒤 사라지면 커서를 다시 쓰지 않는다', async () => {
    const r = await renderR3F(<Pin {...FRONT} label="A" />)
    await r.step()
    const [g] = pinGroups(r.state().scene)
    hover(g, true)
    hover(g, false)
    document.body.style.cursor = 'grab' // 다른 곳(예: 지구본 드래그)이 바꾼 커서
    await r.rerender(null)
    expect(document.body.style.cursor).toBe('grab')
    await r.unmount()
  })
})

describe('Pin 지구 뒤편 핀 (같이 고친 것)', () => {
  // 지구본 메시에는 이벤트가 없어 레이캐스트가 지구를 뚫고 뒤편 핀 히트박스에 닿음
  it('라벨이 숨은 뒤편 핀은 가리켜도 커서가 바뀌지 않고 눌러도 선택되지 않는다', async () => {
    const onSelect = vi.fn()
    const r = await renderR3F(<Pin {...FRONT} label="A" onSelect={onSelect} />)
    r.state().camera.position.set(0, 0, -20)
    await r.step()
    const [g] = pinGroups(r.state().scene)
    hover(g, true)
    click(g)
    expect(document.body.style.cursor).toBe('auto')
    expect(onSelect).not.toHaveBeenCalled()

    // 앞으로 돌아오면 다시 반응
    r.state().camera.position.set(0, 0, 20)
    await r.step()
    hover(g, true)
    click(g)
    expect(document.body.style.cursor).toBe('pointer')
    expect(onSelect).toHaveBeenCalledTimes(1)
    await r.unmount()
  })

  it('가리킨 채로 지구 뒤로 돌아가면 커서가 원래대로 돌아오고, 그 뒤 나가도 다시 쓰지 않는다', async () => {
    const r = await renderR3F(<Pin {...FRONT} label="A" />)
    await r.step()
    const [g] = pinGroups(r.state().scene)
    hover(g, true)
    r.state().camera.position.set(0, 0, -20)
    await r.step()
    expect(document.body.style.cursor).toBe('auto')

    document.body.style.cursor = 'grab'
    hover(g, false)
    expect(document.body.style.cursor).toBe('grab')
    await r.unmount()
  })

  it('뒤편 핀에서 마우스가 나가도 앞쪽 핀이 바꾼 커서를 되돌리지 않는다', async () => {
    const r = await renderR3F(
      <>
        <Pin {...FRONT} label="앞" />
        <Pin lat={0} lng={90} label="뒤" />
      </>,
    )
    await r.step()
    const [front, back] = pinGroups(r.state().scene)
    hover(front, true)
    hover(back, true)
    hover(back, false)
    expect(document.body.style.cursor).toBe('pointer')
    await r.unmount()
  })
})

describe('Pin 동작 줄이기 (A11Y-04)', () => {
  // 활동 있는 정면 핀의 글로우 크기를 프레임마다 기록
  async function glowScales(reducedMotion: boolean) {
    const r = await renderR3F(<Pin {...FRONT} label="A" activityCount={4} reducedMotion={reducedMotion} />)
    const glow = meshesOf(pinGroups(r.state().scene)[0]).find((m) => m.visible)!
    const scales: number[] = []
    for (let i = 0; i < 5; i++) {
      await r.step()
      scales.push(glow.scale.x)
    }
    const opacity = (glow.material as THREE.MeshBasicMaterial).opacity
    const dot = document.querySelector('.blur-md')!
    await r.unmount()
    return { scales, opacity, dot }
  }

  it('기본은 글로우가 맥동한다 (프레임마다 크기가 바뀜)', async () => {
    const { scales, dot } = await glowScales(false)
    expect(new Set(scales).size).toBeGreaterThan(1)
    expect(dot).toHaveClass('motion-safe:animate-pulse')
  })

  it('동작 줄이기면 글로우가 맥동 없이 기본 크기·투명도로 멈춘다 (보이기는 함)', async () => {
    const { scales, opacity } = await glowScales(true)
    expect(new Set(scales).size).toBe(1)
    expect(scales[0]).toBeCloseTo(0.8 + 4 / 8) // 맥동 1배 × (0.8 + 활동량 비율)
    expect(opacity).toBeCloseTo(0.25)
  })
})

describe('Pin 라벨 크기는 캔버스 높이에 비례 (화면 크기와 상관없이 지구본 대비 크기 유지)', () => {
  // drei Html이 바깥 div transform에 쓰는 배율
  async function labelScale(size: { width: number; height: number }) {
    const r = await renderR3F(<Pin {...FRONT} label="A" />, { size })
    await r.step(2)
    const style = Array.from(document.body.querySelectorAll('div')).map((d) => d.getAttribute('style') ?? '').find((st) => st.includes('scale('))!
    await r.unmount()
    return Number(/scale\(([\d.]+)\)/.exec(style)![1])
  }

  it('기준 높이 720px에서는 예전 크기(distanceFactor 8) 그대로, 그 밖은 높이에 비례', () => {
    expect(labelDistanceFactor(720)).toBe(8)
    expect(labelDistanceFactor(792)).toBeCloseTo(8.8)
    expect(labelDistanceFactor(612)).toBeCloseTo(6.8)
  })

  it('엣지: 아주 낮은 화면은 0.75배, 높은 화면은 1.15배에서 멈춘다 (글자가 읽을 수 없게 작아지거나, 큰 모니터에서 라벨끼리 겹치지 않게)', () => {
    expect(labelDistanceFactor(300)).toBe(6)
    expect(labelDistanceFactor(1080)).toBeCloseTo(9.2)
    expect(labelDistanceFactor(4000)).toBeCloseTo(9.2)
  })

  it('실제 라벨: 같은 카메라 거리에서 높이 792 캔버스의 라벨은 720의 1.1배, 폭만 다른 화면은 같은 크기', async () => {
    const base = await labelScale({ width: 1280, height: 720 })
    expect(await labelScale({ width: 1408, height: 792 }) / base).toBeCloseTo(1.1)
    // 막혀야 함: 폭은 크기를 바꾸지 않는다 (지구본 크기는 높이로 정해짐)
    expect(await labelScale({ width: 375, height: 720 }) / base).toBeCloseTo(1)
  })
})
