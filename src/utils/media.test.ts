import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { avatarSrc, compressImage, extensionOf, isAllowedAvatarUrl, mediaFileError, postMediaKind } from './media'

const MB = 1024 * 1024
const PROJECT = 'https://proj.supabase.co'
const STORAGE = `${PROJECT}/storage/v1/object/public`

/** size만 흉내 낸 파일 (실제 내용을 만들지 않음) */
function fakeFile(name: string, type: string, size: number) {
  const file = new File([''], name, { type })
  Object.defineProperty(file, 'size', { value: size })
  return file
}

describe('mediaFileError: 고를 때 형식·크기 검사 (버킷 한도와 같게)', () => {
  it('되는 것: 동영상 3종 50MB, GIF 10MB, 사진 20MB까지', () => {
    expect(mediaFileError(fakeFile('a.mp4', 'video/mp4', 50 * MB))).toBeNull()
    expect(mediaFileError(fakeFile('a.webm', 'video/webm', 1))).toBeNull()
    expect(mediaFileError(fakeFile('a.MOV', 'video/quicktime', 1))).toBeNull()
    expect(mediaFileError(fakeFile('a.gif', 'image/gif', 10 * MB))).toBeNull()
    expect(mediaFileError(fakeFile('a.jpg', 'image/jpeg', 20 * MB))).toBeNull()
    expect(mediaFileError(fakeFile('a.png', 'image/png', 1))).toBeNull()
    expect(mediaFileError(fakeFile('a.webp', 'image/webp', 1))).toBeNull()
  })

  it('막히는 것: 한도를 1바이트라도 넘는 큰 파일', () => {
    expect(mediaFileError(fakeFile('big.mp4', 'video/mp4', 50 * MB + 1))).toMatch(/big\.mp4.*50MB/)
    expect(mediaFileError(fakeFile('big.gif', 'image/gif', 10 * MB + 1))).toMatch(/10MB/)
    expect(mediaFileError(fakeFile('big.jpg', 'image/jpeg', 20 * MB + 1))).toMatch(/20MB/)
  })

  it('막히는 것: 버킷이 받지 않는 형식 (HEIC, SVG, AVI, 형식 없음)', () => {
    expect(mediaFileError(fakeFile('a.heic', 'image/heic', 1))).toMatch(/지원하지 않는 형식/)
    expect(mediaFileError(fakeFile('a.svg', 'image/svg+xml', 1))).toMatch(/지원하지 않는 형식/)
    expect(mediaFileError(fakeFile('a.avi', 'video/x-msvideo', 1))).toMatch(/지원하지 않는 형식/)
    expect(mediaFileError(fakeFile('noext', '', 1))).toMatch(/지원하지 않는 형식/)
  })
})

describe('extensionOf: 실제 형식으로 확장자', () => {
  it.each([
    ['image/webp', 'webp'], ['image/png', 'png'], ['image/jpeg', 'jpg'], ['image/gif', 'gif'],
    ['video/mp4', 'mp4'], ['video/webm', 'webm'], ['video/quicktime', 'mov'],
  ])('%s → %s', (type, ext) => {
    expect(extensionOf(type)).toBe(ext)
  })
})

describe('postMediaKind: 이 프로젝트 Storage의 글 첨부만 띄움', () => {
  beforeEach(() => vi.stubEnv('VITE_SUPABASE_URL', PROJECT))
  afterEach(() => vi.unstubAllEnvs())

  it('post-images는 사진, post-videos는 동영상', () => {
    expect(postMediaKind(`${STORAGE}/post-images/u1/a.webp`)).toBe('image')
    expect(postMediaKind(`${STORAGE}/post-videos/u1/a.mov`)).toBe('video')
  })

  it.each([
    ['외부 서버', 'https://tracker.example/p.png'],
    ['다른 Supabase 프로젝트', 'https://other.supabase.co/storage/v1/object/public/post-images/u1/a.webp'],
    ['비슷한 이름의 다른 호스트', 'https://proj.supabase.co.tracker.example/storage/v1/object/public/post-images/u1/a.webp'],
    ['http', 'http://proj.supabase.co/storage/v1/object/public/post-images/u1/a.webp'],
    ['다른 버킷', `${STORAGE}/avatars/u1/a.webp`],
    ['폴더 벗어나기', `${STORAGE}/post-images/../../../../auth/v1/a.png`],
    ['주소가 아님', 'not a url'],
    ['빈 값', ''],
    ['null', null],
    ['숫자', 1],
  ])('%s → null', (_, url) => {
    expect(postMediaKind(url)).toBeNull()
  })

  it('환경 변수가 없으면 아무것도 띄우지 않음', () => {
    vi.stubEnv('VITE_SUPABASE_URL', '')
    expect(postMediaKind(`${STORAGE}/post-images/u1/a.webp`)).toBeNull()
  })
})

