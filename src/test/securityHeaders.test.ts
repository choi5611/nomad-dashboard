import { describe, it, expect } from 'vitest'

// SEC-06: vercel.json의 Content-Security-Policy. 허용 목록은 앱이 실제로 부르는 곳 (vite preview + 실제 네트워크로 위반 0 확인)
const vercelRaw = import.meta.glob<string>('/vercel.json', { query: '?raw', import: 'default', eager: true })['/vercel.json']

type Header = { key: string; value: string }
const vercel = JSON.parse(vercelRaw) as { headers: { source: string; headers: Header[] }[] }
const all = vercel.headers.find((h) => h.source === '/(.*)')?.headers ?? []
const csp = all.find((h) => h.key === 'Content-Security-Policy')?.value ?? ''
const directives = new Map(
  csp.split(';').map((d) => d.trim().split(/\s+/)).filter((d) => d[0]).map(([name, ...sources]) => [name, sources] as const),
)
const src = (name: string) => directives.get(name) ?? []

const SUPABASE = 'yoqfswdtfhnrdktgndvk.supabase.co' // 운영 프로젝트 (DB 제약 avatar_url_ok·post_media_urls_ok와 같은 호스트)
const SENTRY = 'https://o4512677664325632.ingest.de.sentry.io' // .env.production의 VITE_SENTRY_DSN 호스트 (Vite가 .env 파일 읽기를 막아 직접 적음)

describe('vercel.json Content-Security-Policy', () => {
  it('모든 경로에 CSP가 있고, 기존 보안 헤더 4개도 그대로', () => {
    expect(csp).not.toBe('')
    expect(all.map((h) => h.key)).toEqual(
      expect.arrayContaining(['X-Content-Type-Options', 'Referrer-Policy', 'X-Frame-Options', 'Permissions-Policy', 'Content-Security-Policy']),
    )
  })

  it('기본은 같은 출처만, 위험한 허용 없음', () => {
    expect(src('default-src')).toEqual(["'self'"])
    expect(csp).not.toContain("'unsafe-eval'")
    expect(src('script-src')).not.toContain("'unsafe-inline'")
    expect(src('script-src')).not.toContain('*')
    expect(src('object-src')).toEqual(["'none'"])
    expect(src('base-uri')).toEqual(["'self'"])
    expect(src('frame-ancestors')).toEqual(["'none'"])
    expect(src('form-action')).toEqual(["'self'"])
    // 같은 지시어가 두 번이면 브라우저는 뒤의 것을 무시함
    expect(directives.size).toBe(csp.split(';').filter((d) => d.trim()).length)
  })

  it('Supabase: REST·Auth·Storage(https)와 Realtime(wss) 둘 다', () => {
    expect(src('connect-src')).toEqual(expect.arrayContaining([`https://${SUPABASE}`, `wss://${SUPABASE}`]))
    expect(src('img-src')).toContain(`https://${SUPABASE}`) // 아바타·글 사진
    expect(src('media-src')).toContain(`https://${SUPABASE}`) // 글 동영상
  })

  it('지도·날씨·지명·환율·오류 보고 서버', () => {
    expect(src('connect-src')).toEqual(
      expect.arrayContaining([
        'https://tiles.openfreemap.org',
        'https://gibs.earthdata.nasa.gov',
        'https://s3.amazonaws.com/elevation-tiles-prod/',
        'https://api.open-meteo.com',
        'https://geocoding-api.open-meteo.com',
        'https://api.frankfurter.dev',
      ]),
    )
    expect(src('connect-src')).toContain(SENTRY)
  })

  it('Turnstile 스크립트·창, Supabase 하트비트 워커(blob)·지도 워커(같은 출처)', () => {
    expect(src('script-src')).toContain('https://challenges.cloudflare.com')
    expect(src('frame-src')).toContain('https://challenges.cloudflare.com')
    expect(src('worker-src')).toEqual(expect.arrayContaining(["'self'", 'blob:']))
  })

  it('그림: 브라우저에서 만든 기본 아바타(data:)·올리기 전 미리보기(blob:)·Google·GitHub 프로필 사진', () => {
    expect(src('img-src')).toEqual(
      expect.arrayContaining(["'self'", 'data:', 'blob:', 'https://*.googleusercontent.com', 'https://avatars.githubusercontent.com']),
    )
    expect(src('media-src')).toContain('blob:')
  })

  it('DiceBear는 허용하지 않음 (웹은 기본 아바타를 직접 만듦, SEC-09)', () => {
    expect(csp).not.toContain('dicebear')
  })
})
