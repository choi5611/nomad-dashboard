import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import userEvent from '@testing-library/user-event'
import ImageViewer from './ImageViewer'

const STORAGE = 'https://proj.supabase.co/storage/v1/object/public'

describe('ImageViewer', () => {
  beforeEach(() => vi.stubEnv('VITE_SUPABASE_URL', 'https://proj.supabase.co'))
  afterEach(() => vi.unstubAllEnvs())

  it('이 앱 저장소 사진만 띄우고, 외부 주소는 불러오지 않음', () => {
    render(<ImageViewer images={[`${STORAGE}/post-images/u/a.webp`, 'https://tracker.example/p.png']} isOpen onClose={vi.fn()} />)
    expect(screen.getByRole('img')).toHaveAttribute('alt', '게시글 사진 1/2')

    fireEvent.keyDown(window, { key: 'ArrowRight' })
    expect(screen.queryByRole('img')).toBeNull()
    expect(document.querySelector('video')).toBeNull()
    expect(screen.getByText('표시할 수 없는 첨부')).toBeInTheDocument()
  })

  it('키보드: 끝에서 더 넘기지 않고, Esc는 최신 onClose를 부름', () => {
    const images = [`${STORAGE}/post-images/u/a.webp`, `${STORAGE}/post-images/u/b.webp`]
    const first = vi.fn()
    const latest = vi.fn()
    const { rerender } = render(<ImageViewer images={images} isOpen onClose={first} />)
    fireEvent.keyDown(window, { key: 'ArrowLeft' })
    expect(screen.getByRole('img')).toHaveAttribute('alt', '게시글 사진 1/2')
    fireEvent.keyDown(window, { key: 'ArrowRight' })
    fireEvent.keyDown(window, { key: 'ArrowRight' })
    expect(screen.getByRole('img')).toHaveAttribute('alt', '게시글 사진 2/2')

    rerender(<ImageViewer images={images} isOpen onClose={latest} />)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(latest).toHaveBeenCalledTimes(1)
    expect(first).not.toHaveBeenCalled()
  })
})

describe('ImageViewer dialog (A11Y-01)', () => {
  beforeEach(() => vi.stubEnv('VITE_SUPABASE_URL', 'https://proj.supabase.co'))
  afterEach(() => vi.unstubAllEnvs())

  const images = [`${STORAGE}/post-images/u/a.webp`, `${STORAGE}/post-images/u/b.webp`]

  it('이름이 붙은 dialog, 사진 칸 밖 어두운 곳을 누르면 닫히고 사진을 누르면 닫히지 않는다', () => {
    const onClose = vi.fn()
    render(<ImageViewer images={images} isOpen onClose={onClose} />)
    expect(screen.getByRole('dialog', { name: '게시글 사진 보기' })).toHaveFocus()

    fireEvent.pointerDown(screen.getByRole('img'))
    fireEvent.click(screen.getByRole('img'))
    expect(onClose).not.toHaveBeenCalled()

    const backdrop = screen.getByTestId('dialog-backdrop')
    fireEvent.pointerDown(backdrop)
    fireEvent.click(backdrop)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('엣지: 마지막 장으로 넘기며 "다음" 버튼이 사라져도 포커스는 창에 남는다', async () => {
    const user = userEvent.setup()
    render(<ImageViewer images={images} isOpen onClose={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: '다음 이미지' }))
    expect(screen.getByRole('img')).toHaveAttribute('alt', '게시글 사진 2/2')
    expect(screen.queryByRole('button', { name: '다음 이미지' })).toBeNull()
    expect(screen.getByRole('dialog')).toHaveFocus()
  })
})
