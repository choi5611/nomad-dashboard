import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { toast } from 'sonner'
import { expectVisibleWithoutHover } from '@/test/hoverOnly'
import WritePostForm from './WritePostForm'

const MB = 1024 * 1024

const h = vi.hoisted(() => ({
  uploads: [] as { bucket: string; path: string; type: string; contentType?: string }[],
  removed: [] as { bucket: string; paths: string[] }[],
  inserts: [] as Record<string, unknown>[],
  // 이 버킷으로의 업로드는 실패 (사진은 압축을 기다려서 업로드 순서가 고른 순서와 다름)
  failBucket: null as null | string,
  failMessage: '업로드 실패',
  suspended: false,
  insertError: null as null | { message: string; code?: string },
  // 버킷 → 내 폴더의 파일 (저장 공간 한도 계산용)
  listed: {} as Record<string, { id: string; name: string; metadata: { size: number } }[]>,
  listCalls: 0,
  // 지구본에서 새로 찾은(아직 등록 안 된) 도시와 등록 결과
  discoveredCity: null as null | { name: string },
  registerCity: vi.fn(async (): Promise<'ok' | 'daily_limit' | 'failed'> => 'ok'),
  compress: vi.fn(async (file: File) => new File(['small'], file.name.replace(/\.[^.]+$/, '.webp'), { type: 'image/webp' })),
  // jsdom은 동영상 길이를 못 읽음 → 길이 검사 결과를 테스트마다 정함 (기본: 1분 안)
  videoLength: vi.fn(async (_file: File): Promise<string | null> => null),
}))

