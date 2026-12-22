import { render, screen } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import ImageCarousel from './ImageCarousel'

const h = vi.hoisted(() => ({ inView: false }))
vi.mock('react-intersection-observer', () => ({ useInView: () => ({ ref: () => {}, inView: h.inView }) }))

const STORAGE = 'https://proj.supabase.co/storage/v1/object/public'

function show(images: string[], index = 0) {
  return render(
    <ImageCarousel images={images} page={index} direction={0} currentImageIndex={index} hasMultipleImages={images.length > 1} onPaginate={vi.fn()} />,
  )
}

describe('ImageCarousel', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://proj.supabase.co')
    h.inView = false
  })
  afterEach(() => vi.unstubAllEnvs())

  it('사진: 지연 로딩, 몇 번째 사진인지 알려 주는 alt (예전 post-image-0)', () => {
    show([`${STORAGE}/post-images/u1/a.webp`, `${STORAGE}/post-images/u1/b.webp`], 1)
    const img = screen.getByRole('img')
    expect(img).toHaveAttribute('src', `${STORAGE}/post-images/u1/b.webp`)
    expect(img).toHaveAttribute('alt', '게시글 사진 2/2')
    expect(img).toHaveAttribute('loading', 'lazy')
    expect(img).toHaveAttribute('decoding', 'async')
  })

  it('동영상: 화면에 보일 때만 붙여 재생 (안 보이면 받지도 않음)', () => {
    const url = `${STORAGE}/post-videos/u1/a.mp4`
    const { container, rerender } = show([url])
    expect(container.querySelector('video')).toBeNull()

    h.inView = true
    rerender(<ImageCarousel images={[url]} page={0} direction={0} currentImageIndex={0} hasMultipleImages={false} onPaginate={vi.fn()} />)
    const video = container.querySelector('video')!
    expect(video).toHaveAttribute('src', url)
    expect(video.autoplay).toBe(true)
    expect(video.muted).toBe(true)
  })

  it.each([
    ['외부 서버', 'https://tracker.example/p.png'],
    ['다른 Supabase 프로젝트', 'https://other.supabase.co/storage/v1/object/public/post-images/u1/a.webp'],
    ['외부 동영상', 'https://tracker.example/v.mp4'],
  ])('이 앱 저장소가 아닌 주소(%s)는 불러오지 않음', (_, url) => {
    h.inView = true
    const { container } = show([url])
    expect(container.querySelector('img, video')).toBeNull()
    expect(screen.getByText('표시할 수 없는 첨부')).toBeInTheDocument()
  })
})
