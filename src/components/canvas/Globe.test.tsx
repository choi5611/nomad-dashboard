import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderR3F } from '@/test/r3f'
import { useStore, type City } from '@/store/useStore'
import Globe from './Globe'
import { hiddenByOverlap } from './math'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
const activity: Record<string, number> = {}
vi.mock('@/hooks/useCityActivity', () => ({ useCityActivity: () => activity }))
let visitedSpots = new Set<string>()
vi.mock('@/hooks/useVisitedSpots', () => ({ useVisitedSpots: () => visitedSpots }))
vi.mock('@react-three/drei', () => ({
  useTexture: Object.assign(() => [null, null, null], { preload: () => {} }),
}))

// 핀이 그려질 때마다 라벨을 기록 (= 핀 다시 렌더링 횟수)
const pinRenders: string[] = []
const pinReduced: (boolean | undefined)[] = []
const pinSmall: [string, boolean | undefined][] = []
// 이름표 상자의 화면 위치 (라벨별). 없으면 크기 0
const boxes: Record<string, { left: number; top: number; right: number; bottom: number }> = {}
vi.mock('./Pin', async () => {
  const { useEffect } = await import('react')
  function MockPin({ label, reducedMotion, small, pillRef }: { label: string; reducedMotion?: boolean; small?: boolean; pillRef?: (el: HTMLElement | null) => void }) {
    pinRenders.push(label)
    pinReduced.push(reducedMotion)
    pinSmall.push([label, small])
    // 진짜 Pin처럼 이름표 상자를 DOM에 그리고 ref를 붙임 (ref 함수가 바뀌면 React처럼 떼었다 다시 붙임)
    useEffect(() => {
      const el = document.createElement('div')
      el.dataset.label = label
      el.getBoundingClientRect = () => (boxes[label] ?? { left: 0, top: 0, right: 0, bottom: 0 }) as DOMRect
      document.body.append(el)
      pillRef?.(el)
      return () => {
        pillRef?.(null)
        el.remove()
      }
    }, [label, pillRef])
    return null
  }
  return { default: MockPin }
})

const city = (name: string, priority?: number): City => ({
  name, priority, lat: 0, lng: 0, timezone: 'Asia/Seoul', countryCode: 'KR', currencyCode: 'KRW',
})

beforeEach(() => {
  pinRenders.length = 0
  pinReduced.length = 0
  pinSmall.length = 0
  visitedSpots = new Set()
  useStore.setState({ cities: [city('Seoul', 1), city('Busan', 2), city('Spot', 3), city('NoPriority')] })
})

async function setup() {
  const r = await renderR3F(<Globe />)
  const zoomTo = async (d: number) => {
    r.state().camera.position.set(0, 0, d)
    await r.step(2)
  }
  return { ...r, zoomTo }
}

describe('Globe 거리별 핀 (7부 작은 것: 거리 15)', () => {
  it('시작 거리 20에서는 priority 2까지 도시 이름으로 보인다', async () => {
    const r = await setup()
    await r.step()
    expect(pinRenders).toEqual(['Seoul', 'Busan'])
    await r.unmount()
  })

  it('거리 15를 지나도(목록이 그대로) 핀을 다시 렌더링하지 않는다', async () => {
    const r = await setup()
    await r.step()
    pinRenders.length = 0
    await r.zoomTo(14)
    await r.zoomTo(8)
    await r.zoomTo(24)
    expect(pinRenders).toEqual([])
    await r.unmount()
  })

  it('거리 25를 넘으면 priority 1만 국가 이름으로, 다시 들어오면 원래대로', async () => {
    const r = await setup()
    await r.step()
    pinRenders.length = 0

    await r.zoomTo(25) // 경계값은 가까운 쪽
    expect(pinRenders).toEqual([])

    await r.zoomTo(25.01)
    expect(pinRenders).toEqual(['SOUTH KOREA'])

    pinRenders.length = 0
    await r.zoomTo(50) // 먼 쪽 안에서 움직임
    expect(pinRenders).toEqual([])

    await r.zoomTo(20)
    expect(pinRenders).toEqual(['Seoul', 'Busan'])
    await r.unmount()
  })
})

describe('Globe 사용자가 발견한 도시 (UX-21)', () => {
  it('방문 기록이 있는 발견 도시만 가까이서 작게, 멀리서는 안 보인다', async () => {
    visitedSpots = new Set(['Spot', 'Unknown'])
    const r = await setup()
    await r.step()
    expect(pinRenders).toEqual(['Seoul', 'Busan', 'Spot'])
    expect(Object.fromEntries(pinSmall)).toEqual({ Seoul: false, Busan: false, Spot: true })

    pinRenders.length = 0
    await r.zoomTo(30)
    expect(pinRenders).toEqual(['SOUTH KOREA'])
    await r.unmount()
  })

  it('방문 기록이 없으면 발견 도시도 priority 없는 도시도 안 보인다', async () => {
    visitedSpots = new Set(['Busan'])
    const r = await setup()
    await r.step()
    expect(pinRenders).toEqual(['Seoul', 'Busan'])
    await r.unmount()
  })
})

