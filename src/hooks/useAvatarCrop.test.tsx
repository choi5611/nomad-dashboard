import { renderHook, act } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { User } from '@supabase/supabase-js'
import { toast } from 'sonner'
import { useAuth } from '@/store/useAuth'
import type { Profile } from '@/types/profile'
import { useAvatarCrop } from './useAvatarCrop'

const h = vi.hoisted(() => ({
  uploads: [] as { path: string; contentType?: string }[],
  removed: [] as string[][],
  removedFrom: [] as string[],
  removeResult: null as null | { data: null; error: { message: string } },
  removeThrows: false,
  calls: [] as string[],
  // 버킷 → 내 폴더의 파일 (저장 공간 한도 계산용)
  listed: {} as Record<string, { id: string; name: string; metadata: { size: number } }[]>,
  updateError: null as null | { message: string },
  uploadError: null as null | { message: string },
  suspended: false,
  // 사파리처럼 webp 대신 PNG가 나오는 경우
  cropped: new Blob(['x'], { type: 'image/png' }),
}))

vi.mock('@/lib/supabase', () => ({
  supabase: {
    storage: {
      from: (bucket: string) => ({
        list: async () => ({ data: h.listed[bucket] ?? [], error: null }),
        upload: async (path: string, _b: Blob, opts?: { contentType?: string }) => {
          h.calls.push('upload')
          h.uploads.push({ path, contentType: opts?.contentType })
          return h.uploadError ? { data: null, error: h.uploadError } : { data: { path }, error: null }
        },
        remove: async (paths: string[]) => {
          h.calls.push('remove')
          h.removed.push(paths)
          h.removedFrom.push(bucket)
          if (h.removeThrows) throw new TypeError('Failed to fetch')
          return h.removeResult ?? { data: [], error: null }
        },
        getPublicUrl: (path: string) => ({ data: { publicUrl: `https://proj.supabase.co/storage/v1/object/public/avatars/${path}` } }),
      }),
    },
    rpc: async () => ({ data: h.suspended ? [{ reason: 'spam', ends_at: null }] : [], error: null }),
    from: () => ({
      update: () => ({
        eq: async () => {
          h.calls.push('update profile')
          return { error: h.updateError }
        },
      }),
    }),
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
    h.removedFrom = []
    h.removeResult = null
    h.removeThrows = false
    h.calls = []
    h.listed = {}
    h.updateError = null
    h.uploadError = null
    h.suspended = false
    useAuth.setState({ profile: null })
    vi.stubEnv('VITE_SUPABASE_URL', 'https://proj.supabase.co')
    seq = 0
    URL.createObjectURL = vi.fn(() => `blob:crop-${seq++}`)
    URL.revokeObjectURL = vi.fn()
    vi.mocked(toast.error).mockClear()
    crop.mockClear()
  })
  afterEach(() => vi.unstubAllEnvs())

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

  it('정지돼 올리기가 막히면(RLS) 정지 안내, 프로필은 안 바꾸고 지울 파일도 없음', async () => {
    h.uploadError = { message: 'new row violates row-level security policy' }
    h.suspended = true
    const { result } = renderHook(() => useAvatarCrop(me, vi.fn()), { wrapper })
    await cropAndApply(result)
    expect(toast.error).toHaveBeenCalledWith('계정이 이용 정지돼 지금은 할 수 없어요. 기간은 내 정보에서 볼 수 있어요')
    expect(h.calls).toEqual(['upload'])
    expect(h.removed).toEqual([])
  })

  it('막혀야 함: RLS여도 정지가 아니면(로그인이 끊긴 경우 등) 정지 안내를 보이지 않음', async () => {
    h.uploadError = new Error('new row violates row-level security policy')
    const { result } = renderHook(() => useAvatarCrop(me, vi.fn()), { wrapper })
    await cropAndApply(result)
    expect(toast.error).toHaveBeenCalledWith('사진을 올리지 못했어요: new row violates row-level security policy')
  })

  it('그 밖의 올리기 실패는 원래 이유 그대로', async () => {
    h.uploadError = new Error('The object exceeded the maximum allowed size') // supabase-js StorageApiError는 Error
    const { result } = renderHook(() => useAvatarCrop(me, vi.fn()), { wrapper })
    await cropAndApply(result)
    expect(toast.error).toHaveBeenCalledWith('사진을 올리지 못했어요: The object exceeded the maximum allowed size')
  })

  it('프로필 저장 뒤 새로고침이 실패해도 이미 프로필이 가리키는 파일은 지우지 않음', async () => {
    const { result } = renderHook(() => useAvatarCrop(me, vi.fn(async () => { throw new Error('fetch') })), { wrapper })
    await cropAndApply(result)
    expect(h.removed).toEqual([])
  })

  describe('예전 사진 정리 (D-30)', () => {
    const STORAGE = 'https://proj.supabase.co/storage/v1/object/public'
    const withAvatar = (avatar_url: string | null) => useAuth.setState({ profile: { avatar_url } as Profile })

    it('되어야 함: 새 사진으로 프로필을 바꾼 뒤에 avatars의 내 예전 파일을 지움', async () => {
      withAvatar(`${STORAGE}/avatars/me/old.webp`)
      const { result } = renderHook(() => useAvatarCrop(me, vi.fn(async () => {})), { wrapper })
      await cropAndApply(result)
      expect(h.calls).toEqual(['upload', 'update profile', 'remove'])
      expect(h.removed).toEqual([['me/old.webp']])
      expect(h.removedFrom).toEqual(['avatars'])
      expect(toast.success).toHaveBeenCalled()
    })

    it.each([
      ['가입 기본 그림(dicebear)', 'https://api.dicebear.com/7.x/avataaars/svg?seed=me'],
      ['Google 프로필 사진', 'https://lh3.googleusercontent.com/a/x=s96-c'],
      ['GitHub 프로필 사진', 'https://avatars.githubusercontent.com/u/1?v=4'],
      ['다른 사람 폴더', `${STORAGE}/avatars/other/old.webp`],
      ['다른 서버의 같은 경로', 'https://tracker.example/storage/v1/object/public/avatars/me/old.webp'],
      ['다른 버킷', `${STORAGE}/post-images/me/old.webp`],
      ['사진 없음', null],
    ])('지우지 않음: 예전 사진이 %s', async (_, url) => {
      withAvatar(url)
      const { result } = renderHook(() => useAvatarCrop(me, vi.fn(async () => {})), { wrapper })
      await cropAndApply(result)
      expect(h.removed).toEqual([])
      expect(toast.success).toHaveBeenCalled()
    })

    it('엣지: 예전 주소가 새 주소와 같으면 지우지 않음', async () => {
      const uuid = vi.spyOn(crypto, 'randomUUID').mockReturnValue('00000000-0000-4000-8000-000000000000')
      withAvatar(`${STORAGE}/avatars/me/00000000-0000-4000-8000-000000000000.png`)
      const { result } = renderHook(() => useAvatarCrop(me, vi.fn(async () => {})), { wrapper })
      await cropAndApply(result)
      expect(h.removed).toEqual([])
      uuid.mockRestore()
    })

    it('막혀야 함: 프로필 저장이 실패하면 예전 파일은 그대로 (방금 올린 새 파일만 지움)', async () => {
      withAvatar(`${STORAGE}/avatars/me/old.webp`)
      h.updateError = { message: 'profiles_avatar_url_allowed' }
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const { result } = renderHook(() => useAvatarCrop(me, vi.fn()), { wrapper })
      await cropAndApply(result)
      expect(h.removed).toEqual([[h.uploads[0].path]])
      expect(h.removed.flat()).not.toContain('me/old.webp')
      vi.mocked(console.error).mockRestore()
    })

    it.each([
      ['오류를 돌려줌', () => { h.removeResult = { data: null, error: { message: 'Object not found' } } }],
      ['던짐(네트워크)', () => { h.removeThrows = true }],
    ])('예전 파일 정리가 실패해도(%s) 사진은 바뀐 것으로 끝남', async (_, fail) => {
      fail()
      withAvatar(`${STORAGE}/avatars/me/old.webp`)
      const error = vi.spyOn(console, 'error').mockImplementation(() => {})
      const { result } = renderHook(() => useAvatarCrop(me, vi.fn(async () => {})), { wrapper })
      await cropAndApply(result)
      expect(toast.success).toHaveBeenCalled()
      expect(toast.error).not.toHaveBeenCalled()
      expect(result.current.imageSrc).toBeNull() // 크롭 창 닫힘
      expect(error).toHaveBeenCalled()
      error.mockRestore()
    })
  })

  describe('사용자별 저장 공간 한도 (D-30)', () => {
    const MB = 1024 * 1024
    const used = (bytes: number) => {
      h.listed = { 'post-videos': [{ id: 'v', name: 'v.mp4', metadata: { size: bytes } }] }
    }

    it('막혀야 함: 지금 쓴 양 + 새 사진이 300MB를 넘으면 올리지 않고 안내, 크롭 창은 열어 둠', async () => {
      used(300 * MB) // 새 사진(1바이트)을 더하면 넘음
      const { result } = renderHook(() => useAvatarCrop(me, vi.fn(async () => {})), { wrapper })
      await cropAndApply(result)
      expect(h.uploads).toEqual([])
      expect(h.calls).toEqual([])
      expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/저장 공간\(300MB\)이 가득 찼어요/))
      expect(result.current.imageSrc).not.toBeNull()
      expect(result.current.uploading).toBe(false)
    })

    it('엣지: 더해서 딱 300MB면 올림', async () => {
      used(300 * MB - h.cropped.size)
      const { result } = renderHook(() => useAvatarCrop(me, vi.fn(async () => {})), { wrapper })
      await cropAndApply(result)
      expect(h.uploads).toHaveLength(1)
    })
  })
})
