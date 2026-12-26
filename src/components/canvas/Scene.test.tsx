import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, act } from '@testing-library/react'
import type { CanvasProps } from '@react-three/fiber'
import { renderR3F } from '@/test/r3f'
import { useStore } from '@/store/useStore'
import { CameraControlsImpl } from '@react-three/drei'
import Dialog from '@/components/ui/Dialog'
import Scene, { SceneContent } from './Scene'
import { cityCameraDistance } from './math'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
// 지구본이 받은 '동작 줄이기' 값
let globeReduced: boolean | undefined
vi.mock('./Globe', () => ({
  default: ({ reducedMotion }: { reducedMotion?: boolean }) => {
    globeReduced = reducedMotion
    return null
  },
}))

let mobile = false
let reduced = false
vi.mock('@/hooks/useMediaQuery', () => ({
  useMediaQuery: (q: string) => (q.includes('prefers-reduced-motion') ? reduced : mobile),
}))

// Canvas가 받은 마지막 props
let canvas: CanvasProps
const frameloop = () => canvas.frameloop ?? 'always' // R3F 기본값
vi.mock('@react-three/fiber', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@react-three/fiber')>()),
  Canvas: (props: CanvasProps) => {
    canvas = props
    return null
  },
}))

let hidden = false
const setHidden = (v: boolean) => act(() => {
  hidden = v
  document.dispatchEvent(new Event('visibilitychange'))
})
const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })
const set = (s: Partial<ReturnType<typeof useStore.getState>>) => act(() => { useStore.setState(s) })

// jsdom에는 WebGL이 없음 → 있는 것처럼 (없을 때는 아래 UX-20에서 따로)
let webgl2: object | null = {}
const loseContext = vi.fn()

beforeEach(() => {
  webgl2 = { getExtension: (name: string) => (name === 'WEBGL_lose_context' ? { loseContext } : null) }
  loseContext.mockClear()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((type: string) => (type === 'webgl2' ? webgl2 : null)) as never)
  mobile = false
  reduced = false
  hidden = false
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
  useStore.setState({ isSidebarOpen: false, isChatOpen: false, isSettingsOpen: false, isLoginModalOpen: false })
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('Scene WebGL2가 없는 기기 (UX-20)', () => {
  it('WebGL2가 없으면 그릴 때 던져 App의 ErrorBoundary가 안내를 보이게 한다 (캔버스는 만들지 않음)', () => {
    webgl2 = null
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    canvas = undefined as unknown as CanvasProps
    expect(() => render(<Scene />)).toThrow('WebGL2 unavailable')
    expect(canvas).toBeUndefined()
    consoleError.mockRestore()
  })

  it('있으면 그대로 그리고, 확인용 컨텍스트는 바로 놓는다', () => {
    render(<Scene />)
    expect(canvas).toBeDefined()
    expect(loseContext).toHaveBeenCalledTimes(1)
  })
})

describe('Scene 해상도 상한 (PERF-01)', () => {
  // R3F가 [최소, 최대]를 기기 DPR에 맞춰 자르는 실제 결과
  const effectiveDpr = async (deviceDpr: number) => {
    vi.useRealTimers()
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: deviceDpr })
    const r = await renderR3F(null, { dpr: canvas.dpr as [number, number] | undefined })
    const dpr = r.state().viewport.dpr
    await r.unmount()
    return dpr
  }

  it('휴대폰은 1.5까지: DPR 3 기기는 1.5, 상한보다 낮은 기기(1.25)는 그대로, 1 미만은 1', async () => {
    mobile = true
    render(<Scene />)
    expect(await effectiveDpr(3)).toBe(1.5)
    expect(await effectiveDpr(1.25)).toBe(1.25)
    expect(await effectiveDpr(0.75)).toBe(1)
  })

  it('데스크톱은 2까지 (R3F 기본값과 같음)', async () => {
    render(<Scene />)
    expect(await effectiveDpr(3)).toBe(2)
    expect(await effectiveDpr(2)).toBe(2)
  })
})

