import { renderHook, act } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { User } from '@supabase/supabase-js'
import { toast } from 'sonner'
import { useAvatarCrop } from './useAvatarCrop'

const h = vi.hoisted(() => ({
  uploads: [] as { path: string; contentType?: string }[],
  removed: [] as string[][],
  updateError: null as null | { message: string },
  // 사파리처럼 webp 대신 PNG가 나오는 경우
  cropped: new Blob(['x'], { type: 'image/png' }),
}))

vi.mock('@/lib/supabase', () => ({
  supabase: {
    storage: {
      from: () => ({
        upload: async (path: string, _b: Blob, opts?: { contentType?: string }) => {
          h.uploads.push({ path, contentType: opts?.contentType })
          return { data: { path }, error: null }
        },
        remove: async (paths: string[]) => {
          h.removed.push(paths)
          return { data: [], error: null }
        },
        getPublicUrl: (path: string) => ({ data: { publicUrl: `https://proj.supabase.co/storage/v1/object/public/avatars/${path}` } }),
      }),
    },
    from: () => ({ update: () => ({ eq: async () => ({ error: h.updateError }) }) }),
  },
}))
const crop = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => h.cropped))
vi.mock('@/utils/cropImage', () => ({ getCroppedImg: crop }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const me = { id: 'me' } as User
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>

/** 파일 input change 이벤트 흉내 (value는 브라우저처럼 경로 문자열) */
function pick(file: File) {
  const target = { files: [file], value: `C:\\fakepath\\${file.name}` }
  return { event: { target } as unknown as React.ChangeEvent<HTMLInputElement>, target }
}

describe('useAvatarCrop', () => {
  let seq = 0
  beforeEach(() => {
    h.uploads = []
    h.removed = []
    h.updateError = null
    seq = 0
    URL.createObjectURL = vi.fn(() => `blob:crop-${seq++}`)
    URL.revokeObjectURL = vi.fn()
    vi.mocked(toast.error).mockClear()
    crop.mockClear()
  })

  it('고른 뒤 input을 비워 크롭을 취소하고 같은 사진을 다시 골라도 열림', () => {
    const { result } = renderHook(() => useAvatarCrop(me, vi.fn()), { wrapper })
    const { event, target } = pick(new File(['x'], 'me.jpg', { type: 'image/jpeg' }))
    act(() => result.current.handleFileChange(event))
    expect(result.current.imageSrc).toBe('blob:crop-0')
    expect(target.value).toBe('')
  })

  it('사진이 아니면 크롭 창을 열지 않음', () => {
    const { result } = renderHook(() => useAvatarCrop(me, vi.fn()), { wrapper })
    act(() => result.current.handleFileChange(pick(new File(['x'], 'a.pdf', { type: 'application/pdf' })).event))
    expect(result.current.imageSrc).toBeNull()
    expect(toast.error).toHaveBeenCalled()
  })

  it('크롭 주소는 취소·다시 고름·화면 닫힘 때 해제', () => {
    const { result, unmount } = renderHook(() => useAvatarCrop(me, vi.fn()), { wrapper })
    act(() => result.current.handleFileChange(pick(new File(['x'], 'a.jpg', { type: 'image/jpeg' })).event))
    act(() => result.current.setImageSrc(null)) // 취소
    expect(URL.revokeObjectURL).toHaveBeenLastCalledWith('blob:crop-0')
    act(() => result.current.handleFileChange(pick(new File(['x'], 'b.jpg', { type: 'image/jpeg' })).event))
    act(() => result.current.handleFileChange(pick(new File(['x'], 'c.jpg', { type: 'image/jpeg' })).event))
    expect(URL.revokeObjectURL).toHaveBeenLastCalledWith('blob:crop-1')
    unmount()
    expect(URL.revokeObjectURL).toHaveBeenLastCalledWith('blob:crop-2')
  })

  async function cropAndApply(result: { current: ReturnType<typeof useAvatarCrop> }) {
    act(() => result.current.handleFileChange(pick(new File(['x'], 'a.jpg', { type: 'image/jpeg' })).event))
    act(() => result.current.onCropComplete({ x: 0, y: 0, width: 100, height: 100 }, { x: 0, y: 0, width: 10, height: 10 }))
    await act(() => result.current.handleAvatarUpload())
  }

  it('잘린 그림이 PNG면 .png·image/png로 올림 (예전엔 .webp·image/webp로 붙임)', async () => {
    const fetchProfile = vi.fn(async () => {})
    const { result } = renderHook(() => useAvatarCrop(me, fetchProfile), { wrapper })
    await cropAndApply(result)
    expect(h.uploads).toHaveLength(1)
    expect(h.uploads[0].path).toMatch(/^me\/[0-9a-f-]+\.png$/)
    expect(h.uploads[0].contentType).toBe('image/png')
    expect(fetchProfile).toHaveBeenCalled()
    expect(h.removed).toEqual([])
  })

  it('자를 때 마지막에 고른 파일 형식을 넘김 (사파리에서 JPEG 사진은 JPEG로 저장하려고)', async () => {
    const { result } = renderHook(() => useAvatarCrop(me, vi.fn(async () => {})), { wrapper })
    act(() => result.current.handleFileChange(pick(new File(['x'], 'a.png', { type: 'image/png' })).event))
    await cropAndApply(result) // a.jpg를 다시 고름
    expect(crop).toHaveBeenLastCalledWith('blob:crop-1', { x: 0, y: 0, width: 10, height: 10 }, 'image/jpeg')
  })

  it('프로필 저장이 실패하면 방금 올린 파일을 지움', async () => {
    h.updateError = { message: 'profiles_avatar_url_allowed' }
    const { result } = renderHook(() => useAvatarCrop(me, vi.fn()), { wrapper })
    await cropAndApply(result)
    expect(h.removed).toEqual([[h.uploads[0].path]])
    expect(toast.error).toHaveBeenCalled()
  })

  it('프로필 저장 뒤 새로고침이 실패해도 이미 프로필이 가리키는 파일은 지우지 않음', async () => {
    const { result } = renderHook(() => useAvatarCrop(me, vi.fn(async () => { throw new Error('fetch') })), { wrapper })
    await cropAndApply(result)
    expect(h.removed).toEqual([])
  })
})
