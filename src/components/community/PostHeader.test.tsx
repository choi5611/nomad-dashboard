import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { Building2 } from 'lucide-react'
import type { User } from '@supabase/supabase-js'
import { useAuth } from '@/store/useAuth'
import { expectVisibleWithoutHover } from '@/test/hoverOnly'
import PostHeader from './PostHeader'

function renderHeader(isAuthor: boolean, onProfileClick?: () => void) {
  const onDelete = vi.fn()
  const onEdit = vi.fn()
  render(
    <PostHeader
      postId="p1"
      authorName="alice"
      avatarUrl="https://avatars.githubusercontent.com/u/1"
      formattedDate="2026. 12. 22."
      isAuthor={isAuthor}
      typeIcon={Building2}
      typeLabel="경험담"
      onEdit={onEdit}
      onDelete={onDelete}
      onProfileClick={onProfileClick}
    />,
  )
  return { onDelete, onEdit }
}

describe('PostHeader 글 삭제 버튼 (UX-04)', () => {
  it('되어야 함: 내 글의 삭제 버튼은 마우스를 올리지 않아도(터치·키보드) 보이고 누를 수 있다', () => {
    const { onDelete } = renderHeader(true)
    const button = screen.getByRole('button', { name: '게시글 삭제' })
    expectVisibleWithoutHover(button)
    fireEvent.click(button)
    expect(onDelete).toHaveBeenCalledTimes(1)
  })

  it('되어야 함: 내 글의 수정 버튼도 늘 보이고 누를 수 있다', () => {
    const { onEdit } = renderHeader(true)
    const button = screen.getByRole('button', { name: '게시글 수정' })
    expectVisibleWithoutHover(button)
    fireEvent.click(button)
    expect(onEdit).toHaveBeenCalledTimes(1)
  })

  it('막혀야 함: 남의 글에는 수정·삭제 버튼이 없다', () => {
    renderHeader(false)
    expect(screen.queryByRole('button', { name: '게시글 수정' })).toBeNull()
    expect(screen.queryByRole('button', { name: '게시글 삭제' })).toBeNull()
  })
})

describe('PostHeader 작성자 프로필 (A11Y-02)', () => {
  it('되어야 함: 키보드로 작성자 이름에 가서 Enter를 누르면 프로필을 연다', async () => {
    const onProfileClick = vi.fn()
    renderHeader(false, onProfileClick)
    const user = userEvent.setup()
    await user.tab()
    expect(screen.getByRole('button', { name: 'alice' })).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(onProfileClick).toHaveBeenCalledTimes(1)
  })

  it('막혀야 함: 프로필을 열 수 없는 곳(프로필 창 안의 글)에서는 이름이 버튼이 아니다', () => {
    renderHeader(false)
    expect(screen.getByText('alice')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'alice' })).toBeNull()
  })
})

describe('PostHeader 글 신고 (D-46)', () => {
  // 화면을 먼저 내린 뒤 로그아웃 상태로 (그린 채 바꾸면 신고 버튼·창이 act 밖에서 다시 그려짐)
  afterEach(() => {
    cleanup()
    useAuth.setState({ user: null })
  })

  it('되어야 함: 로그인했으면 남의 글에 신고 버튼이 마우스 없이도 보이고, 누르면 게시글 신고 창', async () => {
    useAuth.setState({ user: { id: 'me' } as User })
    renderHeader(false)
    const button = screen.getByRole('button', { name: '게시글 신고' })
    expectVisibleWithoutHover(button)
    await userEvent.click(button)
    expect(screen.getByRole('dialog', { name: '게시글 신고' })).toBeInTheDocument()
  })

  it('막혀야 함: 내 글에는 신고 버튼이 없다', () => {
    useAuth.setState({ user: { id: 'me' } as User })
    renderHeader(true)
    expect(screen.queryByRole('button', { name: '게시글 신고' })).toBeNull()
  })

  it('막혀야 함: 비로그인에게는 신고 버튼이 없다', () => {
    renderHeader(false)
    expect(screen.queryByRole('button', { name: '게시글 신고' })).toBeNull()
  })
})
