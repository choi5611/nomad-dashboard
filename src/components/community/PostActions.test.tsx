import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { toast } from 'sonner'
import PostActions from './PostActions'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const POST_ID = '11111111-2222-4333-8444-555555555555'
const LINK = `${window.location.origin}/?post=${POST_ID}`

const share = vi.fn()
const writeText = vi.fn()
// jsdom에는 공유·클립보드가 없다: 테스트마다 기기처럼 붙이거나 뗀다
const device = ({ canShare, clipboard = true }: { canShare: boolean; clipboard?: boolean }) => {
  Object.defineProperty(navigator, 'share', { value: canShare ? share : undefined, configurable: true })
  Object.defineProperty(navigator, 'clipboard', { value: clipboard ? { writeText } : undefined, configurable: true })
}

function clickShare() {
  render(
    <PostActions
      isLiked={false}
      likeCount={0}
      commentCount={0}
      showComments={false}
      onToggleLike={() => {}}
      onToggleComments={() => {}}
      postId={POST_ID}
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: '링크 공유' }))
}
// 누른 뒤 비동기 처리(공유 시트·복사)가 끝날 때까지
const settle = () => new Promise((r) => setTimeout(r, 0))

beforeEach(() => {
  vi.clearAllMocks()
  share.mockResolvedValue(undefined)
  writeText.mockResolvedValue(undefined)
})
afterEach(() => {
  Reflect.deleteProperty(navigator, 'share')
  Reflect.deleteProperty(navigator, 'clipboard')
})

describe('PostActions 공유 (D-52)', () => {
  it('되어야 함: 공유 시트가 있으면(모바일) 제목·글 링크로 열고, 복사·안내는 하지 않는다', async () => {
    device({ canShare: true })
    clickShare()
    await waitFor(() => expect(share).toHaveBeenCalledWith({ title: 'Nomad Dashboard - Digital Nomad Hub', url: LINK }))
    await settle()
    expect(writeText).not.toHaveBeenCalled()
    expect(toast.success).not.toHaveBeenCalled()
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('되어야 함 (회귀: 예전엔 본문을 복사): 공유 시트가 없으면 글 링크를 복사하고 "링크를 복사했어요"', async () => {
    device({ canShare: false })
    clickShare()
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('링크를 복사했어요'))
    expect(writeText).toHaveBeenCalledWith(LINK)
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('막혀야 함: 공유 시트를 사용자가 닫으면(AbortError) 아무 안내도, 복사도 하지 않는다', async () => {
    device({ canShare: true })
    share.mockRejectedValue(new DOMException('Share canceled', 'AbortError'))
    clickShare()
    await waitFor(() => expect(share).toHaveBeenCalled())
    await settle()
    expect(writeText).not.toHaveBeenCalled()
    expect(toast.success).not.toHaveBeenCalled()
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('엣지: 공유 시트가 취소 말고 다른 이유로 실패하면(인앱 브라우저의 NotAllowedError) 링크 복사로', async () => {
    device({ canShare: true })
    share.mockRejectedValue(new DOMException('blocked', 'NotAllowedError'))
    clickShare()
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('링크를 복사했어요'))
    expect(writeText).toHaveBeenCalledWith(LINK)
  })

  it('막혀야 함: 복사가 거부되면 "링크를 복사하지 못했어요"', async () => {
    device({ canShare: false })
    writeText.mockRejectedValue(new DOMException('denied', 'NotAllowedError'))
    clickShare()
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('링크를 복사하지 못했어요'))
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('엣지: 클립보드 API 자체가 없으면(보안 연결이 아닌 주소) 오류 없이 "링크를 복사하지 못했어요"', async () => {
    device({ canShare: false, clipboard: false })
    clickShare()
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('링크를 복사하지 못했어요'))
  })
})
