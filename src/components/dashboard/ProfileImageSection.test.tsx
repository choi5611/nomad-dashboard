import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi } from 'vitest'
import ProfileImageSection from './ProfileImageSection'

vi.mock('./MedalCollection', () => ({ default: () => null }))
vi.mock('@/components/community/LeaderboardModal', () => ({ default: ({ isOpen }: { isOpen: boolean }) => (isOpen ? <div>리더보드 창</div> : null) }))

const renderSection = (onFileChange = vi.fn(), uploading = false) =>
  render(
    <ProfileImageSection email="me@example.com" avatarUrl="" userId="u1" xp={0} onFileChange={onFileChange} uploading={uploading} />,
  )

describe('ProfileImageSection 아바타 바꾸기 (UX-04)', () => {
  it('되어야 함: 키보드로 사진 고르기 칸에 갈 수 있고 이름이 있다', async () => {
    renderSection()
    await userEvent.tab()
    expect(screen.getByLabelText('프로필 사진 바꾸기')).toHaveFocus()
  })

  it('되어야 함: 사진을 고르면 onFileChange', async () => {
    const onFileChange = vi.fn()
    renderSection(onFileChange)
    await userEvent.upload(screen.getByLabelText('프로필 사진 바꾸기'), new File(['x'], 'a.png', { type: 'image/png' }))
    expect(onFileChange).toHaveBeenCalledTimes(1)
  })

  it('막혀야 함: 카메라 표시가 마우스 올리기에만 기대지 않는다 (터치 기기는 항상, 마우스 기기만 숨김)', () => {
    const { container } = renderSection()
    const overlay = container.querySelector('label[for="avatar-upload"]')!
    expect(overlay).not.toHaveClass('opacity-0')
    expect(overlay).toHaveClass('[@media(hover:hover)]:opacity-0', 'group-focus-within:opacity-100')
  })

  it('엣지: 올리는 중에는 다시 고를 수 없다', () => {
    renderSection(vi.fn(), true)
    expect(screen.getByLabelText('프로필 사진 바꾸기')).toBeDisabled()
  })
})

describe('ProfileImageSection 리더보드 (피드 머리에서 랭크 카드로 옮김)', () => {
  it('되어야 함: 랭크 카드의 리더보드를 누르면 리더보드 창이 열린다', async () => {
    renderSection()
    expect(screen.queryByText('리더보드 창')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: '리더보드' }))
    expect(screen.getByText('리더보드 창')).toBeInTheDocument()
  })
})