vi.mock('@/lib/supabase', () => ({
  supabase: {
    storage: {
      from: (bucket: string) => ({
        list: async () => {
          h.listCalls++
          return { data: h.listed[bucket] ?? [], error: null }
        },
        upload: async (path: string, file: File, opts?: { contentType?: string }) => {
          h.uploads.push({ bucket, path, type: file.type, contentType: opts?.contentType })
          return bucket === h.failBucket ? { data: null, error: { message: h.failMessage } } : { data: { path }, error: null }
        },
        remove: async (paths: string[]) => {
          h.removed.push({ bucket, paths })
          return { data: [], error: null }
        },
        getPublicUrl: (path: string) => ({ data: { publicUrl: `https://proj.supabase.co/storage/v1/object/public/${bucket}/${path}` } }),
      }),
    },
    rpc: async () => ({ data: h.suspended ? [{ reason: 'spam', ends_at: null }] : [], error: null }),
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
  videoLengthError: h.videoLength,
}))

vi.mock('@/store/useAuth', () => {
  const state = { user: { id: 'me' }, fetchProfile: vi.fn() }
  const useAuth = (sel: (s: typeof state) => unknown) => sel(state)
  useAuth.getState = () => state
  return { useAuth }
})

vi.mock('@/store/useStore', () => {
  const state = {
    selectedCity: { name: 'Seoul' },
    get discoveredCity() { return h.discoveredCity },
    registerCity: h.registerCity,
  }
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
  const utils = render(<WritePostForm onClose={onClose} onPostCreate={onPostCreate} />)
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
    h.failMessage = '업로드 실패'
    h.suspended = false
    h.insertError = null
    h.discoveredCity = null
    h.registerCity.mockReset().mockResolvedValue('ok')
    h.compress.mockClear()
    h.videoLength.mockReset().mockResolvedValue(null)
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

  it('동영상 길이: 1분 넘는 동영상만 알리고 빼고, 동영상마다 검사, 사진·GIF는 검사 없이, 붙는 순서는 고른 순서', async () => {
    h.videoLength.mockImplementation(async (f) => (f.name === 'long.mp4' ? 'long.mp4: 동영상은 1분까지 올릴 수 있습니다.' : null))
    const { input, user } = setup()
    await user.upload(input, [
      file('a.jpg', 'image/jpeg'),
      file('long.mp4', 'video/mp4'),
      file('fun.gif', 'image/gif'),
      file('ok.mov', 'video/quicktime'),
    ])
    expect(toast.error).toHaveBeenCalledWith('long.mp4: 동영상은 1분까지 올릴 수 있습니다.')
    expect(h.videoLength.mock.calls.map((c) => c[0].name)).toEqual(['long.mp4', 'ok.mov'])
    expect(screen.getByText('사진/동영상 (3/12)')).toBeInTheDocument()
    expect(vi.mocked(URL.createObjectURL).mock.calls.map((c) => (c[0] as File).name)).toEqual(['a.jpg', 'fun.gif', 'ok.mov'])
  })

  it('사진·GIF만 고르면 기다리지 않고 그 자리에서 붙음', () => {
    const { input } = setup()
    fireEvent.change(input, { target: { files: [file('a.jpg', 'image/jpeg'), file('fun.gif', 'image/gif')] } })
    expect(screen.getByText('사진/동영상 (2/12)')).toBeInTheDocument()
    expect(h.videoLength).not.toHaveBeenCalled()
  })

  it('동영상 길이를 읽는 동안: 올리기·추가 버튼이 잠겨 동영상이 빠진 채 올라가지 않고, 끝나면 풀려 함께 올라감', async () => {
    let finish!: (error: string | null) => void
    h.videoLength.mockImplementation(() => new Promise((resolve) => { finish = resolve }))
    const { input, user, onPostCreate } = setup()
    await user.type(screen.getByRole('textbox'), '서울 좋아요')
    await user.upload(input, file('clip.mp4', 'video/mp4'))

    const submit = screen.getByRole('button', { name: /게시물 올리기/ })
    expect(submit).toBeDisabled()
    expect(screen.getByRole('button', { name: '추가' })).toBeDisabled()
    await user.click(submit)
    expect(h.uploads).toEqual([])
    expect(h.inserts).toEqual([])

    await act(async () => finish(null))
    expect(submit).toBeEnabled()
    expect(screen.getByRole('button', { name: '추가' })).toBeEnabled()
    expect(screen.getByText('사진/동영상 (1/12)')).toBeInTheDocument()
    await user.click(submit)
    await waitFor(() => expect(onPostCreate).toHaveBeenCalled())
    expect(h.uploads.map((u) => u.bucket)).toEqual(['post-videos'])
  })

  it('창이 닫힌 뒤 끝난 길이 검사는 알리지도, 붙이지도(미리보기 주소를 만들지도) 않음', async () => {
    const finish: ((error: string | null) => void)[] = []
    h.videoLength.mockImplementation(() => new Promise((resolve) => { finish.push(resolve) }))
    const { input, user, unmount } = setup()
    await user.upload(input, [file('long.mp4', 'video/mp4'), file('ok.mp4', 'video/mp4')])
    unmount()
    await act(async () => {
      finish[0]('long.mp4: 동영상은 1분까지 올릴 수 있습니다.')
      finish[1](null)
    })
    expect(toast.error).not.toHaveBeenCalled()
    expect(URL.createObjectURL).not.toHaveBeenCalled()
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

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('글을 올리지 못했어요. 잠시 후 다시 시도해 주세요'))
    const image = h.uploads.find((u) => u.bucket === 'post-images')!
    expect(h.removed).toEqual([{ bucket: 'post-images', paths: [image.path] }])
    expect(h.inserts).toEqual([])
    expect(onClose).not.toHaveBeenCalled()
  })

  // 정지된 사람은 Storage 올리기가 RLS에 막힘 (20261230130000) — 전에는 글 저장에서 정지 문구가 나왔는데 이제 올리기에서 먼저 막혀 일반 문구가 되지 않게
  it('정지돼 사진 올리기가 막히면 정지 안내를 보이고 글은 저장하지 않음', async () => {
    h.failBucket = 'post-images'
    h.failMessage = 'new row violates row-level security policy'
    h.suspended = true
    const { input, user, onClose } = setup()
    await user.upload(input, file('a.jpg', 'image/jpeg'))
    await writeAndSubmit(user)

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('계정이 이용 정지돼')))
    expect(h.inserts).toEqual([])
    expect(onClose).not.toHaveBeenCalled()
  })

  it('막혀야 함: RLS여도 정지가 아니면(로그인이 끊긴 경우 등) 정지 안내 대신 일반 안내', async () => {
    h.failBucket = 'post-images'
    h.failMessage = 'new row violates row-level security policy'
    const { input, user } = setup()
    await user.upload(input, file('a.jpg', 'image/jpeg'))
    await writeAndSubmit(user)

    await waitFor(() => expect(toast.error).toHaveBeenCalled())
    expect(toast.error).not.toHaveBeenCalledWith(expect.stringContaining('이용 정지'))
    expect(h.inserts).toEqual([])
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

  it('첨부 삭제 버튼은 마우스를 올리지 않아도(터치·키보드) 보인다 (UX-04)', async () => {
    const { input, user } = setup()
    await user.upload(input, [file('a.jpg', 'image/jpeg'), file('b.mp4', 'video/mp4')])
    const buttons = screen.getAllByRole('button', { name: '이미지 삭제' })
    expect(buttons).toHaveLength(2)
    buttons.forEach(expectVisibleWithoutHover)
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

describe('WritePostForm 사용자별 저장 공간 한도 (D-30)', () => {
  const used = (bytes: number) => {
    h.listed = { 'post-images': [{ id: 'a', name: 'a.webp', metadata: { size: bytes } }] }
  }

  beforeEach(() => {
    h.uploads = []
    h.removed = []
    h.inserts = []
    h.failBucket = null
    h.failMessage = '업로드 실패'
    h.suspended = false
    h.insertError = null
    h.discoveredCity = null
    h.listed = {}
    h.listCalls = 0
    h.compress.mockClear()
    h.videoLength.mockReset().mockResolvedValue(null)
    vi.mocked(toast.error).mockClear()
    URL.createObjectURL = vi.fn(() => 'blob:preview')
    URL.revokeObjectURL = vi.fn()
  })
  afterEach(() => {
    h.listed = {} // 다른 describe는 한도를 모름
  })

  it('막혀야 함: 지금 쓴 양 + 새 첨부가 300MB를 넘으면 아무것도 올리지 않고 안내, 쓴 글은 창에 그대로', async () => {
    used(260 * MB)
    const { input, user, onClose } = setup()
    await user.upload(input, file('clip.mp4', 'video/mp4', 41 * MB))
    await writeAndSubmit(user)

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/저장 공간\(300MB\)이 가득 찼어요/)))
    expect(h.uploads).toEqual([])
    expect(h.inserts).toEqual([])
    expect(h.removed).toEqual([])
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByRole('textbox')).toHaveValue('서울 좋아요')
    expect(screen.getByRole('button', { name: /게시물 올리기/ })).toBeEnabled()
  })

  it('되어야 함: 넘지 않으면 그대로 올림', async () => {
    used(260 * MB)
    const { input, user, onPostCreate } = setup()
    await user.upload(input, file('clip.mp4', 'video/mp4', 40 * MB))
    await writeAndSubmit(user)
    await waitFor(() => expect(onPostCreate).toHaveBeenCalled())
    expect(h.uploads).toHaveLength(1)
  })

  it('엣지: 사진은 줄인 뒤 크기로 셈 (20MB 원본이어도 줄인 것이 들어가면 올림)', async () => {
    used(300 * MB - 10) // 줄인 사진(5바이트)은 들어감
    const { input, user, onPostCreate } = setup()
    await user.upload(input, file('big.jpg', 'image/jpeg', 20 * MB))
    await writeAndSubmit(user)
    await waitFor(() => expect(onPostCreate).toHaveBeenCalled())
    expect(h.uploads).toHaveLength(1)
  })

  it('엣지: 첨부가 없으면 목록을 읽지 않음 (글자를 칠 때도 읽지 않음)', async () => {
    used(300 * MB)
    const { user, onPostCreate } = setup()
    await writeAndSubmit(user)
    await waitFor(() => expect(onPostCreate).toHaveBeenCalled())
    expect(h.listCalls).toBe(0)
  })
})

