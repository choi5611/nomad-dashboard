import { render, screen, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { expectVisibleWithoutHover } from '@/test/hoverOnly'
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

  it('이전·다음 버튼은 마우스를 올리지 않아도(터치·키보드) 보이고, 누르면 넘기며 사진 크게 보기는 열지 않는다 (UX-04)', () => {
    const onPaginate = vi.fn()
    const images = [`${STORAGE}/post-images/u1/a.webp`, `${STORAGE}/post-images/u1/b.webp`]
    render(<ImageCarousel images={images} page={0} direction={0} currentImageIndex={0} hasMultipleImages onPaginate={onPaginate} />)
    for (const name of ['이전 이미지', '다음 이미지']) expectVisibleWithoutHover(screen.getByRole('button', { name }))

    fireEvent.click(screen.getByRole('button', { name: '다음 이미지' }))
    fireEvent.click(screen.getByRole('button', { name: '이전 이미지' }))
    expect(onPaginate.mock.calls).toEqual([[1], [-1]])
    expect(screen.queryByRole('button', { name: '닫기' })).toBeNull() // 뷰어가 열리지 않음
  })

  it('막혀야 함: 사진이 한 장이면 넘김 버튼이 없다', () => {
    show([`${STORAGE}/post-images/u1/a.webp`])
    expect(screen.queryByRole('button', { name: /이미지/ })).toBeNull()
  })

  it('A11Y-02: 키보드로 Tab → "사진 크게 보기" 버튼, Enter로 뷰어가 열린다', async () => {
    const user = userEvent.setup()
    show([`${STORAGE}/post-images/u1/a.webp`])
    await user.tab()
    expect(screen.getByRole('button', { name: '사진 크게 보기' })).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('A11Y-02 엣지: 한 번 밀어 넘긴 뒤(마우스 탭은 무시되는 상태)에도 키보드로는 열린다', async () => {
    const user = userEvent.setup()
    const { container } = show([`${STORAGE}/post-images/u1/a.webp`, `${STORAGE}/post-images/u1/b.webp`])
    // 밀기 시작 → 그 뒤의 클릭은 탭이 아님
    fireEvent.pointerDown(container.firstElementChild!)
    screen.getByRole('button', { name: '사진 크게 보기' }).focus()
    await user.keyboard(' ')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })
})