describe('Scene 가려지면 그리기 멈춤 (PERF-02)', () => {
  it('처음에는 계속 그린다', () => {
    render(<Scene />)
    expect(frameloop()).toBe('always')
  })

  it('휴대폰에서 피드가 덮으면 1초 뒤 멈추고, 닫으면 바로 다시 그린다', async () => {
    mobile = true
    render(<Scene />)
    await set({ isSidebarOpen: true })
    await wait(999)
    expect(frameloop()).toBe('always') // 패널이 밀려 들어오는 동안은 그대로
    await wait(1)
    expect(frameloop()).toBe('never')

    await set({ isSidebarOpen: false })
    expect(frameloop()).toBe('always')
  })

  it('휴대폰 채팅도 같고, 피드 → 설정으로 바로 바꿔도 멈춘 채로 있다', async () => {
    mobile = true
    render(<Scene />)
    await set({ isChatOpen: true })
    await wait(1000)
    expect(frameloop()).toBe('never')
    await set({ isChatOpen: false, isSettingsOpen: true })
    expect(frameloop()).toBe('never')
  })

  it('1초 안에 닫았다 다시 열면 처음부터 1초를 다시 센다', async () => {
    mobile = true
    render(<Scene />)
    await set({ isSidebarOpen: true })
    await wait(800)
    await set({ isSidebarOpen: false })
    await set({ isSidebarOpen: true })
    await wait(800)
    expect(frameloop()).toBe('always')
    await wait(200)
    expect(frameloop()).toBe('never')
  })

  it('데스크톱 피드·채팅은 옆에 붙어 지구본이 보이므로 멈추지 않는다', async () => {
    render(<Scene />)
    await set({ isSidebarOpen: true, isChatOpen: true })
    await wait(5000)
    expect(frameloop()).toBe('always')
  })

  it('데스크톱에서도 로그인·설정(화면 전체 흐린 배경)은 1초 뒤 멈춘다', async () => {
    render(<Scene />)
    await set({ isLoginModalOpen: true })
    await wait(1000)
    expect(frameloop()).toBe('never')
    await set({ isLoginModalOpen: false, isSettingsOpen: true })
    expect(frameloop()).toBe('never')
    await set({ isSettingsOpen: false })
    expect(frameloop()).toBe('always')
  })

  it('탭이 숨겨지면 바로 멈추고, 돌아오면 다시 그린다', async () => {
    render(<Scene />)
    await setHidden(true)
    expect(frameloop()).toBe('never')
    await setHidden(false)
    expect(frameloop()).toBe('always')
  })

  it('숨긴 탭에서 패널을 닫아도 탭이 보일 때까지는 멈춘 채로 있다', async () => {
    mobile = true
    render(<Scene />)
    await set({ isSidebarOpen: true })
    await wait(1000)
    await setHidden(true)
    await set({ isSidebarOpen: false })
    expect(frameloop()).toBe('never')
    await setHidden(false)
    expect(frameloop()).toBe('always')
  })

  // 피드 안 프로필·사진 보기·방 만들기 창 (N23): 열고 닫기는 부모가 그리기 여부로 정한다
  function WithDialog({ open, seeThrough = false }: { open: boolean; seeThrough?: boolean }) {
    return (
      <>
        <Scene />
        {open && <Dialog onClose={() => {}} aria-label="창" seeThrough={seeThrough}>내용</Dialog>}
      </>
    )
  }

  it('데스크톱에서 창(Dialog)이 흐린 배경으로 덮으면 1초 뒤 멈추고, 닫으면 바로 다시 그린다 (N23)', async () => {
    const { rerender } = render(<WithDialog open={false} />)
    rerender(<WithDialog open />)
    await wait(999)
    expect(frameloop()).toBe('always')
    await wait(1)
    expect(frameloop()).toBe('never')

    rerender(<WithDialog open={false} />)
    expect(frameloop()).toBe('always')
  })

  it('막혀야 함: 뒤가 보이는 창(투명 배경 알림 드롭다운)은 열려 있어도 멈추지 않는다 (N23)', async () => {
    render(<WithDialog open seeThrough />)
    await wait(5000)
    expect(frameloop()).toBe('always')
  })

  it('엣지: 창 위에 창을 열었다 위 창만 닫으면 멈춘 채로, 둘 다 닫으면 다시 그린다 (N23)', async () => {
    function Stacked({ lower, upper }: { lower: boolean; upper: boolean }) {
      return (
        <>
          <Scene />
          {lower && <Dialog onClose={() => {}} aria-label="아래">아래</Dialog>}
          {upper && <Dialog onClose={() => {}} aria-label="위">위</Dialog>}
        </>
      )
    }
    const { rerender } = render(<Stacked lower upper />)
    await wait(1000)
    rerender(<Stacked lower upper={false} />)
    expect(frameloop()).toBe('never')
    rerender(<Stacked lower={false} upper={false} />)
    expect(frameloop()).toBe('always')
    expect(useStore.getState().coveringDialogs).toBe(0)
  })

  it('언마운트 뒤에는 visibilitychange를 듣지 않는다', async () => {
    const remove = vi.spyOn(document, 'removeEventListener')
    const { unmount } = render(<Scene />)
    unmount()
    expect(remove).toHaveBeenCalledWith('visibilitychange', expect.any(Function))
  })
})