describe('아바타 허용 목록 (DB 제약과 같은 범위)', () => {
  beforeEach(() => vi.stubEnv('VITE_SUPABASE_URL', PROJECT))
  afterEach(() => vi.unstubAllEnvs())

  it.each([
    `${STORAGE}/avatars/u1/a.webp`,
    'https://api.dicebear.com/7.x/avataaars/svg?seed=u1',
    'https://lh3.googleusercontent.com/a/x=s96-c',
    'https://lh5.googleusercontent.com/a/x',
    'https://avatars.githubusercontent.com/u/1?v=4',
  ])('허용: %s', (url) => {
    expect(isAllowedAvatarUrl(url)).toBe(true)
    expect(avatarSrc(url, 'seed')).toBe(url)
  })

  it.each([
    'https://tracker.example/p.png',
    'https://other.supabase.co/storage/v1/object/public/avatars/u1/a.webp',
    `${STORAGE}/post-images/u1/a.webp`,
    'https://lh3.googleusercontent.com.tracker.example/p.png',
    'https://tracker.example/https://lh3.googleusercontent.com/p.png',
    'http://api.dicebear.com/7.x/avataaars/svg?seed=u1',
    'javascript:alert(1)',
    '',
  ])('거부 → 기본 그림: %s', (url) => {
    expect(isAllowedAvatarUrl(url)).toBe(false)
    expect(avatarSrc(url, 'u9')).toBe('https://api.dicebear.com/7.x/avataaars/svg?seed=u9')
  })

  it('없으면(null·undefined) 지금처럼 seed로 만든 기본 그림', () => {
    expect(avatarSrc(null, 'u9')).toBe('https://api.dicebear.com/7.x/avataaars/svg?seed=u9')
    expect(avatarSrc(undefined, 'u9')).toBe('https://api.dicebear.com/7.x/avataaars/svg?seed=u9')
  })
})

describe('compressImage: 실제로 만든 형식으로 이름·type', () => {
  // jsdom에는 이미지 디코딩·canvas가 없어서, 그림은 4000×3000으로 읽히고 toBlob은 encodable 형식만 만든다고 흉내 낸다
  let encodable: string[]
  const requested: string[] = []
  beforeEach(() => {
    encodable = ['image/webp', 'image/png', 'image/jpeg']
    requested.length = 0
    vi.stubGlobal('Image', class {
      width = 4000
      height = 3000
      onload: (() => void) | null = null
      set src(_: string) { setTimeout(() => this.onload?.()) }
    })
    URL.createObjectURL = vi.fn(() => 'blob:src')
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn() } as never)
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (cb, type = 'image/png') {
      requested.push(type)
      // 못 만드는 형식을 달라고 하면 브라우저처럼 PNG
      cb(new Blob(['x'], { type: encodable.includes(type) ? type : 'image/png' }))
    })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('webp를 만들 수 있으면 .webp, 원본 주소는 해제, 1200px로 줄임', async () => {
    let size = { w: 0, h: 0 }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      size = { w: this.width, h: this.height }
      return { drawImage: vi.fn() } as never
    })
    const out = await compressImage(new File(['x'], 'IMG_1.JPG', { type: 'image/jpeg' }), { maxWidth: 1200, quality: 0.7 })
    expect(out.name).toBe('IMG_1.webp')
    expect(out.type).toBe('image/webp')
    expect(size).toEqual({ w: 1200, h: 900 })
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:src')
  })

  it('사파리처럼 webp를 못 만들면: JPEG 원본은 JPEG로 (몇 MB짜리 PNG 대신)', async () => {
    encodable = ['image/png', 'image/jpeg']
    const out = await compressImage(new File(['x'], 'a.jpg', { type: 'image/jpeg' }))
    expect(requested).toEqual(['image/webp', 'image/jpeg'])
    expect(out.name).toBe('a.jpg')
    expect(out.type).toBe('image/jpeg')
  })

  it('사파리처럼 webp를 못 만들면: PNG 원본은 투명도를 지키려고 PNG 그대로, 이름도 .png (예전엔 .webp)', async () => {
    encodable = ['image/png', 'image/jpeg']
    const out = await compressImage(new File(['x'], 'shot.png', { type: 'image/png' }))
    expect(requested).toEqual(['image/webp'])
    expect(out.name).toBe('shot.png')
    expect(out.type).toBe('image/png')
  })

  it('그림을 못 읽으면 실패하고 원본 주소는 해제', async () => {
    vi.stubGlobal('Image', class {
      onerror: ((e: unknown) => void) | null = null
      set src(_: string) { setTimeout(() => this.onerror?.(new Error('decode'))) }
    })
    await expect(compressImage(new File(['x'], 'a.jpg', { type: 'image/jpeg' }))).rejects.toBeTruthy()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:src')
  })
})
