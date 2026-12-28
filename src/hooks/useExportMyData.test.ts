import { renderHook, act } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { toast } from 'sonner'
import { useExportMyData } from './useExportMyData'

const h = vi.hoisted(() => ({
  result: { data: null as unknown, error: null as null | { message: string } },
  calls: [] as string[],
}))

vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: async (fn: string) => {
      h.calls.push(fn)
      return h.result
    },
  },
}))
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))

describe('useExportMyData', () => {
  let blobs: Blob[]
  let clicked: HTMLAnchorElement[]

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] })
    vi.setSystemTime(new Date('2026-12-27T10:00:00Z'))
    h.calls = []
    blobs = []
    clicked = []
    vi.mocked(toast.error).mockClear()
    URL.createObjectURL = vi.fn((b: Blob) => {
      blobs.push(b)
      return 'blob:export'
    })
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(this)
    })
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('서버가 준 데이터를 날짜 붙은 JSON 파일로 받고, 잠시 뒤 주소를 해제', async () => {
    h.result = { data: { posts: [{ content: '글' }] }, error: null }
    const { result } = renderHook(() => useExportMyData())
    await act(() => result.current.exportMyData())

    expect(h.calls).toEqual(['export_my_data'])
    expect(clicked).toHaveLength(1)
    expect(clicked[0].download).toBe('nomad-dashboard-my-data-2026-12-27.json')
    expect(clicked[0].href).toBe('blob:export')
    expect(blobs[0].type).toBe('application/json')
    expect(URL.revokeObjectURL).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1000)
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:export')
    expect(result.current.exporting).toBe(false)
    expect(toast.error).not.toHaveBeenCalled()
    // jsdom Blob엔 text()가 없어 FileReader로 (진짜 타이머 필요)
    vi.useRealTimers()
    const text = await new Promise<string>((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result as string)
      reader.readAsText(blobs[0])
    })
    expect(JSON.parse(text)).toEqual({ posts: [{ content: '글' }] })
  })

  it('실패하면 파일 없이 이유를 알림', async () => {
    h.result = { data: null, error: { message: 'login required' } }
    const { result } = renderHook(() => useExportMyData())
    await act(() => result.current.exportMyData())

    expect(clicked).toHaveLength(0)
    expect(URL.createObjectURL).not.toHaveBeenCalled()
    expect(toast.error).toHaveBeenCalledTimes(1)
    expect(result.current.exporting).toBe(false)
  })

  it('받는 동안 exporting이 참', async () => {
    let release!: () => void
    h.result = { data: {}, error: null }
    const { result } = renderHook(() => useExportMyData())
    const gate = new Promise<void>((r) => (release = r))
    const rpcResult = h.result
    // 서버 응답을 붙잡아 두기
    h.result = gate.then(() => rpcResult) as unknown as typeof h.result
    let done!: Promise<void>
    act(() => {
      done = result.current.exportMyData()
    })
    expect(result.current.exporting).toBe(true)
    release()
    await act(() => done)
    expect(result.current.exporting).toBe(false)
  })
})
