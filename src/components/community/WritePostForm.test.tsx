import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { toast } from 'sonner'
import WritePostForm from './WritePostForm'

const MB = 1024 * 1024

const h = vi.hoisted(() => ({
  uploads: [] as { bucket: string; path: string; type: string; contentType?: string }[],
  removed: [] as { bucket: string; paths: string[] }[],
  inserts: [] as Record<string, unknown>[],
  // 이 버킷으로의 업로드는 실패 (사진은 압축을 기다려서 업로드 순서가 고른 순서와 다름)
  failBucket: null as null | string,
  insertError: null as null | { message: string },
  compress: vi.fn(async (file: File) => new File(['small'], file.name.replace(/\.[^.]+$/, '.webp'), { type: 'image/webp' })),
}))

vi.mock('@/lib/supabase', () => ({
  supabase: {
    storage: {
      from: (bucket: string) => ({
        upload: async (path: string, file: File, opts?: { contentType?: string }) => {
          h.uploads.push({ bucket, path, type: file.type, contentType: opts?.contentType })
          return bucket === h.failBucket ? { data: null, error: { message: '업로드 실패' } } : { data: { path }, error: null }
        },
        remove: async (paths: string[]) => {
          h.removed.push({ bucket, paths })
          return { data: [], error: null }
        },
        getPublicUrl: (path: string) => ({ data: { publicUrl: `https://proj.supabase.co/storage/v1/object/public/${bucket}/${path}` } }),
      }),
    },
    from: () => ({
      insert: async (row: Record<string, unknown>) => {
        h.inserts.push(row)
        return { error: h.insertError }
      },
    }),
  },
}))

vi.mock('@/utils/media', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/media')>()),
  compressImage: h.compress,
}))

vi.mock('@/store/useAuth', () => {
  const state = { user: { id: 'me' }, fetchProfile: vi.fn() }
  const useAuth = (sel: (s: typeof state) => unknown) => sel(state)
  useAuth.getState = () => state
  return { useAuth }
})

vi.mock('@/store/useStore', () => {
  const state = { selectedCity: { name: 'Seoul' }, discoveredCity: null, registerCity: vi.fn() }
  return { useStore: (sel: (s: typeof state) => unknown) => sel(state) }
})

vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => false }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

function file(name: string, type: string, size = 10) {
  const f = new File(['x'], name, { type })
  Object.defineProperty(f, 'size', { value: size })
  return f
}

let urlSeq = 0
function setup() {
  const onClose = vi.fn()
  const onPostCreate = vi.fn()
  const utils = render(<WritePostForm onClose={onClose} onPostCreate={onPostCreate} tabs={[{ id: 'free', label: '자유' }]} />)
  const input = utils.container.querySelector('input[type="file"]') as HTMLInputElement
  // accept 검사를 건너뛰어 잘못된 형식도 고른 것처럼
  const user = userEvent.setup({ applyAccept: false })
  return { ...utils, input, user, onClose, onPostCreate }
}

async function writeAndSubmit(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByRole('textbox'), '서울 좋아요')
  await user.click(screen.getByRole('button', { name: /게시물 올리기/ }))
}