describe('Scene 동작 줄이기 (A11Y-04)', () => {
  const seoul = { name: 'Seoul', lat: 37.5, lng: 127, timezone: 'Asia/Seoul', countryCode: 'KR', currencyCode: 'KRW' }

  async function renderContent() {
    vi.useRealTimers()
    const r = await renderR3F(<SceneContent />)
    await r.step(2)
    return r
  }

  it('기본은 자동 회전으로 카메라가 돈다', async () => {
    useStore.setState({ selectedCity: null, isAutoRotating: true })
    const r = await renderContent()
    const before = r.state().camera.position.clone()
    await r.step(60)
    expect(r.state().camera.position.distanceTo(before)).toBeGreaterThan(0.01)
    await r.unmount()
  })

  it('막혀야 함: 동작 줄이기면 자동 회전하지 않는다', async () => {
    reduced = true
    useStore.setState({ selectedCity: null, isAutoRotating: true })
    const r = await renderContent()
    const before = r.state().camera.position.clone()
    await r.step(60)
    expect(r.state().camera.position.distanceTo(before)).toBeLessThan(1e-6)
    await r.unmount()
  })

  // R3F 테스트 프레임은 delta가 커서 전환이 한 프레임에 끝나므로, 전환 여부는 setLookAt의 마지막 인자로 확인
  it('도시를 고르면 기본은 부드럽게 날아가고, 동작 줄이기면 바로 그 자리로 옮긴다', async () => {
    const setLookAt = vi.spyOn(CameraControlsImpl.prototype, 'setLookAt')
    for (const r of [false, true]) {
      reduced = r
      useStore.setState({ selectedCity: null })
      const view = await renderContent()
      setLookAt.mockClear()
      await act(async () => useStore.setState({ selectedCity: seoul }))
      expect(setLookAt).toHaveBeenCalledTimes(1)
      expect(setLookAt.mock.calls[0][6]).toBe(!r)
      await view.unmount()
    }
    setLookAt.mockRestore()
  })

  it('지구본(핀 맥동)에도 같은 값을 넘긴다', async () => {
    reduced = true
    const r = await renderContent()
    expect(globeReduced).toBe(true)
    await r.unmount()
  })
})

describe('Scene 세로로 긴 화면의 도시 카메라 거리 (지구본 양옆이 잘리지 않게)', () => {
  const almaty = { name: 'Almaty', lat: 43.2, lng: 76.9, timezone: 'Asia/Almaty', countryCode: 'KZ', currencyCode: 'KZT' }
  // 화면에 그려지는 지구본 지름(px): 높이/tan(fov/2) · R/√(d²−R²)
  const globePx = (h: number, d: number) => (h / Math.tan(Math.PI / 8)) * (5 / Math.sqrt(d * d - 25))

  it('가로 화면·태블릿은 예전 거리 12 그대로', () => {
    expect(cityCameraDistance(1280 / 720)).toBe(12)
    expect(cityCameraDistance(1920 / 1080)).toBe(12)
    expect(cityCameraDistance(768 / 1024)).toBe(12)
  })

  it('휴대폰은 뒤로 빼서 지구본 지름이 화면 폭의 1.5배 (예전 거리 12면 2배 가까이)', () => {
    for (const [w, h] of [[375, 667], [390, 844], [320, 568]]) {
      const d = cityCameraDistance(w / h)
      expect(d).toBeGreaterThan(12)
      expect(globePx(h, d) / w).toBeCloseTo(1.5)
      expect(globePx(h, 12) / w).toBeGreaterThan(1.9)
    }
  })

  async function selectOn(size: { width: number; height: number }) {
    vi.useRealTimers()
    useStore.setState({ selectedCity: null })
    const setLookAt = vi.spyOn(CameraControlsImpl.prototype, 'setLookAt')
    const r = await renderR3F(<SceneContent />, { size })
    await r.step(2)
    setLookAt.mockClear()
    await act(async () => useStore.setState({ selectedCity: almaty }))
    const [x, y, z] = setLookAt.mock.calls[0] as number[]
    return { r, setLookAt, distance: Math.hypot(x, y, z) }
  }

  it('실제 카메라: 휴대폰 캔버스에서 도시를 고르면 그 거리로, 데스크톱은 12로 간다', async () => {
    const phone = await selectOn({ width: 375, height: 667 })
    expect(phone.distance).toBeCloseTo(cityCameraDistance(375 / 667))
    expect(phone.distance).toBeGreaterThan(14) // 375×667이면 약 15.2 (예전엔 12)
    await phone.r.unmount()
    phone.setLookAt.mockRestore()
    const desk = await selectOn({ width: 1280, height: 720 })
    expect(desk.distance).toBeCloseTo(12)
    await desk.r.unmount()
    desk.setLookAt.mockRestore()
  })

  it('막혀야 함: 고른 뒤 캔버스 크기만 바뀌면(휴대폰 주소창 접힘) 카메라가 다시 날아가지 않는다', async () => {
    const { r, setLookAt } = await selectOn({ width: 375, height: 667 })
    setLookAt.mockClear()
    await act(async () => r.state().setSize(375, 720))
    await r.step(2)
    expect(setLookAt).not.toHaveBeenCalled()
    await r.unmount()
    setLookAt.mockRestore()
  })
})