describe('WritePostForm 새 도시 등록 (N21)', () => {
  beforeEach(() => {
    h.uploads = []
    h.removed = []
    h.inserts = []
    h.failBucket = null
    h.failMessage = '업로드 실패'
    h.suspended = false
    h.insertError = null
    h.discoveredCity = { name: 'Seoul' }
    h.registerCity.mockReset().mockResolvedValue('ok')
    vi.mocked(toast.error).mockClear()
    vi.mocked(toast.success).mockClear()
    URL.createObjectURL = vi.fn(() => 'blob:preview')
    URL.revokeObjectURL = vi.fn()
  })

  it('되어야 함: 새로 찾은 도시를 등록한 뒤 그 도시로 글을 저장하고 최초 발견 축하', async () => {
    const { user, onPostCreate } = setup()
    await writeAndSubmit(user)

    await waitFor(() => expect(onPostCreate).toHaveBeenCalled())
    expect(h.registerCity).toHaveBeenCalledWith({ name: 'Seoul' })
    expect(h.inserts).toEqual([expect.objectContaining({ city_id: 'seoul' })])
    expect(toast.success).toHaveBeenCalledWith(expect.stringContaining('최초 발견자'))
  })

  it('막혀야 함: 도시 등록이 실패하면 글을 저장하지 않고, 올린 파일을 지우고, 창은 열어 둔다', async () => {
    h.registerCity.mockResolvedValue('failed')
    const { input, user, onClose, onPostCreate } = setup()
    await user.upload(input, file('a.jpg', 'image/jpeg'))
    await writeAndSubmit(user)

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('새 도시를 등록하지 못해 글을 올리지 않았어요. 잠시 후 다시 시도해 주세요.'))
    expect(h.inserts).toEqual([])
    expect(h.removed).toEqual([{ bucket: 'post-images', paths: [h.uploads[0].path] }])
    expect(toast.success).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    expect(onPostCreate).not.toHaveBeenCalled()
    // 다시 누를 수 있게 로딩이 풀린다
    expect(screen.getByRole('button', { name: /게시물 올리기/ })).toBeEnabled()
  })

  it('막혀야 함: 24시간 새 도시 한도(3곳)면 \'잠시 후 다시\' 대신 한도를 알리고, 글·파일은 같은 방식으로 되돌린다', async () => {
    h.registerCity.mockResolvedValue('daily_limit')
    const { input, user, onClose } = setup()
    await user.upload(input, file('a.jpg', 'image/jpeg'))
    await writeAndSubmit(user)

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('새 도시는 24시간에 3곳까지 등록할 수 있어 글을 올리지 않았어요. 이미 있는 도시에는 계속 쓸 수 있어요.'))
    expect(h.inserts).toEqual([])
    expect(h.removed).toEqual([{ bucket: 'post-images', paths: [h.uploads[0].path] }])
    expect(onClose).not.toHaveBeenCalled() // 쓴 글은 창에 그대로
  })

  it('엣지: 이미 있는 도시(새로 찾은 도시가 아님)면 등록하지 않고 그 도시로 저장', async () => {
    h.discoveredCity = { name: 'Busan' } // 예전에 찾아 둔 다른 도시
    const { user, onPostCreate } = setup()
    await writeAndSubmit(user)

    await waitFor(() => expect(onPostCreate).toHaveBeenCalled())
    expect(h.registerCity).not.toHaveBeenCalled()
    expect(h.inserts).toEqual([expect.objectContaining({ city_id: 'seoul' })])
  })
})

