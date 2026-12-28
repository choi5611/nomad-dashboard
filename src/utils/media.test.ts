import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { useLocale } from '@/store/useLocale'
import { avatarSrc, compressImage, defaultAvatar, extensionOf, isAllowedAvatarUrl, mediaFileError, mp4Duration, myStorageFile, postMediaKind, videoLengthError } from './media'
// ffmpeg로 만든 실제 파일: 아이폰처럼 mdat 뒤에 moov가 있는 HEVC MOV 75초, moov가 앞에 있는 H.264 MP4 60초
import hevc75sMov from '@/test/fixtures/hevc-75s.mov?inline'
import h264_60sMp4 from '@/test/fixtures/h264-60s-faststart.mp4?inline'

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

  describe('화면 언어 (D-56)', () => {
    afterEach(async () => {
      await useLocale.getState().setLocale('ko')
    })

    it('되어야 함: 영어 화면이면 영어 안내 (파일 이름은 그대로 앞에)', async () => {
      await useLocale.getState().setLocale('en')
      expect(mediaFileError(fakeFile('big.mp4', 'video/mp4', 50 * MB + 1))).toBe('big.mp4: Videos can be up to 50 MB.')
      expect(mediaFileError(fakeFile('a.heic', 'image/heic', 1))).toMatch(/^a\.heic: Unsupported format/)
    })

    it('회귀: 한국어로 되돌리면 한국어 안내', async () => {
      await useLocale.getState().setLocale('en')
      await useLocale.getState().setLocale('ko')
      expect(mediaFileError(fakeFile('big.gif', 'image/gif', 10 * MB + 1))).toBe('big.gif: GIF는 10MB까지 올릴 수 있어요.')
    })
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

describe('myStorageFile: 지워도 되는 내 파일만 (D-30)', () => {
  beforeEach(() => vi.stubEnv('VITE_SUPABASE_URL', PROJECT))
  afterEach(() => vi.unstubAllEnvs())
  const POST = ['post-images', 'post-videos']

  it('내 폴더의 글 사진·동영상, 아바타 → 버킷과 경로', () => {
    expect(myStorageFile(`${STORAGE}/post-images/me/a1_B-2.webp`, 'me', POST)).toEqual({ bucket: 'post-images', path: 'me/a1_B-2.webp' })
    expect(myStorageFile(`${STORAGE}/post-videos/me/clip.MOV`, 'me', POST)).toEqual({ bucket: 'post-videos', path: 'me/clip.MOV' })
    expect(myStorageFile(`${STORAGE}/avatars/me/a.png`, 'me', ['avatars'])).toEqual({ bucket: 'avatars', path: 'me/a.png' })
  })

  it('엣지: 주소 뒤 ?쿼리·#은 떼고 파일 경로만', () => {
    expect(myStorageFile(`${STORAGE}/post-images/me/a.webp?t=1#x`, 'me', POST)).toEqual({ bucket: 'post-images', path: 'me/a.webp' })
  })

  it.each([
    ['다른 사람 파일', `${STORAGE}/post-images/other/a.webp`],
    ['내 id로 시작하는 다른 사람 폴더', `${STORAGE}/post-images/me2/a.webp`],
    ['폴더 벗어나기', `${STORAGE}/post-images/me/../other/a.webp`],
    ['인코딩한 폴더 벗어나기', `${STORAGE}/post-images/me/%2e%2e/other/a.webp`],
    ['인코딩한 / 가 든 이름', `${STORAGE}/post-images/me/a%2F..%2Fb.webp`],
    ['한 단계 더 깊은 폴더', `${STORAGE}/post-images/me/sub/a.webp`],
    ['폴더 자체', `${STORAGE}/post-images/me/`],
    ['확장자 없음', `${STORAGE}/post-images/me/a`],
    ['목록에 없는 버킷', `${STORAGE}/avatars/me/a.webp`],
    ['외부 서버', 'https://tracker.example/storage/v1/object/public/post-images/me/a.webp'],
    ['다른 Supabase 프로젝트', 'https://other.supabase.co/storage/v1/object/public/post-images/me/a.webp'],
    ['공개 주소가 아닌 경로', `${PROJECT}/storage/v1/object/sign/post-images/me/a.webp`],
    ['주소가 아님', 'not a url'],
    ['빈 값', ''],
    ['null', null],
    ['숫자', 1],
  ])('%s → null', (_, url) => {
    expect(myStorageFile(url, 'me', POST)).toBeNull()
  })

  it('엣지: 사용자 id가 비면 아무것도 지우지 않음', () => {
    expect(myStorageFile(`${STORAGE}/post-images//a.webp`, '', POST)).toBeNull()
  })
})

describe('아바타 허용 목록 (DB 제약과 같은 범위)', () => {
  beforeEach(() => vi.stubEnv('VITE_SUPABASE_URL', PROJECT))
  afterEach(() => vi.unstubAllEnvs())

  it.each([
    `${STORAGE}/avatars/u1/a.webp`,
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
    // 예전 가입 기본값(DB에 남아 있음): 띄우면 보는 사람마다 그 사람 id가 DiceBear로 감 (SEC-09)
    'https://api.dicebear.com/7.x/avataaars/svg?seed=u1',
    'javascript:alert(1)',
    '',
  ])('거부 → 기본 그림: %s', (url) => {
    expect(isAllowedAvatarUrl(url)).toBe(false)
    expect(avatarSrc(url, 'u9')).toBe(defaultAvatar('u9'))
  })

  it('없으면(null·undefined) seed로 만든 기본 그림', () => {
    expect(avatarSrc(null, 'u9')).toBe(defaultAvatar('u9'))
    expect(avatarSrc(undefined, 'u9')).toBe(defaultAvatar('u9'))
    expect(avatarSrc(null, null)).toBe(defaultAvatar(''))
  })
})

describe('defaultAvatar: 바깥 요청 없이 브라우저에서 만드는 기본 그림', () => {
  const ids = Array.from({ length: 40 }, (_, i) => `${i.toString(16).padStart(8, '0')}-4b1f-4c2a-9d3e-7f6a5b4c3d2e`)
  const svgOf = (seed: string) => decodeURIComponent(defaultAvatar(seed).replace('data:image/svg+xml,', ''))
  // 5×5 칸마다 켜짐(1)·꺼짐(0)
  const grid = (seed: string) => [...svgOf(seed).matchAll(/<circle [^>]*fill="([^"]+)"/g)].map((m) => (m[1] === '#fff' ? 0 : 1))

  it('SVG data 주소 (네트워크 요청 없음), id가 그림 안에 남지 않음', () => {
    const src = defaultAvatar(ids[0])
    expect(src.startsWith('data:image/svg+xml,')).toBe(true)
    expect(svgOf(ids[0])).not.toContain(ids[0])
    expect(svgOf(ids[0])).not.toMatch(/https?:\/\/(?!www\.w3\.org\/2000\/svg")/) // xmlns 말고 주소 없음
  })

  it('같은 id는 늘 같은 그림, 다른 id는 대부분 다른 그림 (첫 글자만 달라도)', () => {
    expect(defaultAvatar(ids[3])).toBe(defaultAvatar(ids[3]))
    expect(new Set(ids.map(defaultAvatar)).size).toBeGreaterThan(35)
  })

  it('5×5 점이 좌우 대칭이고, 색은 여러 가지', () => {
    for (const id of ids) {
      const g = grid(id)
      expect(g).toHaveLength(25)
      for (let y = 0; y < 5; y++) for (let x = 0; x < 2; x++) expect(g[y * 5 + x]).toBe(g[y * 5 + 4 - x])
    }
    const colors = new Set(ids.map((id) => svgOf(id).match(/fill="(#[0-9a-f]{6})"\/>/g)?.find((f) => !f.includes('#1e293b'))))
    expect(colors.size).toBeGreaterThan(2)
  })

  it('빈 seed도 그림을 만듦', () => {
    expect(defaultAvatar('').startsWith('data:image/svg+xml,')).toBe(true)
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

// jsdom Blob에는 arrayBuffer가 없다 (브라우저엔 있음)
Blob.prototype.arrayBuffer ??= function (this: Blob) {
  return new Promise<ArrayBuffer>((resolve) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as ArrayBuffer)
    reader.readAsArrayBuffer(this)
  })
}

const fromDataUrl = (url: string) => Uint8Array.from(atob(url.split(',')[1]), (c) => c.charCodeAt(0))

/** MP4 상자: 크기(4) + 이름(4) + 내용 */
function box(type: string, ...parts: Uint8Array[]) {
  const size = 8 + parts.reduce((n, p) => n + p.length, 0)
  const out = new Uint8Array(size)
  new DataView(out.buffer).setUint32(0, size)
  out.set([...type].map((c) => c.charCodeAt(0)), 4)
  parts.reduce((at, p) => (out.set(p, at), at + p.length), 8)
  return out
}

/** mvhd 내용 (버전 0: 4바이트 길이, 버전 1: 8바이트 길이) */
function mvhd(version: 0 | 1, timescale: number, duration: number) {
  const body = new Uint8Array(version ? 120 : 108)
  const v = new DataView(body.buffer)
  v.setUint8(0, version)
  if (version) {
    v.setUint32(20, timescale)
    v.setBigUint64(24, BigInt(duration))
  } else {
    v.setUint32(12, timescale)
    v.setUint32(16, duration)
  }
  return box('mvhd', body)
}

describe('mp4Duration: MP4·MOV 머리글(moov/mvhd)의 길이', () => {
  it('실제 파일: mdat 뒤에 moov가 있는 HEVC MOV 75초, moov가 앞에 있는 MP4 60초', async () => {
    expect(await mp4Duration(new Blob([fromDataUrl(hevc75sMov)]))).toBe(75)
    expect(await mp4Duration(new Blob([fromDataUrl(h264_60sMp4)]))).toBe(60)
  })

  it('버전 1 mvhd와 4GB 넘는 상자(64비트 크기)도 따라감', async () => {
    const bigMdat = new Uint8Array(16 + 4)
    const v = new DataView(bigMdat.buffer)
    v.setUint32(0, 1)
    bigMdat.set([...'mdat'].map((c) => c.charCodeAt(0)), 4)
    v.setBigUint64(8, BigInt(bigMdat.length))
    const file = new Blob([box('ftyp', new Uint8Array(8)), bigMdat, box('moov', mvhd(1, 600, 600 * 90))])
    expect(await mp4Duration(file)).toBe(90)
  })

  it('moov 안에서 mvhd 앞의 다른 상자를 건너뜀', async () => {
    const file = new Blob([box('moov', box('udta', new Uint8Array(30)), mvhd(0, 1000, 61500))])
    expect(await mp4Duration(file)).toBe(61.5)
  })

  it.each([
    ['조각난 MP4 (mvhd 길이 0)', [box('moov', mvhd(0, 1000, 0))]],
    ['길이 모름 (전부 1)', [box('moov', mvhd(0, 1000, 0xffffffff))]],
    ['moov 없음', [box('ftyp', new Uint8Array(8)), box('mdat', new Uint8Array(100))]],
    ['MP4가 아님 (WebM 머리)', [new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x42])]],
    ['빈 파일', []],
    ['깨진 상자 크기 (8보다 작음)', [new Uint8Array([0, 0, 0, 3, 0x6d, 0x6f, 0x6f, 0x76])]],
    ['mvhd에서 잘린 파일', [fromDataUrl(h264_60sMp4).slice(0, 32 + 8 + 8 + 10)]],
  ])('%s → null (던지지 않음)', async (_, parts) => {
    expect(await mp4Duration(new Blob(parts as BlobPart[]))).toBeNull()
  })
})

describe('videoLengthError: 동영상은 1분까지 (61초 넘는 것만 막음)', () => {
  // jsdom은 동영상을 읽지 않는다: src를 넣으면 meta대로 loadedmetadata(duration)·error를 흉내 내거나('never') 아무 일도 없게
  let meta: number | 'error' | 'never'
  beforeEach(() => {
    meta = 30
    URL.createObjectURL = vi.fn(() => 'blob:video')
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLMediaElement.prototype, 'duration', 'get').mockImplementation(() => meta as number)
    vi.spyOn(HTMLMediaElement.prototype, 'src', 'set').mockImplementation(function (this: HTMLMediaElement) {
      if (meta === 'never') return
      setTimeout(() => this.dispatchEvent(new Event(meta === 'error' ? 'error' : 'loadedmetadata')))
    })
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  const mp4 = (name = 'clip.mp4') => new File(['x'], name, { type: 'video/mp4' })

  it.each([60, 60.04, 60.5, 61])('%s초 → 통과 (딱 1분 영상이 60.0x초로 나와도)', async (seconds) => {
    meta = seconds
    expect(await videoLengthError(mp4())).toBeNull()
  })

  it.each([61.01, 75, 3600])('%s초 → 막고 "동영상은 1분까지" 안내', async (seconds) => {
    meta = seconds
    expect(await videoLengthError(mp4('long.mp4'))).toBe('long.mp4: 동영상은 1분까지 올릴 수 있어요.')
  })

  it('읽은 뒤 미리 만든 주소를 해제', async () => {
    await videoLengthError(mp4())
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:video')
  })

  it('브라우저가 못 여는 코덱(HEVC MOV를 HEVC 없는 크롬에서) → 머리글에서 75초를 읽어 막음', async () => {
    meta = 'error'
    const file = new File([fromDataUrl(hevc75sMov)], 'IMG_0001.MOV', { type: 'video/quicktime' })
    expect(await videoLengthError(file)).toMatch(/IMG_0001\.MOV.*1분까지/)
  })

  it('브라우저가 Infinity를 주는 MP4 → 머리글에서 길이를 읽음 (75초 막힘, 60초 통과)', async () => {
    meta = Infinity
    expect(await videoLengthError(new File([fromDataUrl(hevc75sMov)], 'a.mp4', { type: 'video/mp4' }))).toMatch(/1분까지/)
    expect(await videoLengthError(new File([fromDataUrl(h264_60sMp4)], 'b.mp4', { type: 'video/mp4' }))).toBeNull()
  })

  it.each([
    ['녹화한 WebM (duration Infinity)', Infinity, 'video/webm'],
    ['못 여는 WebM', 'error', 'video/webm'],
    ['못 열고 머리글도 없는 MP4', 'error', 'video/mp4'],
  ] as const)('길이를 모름: %s → 통과', async (_, result, type) => {
    meta = result
    expect(await videoLengthError(new File(['not a video'], 'x', { type }))).toBeNull()
  })

  it('메타데이터가 끝내 안 오면 5초 뒤 길이 모름으로 통과 (그 전엔 기다림)', async () => {
    vi.useFakeTimers()
    meta = 'never'
    let result: string | null | undefined
    void videoLengthError(new File(['x'], 'a.webm', { type: 'video/webm' })).then((r) => (result = r))
    await vi.advanceTimersByTimeAsync(4999)
    expect(result).toBeUndefined()
    await vi.advanceTimersByTimeAsync(1)
    expect(result).toBeNull()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:video')
  })
})
