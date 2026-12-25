import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderR3F } from '@/test/r3f'
import { useStore, type City } from '@/store/useStore'
import Globe from './Globe'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/hooks/useCityActivity', () => ({ useCityActivity: () => ({}) }))
vi.mock('@react-three/drei', () => ({
  useTexture: Object.assign(() => [null, null, null], { preload: () => {} }),
}))

// 핀이 그려질 때마다 라벨을 기록 (= 핀 다시 렌더링 횟수)
const pinRenders: string[] = []
const pinReduced: (boolean | undefined)[] = []
vi.mock('./Pin', () => ({
  default: ({ label, reducedMotion }: { label: string; reducedMotion?: boolean }) => {
    pinRenders.push(label)
    pinReduced.push(reducedMotion)
    return null
  },
}))

const city = (name: string, priority?: number): City => ({
  name, priority, lat: 0, lng: 0, timezone: 'Asia/Seoul', countryCode: 'KR', currencyCode: 'KRW',
})

beforeEach(() => {
  pinRenders.length = 0
  pinReduced.length = 0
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