describe('WritePostForm 저장 실패 문구', () => {
  beforeEach(() => {
    h.inserts = []
    h.discoveredCity = null
    vi.mocked(toast.error).mockClear()
  })

  it('서버 원문(rate_limited:posts) 대신 한국어 이유', async () => {
    h.insertError = { message: 'rate_limited:posts', code: 'P0001' }
    const { user } = setup()
    await writeAndSubmit(user)
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('글을 올리지 못했어요. 글은 1시간에 10개까지 쓸 수 있어요. 잠시 후 다시 써 주세요'))
  })
})

describe('WritePostForm 카테고리 선택 상태 (A11Y-09)', () => {
  it('고른 카테고리만 aria-pressed=true, 다른 것을 누르면 옮겨 간다', async () => {
    const user = userEvent.setup()
    render(<WritePostForm onClose={vi.fn()} onPostCreate={vi.fn()} />)
    const experience = screen.getByRole('button', { name: '경험담' })
    const tip = screen.getByRole('button', { name: '팁' })
    expect(experience).toHaveAttribute('aria-pressed', 'true')

    await user.click(tip)
    expect(tip).toHaveAttribute('aria-pressed', 'true')
    expect(experience).toHaveAttribute('aria-pressed', 'false')
  })

  it('BUG-02: 고를 수 있는 건 경험담·맛집·카페·팁 — 노마드(사용자 검색 탭)·전체는 없고, 카페로 올리면 cafe로 저장', async () => {
    h.inserts = []
    const { user } = setup()
    const options = screen.getAllByRole('button').filter((b) => b.hasAttribute('aria-pressed')).map((b) => b.textContent)
    expect(options).toEqual(['경험담', '맛집', '카페', '팁'])
    expect(screen.queryByRole('button', { name: '노마드' })).toBeNull()
    expect(screen.queryByRole('button', { name: '전체' })).toBeNull()

    await user.click(screen.getByRole('button', { name: '카페' }))
    await writeAndSubmit(user)
    await waitFor(() => expect(h.inserts).toHaveLength(1))
    expect(h.inserts[0].category).toBe('cafe')
  })
})

describe('WritePostForm 글자 수 한도 (D-10)', () => {
  it('글은 DB 한도(5000)까지, 4000자부터 글자 수 — 한도에 닿으면 빨갛게', () => {
    setup()
    const input = screen.getByRole('textbox')
    expect(input).toHaveAttribute('maxLength', '5000')
    fireEvent.change(input, { target: { value: 'a'.repeat(3999) } })
    expect(screen.queryByText(/\/5000$/)).toBeNull()
    fireEvent.change(input, { target: { value: 'a'.repeat(5000) } })
    expect(screen.getByText('5000/5000')).toHaveClass('text-red-400')
  })
})