describe('WritePostForm 첨부', () => {
  beforeEach(() => {
    h.uploads = []
    h.removed = []
    h.inserts = []
    h.failBucket = null
    h.insertError = null
    h.compress.mockClear()
    vi.mocked(toast.error).mockClear()
    urlSeq = 0
    URL.createObjectURL = vi.fn(() => `blob:preview-${urlSeq++}`)
    URL.revokeObjectURL = vi.fn()
  })

  it('고를 때: 큰 동영상·지원하지 않는 형식은 알리고 빼고, 나머지만 미리보기', async () => {
    const { input, user } = setup()
    await user.upload(input, [
      file('big.mp4', 'video/mp4', 50 * MB + 1),
      file('a.heic', 'image/heic'),
      file('ok.jpg', 'image/jpeg'),
      file('fun.gif', 'image/gif'),
    ])
    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/big\.mp4.*50MB/))
    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/a\.heic.*지원하지 않는 형식/))
    expect(screen.getByText('사진/동영상 (2/12)')).toBeInTheDocument()
    expect(screen.getAllByRole('img')).toHaveLength(2)
  })

  it('고른 뒤 input을 비워 같은 파일을 다시 골라도 onChange가 옴', async () => {
    const { input, user } = setup()
    await user.upload(input, file('a.jpg', 'image/jpeg'))
    expect(input.value).toBe('')
    expect(input.files).toHaveLength(0)
  })

  it('올리기: GIF는 변환하지 않고 .gif 그대로, 사진은 줄인 형식의 확장자, 동영상은 .mov로', async () => {
    const { input, user, onPostCreate } = setup()
    await user.upload(input, [file('fun.gif', 'image/gif'), file('IMG_1.JPG', 'image/jpeg'), file('clip.MOV', 'video/quicktime')])
    await writeAndSubmit(user)

    await waitFor(() => expect(onPostCreate).toHaveBeenCalled())
    expect(h.compress).toHaveBeenCalledTimes(1)
    expect(h.compress.mock.calls[0][0].name).toBe('IMG_1.JPG')
    expect(h.uploads.map((u) => [u.bucket, u.path.split('.').pop(), u.contentType])).toEqual(expect.arrayContaining([
      ['post-images', 'gif', 'image/gif'],
      ['post-images', 'webp', 'image/webp'],
      ['post-videos', 'mov', 'video/quicktime'],
    ]))
    expect(h.uploads).toHaveLength(3)
    expect(h.uploads.every((u) => u.path.startsWith('me/'))).toBe(true)
    // 글의 첨부 순서는 업로드가 끝난 순서가 아니라 고른 순서
    const urls = h.inserts[0].image_urls as string[]
    expect(urls.map((u) => u.split('.').pop())).toEqual(['gif', 'webp', 'mov'])
    expect([...urls].sort()).toEqual(h.uploads.map((u) => `https://proj.supabase.co/storage/v1/object/public/${u.bucket}/${u.path}`).sort())
    expect(h.removed).toEqual([])
  })

  it('업로드 2개 중 1개가 실패하면: 성공한 파일을 지우고 글은 저장하지 않음', async () => {
    h.failBucket = 'post-videos'
    const { input, user, onClose } = setup()
    await user.upload(input, [file('a.jpg', 'image/jpeg'), file('b.mp4', 'video/mp4')])
    await writeAndSubmit(user)

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('업로드 실패')))
    const image = h.uploads.find((u) => u.bucket === 'post-images')!
    expect(h.removed).toEqual([{ bucket: 'post-images', paths: [image.path] }])
    expect(h.inserts).toEqual([])
    expect(onClose).not.toHaveBeenCalled()
  })

  it('파일은 다 올라갔는데 글 저장이 실패하면: 올린 파일을 버킷별로 모두 지움', async () => {
    h.insertError = { message: 'posts_image_urls_allowed' }
    const { input, user, onClose } = setup()
    await user.upload(input, [file('a.jpg', 'image/jpeg'), file('b.mp4', 'video/mp4'), file('c.png', 'image/png')])
    await writeAndSubmit(user)

    await waitFor(() => expect(toast.error).toHaveBeenCalled())
    const byBucket = (b: string) => h.uploads.filter((u) => u.bucket === b).map((u) => u.path)
    expect(h.removed).toEqual(expect.arrayContaining([
      { bucket: 'post-images', paths: byBucket('post-images') },
      { bucket: 'post-videos', paths: byBucket('post-videos') },
    ]))
    expect(h.removed.flatMap((r) => r.paths)).toHaveLength(3)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('창이 닫히면 만든 미리보기 주소를 모두 해제', async () => {
    const { input, user, unmount } = setup()
    await user.upload(input, [file('a.jpg', 'image/jpeg'), file('b.png', 'image/png')])
    await user.upload(input, file('c.gif', 'image/gif'))
    unmount()
    expect(vi.mocked(URL.revokeObjectURL).mock.calls.map((c) => c[0]).sort()).toEqual(['blob:preview-0', 'blob:preview-1', 'blob:preview-2'])
  })

  it('하나를 지우면 그 주소만 바로 해제', async () => {
    const { input, user } = setup()
    await user.upload(input, [file('a.jpg', 'image/jpeg'), file('b.png', 'image/png')])
    await user.click(screen.getAllByRole('button', { name: '이미지 삭제' })[0])
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1)
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:preview-0')
    expect(screen.getByText('사진/동영상 (1/12)')).toBeInTheDocument()
  })
})
