import { describe, it, expect } from 'vitest'

// D-22·SEO-01·PWA-05: 파비콘·앱 아이콘·링크 미리보기 그림이 실제 파일을 가리키고, 선언한 크기가 PNG와 같은지
const html = import.meta.glob<string>('/index.html', { query: '?raw', import: 'default', eager: true })['/index.html']
const manifestRaw = import.meta.glob<string>('/public/manifest.json', { query: '?raw', import: 'default', eager: true })['/public/manifest.json']
const publicFiles = new Set(Object.keys(import.meta.glob('/public/**/*')).map((k) => k.slice('/public'.length)))
const pngs = import.meta.glob<string>('/public/**/*.png', { query: '?inline', import: 'default', eager: true })

const doc = new DOMParser().parseFromString(html, 'text/html')
const attr = (selector: string, name: string) => doc.querySelector(selector)?.getAttribute(name) ?? ''
const SITE = 'https://nomad-dashboard.vercel.app/'

// PNG 머리(IHDR)의 가로·세로: 16~23바이트, 빅 엔디언
function pngSize(path: string) {
  const dataUrl = pngs[`/public${path}`]
  expect(dataUrl, `${path} PNG 없음`).toBeTruthy()
  const bytes = Uint8Array.from(atob(dataUrl.split(',')[1].slice(0, 32)), (c) => c.charCodeAt(0))
  const view = new DataView(bytes.buffer)
  return `${view.getUint32(16)}x${view.getUint32(20)}`
}

type Icon = { src: string; sizes: string; purpose?: string }
const manifest = JSON.parse(manifestRaw) as { icons: Icon[]; shortcuts: { icons: Icon[] }[] }

describe('index.html 아이콘·링크 미리보기', () => {
  it('파비콘은 public에 있는 우리 아이콘 (Vite 기본 로고 아님)', () => {
    const href = attr('link[rel="icon"]', 'href')
    expect(publicFiles).toContain(href)
    expect(href).not.toBe('/vite.svg')
  })

  it('홈 화면(iOS) 아이콘은 180×180', () => {
    expect(pngSize(attr('link[rel="apple-touch-icon"]', 'href'))).toBe('180x180')
  })

  it('og:image·twitter:image는 절대 https 주소이고 선언한 크기의 그림', () => {
    const og = attr('meta[property="og:image"]', 'content')
    expect(og.startsWith(SITE)).toBe(true)
    expect(attr('meta[name="twitter:image"]', 'content')).toBe(og)
    expect(attr('meta[name="twitter:card"]', 'content')).toBe('summary_large_image')
    expect(attr('meta[property="og:image:alt"]', 'content')).not.toBe('')
    const declared = `${attr('meta[property="og:image:width"]', 'content')}x${attr('meta[property="og:image:height"]', 'content')}`
    expect(pngSize(`/${og.slice(SITE.length)}`)).toBe(declared)
  })
})

describe('manifest.json 아이콘', () => {
  const all = [...manifest.icons, ...manifest.shortcuts.flatMap((s) => s.icons)]

  it.each(all.map((i) => [i.src, i.sizes]))('%s 는 있고 %s 크기', (src, sizes) => {
    expect(pngSize(src)).toBe(sizes)
  })

  it('any와 maskable을 따로 둔다 ("any maskable"은 아이콘이 잘리거나 작아 보임)', () => {
    const purposes = manifest.icons.map((i) => i.purpose)
    expect(purposes).toContain('any')
    expect(purposes).toContain('maskable')
    expect(purposes.filter((p) => p?.includes(' '))).toEqual([])
  })
})