describe('Globe 동작 줄이기 (A11Y-04)', () => {
  it('받은 값을 모든 핀에 넘긴다 (기본은 꺼짐)', async () => {
    let r = await renderR3F(<Globe />)
    expect(pinReduced).toEqual([false, false])
    await r.unmount()

    pinReduced.length = 0
    r = await renderR3F(<Globe reducedMotion />)
    expect(pinReduced).toEqual([true, true])
    await r.unmount()
  })
})

describe('Globe 이름표 언어 (D-19)', () => {
  it('브라우저 언어의 도시 이름, 없으면 영어 이름', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['ko-KR'])
    useStore.setState({ cities: [{ ...city('Seoul', 1), names: { ko: '서울', en: 'Seoul' } }, city('Busan', 2)] })
    const r = await setup()
    await r.step()
    expect(pinRenders).toEqual(['서울', 'Busan'])
    await r.unmount()
    vi.restoreAllMocks()
  })

  it('회귀: 멀리서 보는 나라 이름도 브라우저 언어로 (영어 고정 아님)', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['ko-KR'])
    useStore.setState({ cities: [{ ...city('Seoul', 1), names: { ko: '서울' } }, city('Busan', 2)] })
    const r = await setup()
    await r.step()
    pinRenders.length = 0
    await r.zoomTo(30)
    expect(pinRenders).toEqual(['한국'])
    await r.unmount()
    vi.restoreAllMocks()
  })
})

describe('Globe 이름표 겹침 (멀리서 가까운 나라끼리 겹치던 것)', () => {
  const pill = (label: string) => document.querySelector<HTMLElement>(`[data-label="${label}"]`)!
  const opacity = (...labels: string[]) => labels.map((l) => pill(l).style.opacity)
  const box = (left: number, top = 0) => ({ left, top, right: left + 60, bottom: top + 16 })
  beforeEach(() => {
    for (const k of Object.keys(boxes)) delete boxes[k]
    for (const k of Object.keys(activity)) delete activity[k]
  })

  it('판정: 1px라도 겹치면 숨김, 맞닿기만 하면 아님, 크기 0 상자는 빼고, 숨긴 상자는 다른 상자를 숨기지 않음', () => {
    const b = (l: number, t = 0) => ({ left: l, top: t, right: l + 10, bottom: t + 10 })
    expect([...hiddenByOverlap([b(0), b(9)])]).toEqual([1])
    expect([...hiddenByOverlap([b(0), b(10)])]).toEqual([]) // 옆으로 맞닿음
    expect([...hiddenByOverlap([b(0), b(0, 10)])]).toEqual([]) // 위아래 맞닿음
    expect([...hiddenByOverlap([b(0), b(9, 9)])]).toEqual([1]) // 모서리 1px
    expect([...hiddenByOverlap([{ left: 0, top: 0, right: 0, bottom: 0 }, b(0)])]).toEqual([])
    expect([...hiddenByOverlap([b(0), b(9), b(18)])]).toEqual([1])
    expect([...hiddenByOverlap([])]).toEqual([])
  })

  it('겹치면 priority가 높은 이름표만 남고(목록 순서와 상관없이), 떨어지면 다시 보인다', async () => {
    useStore.setState({ cities: [city('Busan', 2), city('Seoul', 1), city('Daegu', 2)] })
    Object.assign(boxes, { Busan: box(40), Seoul: box(0), Daegu: box(300) })
    const r = await renderR3F(<Globe />)
    // 새 이름표는 숨긴 채로 시작해 겹침 계산 뒤 서서히 보임
    expect(opacity('Seoul', 'Busan', 'Daegu')).toEqual(['0', '0', '0'])
    await r.step(12)
    expect(opacity('Seoul', 'Busan', 'Daegu')).toEqual(['1', '0', '1'])

    boxes.Busan = box(150)
    await r.step(12)
    expect(opacity('Busan')).toEqual(['1'])
    await r.unmount()
  })

  it('priority가 같으면 활동이 많은 도시가 남는다', async () => {
    useStore.setState({ cities: [city('Busan', 2), city('Daegu', 2)] })
    Object.assign(boxes, { Busan: box(0), Daegu: box(30, 8) })
    activity.daegu = 3
    const r = await renderR3F(<Globe />)
    await r.step(12)
    expect(opacity('Busan', 'Daegu')).toEqual(['0', '1'])
    await r.unmount()
  })

  it('회귀: Globe가 다시 렌더링돼도 보이던 이름표를 다시 숨기지 않는다 (도시마다 같은 ref 함수 → 깜빡이지 않음)', async () => {
    useStore.setState({ cities: [city('Seoul', 1)] })
    boxes.Seoul = box(0)
    const r = await renderR3F(<Globe />)
    await r.step(12)
    expect(opacity('Seoul')).toEqual(['1'])
    await r.rerender(<Globe reducedMotion />)
    expect(opacity('Seoul')).toEqual(['1'])
    await r.unmount()
  })
})

