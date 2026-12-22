import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, act } from '@testing-library/react'
import type { CanvasProps } from '@react-three/fiber'
import { renderR3F } from '@/test/r3f'
import { useStore } from '@/store/useStore'
import Scene from './Scene'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('./Globe', () => ({ default: () => null }))

let mobile = false
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => mobile }))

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

beforeEach(() => {
  mobile = false
  hidden = false
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
  useStore.setState({ isSidebarOpen: false, isChatOpen: false, isSettingsOpen: false, isLoginModalOpen: false })
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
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

  it('언마운트 뒤에는 visibilitychange를 듣지 않는다', async () => {
    const remove = vi.spyOn(document, 'removeEventListener')
    const { unmount } = render(<Scene />)
    unmount()
    expect(remove).toHaveBeenCalledWith('visibilitychange', expect.any(Function))
  })
})
